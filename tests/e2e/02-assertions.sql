-- E2E: estúdios de teste (dados fictícios) exercitando as migrações reais.
-- Qualquer assert que falhar levanta exceção e o psql sai com erro
-- (rodar com ON_ERROR_STOP=1).

\set ON_ERROR_STOP on

-- Usuárias fictícias
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'teste-pro@exemplo.invalid'),
  ('22222222-2222-2222-2222-222222222222', 'teste-basico@exemplo.invalid'),
  ('33333333-3333-3333-3333-333333333333', 'teste-premium@exemplo.invalid'),
  ('44444444-4444-4444-4444-444444444444', 'teste-admin@exemplo.invalid');

-- 1) Teste grátis Pro criado pela RPC real
select set_config('test.uid', '11111111-1111-1111-1111-111111111111', false);
do $$
declare
  v record;
begin
  select * into v from public.start_trial(
    'Estúdio Teste Amarok', '11999990000', 'pro', 'unhas'
  );
  if v.salon_slug <> 'estudio-teste-amarok' then
    raise exception 'FALHOU slug do teste: %', v.salon_slug;
  end if;
  if v.trial_ends_at <= now() then
    raise exception 'FALHOU trial_ends_at no passado';
  end if;
  raise notice 'PASS start_trial cria salao em teste Pro';
end;
$$;

-- Serviço de 60 min no estúdio em teste
insert into public.servicos (id, salon_id, name, nome, category, price, preco, durationminutes, active)
select 'srv-teste-60', id, 'Serviço Teste', 'Serviço Teste', 'unhas', 80, 80, 60, true
from public.salons where slug = 'estudio-teste-amarok';

