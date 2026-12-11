-- ============================================================================
-- Lume Nails — Planos de verdade + plano Personalizado (sob consulta)
--
-- O que esta migração faz:
--   1. Novo plano `personalizado`: acesso a tudo, valor sob consulta,
--      sem checkout automático e sem teste direto (proposta pelo
--      WhatsApp; demonstração = teste grátis do Premium). Quem define é
--      o superadmin, depois de fechar a proposta.
--   2. Regra de acesso por plano no banco (mesma de src/lib/plans.ts):
--      Básico = agenda/clientes/serviços/horários; Pro = + financeiro,
--      portal da cliente, fidelidade, esmalteca, mensagens/lembretes;
--      Premium = + Google/avaliações e simulador; Personalizado = tudo.
--      Conta em teste grátis segue o plano que escolheu testar.
--   3. RLS restritiva: `transacoes` e `esmaltes` só Pro para cima;
--      `google_business_config` só Premium para cima. Não é só esconder
--      botão — a API também barra.
--   4. Portal público (serviços, horários ocupados e agendamento) só
--      funciona para Pro para cima; Básico agenda pelo painel.
--   5. Pagamento via Asaas não rebaixa quem já é Personalizado.
--
-- Depende de: 20261211_trial_7_dias.sql e
--             20261211_horarios_funcionamento.sql (aplicar DEPOIS delas).
-- Idempotente: pode ser executada mais de uma vez.
--
-- ORDEM DE PUBLICAÇÃO (quando o Bruno aprovar): aplicar no SQL Editor do
-- Supabase ANTES do deploy do frontend com o bloqueio por plano. Sem
-- ela, o frontend já bloqueia na tela, mas a API ainda não barra.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Regra de plano (fonte única no banco)
-- ----------------------------------------------------------------------------
create or replace function public.lume_plan_rank(p_plan text)
returns integer
language sql
immutable
as $$
  select case lower(trim(coalesce(p_plan, '')))
    when 'pro' then 2
    when 'premium' then 3
    when 'personalizado' then 4
    else 1 -- basico e qualquer valor desconhecido
  end;
$$;

revoke all on function public.lume_plan_rank(text) from public;

create or replace function public.lume_salon_plan(p_salon public.salons)
returns text
language sql
immutable
as $$
  select case lower(trim(coalesce(
    to_jsonb(p_salon) ->> 'plano',
    to_jsonb(p_salon) ->> 'plano_assinatura',
    to_jsonb(p_salon) ->> 'plan',
    'basico'
  )))
    when 'pro' then 'pro'
    when 'premium' then 'premium'
    when 'personalizado' then 'personalizado'
    else 'basico'
  end;
$$;

revoke all on function public.lume_salon_plan(public.salons) from public;

create or replace function public.lume_feature_min_rank(p_feature text)
returns integer
language sql
immutable
as $$
  select case p_feature
    when 'agenda' then 1
    when 'clientes' then 1
    when 'servicos' then 1
    when 'horarios' then 1
    when 'financeiro' then 2
    when 'portal_cliente' then 2
    when 'fidelidade' then 2
    when 'esmalteca' then 2
    when 'mensagens_whatsapp' then 2
    when 'lembretes' then 2
    when 'lembretes_qr' then 2
    when 'lembretes_api_oficial' then 3
    when 'google_avaliacoes' then 3
    when 'simulador' then 3
    else 99 -- funcionalidade desconhecida: ninguém libera por engano
  end;
$$;

revoke all on function public.lume_feature_min_rank(text) from public;

create or replace function public.lume_salon_has_feature(
  p_salon public.salons,
  p_feature text
)
returns boolean
language sql
immutable
as $$
  select public.lume_plan_rank(public.lume_salon_plan(p_salon))
         >= public.lume_feature_min_rank(p_feature);
$$;

revoke all on function public.lume_salon_has_feature(public.salons, text) from public;

