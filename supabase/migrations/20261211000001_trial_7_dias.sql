-- ============================================================================
-- Lume Nails — Teste grátis de 7 dias + agendamento público pelo link
--
-- O que esta migração faz:
--   1. Colunas do teste em `salons`: trial_started_at, trial_ends_at e
--      segmento (unhas, sobrancelha, estética facial, cílios...).
--   2. RPC `start_trial`: a usuária logada cria o próprio salão em teste
--      (status 'trial', fim do 7º dia em America/Sao_Paulo, sem cartão).
--      Quem já tem salão — ou já usou o teste com o mesmo e-mail — não
--      ganha um segundo teste.
--   3. RLS: salão em teste vencido perde acesso aos dados (mesma regra da
--      suspensão), até assinar.
--   4. Pagamento via Asaas converte o teste: `asaas_provision_salon`
--      passa o status para 'ativo' (antes só ajustava o plano, então um
--      teste vencido continuaria bloqueado mesmo depois de pagar).
--   5. RPCs públicas do portal da cliente (/cliente/<slug>):
--      serviços reais do salão, horários ocupados (sem dados de clientes)
--      e gravação do agendamento com checagem de conflito no banco.
--
-- Depende de: 20261116_salon_slug, 20261116_superadmin,
--             20261117_salon_pt_columns, 20261118_admin_enterprise,
--             20261120_asaas_integration.
-- Idempotente: pode ser executada mais de uma vez.
--
-- ORDEM DE PUBLICAÇÃO: aplicar esta migração ANTES (ou junto) do deploy
-- do frontend com o teste grátis. Sem ela, o cadastro do teste mostra
-- mensagem amigável e o fluxo pelo WhatsApp continua funcionando.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Colunas do teste grátis e do segmento do estúdio
-- ----------------------------------------------------------------------------
alter table public.salons add column if not exists trial_started_at timestamptz;
alter table public.salons add column if not exists trial_ends_at timestamptz;
alter table public.salons add column if not exists segmento text;

comment on column public.salons.trial_ends_at is
  'Fim do teste grátis de 7 dias (fim do 7º dia em America/Sao_Paulo). Status trial vencido bloqueia o painel.';
comment on column public.salons.segmento is
  'Segmento principal do estúdio escolhido no cadastro: unhas, sobrancelha, estetica_facial, cilios, depilacao, massagem, cabelo, maquiagem, varios ou outro.';

-- ----------------------------------------------------------------------------
-- 2. Utilitários
-- ----------------------------------------------------------------------------

-- Slug a partir do nome do estúdio (sem acento, minúsculo, com hífens).
create or replace function public.lume_slugify(p_text text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(
      trim(both '-' from regexp_replace(
        translate(
          lower(coalesce(p_text, '')),
          'áàâãäéèêëíìîïóòôõöúùûüçñ',
          'aaaaaeeeeiiiiooooouuuucn'
        ),
        '[^a-z0-9]+', '-', 'g'
      )),
      ''
    ),
    'estudio'
  );
$$;

revoke all on function public.lume_slugify(text) from public;

-- Mantém só as chaves que existem como coluna na tabela alvo. Permite
-- gravar em tabelas cujo schema real pode variar (nome/name, telefone/
-- phone, durationminutes/duration_minutes...) sem quebrar a inserção.
create or replace function public.lume_filter_payload(p_table text, p_payload jsonb)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(p_payload) as e
  where exists (
    select 1
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = p_table
      and c.column_name = e.key
  );
$$;

revoke all on function public.lume_filter_payload(text, jsonb) from public;

-- Salão pode receber agendamento / ser acessado? Ativo ou em teste válido.
create or replace function public.lume_salon_accessible(p_salon public.salons)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_status text := lower(trim(coalesce(
    to_jsonb(p_salon) ->> 'status_assinatura',
    to_jsonb(p_salon) ->> 'status',
    ''
  )));
begin
  if not public.salon_status_is_active(v_status) then
    return false;
  end if;
  if v_status in ('trial', 'teste', 'em_teste') then
    return p_salon.trial_ends_at is not null and p_salon.trial_ends_at > now();
  end if;
  return true;
