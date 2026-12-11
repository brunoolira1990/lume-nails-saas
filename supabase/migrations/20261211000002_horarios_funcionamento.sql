-- ============================================================================
-- Lume Nails — Horários de funcionamento por estúdio
--
-- O que esta migração faz:
--   1. Coluna `salons.horarios_funcionamento` (jsonb, pode ficar nula).
--      Nula = padrão: segunda a sábado, 9h às 18h, pausa 12h–13h,
--      domingo fechado, horários oferecidos a cada 30 min, sem respiro.
--      Estúdio existente (assinante ou teste grátis) não quebra.
--   2. RPC `set_salon_working_hours`: a dona logada salva os horários do
--      próprio estúdio (update direto em `salons` é revogado).
--   3. RPC `public_salon_working_hours`: o portal da cliente lê a
--      configuração (ou o padrão) pelo slug, sem login.
--   4. `public_book_appointment` passa a conferir, no banco, o
--      funcionamento do dia (aberto, sem invadir pausa/fechamento),
--      horário no futuro e o respiro entre atendimentos — além da
--      checagem de conflito que já existia.
--
-- Depende de: 20261211_trial_7_dias.sql (aplicar DEPOIS dela).
-- Idempotente: pode ser executada mais de uma vez.
--
-- ORDEM DE PUBLICAÇÃO (quando o Bruno aprovar): aplicar esta migração no
-- SQL Editor do Supabase ANTES do deploy do frontend com a aba Horários.
-- Sem ela, a aba mostra erro ao salvar e o portal segue no padrão.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Coluna da configuração (nula = padrão)
-- ----------------------------------------------------------------------------
alter table public.salons add column if not exists horarios_funcionamento jsonb;

comment on column public.salons.horarios_funcionamento is
  'Horários de funcionamento do estúdio (jsonb: days seg..dom com open/opensAt/closesAt/breakStart/breakEnd, slotIntervalMinutes, bufferMinutes). Nulo = padrão seg–sáb 9h–18h, pausa 12h–13h.';

-- ----------------------------------------------------------------------------
-- 2. Padrão e normalização (mesma regra de src/lib/workingHours.ts)
-- ----------------------------------------------------------------------------
create or replace function public.lume_default_working_hours()
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'days', jsonb_build_object(
      'seg', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'ter', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'qua', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'qui', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'sex', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'sab', jsonb_build_object('open', true,  'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'dom', jsonb_build_object('open', false, 'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', null,    'breakEnd', null)
    ),
    'slotIntervalMinutes', 30,
    'bufferMinutes', 0
  );
$$;

revoke all on function public.lume_default_working_hours() from public;

create or replace function public.lume_time_to_minutes(p_time text)
returns integer
language sql
immutable
as $$
  select case
    when p_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      then split_part(p_time, ':', 1)::integer * 60 + split_part(p_time, ':', 2)::integer
    else null
  end;
$$;

revoke all on function public.lume_time_to_minutes(text) from public;

