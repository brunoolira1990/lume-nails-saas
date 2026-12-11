import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_REMINDER_CONFIG,
  dueReminders,
  normalizeReminderConfig,
  reminderMessageFor,
} from '../src/lib/reminders.ts';
import type { Appointment } from '../src/types.ts';

// Sexta 11/12/2026, 14:00 local. Amanhã = sábado 12/12.
const NOW = new Date(2026, 11, 11, 14, 0);

function appointment(patch: Partial<Appointment>): Appointment {
  return {
    id: 'apt-1',
    clientId: 'cli-1',
    clientName: 'Cliente Teste',
    clientPhone: '(11) 98765-4321',
    serviceIds: ['srv-1'],
    serviceNames: ['Esmaltação em gel'],
    date: '2026-12-12',
    time: '10:00',
    durationMinutes: 60,
    totalPrice: 80,
    status: 'agendado',
    notes: '',
    paymentMethod: 'pendente',
    paid: false,
    ...patch,
  };
}

test('quem tem horário amanhã entra no lembrete do dia anterior', () => {
  const due = dueReminders([appointment({})], DEFAULT_REMINDER_CONFIG, 'Estúdio Teste', [], NOW);
  assert.equal(due.length, 1);
  assert.equal(due[0].kind, 'dia_anterior');
  assert.ok(due[0].message.includes('Cliente'));
  assert.ok(due[0].message.includes('amanhã'));
  assert.ok(due[0].message.includes('10:00'));
  assert.ok(due[0].whatsappUrl.startsWith('https://wa.me/5511987654321?text='));
});

test('quem tem horário nas próximas 2h entra no lembrete de hoje', () => {
  const due = dueReminders(
    [appointment({ date: '2026-12-11', time: '15:30' })],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [],
    NOW
  );
  assert.equal(due.length, 1);
  assert.equal(due[0].kind, 'horas_antes');
  assert.ok(due[0].message.includes('hoje'));
});

test('fora das janelas não entra (hoje longe, depois de amanhã, já passou)', () => {
  const due = dueReminders(
    [
      appointment({ id: 'a', date: '2026-12-11', time: '18:00' }),
      appointment({ id: 'b', date: '2026-12-14', time: '10:00' }),
      appointment({ id: 'c', date: '2026-12-11', time: '13:00' }),
    ],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [],
    NOW
  );
  assert.deepEqual(due, []);
});

test('cancelado e concluído não recebem lembrete', () => {
  const due = dueReminders(
    [
      appointment({ id: 'a', status: 'cancelado' }),
      appointment({ id: 'b', status: 'concluido' }),
    ],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [],
    NOW
  );
  assert.deepEqual(due, []);
});

test('não duplica: quem já foi lembrado na janela sai da lista', () => {
  const due = dueReminders(
    [appointment({})],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [{ appointmentId: 'apt-1', kind: 'dia_anterior' }],
    NOW
  );
  assert.deepEqual(due, []);
});

test('segundo lembrete no dia continua valendo depois do de amanhã', () => {
  // Lembrou ontem (dia_anterior); hoje, 1h antes, entra o horas_antes.
  const due = dueReminders(
    [appointment({ date: '2026-12-11', time: '15:00' })],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [{ appointmentId: 'apt-1', kind: 'dia_anterior' }],
    NOW
  );
  assert.equal(due.length, 1);
  assert.equal(due[0].kind, 'horas_antes');
});

test('configuração desligada ou janelas desligadas não geram lista', () => {
  const base = [appointment({})];
  assert.deepEqual(
    dueReminders(base, { ...DEFAULT_REMINDER_CONFIG, enabled: false }, 'Estúdio', [], NOW),
    []
  );
  assert.deepEqual(
    dueReminders(
      base,
      { ...DEFAULT_REMINDER_CONFIG, dayBefore: false, hoursBefore: 0 },
      'Estúdio',
      [],
      NOW
    ),
    []
  );
});

test('sem WhatsApp válido não entra na lista', () => {
  const due = dueReminders(
    [appointment({ clientPhone: '123' })],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [],
    NOW
  );
  assert.deepEqual(due, []);
});

test('texto personalizado troca as variáveis', () => {
  const message = reminderMessageFor(
    appointment({}),
    'Estúdio Teste',
    'Oi {cliente}, {servico} {dia} {horario} no {estudio}',
    NOW
  );
  assert.equal(message, 'Oi Cliente, Esmaltação em gel amanhã 10:00 no Estúdio Teste');
});

test('configuração inválida cai para o padrão', () => {
  assert.deepEqual(normalizeReminderConfig(null), DEFAULT_REMINDER_CONFIG);
  const normalized = normalizeReminderConfig({ hoursBefore: 99, template: '  ' });
  assert.equal(normalized.hoursBefore, 2);
  assert.equal(normalized.template, DEFAULT_REMINDER_CONFIG.template);
});

import {
  buildReminderQueue,
  channelAllowedForPlan,
  reminderProviderFor,
} from '../src/lib/reminders.ts';

test('camadas por plano: QR no Pro+, API oficial só Premium/Personalizado', () => {
  assert.equal(channelAllowedForPlan('manual', 'basico'), false);
  assert.equal(channelAllowedForPlan('manual', 'pro'), true);
  assert.equal(channelAllowedForPlan('qr', 'pro'), true);
  assert.equal(channelAllowedForPlan('qr', 'premium'), true);
  assert.equal(channelAllowedForPlan('api_oficial', 'pro'), false);
  assert.equal(channelAllowedForPlan('api_oficial', 'premium'), true);
  assert.equal(channelAllowedForPlan('api_oficial', 'personalizado'), true);
});

test('fila automática respeita horário comercial, limite e pausa em erro', () => {
  const due = dueReminders(
    [appointment({}), appointment({ id: 'apt-2', clientName: 'Outra Cliente' })],
    DEFAULT_REMINDER_CONFIG,
    'Estúdio Teste',
    [],
    NOW
  );
  const queue = buildReminderQueue(due, 'qr', { now: NOW, dailyLimit: 1 });
  assert.equal(queue[0].status, 'pendente');
  assert.equal(queue[1].status, 'pausado');
  assert.ok(queue[1].reason?.includes('Limite'));

  const night = buildReminderQueue(due, 'qr', { now: new Date(2026, 11, 11, 22, 0) });
  assert.ok(night.every((job) => job.status === 'pausado'));
  assert.ok(night[0].reason?.includes('horário comercial'));

  const paused = buildReminderQueue(due, 'api_oficial', { now: NOW, providerPaused: true });
  assert.ok(paused.every((job) => job.status === 'pausado'));
});

test('provedor QR/oficial sem serviço não finge que enviou', async () => {
  const job = buildReminderQueue(
    dueReminders([appointment({})], DEFAULT_REMINDER_CONFIG, 'Estúdio', [], NOW),
    'qr',
    { now: NOW }
  )[0];
  assert.equal(reminderProviderFor('qr').configured, false);
  assert.equal((await reminderProviderFor('qr').send(job)).ok, false);
  assert.equal(reminderProviderFor('api_oficial').configured, false);
  assert.equal((await reminderProviderFor('api_oficial').send(job)).ok, false);
});