-- Plano da usuária logada (para RLS). Superadmin passa; sem salão, não.
create or replace function public.lume_current_salon_has_feature(p_feature text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
  v_owner_column text := public.salon_owner_column();
begin
  if public.is_superadmin() then
    return true;
  end if;
  if auth.uid() is null then
    return false;
  end if;

  select s.* into v_salon
  from public.profiles p
  join public.salons s on s.id::text = p.salon_id::text
  where p.id::text = auth.uid()::text
  limit 1;

  if v_salon.id is null and v_owner_column is not null then
    execute format(
      'select s.* from public.salons s where (to_jsonb(s) ->> %L) = $1 limit 1',
      v_owner_column
    )
    into v_salon
    using auth.uid()::text;
  end if;

  if v_salon.id is null then
    return false;
  end if;

  return public.lume_salon_has_feature(v_salon, p_feature);
end;
$$;

revoke all on function public.lume_current_salon_has_feature(text) from public;
grant execute on function public.lume_current_salon_has_feature(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. RLS restritiva por plano (a API barra, não só a tela)
-- ----------------------------------------------------------------------------
do $$
declare
  v_table text;
  v_feature text;
begin
  foreach v_table in array array['transacoes', 'esmaltes', 'google_business_config'] loop
    if not exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = v_table
    ) then
      continue;
    end if;
    v_feature := case v_table
      when 'transacoes' then 'financeiro'
      when 'esmaltes' then 'esmalteca'
      else 'google_avaliacoes'
    end;
    execute format('alter table public.%I enable row level security', v_table);
    execute format('drop policy if exists %I on public.%I',
                   'plano_' || v_feature, v_table);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated '
      'using (public.lume_current_salon_has_feature(%L)) '
      'with check (public.lume_current_salon_has_feature(%L))',
      'plano_' || v_feature, v_table, v_feature, v_feature
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Superadmin pode colocar um estúdio no Personalizado
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_salon_plan(p_salon_id text, p_plan text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_column text;
  v_found boolean := false;
  v_updated boolean;
begin
  if not public.is_superadmin() then
    raise exception 'Acesso negado: apenas superadmin.' using errcode = '42501';
  end if;

  if p_plan not in ('basico', 'pro', 'premium', 'personalizado') then
    raise exception 'Plano inválido: %', p_plan using errcode = '22023';
  end if;

  for v_column in
    select t.column_name
    from unnest(array['plano', 'plano_assinatura', 'plan']) as t(column_name)
    where public.salon_column_exists(t.column_name)
  loop
    execute format(
      'update public.salons set %I = $1 where id::text = $2',
      v_column
    ) using p_plan, p_salon_id;
    v_updated := found;
    v_found := v_found or v_updated;
  end loop;

  if not v_found and public.salon_plan_column() is null then
    raise exception
      'Coluna de plano não encontrada em public.salons (esperado: plano, plano_assinatura ou plan).'
      using errcode = '42703';
  end if;

  return v_found;
end;
$$;

revoke all on function public.admin_set_salon_plan(text, text) from public;
grant execute on function public.admin_set_salon_plan(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Portal público: plano do estúdio + trava Pro para cima
-- ----------------------------------------------------------------------------
create or replace function public.public_salon_plan(p_slug text)
returns text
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
    return null;
  end if;

  return public.lume_salon_plan(v_salon);
end;
$$;

revoke all on function public.public_salon_plan(text) from public;
grant execute on function public.public_salon_plan(text) to anon, authenticated;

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

  -- Portal da Cliente é do plano Pro para cima.
  if not public.lume_salon_has_feature(v_salon, 'portal_cliente') then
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

  -- Portal da Cliente é do plano Pro para cima.
  if not public.lume_salon_has_feature(v_salon, 'portal_cliente') then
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
  v_hours jsonb;
  v_day jsonb;
  v_weekday text;
  v_buffer integer := 0;
  v_end integer;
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

  -- Portal da Cliente é do plano Pro para cima (Básico agenda pelo painel).
  if not public.lume_salon_has_feature(v_salon, 'portal_cliente') then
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

  -- Funcionamento do estúdio: dia aberto, atendimento inteiro dentro do
  -- expediente (sem invadir a pausa) e horário ainda no futuro. Sem
  -- configuração gravada vale o padrão seg–sáb 9h–18h, pausa 12h–13h.
  v_hours := public.lume_normalize_working_hours(v_salon.horarios_funcionamento);
  v_weekday := (array['seg','ter','qua','qui','sex','sab','dom'])
    [extract(isodow from v_date::date)::integer];
  v_day := v_hours -> 'days' -> v_weekday;
  v_buffer := coalesce((v_hours ->> 'bufferMinutes')::integer, 0);
  v_end := v_start + v_duration;

  if ((v_date || ' ' || v_time)::timestamp at time zone 'America/Sao_Paulo') <= now() then
    raise exception 'Esse horário já passou. Escolha um horário a partir de agora.'
      using errcode = '22023';
  end if;

  if coalesce((v_day ->> 'open')::boolean, false) is not true
     or v_start < public.lume_time_to_minutes(v_day ->> 'opensAt')
     or v_end > public.lume_time_to_minutes(v_day ->> 'closesAt')
     or (
       v_day ->> 'breakStart' is not null
       and v_day ->> 'breakEnd' is not null
       and v_start < public.lume_time_to_minutes(v_day ->> 'breakEnd')
       and public.lume_time_to_minutes(v_day ->> 'breakStart') < v_end
     ) then
    raise exception 'Esse horário está fora do funcionamento do estúdio. Escolha outro horário, por favor.'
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
            + v_buffer
          )
      and (
            split_part(to_jsonb(a) ->> 'time', ':', 1)::integer * 60
            + split_part(to_jsonb(a) ->> 'time', ':', 2)::integer
          ) < v_start + v_duration + v_buffer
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
-- 5. Pagamento não rebaixa Personalizado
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

  -- Mantém o plano do salão alinhado ao link pago (compra e renovações),
  -- sem rebaixar quem já é Personalizado (sob consulta, acesso a tudo).
  if public.lume_salon_plan(
       (select s from public.salons s where s.id::text = v_result.salon_id)
     ) <> 'personalizado' then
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
  end if;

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
-- 6. Conferência (rodar manualmente depois de aplicar)
-- ----------------------------------------------------------------------------
-- select public.lume_plan_rank('personalizado'); -- 4
-- select polname, polrelid::regclass from pg_policy
--  where polname like 'plano_%';
-- select slug, plano, status_assinatura from public.salons limit 5;
