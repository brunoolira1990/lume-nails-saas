-- ============================================================================
-- Lume Nails — Meus Horários real, portal por área, avisos de trial e indicação
--
-- 1. Meus Horários: RPCs públicas por telefone EXATO (com DDD, com ou sem
--    +55) — lista só agendamentos futuros daquela cliente naquele estúdio e
--    cancela online com antecedência mínima de 2 horas. Cancelar grava
--    status 'cancelado', que já libera o horário na grade (busy slots e
--    conflito ignoram cancelado). Anon continua sem ler tabela nenhuma.
-- 2. Portal por área: branding público passa a devolver `segment`
--    (salons.segmento) para o portal adaptar textos e esconder
--    esmalteca/simulador/formato de unha de quem não é de unhas.
-- 3. Avisos de trial: tabela `trial_avisos` (dedupe do push ntfy de
--    "faltam 2 dias" e "vencimento", disparado por /api/trial-alerts).
-- 4. Indicação: código por estúdio + tabela `indicacoes`. Indicada que
--    vira assinatura ativa (status 'ativo', via Asaas ou manual) marca a
--    recompensa como pendente; o mês grátis é aplicado manualmente pelo
--    Bruno no Asaas e confirmado no Superadmin (não há crédito automático
--    seguro no Payment Link recorrente). Ver docs/avisos-trial-e-indicacao.md.
--
-- Idempotente. Aplicar ANTES do deploy do frontend:
--   npx supabase db push --remote
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Colunas/tabelas novas
-- ----------------------------------------------------------------------------
alter table public.salons add column if not exists segmento text;
alter table public.salons add column if not exists codigo_indicacao text;
alter table public.salons add column if not exists indicado_por_salon_id text;

create unique index if not exists salons_codigo_indicacao_uidx
  on public.salons (codigo_indicacao)
  where codigo_indicacao is not null;

create table if not exists public.indicacoes (
  id uuid primary key default gen_random_uuid(),
  indicante_salon_id text not null,
  indicada_salon_id text not null unique,
  codigo text not null,
  status text not null default 'pendente'
    check (status in ('pendente', 'recompensa_pendente', 'recompensa_aplicada', 'cancelada')),
  created_at timestamptz not null default now(),
  convertida_em timestamptz,
  recompensa_aplicada_em timestamptz,
  observacoes text
);

create table if not exists public.trial_avisos (
  id uuid primary key default gen_random_uuid(),
  salon_id text not null,
  tipo text not null check (tipo in ('faltam_2_dias', 'vencimento')),
  trial_ends_at timestamptz not null,
  enviado_em timestamptz not null default now(),
  unique (salon_id, tipo, trial_ends_at)
);

alter table public.indicacoes enable row level security;
alter table public.trial_avisos enable row level security;

-- Indicações: dona vê as suas (como indicante ou indicada); superadmin vê
-- todas. Escrita só pelas RPCs SECURITY DEFINER abaixo.
drop policy if exists indicacoes_select on public.indicacoes;
create policy indicacoes_select on public.indicacoes
  as permissive for select to authenticated
  using (
    public.is_superadmin()
    or public.lume_user_owns_salon(indicante_salon_id)
    or public.lume_user_owns_salon(indicada_salon_id)
  );
revoke all on table public.indicacoes from anon;
grant select on table public.indicacoes to authenticated;

-- Avisos de trial: ninguém lê/escreve pela API pública; só a rota
-- serverless com service_role (que ignora RLS).
revoke all on table public.trial_avisos from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Telefone normalizado (dígitos, sem DDI 55)
-- ----------------------------------------------------------------------------
create or replace function public.lume_normalize_phone(p_phone text)
returns text
language sql
immutable
as $$
  select case
    when length(d) in (12, 13) and left(d, 2) = '55' then substr(d, 3)
    else d
  end
  from (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d) s;
$$;
revoke all on function public.lume_normalize_phone(text) from public;

