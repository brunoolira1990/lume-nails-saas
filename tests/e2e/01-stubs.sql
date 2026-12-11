-- E2E em banco descartável (Postgres local/Docker): stubs mínimos do
-- Supabase + tabelas base, para aplicar as migrações reais em sequência:
--   01-stubs.sql -> 20261211_trial_7_dias.sql
--   -> 20261211_horarios_funcionamento.sql
--   -> 20261212_planos_personalizado.sql -> 20261212_lembretes.sql
--   -> 20261212000003_portal_publico_correcao.sql
--   -> 02-assertions.sql
-- Nunca rode isto em produção: é só o esqueleto de teste.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create table auth.users (
  id uuid primary key,
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('test.uid', true), '')::uuid;
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select '{}'::jsonb;
$$;

create table public.salons (
  id text primary key,
  slug text unique,
  nome text,
  name text,
  owner_id uuid,
  proprietario_id uuid,
  email_contato text,
  email text,
  telefone text,
  whatsapp text,
  celular text,
  phone text,
  plano text,
  plano_assinatura text,
  plan text,
  status_assinatura text,
  status text,
  logo_url text,
  endereco text,
  address text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  criado_em timestamptz
);

create table public.profiles (
  id uuid primary key,
  salon_id text,
  role text
);

create table public.servicos (
  id text primary key,
  salon_id text,
  name text,
  nome text,
  category text,
  categoria text,
  price numeric,
  preco numeric,
  durationminutes integer,
  duration_minutes integer,
  duracao integer,
  description text,
  descricao text,
  active boolean default true,
  popular boolean default false
);

create table public.clientes (
  id text primary key,
  salon_id text,
  name text,
  nome text,
  phone text,
  telefone text,
  notes text,
  allergies text,
  preferrednailshape text,
  cuticletype text,
  totalspent numeric,
  appointmentscount integer,
  createdat text,
  created_at timestamptz,
  updated_at timestamptz
);

create table public.agendamentos (
  id text primary key,
  salon_id text,
  clientid text,
  client_id text,
  clientname text,
  client_name text,
  clientphone text,
  client_phone text,
  serviceids jsonb,
  service_ids jsonb,
  servicenames jsonb,
  service_names jsonb,
  date text,
  time text,
  durationminutes integer,
  duration_minutes integer,
  totalprice numeric,
  total_price numeric,
  status text,
  notes text,
  paymentmethod text,
  payment_method text,
  paid boolean default false,
  created_at timestamptz,
  updated_at timestamptz
);

create table public.transacoes (id text primary key, salon_id text);
create table public.esmaltes (id text primary key, salon_id text);
create table public.google_business_config (id text primary key, salon_id text);

-- Helpers equivalentes aos das migrações anteriores (superadmin/pt/admin).
create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id::text = auth.uid()::text and p.role = 'superadmin'
  );
$$;

create or replace function public.salon_owner_column()
returns text language sql stable as $$ select 'owner_id'::text; $$;

create or replace function public.salon_status_column()
returns text language sql stable as $$ select 'status_assinatura'::text; $$;

create or replace function public.salon_status_is_active(p_status text)
returns boolean
language sql
immutable
as $$
  select coalesce(
    lower(trim(p_status)) not in (
      'inativo', 'inativa', 'suspenso', 'suspensa', 'suspended',
      'bloqueado', 'bloqueada', 'cancelado', 'cancelada'
    ),
    true
  );
$$;

create or replace function public.salon_column_exists(p_column text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'salons'
      and column_name = p_column
  );
$$;

create or replace function public.salon_member_is_active()
returns boolean language sql stable as $$ select true; $$;

-- Provisionamento simplificado para o E2E do Asaas (salão já existe).
create or replace function public.hotmart_provision_salon(
  p_owner_id uuid,
  p_nome text,
  p_email text,
  p_slug_base text
)
returns table (salon_id text, salon_slug text, created boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
begin
  select s.* into v_salon from public.salons s
  where s.owner_id = p_owner_id limit 1;
  if v_salon.id is null then
    insert into public.salons (id, slug, nome, name, owner_id, email_contato, email)
    values (gen_random_uuid()::text, p_slug_base, p_nome, p_nome, p_owner_id, p_email, p_email)
    returning * into v_salon;
    return query select v_salon.id, v_salon.slug, true;
  end if;
  return query select v_salon.id, v_salon.slug, false;
end;
$$;

create or replace function public.salon_plan_column()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.salon_column_exists('plano') then 'plano'
    when public.salon_column_exists('plano_assinatura') then 'plano_assinatura'
    when public.salon_column_exists('plan') then 'plan'
    else null
  end;
$$;
