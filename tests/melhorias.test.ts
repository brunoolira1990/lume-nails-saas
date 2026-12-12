import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canCancelOnline,
  futureAppointmentsForPhone,
  normalizeClientPhone,
  phonesMatch,
} from '../src/lib/myAppointments';
import { portalAreaForSegment, showsNailFeatures } from '../src/lib/portalArea';
import { normalizeReferralCode, referralLink, referralStatusLabel } from '../src/lib/referral';
import { buildTrialNtfyNotification, normalizeTrialSalon, trialAlertKind } from '../api/trial-alerts.js';
import type { Appointment } from '../src/types';

function apt(partial: Partial<Appointment>): Appointment {
  return {
    id: 'a1',
    clientId: 'c1',
    clientName: 'Cliente',
    clientPhone: '(11) 98765-4321',
    serviceIds: [],
    serviceNames: ['Serviço'],
    date: '2026-12-20',
    time: '10:00',
    durationMinutes: 60,
    totalPrice: 80,
    status: 'agendado',
    paid: false,
    ...partial,
  };
}

test('telefone: normaliza +55 e exige igualdade exata', () => {
  assert.equal(normalizeClientPhone('+55 (11) 98765-4321'), '11987654321');
  assert.equal(phonesMatch('11987654321', '+55 11 98765-4321'), true);
  // Pedaço do número NÃO identifica a cliente (privacidade).
  assert.equal(phonesMatch('98765-4321', '(11) 98765-4321'), false);
  assert.equal(phonesMatch('(11) 98765-4321', '(11) 98765-4322'), false);
});

test('meus horários: só futuros, só dela, ordenados', () => {
  const now = new Date('2026-12-12T12:00:00');
  const list = [
    apt({ id: 'passado', date: '2026-12-12', time: '09:00' }),
    apt({ id: 'outra', clientPhone: '(11) 90000-0000', date: '2026-12-13' }),
    apt({ id: 'cancelado', status: 'cancelado', date: '2026-12-13' }),
    apt({ id: 'depois', date: '2026-12-15', time: '14:00' }),
    apt({ id: 'antes', date: '2026-12-13', time: '09:00', status: 'confirmado' }),
  ];
  assert.deepEqual(
    futureAppointmentsForPhone(list, '+55 11 98765-4321', now).map((a) => a.id),
    ['antes', 'depois']
  );
  assert.deepEqual(futureAppointmentsForPhone(list, '987654321', now), []);
});

test('cancelamento online: mínimo de 2 horas', () => {
  const now = new Date('2026-12-12T08:00:00');
  assert.equal(canCancelOnline(apt({ date: '2026-12-12', time: '10:00' }), now), true);
  assert.equal(canCancelOnline(apt({ date: '2026-12-12', time: '09:59' }), now), false);
  assert.equal(
    canCancelOnline(apt({ date: '2026-12-13', time: '10:00', status: 'cancelado' }), now),
    false
  );
});

test('portal por área: não-unhas esconde esmalteca/simulador e adapta textos', () => {
  assert.equal(showsNailFeatures('unhas'), true);
  assert.equal(showsNailFeatures(undefined), true); // estúdio antigo sem segmento
  for (const segment of ['sobrancelha', 'estetica_facial', 'cilios', 'depilacao', 'massagem', 'cabelo', 'maquiagem']) {
    assert.equal(showsNailFeatures(segment), false, segment);
    const area = portalAreaForSegment(segment);
    assert.equal(area.isNails, false);
    assert.doesNotMatch(JSON.stringify(area), /alongamento de unha|esmalte|Nail Art/i, segment);
  }
  assert.match(portalAreaForSegment('sobrancelha').careIntro, /design/i);
});

test('indicação: código, link e status', () => {
  assert.equal(normalizeReferralCode(' lume-ab12cd34 '), 'LUME-AB12CD34');
  assert.equal(normalizeReferralCode('qualquer-coisa'), null);
  assert.equal(normalizeReferralCode(null), null);
  assert.equal(
    referralLink('LUME-AB12CD34', 'https://lume.example/'),
    'https://lume.example/?ref=LUME-AB12CD34'
  );
  assert.match(referralStatusLabel('recompensa_pendente'), /Mês grátis/);
});

test('aviso de trial: faltam 2 dias e vencimento, só em trial', () => {
  const salon = normalizeTrialSalon({
    id: 's1',
    nome: 'Studio Teste',
    plano: 'pro',
    status_assinatura: 'trial',
    trial_ends_at: '2026-12-18T23:59:59-03:00',
    telefone: '(11) 98765-4321',
  });
  assert.equal(trialAlertKind(salon, new Date('2026-12-16T12:00:00-03:00')), 'faltam_2_dias');
  assert.equal(trialAlertKind(salon, new Date('2026-12-17T12:00:00-03:00')), null);
  assert.equal(trialAlertKind(salon, new Date('2026-12-18T09:00:00-03:00')), 'vencimento');
  // Cron falhou um dia: ainda avisa (até 36h depois do fim).
  assert.equal(trialAlertKind(salon, new Date('2026-12-19T09:00:00-03:00')), 'vencimento');
  assert.equal(trialAlertKind(salon, new Date('2026-12-21T09:00:00-03:00')), null);
  assert.equal(
    trialAlertKind({ ...salon, status: 'ativo' }, new Date('2026-12-18T09:00:00-03:00')),
    null
  );
  const notification = buildTrialNtfyNotification(salon, 'faltam_2_dias', 'topico-secreto');
  assert.match(notification.title, /2 dias/);
  assert.match(notification.message, /Studio Teste/);
  assert.match(notification.message, /Pro \(R\$ 89\/mês\)/);
  assert.match(notification.click, /wa\.me\/5511987654321/);
});
