-- ============================================================================
-- Lume Nails — Correção urgente do portal público (cliente anônima)
--
-- CAUSA RAIZ (verificada na API pública em 11/12/2026, como anon):
--   public_salon_branding_by_slug e public_salon_plan respondiam certo
--   (estúdio de teste, plano Pro), mas public_salon_services devolvia [].
--   O banco real usa colunas em português e ids UUID:
--     servicos:     id/salon_id uuid, nome, preco, duracao_minutos, ativo
--     clientes:     id/salon_id uuid, nome, telefone, data_nascimento, observacoes
--     agendamentos: id/salon_id/cliente_id/servico_id uuid, valor_total,
--                   data_hora_inicio, data_hora_fim, status
--   O frontend gravava name/price/durationminutes/active com ids de texto
--   ('srv-...'): o Postgres recusava, o erro era ignorado e os serviços
--   ficavam só no navegador da dona. No painel parecia funcionar; pelo
--   Link da Cliente (anon, lendo do banco) não havia serviço nenhum.
--   Idem clientes/agendamentos (date/time/clientname não existem) e as
--   tabelas transacoes/esmaltes nem existiam.
--
-- O que esta migração faz (idempotente):
--   1. Adiciona as colunas que faltam nas duas grafias (pt e en) e faz
--      backfill a partir das colunas reais existentes.
--   2. Cria transacoes/esmaltes se não existirem, com RLS por estúdio.
--   3. Políticas RLS: dona (authenticated) só mexe no próprio estúdio;
--      anon não lê tabela nenhuma direto (portal só via RPC pública).
--   4. RPCs públicas lendo pt e en (ativo/duracao_minutos incluídos),
--      agendamento gravando cliente_id/servico_id/valor_total/
--      data_hora_inicio/fim com ids UUID e trava de conflito valendo
--      nos dois formatos de data.
--
-- ORDEM: aplicar ANTES do deploy do frontend corrigido
--   (npx supabase db push --remote, no terminal do Bruno).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Colunas que faltam (add column if not exists = idempotente)
-- ----------------------------------------------------------------------------
alter table public.servicos add column if not exists nome text;
alter table public.servicos add column if not exists name text;
alter table public.servicos add column if not exists categoria text;
alter table public.servicos add column if not exists category text;
alter table public.servicos add column if not exists preco numeric;
alter table public.servicos add column if not exists price numeric;
alter table public.servicos add column if not exists duracao_minutos integer;
alter table public.servicos add column if not exists durationminutes integer;
alter table public.servicos add column if not exists descricao text;
alter table public.servicos add column if not exists description text;
alter table public.servicos add column if not exists ativo boolean default true;
alter table public.servicos add column if not exists active boolean default true;
alter table public.servicos add column if not exists popular boolean default false;

alter table public.clientes add column if not exists nome text;
alter table public.clientes add column if not exists name text;
alter table public.clientes add column if not exists telefone text;
alter table public.clientes add column if not exists phone text;
alter table public.clientes add column if not exists instagram text;
alter table public.clientes add column if not exists email text;
alter table public.clientes add column if not exists data_nascimento date;
alter table public.clientes add column if not exists birthdate text;
alter table public.clientes add column if not exists allergies text;
alter table public.clientes add column if not exists notes text;
alter table public.clientes add column if not exists observacoes text;
alter table public.clientes add column if not exists preferrednailshape text;
alter table public.clientes add column if not exists preferredcolors text;
alter table public.clientes add column if not exists cuticletype text;
alter table public.clientes add column if not exists nailissues jsonb;
alter table public.clientes add column if not exists totalspent numeric default 0;
alter table public.clientes add column if not exists appointmentscount integer default 0;
alter table public.clientes add column if not exists lastvisit text;
alter table public.clientes add column if not exists createdat text;