end;
$$;

revoke all on function public.lume_salon_accessible(public.salons) from public;

-- ----------------------------------------------------------------------------
-- 3. RLS: teste vencido bloqueia igual à suspensão
--    (mesma função usada pelas políticas restritivas de clientes,
--    agendamentos, servicos e transacoes)
-- ----------------------------------------------------------------------------
create or replace function public.salon_member_is_active()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owner_column text := public.salon_owner_column();
begin
  if public.is_superadmin() or auth.uid() is null then
    return true;
  end if;

  if exists (
    select 1
    from public.profiles p
    join public.salons s on s.id::text = p.salon_id::text
    where p.id::text = auth.uid()::text
      and public.lume_salon_accessible(s)
  ) then
    return true;
  end if;

  if v_owner_column is not null then
    if exists (
      select 1
      from public.salons s
      where (to_jsonb(s) ->> v_owner_column) = auth.uid()::text
        and public.lume_salon_accessible(s)
    ) then
      return true;
    end if;
  end if;

  return false;
end;
$$;

revoke all on function public.salon_member_is_active() from public;
grant execute on function public.salon_member_is_active() to authenticated;

-- Superadmin também pode colocar um salão em teste manualmente.
create or replace function public.admin_set_salon_status(p_salon_id text, p_status text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status_column text := public.salon_status_column();
begin
  if not public.is_superadmin() then
    raise exception 'Acesso negado: apenas superadmin.' using errcode = '42501';
  end if;

  if p_status not in ('ativo', 'trial', 'inadimplente', 'inativo') then
    raise exception 'Status inválido: %', p_status using errcode = '22023';
  end if;

  if v_status_column is null then
    raise exception
      'Coluna de status não encontrada em public.salons (esperado: status_assinatura ou status).'
      using errcode = '42703';
  end if;

  execute format(
    'update public.salons set %I = $1 where id::text = $2',
    v_status_column
  ) using p_status, p_salon_id;

  return found;
end;
$$;

revoke all on function public.admin_set_salon_status(text, text) from public;
grant execute on function public.admin_set_salon_status(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. RPC start_trial — cria o salão em teste grátis da usuária logada
-- ----------------------------------------------------------------------------
create or replace function public.start_trial(
  p_nome_estudio text,
  p_telefone text,
  p_plano text default 'pro',
  p_segmento text default null
)
returns table (salon_id text, salon_slug text, trial_ends_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_nome text := nullif(trim(coalesce(p_nome_estudio, '')), '');
  v_telefone text := nullif(trim(coalesce(p_telefone, '')), '');
  v_plano text := lower(trim(coalesce(p_plano, 'pro')));
  v_segmento text := nullif(lower(trim(coalesce(p_segmento, ''))), '');
  v_owner_column text := public.salon_owner_column();
  v_existing_id text;
  v_id text := gen_random_uuid()::text;
  v_slug_base text;
  v_slug text;
  v_attempt integer;
  v_inserted boolean := false;
  v_payload jsonb;
  v_started_at timestamptz := now();
  -- Fim do 7º dia no fuso de São Paulo: cadastro em 11/12 termina
  -- 18/12 às 23:59:59 (America/Sao_Paulo), independente do horário.
  v_trial_ends_at timestamptz :=
    (((now() at time zone 'America/Sao_Paulo')::date + 7)::timestamp
      + interval '23 hours 59 minutes 59 seconds')
    at time zone 'America/Sao_Paulo';
begin
  if v_user_id is null then
    raise exception 'Faça login para começar o teste grátis.' using errcode = '42501';
  end if;

  if public.is_superadmin() then
    raise exception 'A conta administrativa não usa teste grátis.' using errcode = '42501';
  end if;

  if v_nome is null or length(v_nome) < 2 then
    raise exception 'Informe o nome do seu estúdio.' using errcode = '22023';
  end if;

  if v_plano not in ('basico', 'pro', 'premium') then
    raise exception 'Plano inválido: %', v_plano using errcode = '22023';
  end if;

  if v_segmento is not null and v_segmento not in (
    'unhas', 'sobrancelha', 'estetica_facial', 'cilios', 'depilacao',
    'massagem', 'cabelo', 'maquiagem', 'varios', 'outro'
  ) then
    v_segmento := 'outro';
  end if;

  if v_owner_column is null then
    raise exception
      'Coluna de owner não encontrada em public.salons (esperado: owner_id ou proprietario_id).'
      using errcode = '42703';
  end if;

  if not public.salon_column_exists('slug') then
    raise exception
      'Coluna slug ausente em public.salons. Aplique 20261116_salon_slug.sql.'
      using errcode = '42703';
  end if;

  select u.email into v_email from auth.users u where u.id = v_user_id;

  -- Já tem salão (assinante, teste anterior ou cadastro manual)?
  select s.id::text into v_existing_id
  from public.profiles p
  join public.salons s on s.id::text = p.salon_id::text
  where p.id::text = v_user_id::text
  limit 1;

  if v_existing_id is null then
    execute format(
      'select s.id::text from public.salons s where (to_jsonb(s) ->> %L) = $1 limit 1',
      v_owner_column
    )
    into v_existing_id
    using v_user_id::text;
  end if;

  -- Mesmo e-mail já usou o teste / já é cliente (conta recriada)?
  if v_existing_id is null and v_email is not null then
    select s.id::text into v_existing_id
    from public.salons s
    where lower(coalesce(to_jsonb(s) ->> 'email_contato', '')) = lower(v_email)
       or lower(coalesce(to_jsonb(s) ->> 'email', '')) = lower(v_email)
    limit 1;
  end if;

  if v_existing_id is not null then
    raise exception
      'Você já tem um estúdio cadastrado no Lume Nails, então não é possível começar um novo teste grátis com esta conta. Entre no seu painel ou fale com nosso time no WhatsApp.'
      using errcode = '23505';
  end if;

  v_slug_base := public.lume_slugify(v_nome);

  v_payload := jsonb_build_object(
    'id', v_id,
    'slug', v_slug_base,
    'nome', v_nome,
    'name', v_nome,
    'owner_id', v_user_id,
    'proprietario_id', v_user_id,
    'email_contato', v_email,
    'email', v_email,
    'telefone', v_telefone,
    'whatsapp', v_telefone,
    'celular', v_telefone,
    'phone', v_telefone,
    'plano', v_plano,
    'plano_assinatura', v_plano,
    'plan', v_plano,
    'status_assinatura', 'trial',
    'status', 'trial',
    'trial_started_at', v_started_at,
    'trial_ends_at', v_trial_ends_at,
    'segmento', v_segmento,
    'created_at', v_started_at,
    'updated_at', v_started_at,
    'criado_em', v_started_at
  );
  v_payload := public.lume_filter_payload('salons', v_payload);

  for v_attempt in 1..20 loop
    v_slug := case
      when v_attempt = 1 then v_slug_base
      else v_slug_base || '-' || v_attempt
    end;
    v_payload := jsonb_set(v_payload, '{slug}', to_jsonb(v_slug));

    begin
      insert into public.salons
      select * from jsonb_populate_record(null::public.salons, v_payload);
      v_inserted := true;
      exit;
    exception
      when unique_violation then
        null; -- slug em uso: tenta o próximo sufixo
    end;
  end loop;

  if not v_inserted then
    raise exception 'Não foi possível gerar um link único para "%".', v_slug_base
      using errcode = '23505';
  end if;

  insert into public.profiles (id, salon_id, role)
  values (v_user_id, v_id, 'owner')
  on conflict (id) do update set salon_id = excluded.salon_id;

  return query select v_id, v_slug, v_trial_ends_at;
end;
$$;

revoke all on function public.start_trial(text, text, text, text) from public;
grant execute on function public.start_trial(text, text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Pagamento converte o teste em assinatura ativa
--    (mesma RPC de 20261120, agora também ajustando o status)
-- ----------------------------------------------------------------------------
create or replace function public.asaas_provision_salon(
  p_owner_id uuid,
  p_nome text,
  p_email text,
  p_slug_base text,
  p_plan text
)
returns table (salon_id text, salon_slug text, created boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result record;
  v_column text;
begin
  if p_plan not in ('basico', 'pro', 'premium') then
    raise exception 'Plano inválido: %', p_plan using errcode = '22023';
  end if;

  select *
  into v_result
  from public.hotmart_provision_salon(
    p_owner_id,
    p_nome,
    p_email,
    p_slug_base
  );

  -- Mantém o plano do salão alinhado ao link pago (compra e renovações).
  for v_column in
    select t.column_name
    from unnest(array['plano', 'plano_assinatura', 'plan']) as t(column_name)
    where public.salon_column_exists(t.column_name)
  loop
    execute format(
      'update public.salons set %I = $1 where id::text = $2',
      v_column
    ) using p_plan, v_result.salon_id;
  end loop;

  -- Pagou: sai do teste grátis (inclusive vencido) e volta a ter acesso.
  -- As datas do teste ficam gravadas como histórico.
  for v_column in
    select t.column_name
    from unnest(array['status_assinatura', 'status']) as t(column_name)
    where public.salon_column_exists(t.column_name)
  loop
    execute format(
      'update public.salons set %I = $1 where id::text = $2',
      v_column
    ) using 'ativo', v_result.salon_id;
  end loop;

  return query select v_result.salon_id, v_result.salon_slug, v_result.created;
end;
$$;

revoke all on function public.asaas_provision_salon(uuid, text, text, text, text) from public;
grant execute on function public.asaas_provision_salon(uuid, text, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- 6. Portal público da cliente: serviços reais do salão
-- ----------------------------------------------------------------------------
create or replace function public.public_salon_services(p_slug text)
returns table (
  id text,
  name text,
  category text,
  price numeric,
  duration_minutes integer,
  description text,
  popular boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
begin
  select s.* into v_salon
  from public.salons s
  where s.slug = trim(coalesce(p_slug, ''))
  limit 1;

  if v_salon.id is null or not public.lume_salon_accessible(v_salon) then
    return;
  end if;

  return query
  select
    to_jsonb(sv) ->> 'id',
    coalesce(to_jsonb(sv) ->> 'name', to_jsonb(sv) ->> 'nome', ''),
    coalesce(to_jsonb(sv) ->> 'category', to_jsonb(sv) ->> 'categoria', 'outros'),
    coalesce((to_jsonb(sv) ->> 'price')::numeric, (to_jsonb(sv) ->> 'preco')::numeric, 0),
    coalesce(
      (to_jsonb(sv) ->> 'durationminutes')::integer,
      (to_jsonb(sv) ->> 'duration_minutes')::integer,
      (to_jsonb(sv) ->> 'duracao')::integer,
      60
    ),
    coalesce(to_jsonb(sv) ->> 'description', to_jsonb(sv) ->> 'descricao', ''),
    coalesce((to_jsonb(sv) ->> 'popular')::boolean, false)
  from public.servicos sv
  where (to_jsonb(sv) ->> 'salon_id') = v_salon.id::text
    and coalesce((to_jsonb(sv) ->> 'active')::boolean, true)
  order by coalesce((to_jsonb(sv) ->> 'price')::numeric, 0);
end;
$$;

revoke all on function public.public_salon_services(text) from public;
grant execute on function public.public_salon_services(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. Portal público: horários ocupados do dia (sem dados das clientes)
-- ----------------------------------------------------------------------------
create or replace function public.public_salon_busy_slots(p_slug text, p_date text)
returns table (slot_time text, duration_minutes integer)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
begin
  select s.* into v_salon
  from public.salons s
  where s.slug = trim(coalesce(p_slug, ''))
  limit 1;

  if v_salon.id is null or not public.lume_salon_accessible(v_salon) then
    return;
  end if;

  return query
  select
    to_jsonb(a) ->> 'time',
    coalesce(
      (to_jsonb(a) ->> 'durationminutes')::integer,
      (to_jsonb(a) ->> 'duration_minutes')::integer,
      60
    )
  from public.agendamentos a
  where (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
    and (to_jsonb(a) ->> 'date') = trim(coalesce(p_date, ''))
    and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
    and (to_jsonb(a) ->> 'time') is not null;
end;
$$;

revoke all on function public.public_salon_busy_slots(text, text) from public;
grant execute on function public.public_salon_busy_slots(text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Portal público: gravar agendamento com checagem de conflito
--    Preço e duração são calculados no banco a partir dos serviços do
--    salão (a cliente não consegue alterar valores pelo navegador).
-- ----------------------------------------------------------------------------
create or replace function public.public_book_appointment(
  p_slug text,
  p_client_name text,
  p_client_phone text,
  p_service_ids text[],
  p_date text,
  p_time text,
  p_notes text default ''
)
returns table (appointment_id text, total_price numeric, duration_minutes integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
  v_name text := nullif(trim(coalesce(p_client_name, '')), '');
  v_phone text := nullif(trim(coalesce(p_client_phone, '')), '');
  v_phone_digits text := regexp_replace(coalesce(p_client_phone, ''), '\D', '', 'g');
  v_date text := trim(coalesce(p_date, ''));
  v_time text := trim(coalesce(p_time, ''));
  v_start integer;
  v_service_count integer;
  v_found_count integer;
  v_total numeric := 0;
  v_duration integer := 0;
  v_service_names jsonb := '[]'::jsonb;
  v_client_id text;
  v_appointment_id text := 'apt-' || gen_random_uuid()::text;
  v_payload jsonb;
begin
  if v_name is null or length(v_name) < 2 then
    raise exception 'Informe seu nome para agendar.' using errcode = '22023';
  end if;
  if length(v_phone_digits) < 10 then
    raise exception 'Informe seu WhatsApp com DDD para agendar.' using errcode = '22023';
  end if;
  if v_date !~ '^\d{4}-\d{2}-\d{2}$' or v_time !~ '^\d{2}:\d{2}$' then
    raise exception 'Data ou horário inválido.' using errcode = '22023';
  end if;
  if v_date::date < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Escolha uma data a partir de hoje.' using errcode = '22023';
  end if;
  if p_service_ids is null or coalesce(array_length(p_service_ids, 1), 0) = 0 then
    raise exception 'Escolha pelo menos um serviço.' using errcode = '22023';
  end if;

  v_start := split_part(v_time, ':', 1)::integer * 60
           + split_part(v_time, ':', 2)::integer;

  -- Trava a linha do salão: dois agendamentos simultâneos pelo link
  -- público são serializados e o segundo enxerga o conflito.
  select s.* into v_salon
  from public.salons s
  where s.slug = trim(coalesce(p_slug, ''))
  limit 1
  for update;

  if v_salon.id is null then
    raise exception 'Estúdio não encontrado.' using errcode = 'P0002';
  end if;
  if not public.lume_salon_accessible(v_salon) then
    raise exception 'Este estúdio não está recebendo agendamentos online no momento.'
      using errcode = '42501';
  end if;

  select count(distinct x) into v_service_count from unnest(p_service_ids) as x;

  select
    count(*),
    coalesce(sum(coalesce((to_jsonb(sv) ->> 'price')::numeric, (to_jsonb(sv) ->> 'preco')::numeric, 0)), 0),
    coalesce(sum(coalesce(
      (to_jsonb(sv) ->> 'durationminutes')::integer,
      (to_jsonb(sv) ->> 'duration_minutes')::integer,
      (to_jsonb(sv) ->> 'duracao')::integer,
      60
    )), 0),
    coalesce(jsonb_agg(
      coalesce(to_jsonb(sv) ->> 'name', to_jsonb(sv) ->> 'nome', '')
      order by array_position(p_service_ids, to_jsonb(sv) ->> 'id')
    ), '[]'::jsonb)
  into v_found_count, v_total, v_duration, v_service_names
  from public.servicos sv
  where (to_jsonb(sv) ->> 'salon_id') = v_salon.id::text
    and (to_jsonb(sv) ->> 'id') = any (p_service_ids)
    and coalesce((to_jsonb(sv) ->> 'active')::boolean, true);

  if v_found_count <> v_service_count then
    raise exception 'Um dos serviços escolhidos não está mais disponível. Atualize a página e tente de novo.'
      using errcode = '22023';
  end if;

  -- Conflito: sobreposição de intervalos no mesmo dia (não só mesmo início).
  if exists (
    select 1
    from public.agendamentos a
    where (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
      and (to_jsonb(a) ->> 'date') = v_date
      and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
      and (to_jsonb(a) ->> 'time') ~ '^\d{2}:\d{2}$'
      and v_start < (
            split_part(to_jsonb(a) ->> 'time', ':', 1)::integer * 60
            + split_part(to_jsonb(a) ->> 'time', ':', 2)::integer
            + coalesce(
                (to_jsonb(a) ->> 'durationminutes')::integer,
                (to_jsonb(a) ->> 'duration_minutes')::integer,
                60
              )
          )
      and (
            split_part(to_jsonb(a) ->> 'time', ':', 1)::integer * 60
            + split_part(to_jsonb(a) ->> 'time', ':', 2)::integer
          ) < v_start + v_duration
  ) then
    raise exception 'Horário ocupado: esse horário já foi reservado. Escolha outro, por favor.'
      using errcode = '23505';
  end if;

  -- Reaproveita a ficha da cliente pelo WhatsApp, se já existir no salão.
  select to_jsonb(c) ->> 'id' into v_client_id
  from public.clientes c
  where (to_jsonb(c) ->> 'salon_id') = v_salon.id::text
    and regexp_replace(coalesce(to_jsonb(c) ->> 'phone', ''), '\D', '', 'g') = v_phone_digits
  limit 1;

  if v_client_id is null then
    v_client_id := 'cli-' || gen_random_uuid()::text;
    v_payload := public.lume_filter_payload('clientes', jsonb_build_object(
      'id', v_client_id,
      'salon_id', v_salon.id::text,
      'name', v_name,
      'nome', v_name,
      'phone', v_phone,
      'telefone', v_phone,
      'notes', '',
      'allergies', 'Nenhuma',
      'preferrednailshape', 'amendoada',
      'cuticletype', 'normal',
      'totalspent', 0,
      'appointmentscount', 0,
      'createdat', (now() at time zone 'America/Sao_Paulo')::date::text,
      'created_at', now(),
      'updated_at', now()
    ));
    insert into public.clientes
    select * from jsonb_populate_record(null::public.clientes, v_payload);
  end if;

  v_payload := public.lume_filter_payload('agendamentos', jsonb_build_object(
    'id', v_appointment_id,
    'salon_id', v_salon.id::text,
    'clientid', v_client_id,
    'client_id', v_client_id,
    'clientname', v_name,
    'client_name', v_name,
    'clientphone', v_phone,
    'client_phone', v_phone,
    'serviceids', to_jsonb(p_service_ids),
    'service_ids', to_jsonb(p_service_ids),
    'servicenames', v_service_names,
    'service_names', v_service_names,
    'date', v_date,
    'time', v_time,
    'durationminutes', v_duration,
    'duration_minutes', v_duration,
    'totalprice', v_total,
    'total_price', v_total,
    'status', 'agendado',
    'notes', coalesce(p_notes, ''),
    'paymentmethod', 'pendente',
    'payment_method', 'pendente',
    'paid', false,
    'created_at', now(),
    'updated_at', now()
  ));
  insert into public.agendamentos
  select * from jsonb_populate_record(null::public.agendamentos, v_payload);

  return query select v_appointment_id, v_total, v_duration;
end;
$$;

revoke all on function public.public_book_appointment(text, text, text, text[], text, text, text) from public;
grant execute on function public.public_book_appointment(text, text, text, text[], text, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Conferência (rodar manualmente depois de aplicar)
-- ----------------------------------------------------------------------------
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'salons'
--    and column_name in ('trial_started_at', 'trial_ends_at', 'segmento');
-- select proname from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('start_trial', 'public_salon_services',
--                    'public_salon_busy_slots', 'public_book_appointment');
-- select id, slug, status_assinatura, trial_ends_at, segmento
--   from public.salons order by created_at desc limit 5;