-- Início do agendamento lendo date/time ou data_hora_inicio.
create or replace function public.lume_appointment_start(p_row jsonb)
returns timestamptz
language sql
immutable
as $$
  select case
    when (p_row ->> 'data_hora_inicio') is not null
      then (p_row ->> 'data_hora_inicio')::timestamptz
    when (p_row ->> 'date') ~ '^\d{4}-\d{2}-\d{2}$'
     and (p_row ->> 'time') ~ '^\d{2}:\d{2}$'
      then ((p_row ->> 'date') || ' ' || (p_row ->> 'time'))::timestamp
           at time zone 'America/Sao_Paulo'
    else null
  end;
$$;
revoke all on function public.lume_appointment_start(jsonb) from public;

-- Telefone da cliente do agendamento: clientphone ou ficha em clientes.
create or replace function public.lume_appointment_phone(p_row jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_phone text := coalesce(
    nullif(p_row ->> 'clientphone', ''),
    nullif(p_row ->> 'client_phone', '')
  );
  v_client_id text := coalesce(p_row ->> 'cliente_id', p_row ->> 'clientid');
begin
  if v_phone is null and v_client_id is not null then
    select coalesce(to_jsonb(c) ->> 'telefone', to_jsonb(c) ->> 'phone')
      into v_phone
    from public.clientes c
    where (to_jsonb(c) ->> 'id') = v_client_id
    limit 1;
  end if;
  return public.lume_normalize_phone(v_phone);
end;
$$;
revoke all on function public.lume_appointment_phone(jsonb) from public;

-- ----------------------------------------------------------------------------
-- 2. Meus Horários (lista) + cancelamento online (mínimo 2h)
-- ----------------------------------------------------------------------------
create or replace function public.public_my_appointments(p_slug text, p_phone text)
returns table (
  appointment_id text,
  service_names jsonb,
  appointment_date text,
  appointment_time text,
  duration_minutes integer,
  total_price numeric,
  appointment_status text,
  can_cancel boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
  v_phone text := public.lume_normalize_phone(p_phone);
begin
  if length(v_phone) not in (10, 11) then
    raise exception 'Informe seu WhatsApp completo, com DDD.' using errcode = '22023';
  end if;

  select s.* into v_salon
  from public.salons s
  where s.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;

  if v_salon.id is null then
    return;
  end if;

  -- Só futuros, só agendado/confirmado, só telefone exato, só deste estúdio.
  -- Sem nome/telefone de ninguém na resposta.
  return query
  select
    to_jsonb(a) ->> 'id',
    coalesce(to_jsonb(a) -> 'servicenames', to_jsonb(a) -> 'service_names', '[]'::jsonb),
    to_char(public.lume_appointment_start(to_jsonb(a)) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
    to_char(public.lume_appointment_start(to_jsonb(a)) at time zone 'America/Sao_Paulo', 'HH24:MI'),
    coalesce(
      (to_jsonb(a) ->> 'durationminutes')::integer,
      (to_jsonb(a) ->> 'duration_minutes')::integer,
      case when (to_jsonb(a) ->> 'data_hora_fim') is not null
            and (to_jsonb(a) ->> 'data_hora_inicio') is not null
           then greatest(round(extract(epoch from
             (to_jsonb(a) ->> 'data_hora_fim')::timestamptz
             - (to_jsonb(a) ->> 'data_hora_inicio')::timestamptz) / 60)::integer, 0)
           else 60 end),
    coalesce((to_jsonb(a) ->> 'totalprice')::numeric,
             (to_jsonb(a) ->> 'valor_total')::numeric, 0),
    lower(coalesce(to_jsonb(a) ->> 'status', 'agendado')),
    public.lume_appointment_start(to_jsonb(a)) >= now() + interval '2 hours'
  from public.agendamentos a
  where (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
    and lower(coalesce(to_jsonb(a) ->> 'status', '')) in ('agendado', 'confirmado')
    and public.lume_appointment_start(to_jsonb(a)) > now()
    and public.lume_appointment_phone(to_jsonb(a)) = v_phone
  order by public.lume_appointment_start(to_jsonb(a));
end;
$$;
revoke all on function public.public_my_appointments(text, text) from public;
grant execute on function public.public_my_appointments(text, text) to anon, authenticated;

create or replace function public.public_cancel_appointment(
  p_slug text,
  p_phone text,
  p_appointment_id text
)
returns table (appointment_id text, appointment_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
  v_phone text := public.lume_normalize_phone(p_phone);
  v_row jsonb;
  v_start timestamptz;
begin
  if length(v_phone) not in (10, 11) then
    raise exception 'Informe seu WhatsApp completo, com DDD.' using errcode = '22023';
  end if;

  select s.* into v_salon
  from public.salons s
  where s.slug = lower(trim(coalesce(p_slug, '')))
  limit 1;
  if v_salon.id is null then
    raise exception 'Estúdio não encontrado.' using errcode = 'P0002';
  end if;

  select to_jsonb(a) into v_row
  from public.agendamentos a
  where (to_jsonb(a) ->> 'id') = trim(coalesce(p_appointment_id, ''))
    and (to_jsonb(a) ->> 'salon_id') = v_salon.id::text
  limit 1
  for update;

  -- Mesma resposta para "não existe" e "telefone não confere": não vaza
  -- se o agendamento é de outra cliente.
  if v_row is null or public.lume_appointment_phone(v_row) <> v_phone then
    raise exception 'Agendamento não encontrado para este WhatsApp.' using errcode = 'P0002';
  end if;

  if lower(coalesce(v_row ->> 'status', '')) not in ('agendado', 'confirmado') then
    raise exception 'Este horário já não está ativo para cancelamento online.'
      using errcode = '22023';
  end if;

  v_start := public.lume_appointment_start(v_row);
  if v_start is null or v_start < now() + interval '2 hours' then
    raise exception
      'O cancelamento online só é possível até 2 horas antes do horário. Fale com o estúdio pelo WhatsApp para desmarcar.'
      using errcode = '22023';
  end if;

  update public.agendamentos
     set status = 'cancelado'
   where id::text = (v_row ->> 'id');

  return query select (v_row ->> 'id'), 'cancelado'::text;
end;
$$;
revoke all on function public.public_cancel_appointment(text, text, text) from public;
grant execute on function public.public_cancel_appointment(text, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Branding público com segmento (portal por área)
-- ----------------------------------------------------------------------------
drop function if exists public.public_salon_branding_by_slug(text);
create function public.public_salon_branding_by_slug(salon_slug text)
returns table (salon_id text, name text, logo_url text, phone text, address text, segment text)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id::text,
    coalesce(nullif(btrim(to_jsonb(s) ->> 'nome'), ''),
             nullif(btrim(to_jsonb(s) ->> 'name'), ''), 'Lume Nails'),
    nullif(btrim(to_jsonb(s) ->> 'logo_url'), ''),
    coalesce(nullif(btrim(to_jsonb(s) ->> 'telefone'), ''),
             nullif(btrim(to_jsonb(s) ->> 'whatsapp'), ''),
             nullif(btrim(to_jsonb(s) ->> 'celular'), ''),
             nullif(btrim(to_jsonb(s) ->> 'phone'), '')),
    coalesce(nullif(btrim(to_jsonb(s) ->> 'endereco'), ''),
             nullif(btrim(to_jsonb(s) ->> 'address'), '')),
    nullif(lower(btrim(coalesce(to_jsonb(s) ->> 'segmento',
                                 to_jsonb(s) ->> 'segment', ''))), '')
  from public.salons s
  where lower(btrim(s.slug)) = lower(btrim(salon_slug))
  limit 1;
$$;
revoke all on function public.public_salon_branding_by_slug(text) from public;
grant execute on function public.public_salon_branding_by_slug(text) to anon, authenticated;

drop function if exists public.public_salon_branding(text);
create function public.public_salon_branding(p_salon_id text)
returns table (salon_id text, name text, logo_url text, phone text, address text, segment text)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.id::text,
    coalesce(nullif(btrim(to_jsonb(s) ->> 'nome'), ''),
             nullif(btrim(to_jsonb(s) ->> 'name'), ''), 'Lume Nails'),
    nullif(btrim(to_jsonb(s) ->> 'logo_url'), ''),
    coalesce(nullif(btrim(to_jsonb(s) ->> 'telefone'), ''),
             nullif(btrim(to_jsonb(s) ->> 'whatsapp'), ''),
             nullif(btrim(to_jsonb(s) ->> 'celular'), ''),
             nullif(btrim(to_jsonb(s) ->> 'phone'), '')),
    coalesce(nullif(btrim(to_jsonb(s) ->> 'endereco'), ''),
             nullif(btrim(to_jsonb(s) ->> 'address'), '')),
    nullif(lower(btrim(coalesce(to_jsonb(s) ->> 'segmento',
                                 to_jsonb(s) ->> 'segment', ''))), '')
  from public.salons s
  where s.id::text = btrim(p_salon_id)
  limit 1;
$$;
revoke all on function public.public_salon_branding(text) from public;
grant execute on function public.public_salon_branding(text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Indicação
-- ----------------------------------------------------------------------------
-- Salão da usuária logada (profiles ou owner), como nas outras RPCs.
create or replace function public.lume_current_salon_id()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id text;
begin
  if auth.uid() is null then return null; end if;
  select p.salon_id::text into v_id
  from public.profiles p
  where p.id::text = auth.uid()::text and p.salon_id is not null
  limit 1;
  if v_id is not null then return v_id; end if;
  select s.id::text into v_id
  from public.salons s
  where coalesce(to_jsonb(s) ->> 'owner_id', to_jsonb(s) ->> 'proprietario_id')
        = auth.uid()::text
  limit 1;
  return v_id;
end;
$$;
revoke all on function public.lume_current_salon_id() from public;
grant execute on function public.lume_current_salon_id() to authenticated;

create or replace function public.my_referral_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_current_salon_id();
  v_code text;
  v_attempt integer;
begin
  if v_salon_id is null then
    raise exception 'Entre no painel do seu estúdio para ver seu link de indicação.'
      using errcode = '42501';
  end if;
  select codigo_indicacao into v_code from public.salons where id::text = v_salon_id;
  if v_code is not null and v_code <> '' then return v_code; end if;

  for v_attempt in 1..20 loop
    v_code := 'LUME-' || upper(substr(md5(v_salon_id || ':' || v_attempt::text
      || ':' || clock_timestamp()::text), 1, 8));
    begin
      update public.salons set codigo_indicacao = v_code where id::text = v_salon_id;
      return v_code;
    exception when unique_violation then
      null;
    end;
  end loop;
  raise exception 'Não foi possível gerar seu código de indicação. Tente de novo.';
end;
$$;
revoke all on function public.my_referral_code() from public;
grant execute on function public.my_referral_code() to authenticated;

-- Registra quem indicou a usuária logada (chamada após criar o estúdio).
-- Idempotente: indicada só tem uma indicação; auto-indicação é ignorada.
create or replace function public.register_referral(p_codigo text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_indicada text := public.lume_current_salon_id();
  v_indicante text;
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
begin
  if v_indicada is null or v_codigo !~ '^LUME-[A-Z0-9]{6,12}$' then
    return false;
  end if;
  select s.id::text into v_indicante
  from public.salons s where s.codigo_indicacao = v_codigo limit 1;
  if v_indicante is null or v_indicante = v_indicada then
    return false;
  end if;

  insert into public.indicacoes (indicante_salon_id, indicada_salon_id, codigo)
  values (v_indicante, v_indicada, v_codigo)
  on conflict (indicada_salon_id) do nothing;

  update public.salons
     set indicado_por_salon_id = v_indicante
   where id::text = v_indicada and indicado_por_salon_id is null;

  return exists (
    select 1 from public.indicacoes
    where indicada_salon_id = v_indicada and indicante_salon_id = v_indicante
  );
end;
$$;
revoke all on function public.register_referral(text) from public;
grant execute on function public.register_referral(text) to authenticated;

create or replace function public.my_referrals()
returns table (
  id text,
  indicada_nome text,
  status text,
  created_at timestamptz,
  convertida_em timestamptz,
  recompensa_aplicada_em timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_current_salon_id();
begin
  if v_salon_id is null then return; end if;
  return query
  select i.id::text,
    coalesce(nullif(btrim(to_jsonb(s) ->> 'nome'), ''),
             nullif(btrim(to_jsonb(s) ->> 'name'), ''), 'Estúdio indicado'),
    i.status, i.created_at, i.convertida_em, i.recompensa_aplicada_em
  from public.indicacoes i
  left join public.salons s on s.id::text = i.indicada_salon_id
  where i.indicante_salon_id = v_salon_id
  order by i.created_at desc;
end;
$$;
revoke all on function public.my_referrals() from public;
grant execute on function public.my_referrals() to authenticated;

create or replace function public.admin_list_referrals()
returns table (
  id text,
  indicante_nome text,
  indicada_nome text,
  codigo text,
  status text,
  created_at timestamptz,
  convertida_em timestamptz,
  recompensa_aplicada_em timestamptz,
  observacoes text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Apenas o superadmin pode ver as indicações.' using errcode = '42501';
  end if;
  return query
  select i.id::text,
    coalesce(nullif(btrim(to_jsonb(a) ->> 'nome'), ''),
             nullif(btrim(to_jsonb(a) ->> 'name'), ''), i.indicante_salon_id),
    coalesce(nullif(btrim(to_jsonb(b) ->> 'nome'), ''),
             nullif(btrim(to_jsonb(b) ->> 'name'), ''), i.indicada_salon_id),
    i.codigo, i.status, i.created_at, i.convertida_em,
    i.recompensa_aplicada_em, i.observacoes
  from public.indicacoes i
  left join public.salons a on a.id::text = i.indicante_salon_id
  left join public.salons b on b.id::text = i.indicada_salon_id
  order by (i.status = 'recompensa_pendente') desc, i.created_at desc;
end;
$$;
revoke all on function public.admin_list_referrals() from public;
grant execute on function public.admin_list_referrals() to authenticated;

create or replace function public.admin_update_referral(
  p_id text,
  p_status text,
  p_observacoes text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_superadmin() then
    raise exception 'Apenas o superadmin pode atualizar indicações.' using errcode = '42501';
  end if;
  if p_status not in ('pendente', 'recompensa_pendente', 'recompensa_aplicada', 'cancelada') then
    raise exception 'Status de indicação inválido.' using errcode = '22023';
  end if;
  update public.indicacoes
     set status = p_status,
         observacoes = coalesce(p_observacoes, observacoes),
         recompensa_aplicada_em = case
           when p_status = 'recompensa_aplicada' then coalesce(recompensa_aplicada_em, now())
           else recompensa_aplicada_em end
   where id::text = trim(coalesce(p_id, ''));
  return found;
end;
$$;
revoke all on function public.admin_update_referral(text, text, text) from public;
grant execute on function public.admin_update_referral(text, text, text) to authenticated;

-- Indicada pagou (status vira 'ativo' por Asaas, Hotmart ou manual):
-- recompensa fica pendente para o Bruno aplicar o mês grátis.
create or replace function public.lume_referral_on_salon_activated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new text := lower(trim(coalesce(
    to_jsonb(new) ->> 'status_assinatura', to_jsonb(new) ->> 'status', '')));
  v_old text := lower(trim(coalesce(
    to_jsonb(old) ->> 'status_assinatura', to_jsonb(old) ->> 'status', '')));
begin
  if v_new = 'ativo' and v_old <> 'ativo' then
    update public.indicacoes
       set status = 'recompensa_pendente',
           convertida_em = coalesce(convertida_em, now())
     where indicada_salon_id = new.id::text
       and status = 'pendente';
  end if;
  return new;
end;
$$;
revoke all on function public.lume_referral_on_salon_activated() from public;

drop trigger if exists trg_lume_referral_activated on public.salons;
create trigger trg_lume_referral_activated
  after update on public.salons
  for each row execute function public.lume_referral_on_salon_activated();

-- Conferência manual:
-- select * from public.public_my_appointments('<slug>', '11999990001');
-- select proname from pg_proc where proname like '%referral%' or proname like 'public_%appointment%';