alter table public.agendamentos add column if not exists cliente_id uuid;
alter table public.agendamentos add column if not exists servico_id uuid;
alter table public.agendamentos add column if not exists profissional_id uuid;
alter table public.agendamentos add column if not exists valor_total numeric;
alter table public.agendamentos add column if not exists data_hora_inicio timestamptz;
alter table public.agendamentos add column if not exists data_hora_fim timestamptz;
alter table public.agendamentos add column if not exists clientid text;
alter table public.agendamentos add column if not exists clientname text;
alter table public.agendamentos add column if not exists clientphone text;
alter table public.agendamentos add column if not exists serviceids jsonb;
alter table public.agendamentos add column if not exists servicenames jsonb;
alter table public.agendamentos add column if not exists date text;
alter table public.agendamentos add column if not exists time text;
alter table public.agendamentos add column if not exists durationminutes integer;
alter table public.agendamentos add column if not exists totalprice numeric;
alter table public.agendamentos add column if not exists notes text;
alter table public.agendamentos add column if not exists paymentmethod text;
alter table public.agendamentos add column if not exists paid boolean default false;
alter table public.agendamentos add column if not exists created_at timestamptz default now();

-- Backfill: grafia en a partir da pt (e vice-versa), sem apagar nada.
update public.servicos set
  name = coalesce(name, nome),
  nome = coalesce(nome, name),
  category = coalesce(category, categoria, 'outros'),
  categoria = coalesce(categoria, category, 'outros'),
  price = coalesce(price, preco, 0),
  preco = coalesce(preco, price, 0),
  durationminutes = coalesce(durationminutes, duracao_minutos, 60),
  duracao_minutos = coalesce(duracao_minutos, durationminutes, 60),
  description = coalesce(description, descricao, ''),
  descricao = coalesce(descricao, description, ''),
  active = coalesce(active, ativo, true),
  ativo = coalesce(ativo, active, true)
where name is null or nome is null or price is null or preco is null
   or durationminutes is null or duracao_minutos is null
   or active is null or ativo is null;

update public.clientes set
  name = coalesce(name, nome),
  nome = coalesce(nome, name),
  phone = coalesce(phone, telefone),
  telefone = coalesce(telefone, phone),
  notes = coalesce(notes, observacoes, ''),
  observacoes = coalesce(observacoes, notes, '')
where name is null or nome is null or phone is null or telefone is null;