-- Configuração tolerante: campo ausente/inválido cai para o padrão daquele
-- campo (pausa só vale completa e dentro do expediente).
create or replace function public.lume_normalize_working_hours(p_hours jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_default jsonb := public.lume_default_working_hours();
  v_days jsonb := '{}'::jsonb;
  v_key text;
  v_raw jsonb;
  v_fallback jsonb;
  v_opens text;
  v_closes text;
  v_break_start text;
  v_break_end text;
  v_interval integer;
  v_buffer integer;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object' then
    return v_default;
  end if;

  foreach v_key in array array['seg','ter','qua','qui','sex','sab','dom'] loop
    v_fallback := v_default -> 'days' -> v_key;
    v_raw := p_hours -> 'days' -> v_key;
    if v_raw is null or jsonb_typeof(v_raw) <> 'object' then
      v_days := v_days || jsonb_build_object(v_key, v_fallback);
      continue;
    end if;

    v_opens := case
      when public.lume_time_to_minutes(v_raw ->> 'opensAt') is not null
        then v_raw ->> 'opensAt' else v_fallback ->> 'opensAt' end;
    v_closes := case
      when public.lume_time_to_minutes(v_raw ->> 'closesAt') is not null
        then v_raw ->> 'closesAt' else v_fallback ->> 'closesAt' end;
    if v_opens >= v_closes then
      v_opens := v_fallback ->> 'opensAt';
      v_closes := v_fallback ->> 'closesAt';
    end if;

    v_break_start := v_raw ->> 'breakStart';
    v_break_end := v_raw ->> 'breakEnd';
    if public.lume_time_to_minutes(v_break_start) is null
       or public.lume_time_to_minutes(v_break_end) is null
       or v_break_start >= v_break_end
       or v_break_start <= v_opens
       or v_break_end >= v_closes then
      v_break_start := null;
      v_break_end := null;
    end if;

    v_days := v_days || jsonb_build_object(v_key, jsonb_build_object(
      'open', case when jsonb_typeof(v_raw -> 'open') = 'boolean'
                   then (v_raw ->> 'open')::boolean
                   else (v_fallback ->> 'open')::boolean end,
      'opensAt', v_opens,
      'closesAt', v_closes,
      'breakStart', v_break_start,
      'breakEnd', v_break_end
    ));
  end loop;

  v_interval := case
    when (p_hours ->> 'slotIntervalMinutes') ~ '^[0-9]+$'
         and (p_hours ->> 'slotIntervalMinutes')::integer in (15, 30, 45, 60, 90)
      then (p_hours ->> 'slotIntervalMinutes')::integer else 30 end;
  v_buffer := case
    when (p_hours ->> 'bufferMinutes') ~ '^[0-9]+$'
         and (p_hours ->> 'bufferMinutes')::integer in (0, 10, 15, 30)
      then (p_hours ->> 'bufferMinutes')::integer else 0 end;

  return jsonb_build_object(
    'days', v_days,
    'slotIntervalMinutes', v_interval,
    'bufferMinutes', v_buffer
  );
end;
$$;

revoke all on function public.lume_normalize_working_hours(jsonb) from public;

-- ----------------------------------------------------------------------------
-- 3. A dona salva os horários do próprio estúdio
-- ----------------------------------------------------------------------------
create or replace function public.set_salon_working_hours(p_horarios jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_column text := public.salon_owner_column();
  v_salon_id text;
  v_normalized jsonb;
  v_open_days integer;
begin
  if v_user_id is null then
    raise exception 'Faça login para configurar os horários.' using errcode = '42501';
  end if;
  if p_horarios is null or jsonb_typeof(p_horarios) <> 'object' then
    raise exception 'Configuração de horários inválida.' using errcode = '22023';
  end if;

  select s.id::text into v_salon_id
  from public.profiles p
  join public.salons s on s.id::text = p.salon_id::text
  where p.id::text = v_user_id::text
  limit 1;

  if v_salon_id is null and v_owner_column is not null then
    execute format(
      'select s.id::text from public.salons s where (to_jsonb(s) ->> %L) = $1 limit 1',
      v_owner_column
    )
    into v_salon_id
    using v_user_id::text;
  end if;

  if v_salon_id is null then
    raise exception 'Nenhum estúdio vinculado a esta conta.' using errcode = 'P0002';
  end if;

  v_normalized := public.lume_normalize_working_hours(p_horarios);

  select count(*) into v_open_days
  from jsonb_each(v_normalized -> 'days') as d
  where (d.value ->> 'open')::boolean is true;

  if v_open_days = 0 then
    raise exception 'Abra pelo menos um dia da semana, senão a cliente não consegue agendar.'
      using errcode = '22023';
  end if;

  update public.salons
  set horarios_funcionamento = v_normalized
  where id::text = v_salon_id;

  return v_normalized;
end;
$$;

revoke all on function public.set_salon_working_hours(jsonb) from public;
grant execute on function public.set_salon_working_hours(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Portal da cliente lê os horários pelo slug (sem login)
-- ----------------------------------------------------------------------------
create or replace function public.public_salon_working_hours(p_slug text)
returns jsonb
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

  return public.lume_normalize_working_hours(v_salon.horarios_funcionamento);
end;
$$;

revoke all on function public.public_salon_working_hours(text) from public;
grant execute on function public.public_salon_working_hours(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Agendamento público confere o funcionamento no banco
--    (mesma RPC da migração do teste grátis, agora com a trava de
--    funcionamento, horário futuro e respiro entre atendimentos)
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
-- 6. Conferência (rodar manualmente depois de aplicar)
-- ----------------------------------------------------------------------------
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'salons'
--    and column_name = 'horarios_funcionamento';
-- select proname from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('set_salon_working_hours', 'public_salon_working_hours',
--                    'lume_normalize_working_hours');
-- select slug, horarios_funcionamento from public.salons limit 5;