-- 2) Horários: seg–sex 8h–19h pausa 12h–13h, sáb 9h–14h, dom fechado, respiro 15
do $$
declare
  v_config jsonb := jsonb_build_object(
    'days', jsonb_build_object(
      'seg', jsonb_build_object('open', true, 'opensAt', '08:00', 'closesAt', '19:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'ter', jsonb_build_object('open', true, 'opensAt', '08:00', 'closesAt', '19:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'qua', jsonb_build_object('open', true, 'opensAt', '08:00', 'closesAt', '19:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'qui', jsonb_build_object('open', true, 'opensAt', '08:00', 'closesAt', '19:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'sex', jsonb_build_object('open', true, 'opensAt', '08:00', 'closesAt', '19:00', 'breakStart', '12:00', 'breakEnd', '13:00'),
      'sab', jsonb_build_object('open', true, 'opensAt', '09:00', 'closesAt', '14:00', 'breakStart', null, 'breakEnd', null),
      'dom', jsonb_build_object('open', false, 'opensAt', '09:00', 'closesAt', '18:00', 'breakStart', null, 'breakEnd', null)
    ),
    'slotIntervalMinutes', 30,
    'bufferMinutes', 15
  );
  v_saved jsonb;
  v_public jsonb;
begin
  v_saved := public.set_salon_working_hours(v_config);
  if (v_saved -> 'days' -> 'dom' ->> 'open')::boolean is not false then
    raise exception 'FALHOU domingo deveria estar fechado';
  end if;
  v_public := public.public_salon_working_hours('estudio-teste-amarok');
  if (v_public ->> 'bufferMinutes')::integer <> 15 then
    raise exception 'FALHOU leitura publica dos horarios';
  end if;
  raise notice 'PASS horarios salvos e lidos pelo portal';
end;
$$;

-- 3) Agendamento público respeita funcionamento/conflito/respiro
do $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_monday date := v_today + (case when ((1 - extract(isodow from v_today)::integer + 7) % 7) = 0
                                  then 7 else ((1 - extract(isodow from v_today)::integer + 7) % 7) end);
  v_sunday date := v_today + (case when ((7 - extract(isodow from v_today)::integer + 7) % 7) = 0
                                  then 7 else ((7 - extract(isodow from v_today)::integer + 7) % 7) end);
  v_result record;
begin
  -- domingo fechado
  begin
    perform * from public.public_book_appointment(
      'estudio-teste-amarok', 'Cliente Teste', '11988887777',
      array['srv-teste-60'], v_sunday::text, '10:00', '');
    raise exception 'FALHOU domingo fechado aceitou agendamento';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- pausa do almoço
  begin
    perform * from public.public_book_appointment(
      'estudio-teste-amarok', 'Cliente Teste', '11988887777',
      array['srv-teste-60'], v_monday::text, '12:30', '');
    raise exception 'FALHOU pausa aceitou agendamento';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- serviço longo terminando depois do fechamento (18:30 + 60min > 19h)
  begin
    perform * from public.public_book_appointment(
      'estudio-teste-amarok', 'Cliente Teste', '11988887777',
      array['srv-teste-60'], v_monday::text, '18:30', '');
    raise exception 'FALHOU fim do dia aceitou servico que passa do fechamento';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- horário válido segunda 09:00 (termina 10:00)
  select * into v_result from public.public_book_appointment(
    'estudio-teste-amarok', 'Cliente Teste', '11988887777',
    array['srv-teste-60'], v_monday::text, '09:00', '');
  if v_result.appointment_id is null then
    raise exception 'FALHOU agendamento valido nao gravou';
  end if;

  -- sobreposição com respiro: 10:00 ainda está no respiro (termina 10:00 + 15)
  begin
    perform * from public.public_book_appointment(
      'estudio-teste-amarok', 'Outra Cliente Teste', '11977776666',
      array['srv-teste-60'], v_monday::text, '10:00', '');
    raise exception 'FALHOU respiro nao bloqueou 10:00';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- 10:15 já pode (termina 11:15, antes da pausa)
  select * into v_result from public.public_book_appointment(
    'estudio-teste-amarok', 'Outra Cliente Teste', '11977776666',
    array['srv-teste-60'], v_monday::text, '10:15', '');
  if v_result.appointment_id is null then
    raise exception 'FALHOU 10:15 deveria agendar';
  end if;

  raise notice 'PASS agendamento publico: fechado/pausa/fim-do-dia/conflito/respiro';
end;
$$;

-- 4) Planos: Básico sem portal/financeiro; Pro com financeiro sem Google;
--    Premium com tudo
insert into public.salons (id, slug, nome, name, owner_id, plano, plano_assinatura, plan, status_assinatura, status)
values
  ('salao-basico-teste', 'basico-teste', 'Básico Teste', 'Básico Teste',
   '22222222-2222-2222-2222-222222222222', 'basico', 'basico', 'basico', 'ativo', 'ativo'),
  ('salao-premium-teste', 'premium-teste', 'Premium Teste', 'Premium Teste',
   '33333333-3333-3333-3333-333333333333', 'premium', 'premium', 'premium', 'ativo', 'ativo');
insert into public.profiles (id, salon_id, role) values
  ('22222222-2222-2222-2222-222222222222', 'salao-basico-teste', 'owner'),
  ('33333333-3333-3333-3333-333333333333', 'salao-premium-teste', 'owner'),
  ('44444444-4444-4444-4444-444444444444', null, 'superadmin')
on conflict (id) do update set salon_id = excluded.salon_id, role = excluded.role;
insert into public.servicos (id, salon_id, name, nome, category, price, preco, durationminutes, active)
values ('srv-basico-60', 'salao-basico-teste', 'Serviço Teste', 'Serviço Teste', 'unhas', 80, 80, 60, true);

do $$
declare
  v_count integer;
  v_tomorrow text := ((now() at time zone 'America/Sao_Paulo')::date + 1)::text;
begin
  if public.public_salon_plan('basico-teste') <> 'basico' then
    raise exception 'FALHOU public_salon_plan basico';
  end if;
  select count(*) into v_count from public.public_salon_services('basico-teste');
  if v_count <> 0 then
    raise exception 'FALHOU basico expos servicos no portal';
  end if;
  begin
    perform * from public.public_book_appointment(
      'basico-teste', 'Cliente Teste', '11988887777',
      array['srv-basico-60'], v_tomorrow, '10:00', '');
    raise exception 'FALHOU basico aceitou agendamento online';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  raise notice 'PASS basico sem portal da cliente no banco';