update public.agendamentos set
  clientid = coalesce(clientid, cliente_id::text),
  serviceids = coalesce(serviceids,
    case when servico_id is null then '[]'::jsonb
         else jsonb_build_array(servico_id::text) end),
  date = coalesce(date,
    to_char(data_hora_inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')),
  time = coalesce(time,
    to_char(data_hora_inicio at time zone 'America/Sao_Paulo', 'HH24:MI')),
  durationminutes = coalesce(durationminutes,
    case when data_hora_inicio is not null and data_hora_fim is not null
         then greatest(round(extract(epoch from data_hora_fim - data_hora_inicio) / 60)::integer, 0)
         else 60 end),
  totalprice = coalesce(totalprice, valor_total, 0),
  valor_total = coalesce(valor_total, totalprice, 0)
where clientid is null or date is null or time is null
   or durationminutes is null or totalprice is null or valor_total is null;

-- ----------------------------------------------------------------------------
-- 2. Tabelas que o frontend usa e não existiam (financeiro/esmalteca)
-- ----------------------------------------------------------------------------
create table if not exists public.transacoes (
  id uuid primary key,
  salon_id uuid,
  date text,
  time text,
  type text,
  description text,
  amount numeric default 0,
  category text,
  paymentmethod text,
  appointmentid text,
  created_at timestamptz default now()
);

create table if not exists public.esmaltes (
  id uuid primary key,
  salon_id uuid,
  marca text,
  nome text,
  cor_hex text,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- 3. RLS por estúdio + anon sem leitura direta de tabela
-- ----------------------------------------------------------------------------
create or replace function public.lume_user_owns_salon(p_salon_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_salon_id is null then
    return false;
  end if;
  if public.is_superadmin() then
    return true;
  end if;
  if exists (
    select 1 from public.profiles p
    where p.id::text = auth.uid()::text
      and p.salon_id::text = p_salon_id
  ) then
    return true;
  end if;
  return exists (
    select 1 from public.salons s
    where s.id::text = p_salon_id
      and coalesce(
            to_jsonb(s) ->> 'owner_id',
            to_jsonb(s) ->> 'proprietario_id'
          ) = auth.uid()::text
  );
end;
$$;

revoke all on function public.lume_user_owns_salon(text) from public;
grant execute on function public.lume_user_owns_salon(text) to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array['servicos', 'clientes', 'agendamentos', 'transacoes', 'esmaltes']
  loop
    if to_regclass(format('public.%I', t)) is null then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'dona_do_estudio_' || t, t);
    execute format(
      'create policy %I on public.%I as permissive for all to authenticated '
      || 'using (public.lume_user_owns_salon(salon_id::text)) '
      || 'with check (public.lume_user_owns_salon(salon_id::text))',
      'dona_do_estudio_' || t, t
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    -- Portal público lê só pelas RPCs SECURITY DEFINER; anon não lê tabela
    -- (clientes/financeiro/agenda nunca vazam pelo link).
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end;
$$;

-- Trava de plano (restritiva) para as tabelas recém-criadas, igual à
-- migração de planos: financeiro/esmalteca são Pro para cima.
do $$
declare
  v_table text;
  v_feature text;
begin
  foreach v_table in array array['transacoes', 'esmaltes']
  loop
    v_feature := case v_table when 'transacoes' then 'financeiro' else 'esmalteca' end;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = v_table
        and policyname = 'plano_' || v_feature
    ) then
      execute format(
        'create policy %I on public.%I as restrictive for all to authenticated '
        || 'using (public.lume_current_salon_has_feature(%L)) '
        || 'with check (public.lume_current_salon_has_feature(%L))',
        'plano_' || v_feature, v_table, v_feature, v_feature
      );
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPCs públicas lendo as duas grafias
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
  where s.slug = lower(trim(coalesce(p_slug, '')))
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
      (to_jsonb(sv) ->> 'duracao_minutos')::integer,
      (to_jsonb(sv) ->> 'duracao')::integer,
      60
    ),
    coalesce(to_jsonb(sv) ->> 'description', to_jsonb(sv) ->> 'descricao', ''),
    coalesce((to_jsonb(sv) ->> 'popular')::boolean, false)
  from public.servicos sv
  where (to_jsonb(sv) ->> 'salon_id') = v_salon.id::text
    and coalesce(
          (to_jsonb(sv) ->> 'active')::boolean,
          (to_jsonb(sv) ->> 'ativo')::boolean,
          true)
  order by coalesce(
    (to_jsonb(sv) ->> 'price')::numeric,
    (to_jsonb(sv) ->> 'preco')::numeric, 0);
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
  v_date text := trim(coalesce(p_date, ''));
begin
  select s.* into v_salon
  from public.salons s
  where s.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_salon.id is null or not public.lume_salon_accessible(v_salon) then
    return;
  end if;

  if not public.lume_salon_has_feature(v_salon, 'portal_cliente') then
    return;
  end if;

  -- Só horário + duração (sem nome/telefone de outra cliente), lendo
  -- date/time ou data_hora_inicio/data_hora_fim.
  return query
  select slot.slot_time, slot.duration_min
  from public.agendamentos a
  cross join lateral (
    select
      case
        when (to_jsonb(a) ->> 'date') = v_date
             and (to_jsonb(a) ->> 'time') ~ '^\d{2}:\d{2}$'
        then to_jsonb(a) ->> 'time'
        when (to_jsonb(a) ->> 'data_hora_inicio') is not null
             and ((to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                  at time zone 'America/Sao_Paulo')::date::text = v_date
        then to_char((to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                     at time zone 'America/Sao_Paulo', 'HH24:MI')
        else null
      end as slot_time,
      case
        when (to_jsonb(a) ->> 'data_hora_fim') is not null
             and (to_jsonb(a) ->> 'data_hora_inicio') is not null
        then greatest(
          round(extract(epoch from
            (to_jsonb(a) ->> 'data_hora_fim')::timestamptz
            - (to_jsonb(a) ->> 'data_hora_inicio')::timestamptz) / 60)::integer,
          0)
        else coalesce(
          (to_jsonb(a) ->> 'durationminutes')::integer,
          (to_jsonb(a) ->> 'duration_minutes')::integer,
          (to_jsonb(a) ->> 'duracao_minutos')::integer,
          60)
      end as duration_min
  ) as slot
  where (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
    and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
    and slot.slot_time is not null;
end;
$$;

revoke all on function public.public_salon_busy_slots(text, text) from public;
grant execute on function public.public_salon_busy_slots(text, text) to anon, authenticated;

-- Agendamento público: mesma regra de plano/funcionamento/conflito,
-- gravando nas colunas reais (cliente_id, servico_id, valor_total,
-- data_hora_inicio/fim) com ids UUID.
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
  v_appointment_id text := gen_random_uuid()::text;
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
  where s.slug = lower(trim(coalesce(p_slug, '')))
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
    and coalesce((to_jsonb(sv) ->> 'active')::boolean, (to_jsonb(sv) ->> 'ativo')::boolean, true);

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
  -- Lê tanto date/time (grafia do app) quanto data_hora_inicio/data_hora_fim
  -- (grafia real da tabela), para a trava valer nos dois formatos.
  if exists (
    select 1
    from public.agendamentos a
    cross join lateral (
      select
        case
          when (to_jsonb(a) ->> 'date') = v_date
               and (to_jsonb(a) ->> 'time') ~ '^\d{2}:\d{2}$'
          then split_part(to_jsonb(a) ->> 'time', ':', 1)::integer * 60
               + split_part(to_jsonb(a) ->> 'time', ':', 2)::integer
          when (to_jsonb(a) ->> 'data_hora_inicio') is not null
               and ((to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                    at time zone 'America/Sao_Paulo')::date = v_date::date
          then extract(hour from (to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                       at time zone 'America/Sao_Paulo')::integer * 60
               + extract(minute from (to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                         at time zone 'America/Sao_Paulo')::integer
          else null
        end as start_min,
        case
          when (to_jsonb(a) ->> 'data_hora_fim') is not null
               and (to_jsonb(a) ->> 'data_hora_inicio') is not null
          then greatest(
            round(extract(epoch from
              (to_jsonb(a) ->> 'data_hora_fim')::timestamptz
              - (to_jsonb(a) ->> 'data_hora_inicio')::timestamptz) / 60)::integer,
            0)
          else coalesce(
            (to_jsonb(a) ->> 'durationminutes')::integer,
            (to_jsonb(a) ->> 'duration_minutes')::integer,
            (to_jsonb(a) ->> 'duracao_minutos')::integer,
            60)
        end as duration_min
    ) as slot
    where (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
      and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
      and slot.start_min is not null
      and v_start < slot.start_min + slot.duration_min + v_buffer
      and slot.start_min < v_start + v_duration + v_buffer
  ) then
    raise exception 'Horário ocupado: esse horário já foi reservado. Escolha outro, por favor.'
      using errcode = '23505';
  end if;

  -- Reaproveita a ficha da cliente pelo WhatsApp, se já existir no salão.
  select to_jsonb(c) ->> 'id' into v_client_id
  from public.clientes c
  where (to_jsonb(c) ->> 'salon_id') = v_salon.id::text
    and regexp_replace(
          coalesce(to_jsonb(c) ->> 'phone', to_jsonb(c) ->> 'telefone', ''),
          '\D', '', 'g') = v_phone_digits
  limit 1;

  if v_client_id is null then
    v_client_id := gen_random_uuid()::text;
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
    'cliente_id', v_client_id,
    'servico_id', case
      when p_service_ids[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then p_service_ids[1] else null end,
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
    'data_hora_inicio',
      ((v_date || ' ' || v_time)::timestamp at time zone 'America/Sao_Paulo'),
    'data_hora_fim',
      (((v_date || ' ' || v_time)::timestamp + make_interval(mins => v_duration))
        at time zone 'America/Sao_Paulo'),
    'durationminutes', v_duration,
    'duration_minutes', v_duration,
    'totalprice', v_total,
    'total_price', v_total,
    'valor_total', v_total,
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

