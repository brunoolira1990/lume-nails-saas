-- ============================================================================
-- Lume Nails — Lembretes para a cliente (central de um toque)
--
-- Camadas por plano (decisão do Bruno):
--   1. Base (Pro+): central de lembretes de um toque (wa.me pronto).
--   2. QR (Pro+): WhatsApp da própria dona conectado por QR Code
--      (Evolution API/Baileys self-hosted). NÃO oficial: risco de
--      bloqueio do número, com aviso e aceite registrado no banco.
--      Exige serviço sempre ligado em VPS (Docker + Postgres + Redis);
--      não roda na Vercel. Sem o serviço, a fila fica preparada e nada
--      sai automático.
--   3. API oficial Meta (só Premium/Personalizado): WhatsApp Business
--      Platform, número dedicado, template de utilidade aprovado
--      (utilidade no Brasil: R$ 0,035 por mensagem entregue) e
--      agendador. Arquitetura preparada; ativação pendente.
-- Proteções do automático: só lembrete de quem agendou (nunca
-- marketing), horário comercial, limite de volume, pausa em erro.
--
-- O que esta migração faz:
--   1. Coluna `salons.lembretes_config` (jsonb, nula = padrão: ativado,
--      lembrar amanhã e 2h antes, texto padrão).
--   2. Tabela `lembretes` (registro de quem já foi lembrado, único por
--      estúdio + agendamento + tipo). Sem acesso direto: só pelas RPCs.
--   3. RPCs da dona logada (plano Pro para cima): salvar configuração,
--      listar, registrar e desfazer lembrete.
--
-- Depende de: 20261212_planos_personalizado.sql (aplicar DEPOIS dela).
-- Idempotente: pode ser executada mais de uma vez.
--
-- ORDEM DE PUBLICAÇÃO (quando o Bruno aprovar): aplicar no SQL Editor do
-- Supabase ANTES do deploy do frontend com a aba Lembretes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Configuração por estúdio (nula = padrão)
-- ----------------------------------------------------------------------------
alter table public.salons add column if not exists lembretes_config jsonb;

comment on column public.salons.lembretes_config is
  'Lembretes para a cliente (jsonb: enabled, dayBefore, hoursBefore, template com {cliente} {servico} {dia} {horario} {estudio}). Nulo = padrão ativado, amanhã + 2h antes.';

-- ----------------------------------------------------------------------------
-- 2. Registro de lembretes (trava de duplicidade)
-- ----------------------------------------------------------------------------
create table if not exists public.lembretes (
  id text primary key default gen_random_uuid()::text,
  salon_id text not null,
  agendamento_id text not null,
  tipo text not null check (tipo in ('dia_anterior', 'horas_antes')),
  canal text not null default 'whatsapp_manual',
  enviado_em timestamptz not null default now(),
  unique (salon_id, agendamento_id, tipo)
);

comment on table public.lembretes is
  'Registro de lembretes enviados à cliente. Único por estúdio+agendamento+tipo para não duplicar. Canal whatsapp_manual hoje; whatsapp_api/email quando houver envio automático.';

alter table public.lembretes enable row level security;
-- Sem política permissiva: leitura/escrita só pelas RPCs SECURITY DEFINER.
revoke all on table public.lembretes from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Utilitário: salão da usuária logada com trava de plano (Pro+)
-- ----------------------------------------------------------------------------
create or replace function public.lume_own_salon_id_for_reminders()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon public.salons%rowtype;
  v_owner_column text := public.salon_owner_column();
begin
  if auth.uid() is null then
    raise exception 'Faça login para usar os lembretes.' using errcode = '42501';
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
    raise exception 'Nenhum estúdio vinculado a esta conta.' using errcode = 'P0002';
  end if;

  if not public.lume_salon_has_feature(v_salon, 'lembretes') then
    raise exception 'Lembretes para a cliente estão no plano Pro para cima.'
      using errcode = '42501';
  end if;

  return v_salon.id::text;
end;
$$;

revoke all on function public.lume_own_salon_id_for_reminders() from public;