end;
$$;

select set_config('test.uid', '22222222-2222-2222-2222-222222222222', false);
do $$
begin
  if public.lume_current_salon_has_feature('financeiro') then
    raise exception 'FALHOU basico com financeiro';
  end if;
  if not public.lume_current_salon_has_feature('agenda') then
    raise exception 'FALHOU basico sem agenda';
  end if;
  raise notice 'PASS gating basico';
end;
$$;

select set_config('test.uid', '11111111-1111-1111-1111-111111111111', false);
do $$
begin
  if not public.lume_current_salon_has_feature('financeiro') then
    raise exception 'FALHOU pro (teste) sem financeiro';
  end if;
  if public.lume_current_salon_has_feature('google_avaliacoes') then
    raise exception 'FALHOU pro com google';
  end if;
  if public.lume_current_salon_has_feature('lembretes_api_oficial') then
    raise exception 'FALHOU pro com api oficial';
  end if;
  if not public.lume_current_salon_has_feature('lembretes_qr') then
    raise exception 'FALHOU pro sem qr';
  end if;
  raise notice 'PASS gating pro em teste segue o plano escolhido';
end;
$$;

select set_config('test.uid', '33333333-3333-3333-3333-333333333333', false);
do $$
begin
  if not public.lume_current_salon_has_feature('google_avaliacoes') then
    raise exception 'FALHOU premium sem google';
  end if;
  if not public.lume_current_salon_has_feature('simulador') then
    raise exception 'FALHOU premium sem simulador';
  end if;
  if not public.lume_current_salon_has_feature('lembretes_api_oficial') then
    raise exception 'FALHOU premium sem api oficial';
  end if;
  raise notice 'PASS gating premium';
end;
$$;

-- Políticas RLS por plano criadas
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from pg_policy where polname like 'plano_%';
  if v_count <> 3 then
    raise exception 'FALHOU politicas RLS por plano: %', v_count;
  end if;
  raise notice 'PASS RLS restritiva por plano (3 politicas)';
end;
$$;

-- 5) Personalizado: superadmin define, acesso a tudo, Asaas não rebaixa
select set_config('test.uid', '44444444-4444-4444-4444-444444444444', false);
do $$
begin
  perform public.admin_set_salon_plan('salao-basico-teste', 'personalizado');
  raise notice 'PASS superadmin colocou salao no personalizado';
end;
$$;

select set_config('test.uid', '22222222-2222-2222-2222-222222222222', false);
do $$
declare
  v_result record;
begin
  if not public.lume_current_salon_has_feature('financeiro')
     or not public.lume_current_salon_has_feature('google_avaliacoes')
     or not public.lume_current_salon_has_feature('lembretes_api_oficial') then
    raise exception 'FALHOU personalizado sem acesso total';
  end if;
  select * into v_result from public.asaas_provision_salon(
    '22222222-2222-2222-2222-222222222222',
    'Básico Teste', 'teste-basico@exemplo.invalid', 'basico-teste', 'pro'
  );
  if (select plano from public.salons where id = 'salao-basico-teste') <> 'personalizado' then
    raise exception 'FALHOU asaas rebaixou personalizado';
  end if;
  raise notice 'PASS personalizado acessa tudo e pagamento nao rebaixa';
end;
$$;

-- Volta o salão de teste para Básico para exercitar a trava de lembretes
select set_config('test.uid', '44444444-4444-4444-4444-444444444444', false);
select public.admin_set_salon_plan('salao-basico-teste', 'basico');

-- 6) Lembretes: config, registro sem duplicar, desfazer, trava por plano
select set_config('test.uid', '11111111-1111-1111-1111-111111111111', false);
do $$
declare
  v_appointment_id text;
  v_count integer;
  v_config jsonb;
