-- ============================================================================
-- Lume Nails — Unidades + Profissionais (planos Premium e Personalizado)
--
-- O que esta migração faz (idempotente):
--   1. Nova funcionalidade de plano `unidades_profissionais` (rank 3 =
--      Premium para cima) em lume_feature_min_rank — mesma regra de
--      src/lib/plans.ts.
--   2. Tabelas `unidades` e `profissionais` (grafia dupla pt/en, como o
--      resto do banco): unidade tem nome/endereço/ativa/padrão; cada
--      profissional pertence a UMA unidade, tem foto opcional e a lista
--      de serviços que realiza (lista vazia = todos).
--   3. RLS: dona só mexe nas unidades/profissionais do próprio salão e
--      política RESTRITIVA de plano barra Básico/Pro também na API.
--      Anon não lê tabela nenhuma (portal só via RPC pública).
--   4. Backfill seguro: todo salão existente ganha 1 unidade padrão e 1
--      profissional padrão (a dona); agendamentos antigos passam a
--      apontar para os dois. Conta nova ganha os padrões por trigger.
--   5. agendamentos ganha unidade_id/unit_id (profissional_id já existe
--      desde 20261212000003).
--   6. RPC pública `public_salon_team`: unidades/profissionais ativas
--      para o link da cliente (só Premium+; nos demais planos, vazio).
--   7. `public_salon_busy_slots` passa a devolver também a profissional
--      de cada horário ocupado (a cliente só vê horário + profissional,
--      nunca dados de outra cliente).
--   8. Nova SOBRECARGA de `public_book_appointment` com unidade e
--      profissional: a trava de conflito passa a ser POR PROFISSIONAL
--      (duas clientes no mesmo horário com profissionais diferentes é
--      permitido). "Sem preferência" escolhe a primeira profissional
--      livre da unidade (padrão primeiro). A versão antiga (7 args)
--      continua existindo para o frontend antigo e para os planos sem
--      a função, com a trava do salão inteiro de sempre.
--
-- ORDEM DE PUBLICAÇÃO (quando o Bruno aprovar): aplicar esta migração
-- no Supabase ANTES do deploy do frontend novo. Sem ela, o frontend já
-- esconde a função, mas as tabelas/RPCs novas não existem.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Regra de plano: unidades_profissionais = Premium para cima
-- ----------------------------------------------------------------------------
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
    when 'unidades_profissionais' then 3
    else 99 -- funcionalidade desconhecida: ninguém libera por engano
  end;
$$;

revoke all on function public.lume_feature_min_rank(text) from public;

