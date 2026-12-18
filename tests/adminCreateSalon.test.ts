import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCreateSalonPayload,
  buildCreatedSalonWhatsAppMessage,
  computeTrialEndsAt,
  computeTrialEndsAtIso,
  createSalonPlanLabel,
  createdSalonWhatsAppUrl,
  validateCreateSalonForm,
  whatsAppWaNumber,
  type CreateSalonFormInput,
} from '../src/lib/adminCreateSalon.ts';

function validInput(partial: Partial<CreateSalonFormInput> = {}): CreateSalonFormInput {
  return {
    studioName: 'Loucas por Esmaltes',
    ownerName: 'Maria Silva',
    email: 'maria@loucas.com.br',
    whatsapp: '(11) 99196-2830',
    plan: 'personalizado',
    trialDays: 7,
    ...partial,
  };
}

test('formulário válido não retorna erro', () => {
  assert.equal(validateCreateSalonForm(validInput()), null);
  assert.equal(validateCreateSalonForm(validInput({ plan: 'basico', trialDays: 1 })), null);
  assert.equal(validateCreateSalonForm(validInput({ trialDays: 90 })), null);
});

test('formulário exige estúdio, responsável, e-mail e WhatsApp válidos', () => {
  assert.match(validateCreateSalonForm(validInput({ studioName: ' ' })) ?? '', /nome do estúdio/);
  assert.match(validateCreateSalonForm(validInput({ ownerName: 'A' })) ?? '', /responsável/);
  assert.match(validateCreateSalonForm(validInput({ email: 'maria@' })) ?? '', /e-mail válido/);
  assert.match(validateCreateSalonForm(validInput({ email: 'sem-arroba.com' })) ?? '', /e-mail válido/);
  assert.match(validateCreateSalonForm(validInput({ whatsapp: '1199' })) ?? '', /WhatsApp/);
  assert.match(validateCreateSalonForm(validInput({ whatsapp: '' })) ?? '', /WhatsApp/);
});

test('formulário valida plano e dias de teste', () => {
  assert.match(
    validateCreateSalonForm(validInput({ plan: 'gold' as never })) ?? '',
    /plano válido/
  );
  assert.match(validateCreateSalonForm(validInput({ trialDays: 0 })) ?? '', /dias de teste/);
  assert.match(validateCreateSalonForm(validInput({ trialDays: 91 })) ?? '', /dias de teste/);
  assert.match(validateCreateSalonForm(validInput({ trialDays: 7.5 })) ?? '', /dias de teste/);
  assert.match(validateCreateSalonForm(validInput({ trialDays: Number.NaN })) ?? '', /dias de teste/);
});

test('payload normaliza espaços e e-mail em minúsculas', () => {
  const payload = buildCreateSalonPayload(
    validInput({
      studioName: '  Loucas por Esmaltes  ',
      ownerName: '  Maria Silva ',
      email: '  MARIA@Loucas.com.br ',
      whatsapp: ' (11) 99196-2830 ',
    })
  );
  assert.deepEqual(payload, {
    studioName: 'Loucas por Esmaltes',
    ownerName: 'Maria Silva',
    email: 'maria@loucas.com.br',
    whatsapp: '(11) 99196-2830',
    plan: 'personalizado',
    trialDays: 7,
  });
});

test('fim do teste segue a regra do start_trial (fim do 7º dia em São Paulo)', () => {
  // Cadastro em 11/12/2026 12:00 em São Paulo (15:00 UTC), 7 dias:
  // termina 18/12/2026 23:59:59 -03:00 = 19/12/2026 02:59:59 UTC.
  const endsAt = computeTrialEndsAt(7, new Date('2026-12-11T15:00:00.000Z'));
  assert.equal(endsAt.toISOString(), '2026-12-19T02:59:59.000Z');
  assert.equal(
    computeTrialEndsAtIso(7, new Date('2026-12-11T15:00:00.000Z')),
    '2026-12-19T02:59:59.000Z'
  );

  // 1 dia: termina no fim do dia seguinte em São Paulo.
  assert.equal(
    computeTrialEndsAtIso(1, new Date('2026-12-11T15:00:00.000Z')),
    '2026-12-13T02:59:59.000Z'
  );

  // 30 dias a partir de 11/12: 10/01/2027 23:59:59 em São Paulo.
  assert.equal(
    computeTrialEndsAtIso(30, new Date('2026-12-11T15:00:00.000Z')),
    '2027-01-11T02:59:59.000Z'
  );
});

test('fim do teste usa a data de São Paulo, não a de UTC', () => {
  // 19/12 02:30 UTC ainda é 18/12 23:30 em São Paulo: o "hoje" é 18/12,
  // então 7 dias terminam no fim de 25/12 em São Paulo.
  assert.equal(
    computeTrialEndsAtIso(7, new Date('2026-12-19T02:30:00.000Z')),
    '2026-12-26T02:59:59.000Z'
  );
});

test('número do wa.me ganha o 55 quando vem só com DDD', () => {
  assert.equal(whatsAppWaNumber('(11) 99196-2830'), '5511991962830');
  assert.equal(whatsAppWaNumber('11 3456-7890'), '551134567890');
  assert.equal(whatsAppWaNumber('+55 11 99196-2830'), '5511991962830');
  assert.equal(whatsAppWaNumber('5511991962830'), '5511991962830');
});

test('mensagem pronta traz link, plano e data final do teste', () => {
  const message = buildCreatedSalonWhatsAppMessage({
    ownerName: 'Maria Silva',
    studioName: 'Loucas por Esmaltes',
    plan: 'personalizado',
    trialDays: 7,
    trialEndsAt: new Date('2026-12-19T02:59:59.000Z'),
    accessLink: 'https://exemplo.supabase.co/auth/v1/verify?token=abc&type=invite',
  });

  assert.ok(message.includes('Olá, Maria!'));
  assert.ok(message.includes('Loucas por Esmaltes'));
  assert.ok(message.includes('plano Personalizado'));
  assert.ok(message.includes('7 dias de teste'));
  assert.ok(message.includes('18/12/2026'));
  assert.ok(
    message.includes('https://exemplo.supabase.co/auth/v1/verify?token=abc&type=invite')
  );
  // Termos proibidos pelo Bruno na copy do Lume.
  assert.ok(!message.toLowerCase().includes('sem cartão'));
  assert.ok(!message.toLowerCase().includes('anti-falta'));
});

test('URL de envio abre o WhatsApp da responsável com a mensagem', () => {
  const url = createdSalonWhatsAppUrl('(11) 99196-2830', 'Olá! Sua conta foi criada.');
  assert.ok(url.startsWith('https://wa.me/5511991962830?text='));
  assert.ok(decodeURIComponent(url).includes('Olá! Sua conta foi criada.'));
});

test('rótulo do plano no formulário do admin', () => {
  assert.equal(createSalonPlanLabel('personalizado'), 'Personalizado — Sob consulta');
  assert.equal(createSalonPlanLabel('premium'), 'Premium — R$ 149/mês');
  assert.equal(createSalonPlanLabel('basico'), 'Básico — R$ 49/mês');
});