begin
  v_config := public.set_salon_reminder_config(jsonb_build_object(
    'enabled', true, 'channel', 'manual', 'dayBefore', true,
    'hoursBefore', 2, 'template', 'Oi {cliente}, {dia} {horario} no {estudio}'
  ));
  if (v_config ->> 'channel') <> 'manual' then
    raise exception 'FALHOU config de lembretes';
  end if;

  select a.id into v_appointment_id
  from public.agendamentos a
  join public.salons s on s.id = a.salon_id
  where s.slug = 'estudio-teste-amarok'
  order by a.created_at nulls last
  limit 1;

  perform public.mark_reminder_sent(v_appointment_id, 'dia_anterior');
  perform public.mark_reminder_sent(v_appointment_id, 'dia_anterior');
  select count(*) into v_count from public.list_salon_reminders();
  if v_count <> 1 then
    raise exception 'FALHOU lembrete duplicou: %', v_count;
  end if;

  perform public.unmark_reminder_sent(v_appointment_id, 'dia_anterior');
  select count(*) into v_count from public.list_salon_reminders();
  if v_count <> 0 then
    raise exception 'FALHOU desfazer lembrete';
  end if;
  raise notice 'PASS lembretes: config, registro idempotente, desfazer';
end;
$$;

-- QR exige aceite; API oficial exige Premium
do $$
begin
  begin
    perform public.set_salon_reminder_config(jsonb_build_object('channel', 'qr'));
    raise exception 'FALHOU qr sem aceite';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  begin
    perform public.set_salon_reminder_config(jsonb_build_object('channel', 'api_oficial'));
    raise exception 'FALHOU api oficial no pro';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  perform public.accept_reminder_qr_risk('qr-risco-v1');
  if public.get_reminder_qr_acceptance() is null then
    raise exception 'FALHOU aceite do qr nao registrado';
  end if;
  perform public.set_salon_reminder_config(jsonb_build_object('channel', 'qr'));
  raise notice 'PASS qr exige aceite registrado; api oficial barrada no pro';
end;
$$;

-- Fila automática: enfileira uma vez, não duplica, cancelado não entra
do $$
declare
  v_appointment_id text;
  v_inserted integer;
begin
  select a.id into v_appointment_id
  from public.agendamentos a
  join public.salons s on s.id = a.salon_id
  where s.slug = 'estudio-teste-amarok'
  limit 1;

  v_inserted := public.enqueue_reminders(jsonb_build_array(jsonb_build_object(
    'agendamento_id', v_appointment_id, 'tipo', 'dia_anterior', 'canal', 'qr',
    'telefone', '11988887777', 'mensagem', 'Lembrete teste',
    'status', 'pendente'
  )));
  if v_inserted <> 1 then
    raise exception 'FALHOU enqueue inseriu %', v_inserted;
  end if;
  v_inserted := public.enqueue_reminders(jsonb_build_array(jsonb_build_object(
    'agendamento_id', v_appointment_id, 'tipo', 'dia_anterior', 'canal', 'qr',
    'telefone', '11988887777', 'mensagem', 'Lembrete teste',
    'status', 'pendente'
  )));
  if v_inserted <> 0 then
    raise exception 'FALHOU enqueue duplicou';
  end if;
  raise notice 'PASS fila automatica sem duplicar';
end;
$$;

-- Básico não usa lembretes
select set_config('test.uid', '22222222-2222-2222-2222-222222222222', false);
do $$
begin
  begin
    perform public.set_salon_reminder_config(jsonb_build_object('channel', 'manual'));
    raise exception 'FALHOU basico configurou lembretes';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  raise notice 'PASS basico sem lembretes no banco';
end;
$$;

-- 7) Portal anônimo (correção 11/12): serviço gravado só nas colunas pt
--    (nome/preco/duracao_minutos/ativo, como no banco real) aparece para
--    anon, agenda até a confirmação, conflito barra e anon não lê tabela.
insert into public.servicos (id, salon_id, nome, preco, duracao_minutos, ativo)
select 'srv-pt-45', id, 'Serviço Só PT', 55, 45, true
from public.salons where slug = 'estudio-teste-amarok';