-- ----------------------------------------------------------------------------
-- 4. RPCs da central de lembretes
-- ----------------------------------------------------------------------------
create or replace function public.set_salon_reminder_config(p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
  v_salon public.salons%rowtype;
  v_template text := nullif(trim(coalesce(p_config ->> 'template', '')), '');
  v_hours integer;
  v_channel text := coalesce(nullif(trim(p_config ->> 'channel'), ''), 'manual');
  v_normalized jsonb;
begin
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    raise exception 'Configuração de lembretes inválida.' using errcode = '22023';
  end if;

  v_hours := case
    when (p_config ->> 'hoursBefore') ~ '^[0-9]+$'
         and (p_config ->> 'hoursBefore')::integer in (0, 1, 2, 3, 6)
      then (p_config ->> 'hoursBefore')::integer else 2 end;

  if v_channel not in ('manual', 'qr', 'api_oficial') then
    raise exception 'Canal de lembrete inválido: %', v_channel using errcode = '22023';
  end if;

  select s.* into v_salon from public.salons s where s.id::text = v_salon_id;

  -- API oficial só no plano top (Premium/Personalizado).
  if v_channel = 'api_oficial'
     and not public.lume_salon_has_feature(v_salon, 'lembretes_api_oficial') then
    raise exception 'Lembrete via API oficial do WhatsApp está no Premium e no Personalizado.'
      using errcode = '42501';
  end if;

  -- QR só depois do aceite consciente do risco de bloqueio.
  if v_channel = 'qr' and not exists (
    select 1 from public.lembrete_aceite_qr a where a.salon_id = v_salon_id
  ) then
    raise exception 'Para conectar por QR, aceite antes o aviso de risco de bloqueio do número.'
      using errcode = '42501';
  end if;

  v_normalized := jsonb_build_object(
    'channel', v_channel,
    'enabled', case when jsonb_typeof(p_config -> 'enabled') = 'boolean'
                    then (p_config ->> 'enabled')::boolean else true end,
    'dayBefore', case when jsonb_typeof(p_config -> 'dayBefore') = 'boolean'
                      then (p_config ->> 'dayBefore')::boolean else true end,
    'hoursBefore', v_hours,
    'template', coalesce(
      left(v_template, 1000),
      'Olá, {cliente}! Passando para lembrar do seu horário no {estudio}: {servico}, {dia} às {horario}. Se precisar remarcar, é só responder aqui. Te esperamos!'
    )
  );

  update public.salons
  set lembretes_config = v_normalized
  where id::text = v_salon_id;

  return v_normalized;
end;
$$;

revoke all on function public.set_salon_reminder_config(jsonb) from public;
grant execute on function public.set_salon_reminder_config(jsonb) to authenticated;

create or replace function public.list_salon_reminders()
returns table (agendamento_id text, tipo text, canal text, enviado_em timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
begin
  return query
  select l.agendamento_id, l.tipo, l.canal, l.enviado_em
  from public.lembretes l
  where l.salon_id = v_salon_id
    and l.enviado_em > now() - interval '30 days'
  order by l.enviado_em desc;
end;
$$;

revoke all on function public.list_salon_reminders() from public;
grant execute on function public.list_salon_reminders() to authenticated;

create or replace function public.mark_reminder_sent(
  p_agendamento_id text,
  p_tipo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
begin
  if p_tipo not in ('dia_anterior', 'horas_antes') then
    raise exception 'Tipo de lembrete inválido: %', p_tipo using errcode = '22023';
  end if;

  -- Só registra lembrete de agendamento do próprio estúdio.
  if not exists (
    select 1
    from public.agendamentos a
    where (to_jsonb(a) ->> 'id') = p_agendamento_id
      and (to_jsonb(a) ->> 'salon_id') = v_salon_id
  ) then
    raise exception 'Agendamento não encontrado neste estúdio.' using errcode = 'P0002';
  end if;

  insert into public.lembretes (salon_id, agendamento_id, tipo, canal)
  values (v_salon_id, p_agendamento_id, p_tipo, 'whatsapp_manual')
  on conflict (salon_id, agendamento_id, tipo) do nothing;

  return true;
end;
$$;

revoke all on function public.mark_reminder_sent(text, text) from public;
grant execute on function public.mark_reminder_sent(text, text) to authenticated;

create or replace function public.unmark_reminder_sent(
  p_agendamento_id text,
  p_tipo text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
begin
  delete from public.lembretes
  where salon_id = v_salon_id
    and agendamento_id = p_agendamento_id
    and tipo = p_tipo;
  return found;
end;
$$;

revoke all on function public.unmark_reminder_sent(text, text) from public;
grant execute on function public.unmark_reminder_sent(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Aceite do risco do QR + fila de envio automático (preparada)
-- ----------------------------------------------------------------------------
create table if not exists public.lembrete_aceite_qr (
  salon_id text primary key,
  aceito_por uuid,
  versao_aviso text not null default 'qr-risco-v1',
  aceito_em timestamptz not null default now()
);

comment on table public.lembrete_aceite_qr is
  'Aceite consciente do risco de bloqueio ao conectar o WhatsApp da dona por QR Code (conexão não oficial).';

alter table public.lembrete_aceite_qr enable row level security;
revoke all on table public.lembrete_aceite_qr from anon, authenticated;

create table if not exists public.lembrete_fila (
  id text primary key default gen_random_uuid()::text,
  salon_id text not null,
  agendamento_id text not null,
  tipo text not null check (tipo in ('dia_anterior', 'horas_antes')),
  canal text not null check (canal in ('qr', 'api_oficial')),
  telefone text not null,
  mensagem text not null,
  agendado_para timestamptz not null default now(),
  status text not null default 'pendente'
    check (status in ('pendente', 'enviado', 'erro', 'pausado', 'cancelado')),
  tentativas integer not null default 0,
  erro text,
  criado_em timestamptz not null default now(),
  unique (salon_id, agendamento_id, tipo, canal)
);

comment on table public.lembrete_fila is
  'Fila de lembretes automáticos (QR ou API oficial). O trabalhador que envia roda fora da Vercel (VPS Evolution API ou Edge Function + agendador); sem ele, os jobs ficam pendentes/pausados e nada sai.';

alter table public.lembrete_fila enable row level security;
revoke all on table public.lembrete_fila from anon, authenticated;

create or replace function public.accept_reminder_qr_risk(p_versao_aviso text default 'qr-risco-v1')
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
  v_aceito_em timestamptz;
begin
  insert into public.lembrete_aceite_qr (salon_id, aceito_por, versao_aviso)
  values (v_salon_id, auth.uid(), coalesce(nullif(trim(p_versao_aviso), ''), 'qr-risco-v1'))
  on conflict (salon_id) do update
    set aceito_por = excluded.aceito_por,
        versao_aviso = excluded.versao_aviso,
        aceito_em = now()
  returning aceito_em into v_aceito_em;
  return v_aceito_em;
end;
$$;

revoke all on function public.accept_reminder_qr_risk(text) from public;
grant execute on function public.accept_reminder_qr_risk(text) to authenticated;

create or replace function public.get_reminder_qr_acceptance()
returns timestamptz
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
  v_aceito_em timestamptz;
begin
  select a.aceito_em into v_aceito_em
  from public.lembrete_aceite_qr a
  where a.salon_id = v_salon_id;
  return v_aceito_em;
end;
$$;

revoke all on function public.get_reminder_qr_acceptance() from public;
grant execute on function public.get_reminder_qr_acceptance() to authenticated;

-- Enfileira lembretes automáticos já calculados e protegidos pelo
-- frontend (horário comercial/limite/pausa viram status pausado).
-- Valida plano do canal, aceite do QR e agendamento do próprio estúdio.
create or replace function public.enqueue_reminders(p_jobs jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_salon_id text := public.lume_own_salon_id_for_reminders();
  v_salon public.salons%rowtype;
  v_job jsonb;
  v_inserted integer := 0;
  v_count integer;
begin
  if p_jobs is null or jsonb_typeof(p_jobs) <> 'array' then
    raise exception 'Fila de lembretes inválida.' using errcode = '22023';
  end if;

  select s.* into v_salon from public.salons s where s.id::text = v_salon_id;

  for v_job in select * from jsonb_array_elements(p_jobs) loop
    if (v_job ->> 'canal') not in ('qr', 'api_oficial')
       or (v_job ->> 'tipo') not in ('dia_anterior', 'horas_antes') then
      raise exception 'Job de lembrete inválido.' using errcode = '22023';
    end if;
    if (v_job ->> 'canal') = 'api_oficial'
       and not public.lume_salon_has_feature(v_salon, 'lembretes_api_oficial') then
      raise exception 'API oficial só no Premium e no Personalizado.' using errcode = '42501';
    end if;
    if (v_job ->> 'canal') = 'qr' and not exists (
      select 1 from public.lembrete_aceite_qr a where a.salon_id = v_salon_id
    ) then
      raise exception 'Aceite do risco do QR não registrado.' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.agendamentos a
      where (to_jsonb(a) ->> 'id') = (v_job ->> 'agendamento_id')
        and (to_jsonb(a) ->> 'salon_id') = v_salon_id
        and lower(coalesce(to_jsonb(a) ->> 'status', '')) <> 'cancelado'
    ) then
      continue; -- cancelado ou de outro estúdio: não enfileira
    end if;

    insert into public.lembrete_fila
      (salon_id, agendamento_id, tipo, canal, telefone, mensagem, agendado_para, status, erro)
    values (
      v_salon_id,
      v_job ->> 'agendamento_id',
      v_job ->> 'tipo',
      v_job ->> 'canal',
      left(coalesce(v_job ->> 'telefone', ''), 30),
      left(coalesce(v_job ->> 'mensagem', ''), 1000),
      coalesce((v_job ->> 'agendado_para')::timestamptz, now()),
      case when (v_job ->> 'status') = 'pausado' then 'pausado' else 'pendente' end,
      nullif(v_job ->> 'motivo', '')
    )
    on conflict (salon_id, agendamento_id, tipo, canal) do nothing;
    get diagnostics v_count = row_count;
    v_inserted := v_inserted + v_count;
  end loop;

  return v_inserted;
end;
$$;

revoke all on function public.enqueue_reminders(jsonb) from public;
grant execute on function public.enqueue_reminders(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Conferência (rodar manualmente depois de aplicar)
-- ----------------------------------------------------------------------------
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'salons'
--    and column_name = 'lembretes_config';
-- select proname from pg_proc
--  where pronamespace = 'public'::regnamespace
--    and proname in ('set_salon_reminder_config', 'list_salon_reminders',
--                    'mark_reminder_sent', 'unmark_reminder_sent');
