import assert from 'node:assert/strict';
import { test } from 'node:test';
import { friendlySignUpError } from '../src/lib/authErrors';
import { ensureUuid, isUuid, newId } from '../src/lib/ids';

// mapServiceToDb/mapPublicServiceRow vivem em lib/supabase, que lê
// import.meta.env — nos testes puros exercitamos as regras equivalentes
// via ids/authErrors e a forma do payload é coberta pelo E2E SQL.

test('newId gera UUID (banco recusa id de texto)', () => {
  const id = newId();
  assert.equal(isUuid(id), true);
  assert.notEqual(newId(), id);
});

test('ensureUuid repara id local antigo e mantém UUID válido', () => {
  assert.equal(isUuid(ensureUuid('srv-fibra-2a68bf99')), true);
  const valid = '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08';
  assert.equal(ensureUuid(valid), valid);
  assert.equal(isUuid('srv-fibra'), false);
  assert.equal(isUuid('cli-123456'), false);
});

test('cadastro: limite de e-mail mostra a causa real', () => {
  const msg = friendlySignUpError({
    message: 'email rate limit exceeded',
    code: 'over_email_send_rate_limit',
    status: 429,
  });
  assert.match(msg, /limitado|limite|Muitas tentativas/);
  assert.doesNotMatch(msg, /Confira o e-mail e a senha/);
});

test('cadastro: e-mail já cadastrado orienta entrar', () => {
  assert.match(
    friendlySignUpError({ message: 'User already registered' }),
    /já tem cadastro/
  );
  assert.match(
    friendlySignUpError({ message: 'x', code: 'user_already_exists' }),
    /já tem cadastro/
  );
});

test('cadastro: senha fraca e e-mail inválido têm mensagem própria', () => {
  assert.match(
    friendlySignUpError({ message: 'Password should be at least 6 characters' }),
    /senha/
  );
  assert.match(
    friendlySignUpError({ message: 'Unable to validate email address: invalid format' }),
    /e-mail não parece válido/
  );
});

test('cadastro: erro desconhecido mostra a causa original', () => {
  const msg = friendlySignUpError({ message: 'Database error saving new user' });
  assert.match(msg, /Database error saving new user/);
});

// --- Regressão 11/12/2026: portal -> agenda ---
import { isPublicPortalBooking } from '../src/lib/portalBooking';
import {
  mapAppointmentFromDb,
  mapAppointmentToDb,
} from '../src/lib/appointmentMapping';

test('link com slug grava pela RPC mesmo com a dona logada no navegador', () => {
  // A decisão não depende mais da sessão: slug presente = público.
  assert.equal(isPublicPortalBooking('estudio-teste-amarok'), true);
  assert.equal(isPublicPortalBooking('  estudio-teste-amarok  '), true);
  assert.equal(isPublicPortalBooking(''), false);
  assert.equal(isPublicPortalBooking('   '), false);
  assert.equal(isPublicPortalBooking(undefined), false);
  assert.equal(isPublicPortalBooking(null), false);
});

test('linha gravada pela RPC do portal vira agendamento da agenda', () => {
  const apt = mapAppointmentFromDb({
    id: '5d809286-16da-4272-a4e7-bcb3bdc026bf',
    salon_id: '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08',
    cliente_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    clientid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    clientname: 'Cliente Teste',
    clientphone: '11999990001',
    servico_id: '78cfe63b-c2f6-425a-95bb-8321e28fc575',
    serviceids: ['78cfe63b-c2f6-425a-95bb-8321e28fc575'],
    servicenames: ['Remoção Segura'],
    date: '2026-12-12',
    time: '09:30',
    data_hora_inicio: '2026-12-12T12:30:00.000Z',
    data_hora_fim: '2026-12-12T13:10:00.000Z',
    durationminutes: 40,
    totalprice: 30,
    valor_total: 30,
    status: 'agendado',
    notes: '',
    paymentmethod: 'pendente',
    paid: false,
  });
  assert.equal(apt.date, '2026-12-12');
  assert.equal(apt.time, '09:30');
  assert.equal(apt.clientName, 'Cliente Teste');
  assert.deepEqual(apt.serviceNames, ['Remoção Segura']);
  assert.equal(apt.totalPrice, 30);
  assert.equal(apt.status, 'agendado');
  assert.equal(apt.salonId, '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08');
});

test('linha só nas colunas pt: data/hora derivam no fuso do estúdio', () => {
  const apt = mapAppointmentFromDb({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    salon_id: '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08',
    cliente_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    servico_id: '78cfe63b-c2f6-425a-95bb-8321e28fc575',
    data_hora_inicio: '2026-12-12T12:00:00.000Z',
    data_hora_fim: '2026-12-12T12:40:00.000Z',
    valor_total: 30,
    status: 'agendado',
  });
  assert.equal(apt.date, '2026-12-12');
  assert.equal(apt.time, '09:00');
  assert.equal(apt.durationMinutes, 40);
  assert.equal(apt.totalPrice, 30);
  assert.deepEqual(apt.serviceIds, ['78cfe63b-c2f6-425a-95bb-8321e28fc575']);
});

test('painel grava nas duas grafias com cliente_id do agendamento', () => {
  const payload = mapAppointmentToDb(
    {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      salonId: '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08',
      clientId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      clientName: 'Cliente Teste',
      clientPhone: '11999990001',
      serviceIds: ['78cfe63b-c2f6-425a-95bb-8321e28fc575'],
      serviceNames: ['Remoção Segura'],
      date: '2026-12-12',
      time: '09:00',
      durationMinutes: 40,
      totalPrice: 30,
      status: 'cancelado',
      notes: '',
      paymentMethod: 'pendente',
      paid: false,
    },
    '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08'
  );
  assert.equal(payload.cliente_id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.equal(payload.servico_id, '78cfe63b-c2f6-425a-95bb-8321e28fc575');
  assert.equal(payload.valor_total, 30);
  assert.equal(payload.data_hora_inicio, '2026-12-12T12:00:00.000Z');
  assert.equal(payload.data_hora_fim, '2026-12-12T12:40:00.000Z');
  assert.equal(payload.status, 'cancelado');
});