set role anon;
do $$
declare
  v_count integer;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_monday date := v_today + (case when ((1 - extract(isodow from v_today)::integer + 7) % 7) = 0
                                  then 7 else ((1 - extract(isodow from v_today)::integer + 7) % 7) end);
  v_result record;
begin
  select count(*) into v_count
  from public.public_salon_services('estudio-teste-amarok')
  where name = 'Serviço Só PT' and price = 55 and duration_minutes = 45;
  if v_count <> 1 then
    raise exception 'FALHOU anon nao viu servico pt (count=%)', v_count;
  end if;

  select * into v_result from public.public_book_appointment(
    'estudio-teste-amarok', 'Cliente Anonima Teste', '11966665555',
    array['srv-pt-45'], v_monday::text, '14:00', '');
  if v_result.appointment_id is null or v_result.total_price <> 55 then
    raise exception 'FALHOU agendamento anonimo nao gravou';
  end if;

  begin
    perform * from public.public_book_appointment(
      'estudio-teste-amarok', 'Outra Cliente Teste', '11955554444',
      array['srv-pt-45'], v_monday::text, '14:15', '');
    raise exception 'FALHOU conflito nao barrou agendamento anonimo';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  begin
    perform * from public.clientes limit 1;
    raise exception 'FALHOU anon leu tabela clientes direto';
  exception when insufficient_privilege then
    null; -- esperado: anon só usa RPC pública
  end;
  raise notice 'PASS portal anonimo: servicos pt, agendamento, conflito, sem leitura direta';
end;
$$;
reset role;


-- 8) Portal -> agenda (regressão 11/12/2026): o agendamento feito pelo
--    link público tem que aparecer para a dona logada (mesma leitura da
--    Agenda do painel), cancelar no painel libera o horário no portal,
--    agendamento criado no painel ocupa o portal, outra dona não vê e
--    anon não lê a tabela.
create temp table e2e_portal_agenda (appointment_id text, dia text, salon_id text);
grant all on table e2e_portal_agenda to anon, authenticated;
insert into e2e_portal_agenda (dia, salon_id)
select (
  ((now() at time zone 'America/Sao_Paulo')::date
   + (case when ((1 - extract(isodow from (now() at time zone 'America/Sao_Paulo')::date)::integer + 7) % 7) = 0
           then 7
           else ((1 - extract(isodow from (now() at time zone 'America/Sao_Paulo')::date)::integer + 7) % 7) end)
   + 1)::text
), id
from public.salons where slug = 'estudio-teste-amarok';
set role anon;
do $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_monday date := v_today + (case when ((1 - extract(isodow from v_today)::integer + 7) % 7) = 0
                                  then 7 else ((1 - extract(isodow from v_today)::integer + 7) % 7) end);
  v_tuesday date := v_monday + 1;
  v_result record;
begin
  select * into v_result from public.public_book_appointment(
    'estudio-teste-amarok', 'Cliente Portal Agenda', '11944443333',
    array['srv-pt-45'], v_tuesday::text, '09:00', '');
  if v_result.appointment_id is null then
    raise exception 'FALHOU portal nao gravou (secao 8)';
  end if;
  update e2e_portal_agenda set appointment_id = v_result.appointment_id;
  raise notice 'PASS portal gravou para a agenda';
end;
$$;
reset role;