-- ----------------------------------------------------------------------------
-- 2. Tabelas unidades e profissionais (+ colunas nas duas grafias)
-- ----------------------------------------------------------------------------
create table if not exists public.unidades (
  id uuid primary key,
  salon_id uuid,
  nome text,
  name text,
  endereco text,
  address text,
  ativo boolean default true,
  active boolean default true,
  padrao boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.unidades add column if not exists nome text;
alter table public.unidades add column if not exists name text;
alter table public.unidades add column if not exists endereco text;
alter table public.unidades add column if not exists address text;
alter table public.unidades add column if not exists ativo boolean default true;
alter table public.unidades add column if not exists active boolean default true;
alter table public.unidades add column if not exists padrao boolean default false;
alter table public.unidades add column if not exists created_at timestamptz default now();
alter table public.unidades add column if not exists updated_at timestamptz default now();

create table if not exists public.profissionais (
  id uuid primary key,
  salon_id uuid,
  unidade_id uuid,
  unit_id uuid,
  nome text,
  name text,
  email text,
  telefone text,
  phone text,
  foto_url text,
  photo_url text,
  servico_ids jsonb default '[]'::jsonb,
  service_ids jsonb default '[]'::jsonb,
  ativo boolean default true,
  active boolean default true,
  padrao boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.profissionais add column if not exists unidade_id uuid;
alter table public.profissionais add column if not exists unit_id uuid;
alter table public.profissionais add column if not exists nome text;
alter table public.profissionais add column if not exists name text;
alter table public.profissionais add column if not exists email text;
alter table public.profissionais add column if not exists telefone text;
alter table public.profissionais add column if not exists phone text;
alter table public.profissionais add column if not exists foto_url text;
alter table public.profissionais add column if not exists photo_url text;
alter table public.profissionais add column if not exists servico_ids jsonb default '[]'::jsonb;
alter table public.profissionais add column if not exists service_ids jsonb default '[]'::jsonb;
alter table public.profissionais add column if not exists ativo boolean default true;
alter table public.profissionais add column if not exists active boolean default true;
alter table public.profissionais add column if not exists padrao boolean default false;
alter table public.profissionais add column if not exists created_at timestamptz default now();
alter table public.profissionais add column if not exists updated_at timestamptz default now();

-- Agendamentos: unidade do atendimento (profissional_id já existe).
alter table public.agendamentos add column if not exists unidade_id uuid;
alter table public.agendamentos add column if not exists unit_id uuid;
alter table public.agendamentos add column if not exists profissional_id uuid;

create index if not exists idx_unidades_salon on public.unidades (salon_id);
create index if not exists idx_profissionais_salon on public.profissionais (salon_id);
create index if not exists idx_profissionais_unidade on public.profissionais (unidade_id);

-- ----------------------------------------------------------------------------
-- 3. RLS por estúdio + trava restritiva de plano (Premium+)
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['unidades', 'profissionais']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'dona_do_estudio_' || t, t);
    execute format(
      'create policy %I on public.%I as permissive for all to authenticated '
      || 'using (public.lume_user_owns_salon(salon_id::text)) '
      || 'with check (public.lume_user_owns_salon(salon_id::text))',
      'dona_do_estudio_' || t, t
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    -- Portal público lê só pela RPC SECURITY DEFINER; anon não lê tabela.
    execute format('revoke all on table public.%I from anon', t);

    execute format('drop policy if exists %I on public.%I', 'plano_unidades_profissionais', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated '
      || 'using (public.lume_current_salon_has_feature(%L)) '
      || 'with check (public.lume_current_salon_has_feature(%L))',
      'plano_unidades_profissionais', t,
      'unidades_profissionais', 'unidades_profissionais'
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Backfill: unidade padrão + profissional padrão (a dona) por salão
-- ----------------------------------------------------------------------------
do $$
declare
  s record;
  v_unit_id uuid;
  v_owner_name text;
begin
  for s in select * from public.salons loop
    select u.id into v_unit_id
    from public.unidades u
    where u.salon_id::text = s.id::text
    order by coalesce(u.padrao, false) desc, u.created_at
    limit 1;

    if v_unit_id is null then
      v_unit_id := gen_random_uuid();
      insert into public.unidades (id, salon_id, nome, name, ativo, active, padrao)
      values (v_unit_id, s.id, 'Unidade principal', 'Unidade principal', true, true, true);
    end if;

    if not exists (
      select 1 from public.profissionais p
      where p.salon_id::text = s.id::text and coalesce(p.padrao, false)
    ) then
      v_owner_name := coalesce(
        nullif(to_jsonb(s) ->> 'name', ''),
        nullif(to_jsonb(s) ->> 'nome', ''),
        'Profissional principal'
      );
      insert into public.profissionais
        (id, salon_id, unidade_id, unit_id, nome, name, ativo, active, padrao,
         servico_ids, service_ids)
      values
        (gen_random_uuid(), s.id, v_unit_id, v_unit_id, v_owner_name, v_owner_name,
         true, true, true, '[]'::jsonb, '[]'::jsonb);
    end if;
  end loop;
end;
$$;

-- Agendamentos antigos apontam para a unidade/profissional padrão do salão.
update public.agendamentos a
set unidade_id = coalesce(a.unidade_id, d.unit_id),
    unit_id = coalesce(a.unit_id, d.unit_id),
    profissional_id = coalesce(a.profissional_id, d.professional_id)
from (
  select
    s.id as salon_id,
    (select u.id from public.unidades u
      where u.salon_id::text = s.id::text
      order by coalesce(u.padrao, false) desc, u.created_at
      limit 1) as unit_id,
    (select p.id from public.profissionais p
      where p.salon_id::text = s.id::text
      order by coalesce(p.padrao, false) desc, p.created_at
      limit 1) as professional_id
  from public.salons s
) d
where a.salon_id::text = d.salon_id::text
  and (a.unidade_id is null or a.profissional_id is null)
  and (d.unit_id is not null or d.professional_id is not null);

-- ----------------------------------------------------------------------------
-- 5. Conta nova já nasce com unidade + profissional padrão (trigger)
-- ----------------------------------------------------------------------------
create or replace function public.lume_ensure_default_team()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_unit_id uuid;
  v_owner_name text;
begin
  select u.id into v_unit_id
  from public.unidades u
  where u.salon_id::text = new.id::text
  order by coalesce(u.padrao, false) desc, u.created_at
  limit 1;

  if v_unit_id is null then
    v_unit_id := gen_random_uuid();
    insert into public.unidades (id, salon_id, nome, name, ativo, active, padrao)
    values (v_unit_id, new.id, 'Unidade principal', 'Unidade principal', true, true, true);
  end if;

  if not exists (
    select 1 from public.profissionais p
    where p.salon_id::text = new.id::text and coalesce(p.padrao, false)
  ) then
    v_owner_name := coalesce(
      nullif(to_jsonb(new) ->> 'name', ''),
      nullif(to_jsonb(new) ->> 'nome', ''),
      'Profissional principal'
    );
    insert into public.profissionais
      (id, salon_id, unidade_id, unit_id, nome, name, ativo, active, padrao,
       servico_ids, service_ids)
    values
      (gen_random_uuid(), new.id, v_unit_id, v_unit_id, v_owner_name, v_owner_name,
       true, true, true, '[]'::jsonb, '[]'::jsonb);
  end if;

  return new;
end;
$$;

revoke all on function public.lume_ensure_default_team() from public;

drop trigger if exists trg_salons_default_team on public.salons;
create trigger trg_salons_default_team
after insert on public.salons
for each row execute function public.lume_ensure_default_team();

-- ----------------------------------------------------------------------------
-- 6. RPC pública: equipe do estúdio para o link da cliente
-- ----------------------------------------------------------------------------
create or replace function public.public_salon_team(p_slug text)
returns table (
  unit_id text,
  unit_name text,
  unit_address text,
  unit_is_default boolean,
  professional_id text,
  professional_name text,
  professional_photo_url text,
  professional_service_ids jsonb,
  professional_is_default boolean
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

  -- Unidades + Profissionais é do Premium para cima; nos demais planos
  -- o portal segue sem as escolhas de equipe.
  if not public.lume_salon_has_feature(v_salon, 'unidades_profissionais') then
    return;
  end if;

  return query
  select
    to_jsonb(u) ->> 'id',
    coalesce(to_jsonb(u) ->> 'name', to_jsonb(u) ->> 'nome', ''),
    coalesce(to_jsonb(u) ->> 'address', to_jsonb(u) ->> 'endereco'),
    coalesce((to_jsonb(u) ->> 'padrao')::boolean, false),
    to_jsonb(pr) ->> 'id',
    coalesce(to_jsonb(pr) ->> 'name', to_jsonb(pr) ->> 'nome', ''),
    coalesce(to_jsonb(pr) ->> 'photo_url', to_jsonb(pr) ->> 'foto_url'),
    coalesce(
      to_jsonb(pr) -> 'servico_ids',
      to_jsonb(pr) -> 'service_ids',
      '[]'::jsonb
    ),
    coalesce((to_jsonb(pr) ->> 'padrao')::boolean, false)
  from public.unidades u
  left join public.profissionais pr
    on coalesce(to_jsonb(pr) ->> 'unidade_id', to_jsonb(pr) ->> 'unit_id')
       = to_jsonb(u) ->> 'id'
   and coalesce(
         (to_jsonb(pr) ->> 'active')::boolean,
         (to_jsonb(pr) ->> 'ativo')::boolean,
         true)
  where (to_jsonb(u) ->> 'salon_id') = v_salon.id::text
    and coalesce(
          (to_jsonb(u) ->> 'active')::boolean,
          (to_jsonb(u) ->> 'ativo')::boolean,
          true)
  order by coalesce((to_jsonb(u) ->> 'padrao')::boolean, false) desc,
           u.created_at,
           coalesce((to_jsonb(pr) ->> 'padrao')::boolean, false) desc,
           pr.created_at;
end;
$$;

revoke all on function public.public_salon_team(text) from public;
grant execute on function public.public_salon_team(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. Horários ocupados: agora com a profissional de cada atendimento
--    (mesma leitura da 20261212000003 + colunas novas no retorno)
-- ----------------------------------------------------------------------------
drop function if exists public.public_salon_busy_slots(text, text);

create or replace function public.public_salon_busy_slots(p_slug text, p_date text)
returns table (
  slot_time text,
  duration_minutes integer,
  professional_id text,
  unit_id text
)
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

  -- Só horário + duração + profissional (sem nome/telefone de outra
  -- cliente), lendo date/time ou data_hora_inicio/data_hora_fim.
  return query
  select slot.slot_time, slot.duration_min,
         to_jsonb(a) ->> 'profissional_id',
         coalesce(to_jsonb(a) ->> 'unidade_id', to_jsonb(a) ->> 'unit_id')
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

-- ----------------------------------------------------------------------------
-- 8. Conflito POR PROFISSIONAL (helper interno da RPC de agendamento)
--    Atendimento sem profissional definida bloqueia qualquer uma
--    (legado, até ser atribuído) — mesma regra de src/lib/booking.ts.
-- ----------------------------------------------------------------------------
create or replace function public.lume_professional_has_conflict(
  p_salon_id text,
  p_professional_id text,
  p_date text,
  p_start integer,
  p_duration integer,
  p_buffer integer
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1
    from public.agendamentos a
    cross join lateral (
      select
        case
          when (to_jsonb(a) ->> 'date') = p_date
               and (to_jsonb(a) ->> 'time') ~ '^\d{2}:\d{2}$'
          then split_part(to_jsonb(a) ->> 'time', ':', 1)::integer * 60
               + split_part(to_jsonb(a) ->> 'time', ':', 2)::integer
          when (to_jsonb(a) ->> 'data_hora_inicio') is not null
               and ((to_jsonb(a) ->> 'data_hora_inicio')::timestamptz
                    at time zone 'America/Sao_Paulo')::date = p_date::date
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
    where (to_jsonb(a) ->> 'salon_id') = p_salon_id
      and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
      and slot.start_min is not null
      and (
        (to_jsonb(a) ->> 'profissional_id') is null
        or (to_jsonb(a) ->> 'profissional_id') = p_professional_id
      )
      and p_start < slot.start_min + slot.duration_min + p_buffer
      and slot.start_min < p_start + p_duration + p_buffer
  );
end;
$$;

revoke all on function public.lume_professional_has_conflict(text, text, text, integer, integer, integer) from public;

-- ----------------------------------------------------------------------------
-- 9. Agendamento público COM unidade/profissional (sobrecarga nova)
--    Mesmas validações da versão de 20261212000003; a trava de conflito
--    vira por profissional quando o plano tem a função de equipe.
-- ----------------------------------------------------------------------------
create or replace function public.public_book_appointment(
  p_slug text,
  p_client_name text,
  p_client_phone text,
  p_service_ids text[],
  p_date text,
  p_time text,
  p_notes text,
  p_unit_id text,
  p_professional_id text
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
  v_has_team boolean := false;
  v_unit_id text;
  v_professional_id text;
  v_professional_fixed boolean := false;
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

  -- Equipe (Premium+): resolve a unidade escolhida ou a padrão. Sem
  -- unidade ativa cadastrada, segue o fluxo de sempre (sem equipe).
  v_has_team := public.lume_salon_has_feature(v_salon, 'unidades_profissionais');
  if v_has_team then
    if nullif(trim(coalesce(p_unit_id, '')), '') is not null then
      select u.id::text into v_unit_id
      from public.unidades u
      where u.id::text = trim(p_unit_id)
        and (to_jsonb(u) ->> 'salon_id') = v_salon.id::text
        and coalesce(
              (to_jsonb(u) ->> 'active')::boolean,
              (to_jsonb(u) ->> 'ativo')::boolean,
              true)
      limit 1;
      if v_unit_id is null then
        raise exception 'A unidade escolhida não está mais disponível. Atualize a página e tente de novo.'
          using errcode = '22023';
      end if;
    else
      select u.id::text into v_unit_id
      from public.unidades u
      where (to_jsonb(u) ->> 'salon_id') = v_salon.id::text
        and coalesce(
              (to_jsonb(u) ->> 'active')::boolean,
              (to_jsonb(u) ->> 'ativo')::boolean,
              true)
      order by coalesce((to_jsonb(u) ->> 'padrao')::boolean, false) desc, u.created_at
      limit 1;
    end if;
    if v_unit_id is null then
      v_has_team := false;
    end if;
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
  -- Os horários são do salão inteiro (não variam por unidade).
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

  if v_has_team then
    -- Profissional escolhida pela cliente: valida unidade, ativa e se
    -- ela realiza o serviço principal (lista vazia = todos).
    if nullif(trim(coalesce(p_professional_id, '')), '') is not null then
      select pr.id::text into v_professional_id
      from public.profissionais pr
      where pr.id::text = trim(p_professional_id)
        and (to_jsonb(pr) ->> 'salon_id') = v_salon.id::text
        and coalesce(
              (to_jsonb(pr) ->> 'active')::boolean,
              (to_jsonb(pr) ->> 'ativo')::boolean,
              true)
        and (
          coalesce(to_jsonb(pr) ->> 'unidade_id', to_jsonb(pr) ->> 'unit_id') is null
          or coalesce(to_jsonb(pr) ->> 'unidade_id', to_jsonb(pr) ->> 'unit_id') = v_unit_id
        )
        and (
          coalesce(jsonb_array_length(coalesce(
            to_jsonb(pr) -> 'servico_ids',
            to_jsonb(pr) -> 'service_ids',
            '[]'::jsonb
          )), 0) = 0
          or coalesce(
               to_jsonb(pr) -> 'servico_ids',
               to_jsonb(pr) -> 'service_ids',
               '[]'::jsonb
             ) ? p_service_ids[1]
        )
      limit 1;
      if v_professional_id is null then
        raise exception 'A profissional escolhida não atende esse serviço nessa unidade. Escolha outra profissional ou deixe em "sem preferência".'
          using errcode = '22023';
      end if;
      v_professional_fixed := true;
    end if;

    if v_professional_fixed then
      -- Conflito só na agenda DELA (outra profissional no mesmo horário
      -- não bloqueia).
      if public.lume_professional_has_conflict(
           v_salon.id::text, v_professional_id, v_date, v_start, v_duration, v_buffer
         ) then
        raise exception 'Horário ocupado: a profissional escolhida já tem um atendimento nesse horário. Escolha outro horário ou outra profissional.'
          using errcode = '23505';
      end if;
    else
      -- "Sem preferência": primeira profissional livre da unidade que
      -- realiza o serviço principal (padrão primeiro).
      select pr.id::text into v_professional_id
      from public.profissionais pr
      where (to_jsonb(pr) ->> 'salon_id') = v_salon.id::text
        and coalesce(
              (to_jsonb(pr) ->> 'active')::boolean,
              (to_jsonb(pr) ->> 'ativo')::boolean,
              true)
        and (
          coalesce(to_jsonb(pr) ->> 'unidade_id', to_jsonb(pr) ->> 'unit_id') is null
          or coalesce(to_jsonb(pr) ->> 'unidade_id', to_jsonb(pr) ->> 'unit_id') = v_unit_id
        )
        and (
          coalesce(jsonb_array_length(coalesce(
            to_jsonb(pr) -> 'servico_ids',
            to_jsonb(pr) -> 'service_ids',
            '[]'::jsonb
          )), 0) = 0
          or coalesce(
               to_jsonb(pr) -> 'servico_ids',
               to_jsonb(pr) -> 'service_ids',
               '[]'::jsonb
             ) ? p_service_ids[1]
        )
        and not public.lume_professional_has_conflict(
              v_salon.id::text, pr.id::text, v_date, v_start, v_duration, v_buffer
            )
      order by coalesce((to_jsonb(pr) ->> 'padrao')::boolean, false) desc, pr.created_at
      limit 1;
      if v_professional_id is null then
        raise exception 'Horário ocupado: todas as profissionais dessa unidade estão ocupadas nesse horário. Escolha outro, por favor.'
          using errcode = '23505';
      end if;
    end if;
  else
    -- Sem a função de equipe: trava do salão inteiro, como sempre foi.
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
    'profissional_id', case
      when v_professional_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then v_professional_id else null end,
    'unidade_id', case
      when v_unit_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then v_unit_id else null end,
    'unit_id', case
      when v_unit_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then v_unit_id else null end,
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

revoke all on function public.public_book_appointment(text, text, text, text[], text, text, text, text, text) from public;
grant execute on function public.public_book_appointment(text, text, text, text[], text, text, text, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. Conferência (rodar manualmente depois de aplicar)
-- ----------------------------------------------------------------------------
-- select public.lume_feature_min_rank('unidades_profissionais'); -- 3
-- select slug, (select count(*) from public.unidades u where u.salon_id = s.id) as unidades,
--        (select count(*) from public.profissionais p where p.salon_id = s.id) as profissionais
--   from public.salons s;
-- select polname, polrelid::regclass from pg_policy
--  where polname like 'plano_unidades%' or polname like 'dona_do_estudio_%';