-- Dona logada lê exatamente como a Agenda (select por salon_id)
select set_config('test.uid', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
do $$
declare
  v_row record;
  v_salon_id text;
begin
  select salon_id into v_salon_id from e2e_portal_agenda;
  select a.* into v_row
  from public.agendamentos a
  join e2e_portal_agenda e on e.appointment_id = a.id::text
  where a.salon_id::text = v_salon_id;
  if v_row.id is null then
    raise exception 'FALHOU agendamento do portal nao aparece para a dona';
  end if;
  if v_row.clientname <> 'Cliente Portal Agenda'
     or v_row.time <> '09:00'
     or v_row.date <> (select dia from e2e_portal_agenda)
     or v_row.totalprice <> 55
     or v_row.status <> 'agendado'
     or v_row.servicenames ->> 0 <> 'Serviço Só PT' then
    raise exception 'FALHOU campos da agenda: % % % % % %',
      v_row.clientname, v_row.date, v_row.time, v_row.totalprice,
      v_row.status, v_row.servicenames;
  end if;
  raise notice 'PASS agenda da dona lista o agendamento do portal';
end;
$$;

-- Cancelar no painel (update de status) libera o horário no portal
update public.agendamentos a
set status = 'cancelado'
from e2e_portal_agenda e
where a.id::text = e.appointment_id;
reset role;
set role anon;
do $$
declare
  v_count integer;
  v_dia text := (select dia from e2e_portal_agenda);
  v_result record;
begin
  select count(*) into v_count
  from public.public_salon_busy_slots('estudio-teste-amarok', v_dia)
  where slot_time = '09:00';
  if v_count <> 0 then
    raise exception 'FALHOU cancelado continua ocupando o portal';
  end if;
  -- E dá para reagendar no mesmo horário
  select * into v_result from public.public_book_appointment(
    'estudio-teste-amarok', 'Cliente Portal Agenda', '11944443333',
    array['srv-pt-45'], v_dia, '09:00', '');
  if v_result.appointment_id is null then
    raise exception 'FALHOU reagendar apos cancelar';
  end if;
  update e2e_portal_agenda set appointment_id = v_result.appointment_id;
  raise notice 'PASS cancelar no painel libera e reagenda no portal';
end;
$$;
reset role;

-- Agendamento criado no painel (insert direto da dona, ficha antes)
select set_config('test.uid', '11111111-1111-1111-1111-111111111111', false);
set role authenticated;
do $$
declare
  v_salon_id text;
  v_dia text := (select dia from e2e_portal_agenda);
  v_client_id text := gen_random_uuid()::text;
begin
  select salon_id into v_salon_id from e2e_portal_agenda;
  insert into public.clientes (id, salon_id, name, nome, phone, telefone)
  values (v_client_id, v_salon_id, 'Cliente Painel', 'Cliente Painel',
          '11933332222', '11933332222');
  insert into public.agendamentos (
    id, salon_id, clientid, cliente_id, clientname, clientphone,
    serviceids, servicenames, date, time, data_hora_inicio, data_hora_fim,
    durationminutes, totalprice, valor_total, status, notes,
    paymentmethod, paid
  ) values (
    gen_random_uuid()::text, v_salon_id, v_client_id, v_client_id::uuid,
    'Cliente Painel', '11933332222',
    '["srv-pt-45"]'::jsonb, '["Serviço Só PT"]'::jsonb, v_dia, '11:00',
    ((v_dia || ' 11:00')::timestamp at time zone 'America/Sao_Paulo'),
    ((v_dia || ' 11:45')::timestamp at time zone 'America/Sao_Paulo'),
    45, 55, 55, 'agendado', '', 'pendente', false
  );
  raise notice 'PASS painel gravou agendamento';
end;
$$;
reset role;
set role anon;
do $$
declare
  v_count integer;
  v_dia text := (select dia from e2e_portal_agenda);
begin
  select count(*) into v_count
  from public.public_salon_busy_slots('estudio-teste-amarok', v_dia)
  where slot_time = '11:00';
  if v_count <> 1 then
    raise exception 'FALHOU agendamento do painel nao ocupa o portal';
  end if;
  begin
    perform * from public.agendamentos limit 1;
    raise exception 'FALHOU anon leu agendamentos direto';
  exception when insufficient_privilege then
    null; -- esperado
  end;
  raise notice 'PASS painel ocupa o portal e anon nao le a agenda';
end;
$$;
reset role;

-- Outra dona não enxerga o agendamento deste estúdio
select set_config('test.uid', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.agendamentos a
  join e2e_portal_agenda e on e.appointment_id = a.id::text;
  if v_count <> 0 then
    raise exception 'FALHOU outra dona viu agendamento alheio';
  end if;
  raise notice 'PASS outra dona nao ve a agenda alheia';
end;
$$;
reset role;
drop table e2e_portal_agenda;

select 'E2E OK' as resultado;
