import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNtfyNotification, normalizeWhatsApp, validateSignupPayload } from '../api/notify-signup.js';

test('normaliza WhatsApp com DDD para wa.me com DDI 55', () => {
  assert.equal(normalizeWhatsApp('(11) 98765-4321'), '5511987654321');
  assert.equal(normalizeWhatsApp('11987654321'), '5511987654321');
  assert.equal(normalizeWhatsApp('+55 11 98765-4321'), '5511987654321');
  assert.equal(normalizeWhatsApp('123'), null);
  assert.equal(normalizeWhatsApp(''), null);
});

test('valida payload de cadastro e rejeita campos fora do esperado', () => {
  const ok = validateSignupPayload({
    studioName: 'Studio Teste',
    ownerName: 'Maria Silva',
    phone: '(11) 98765-4321',
    plan: 'pro',
    segment: 'sobrancelha',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.whatsapp, '5511987654321');

  assert.equal(validateSignupPayload(null).ok, false);
  assert.equal(validateSignupPayload({ studioName: 'X', phone: '11987654321', plan: 'pro' }).ok, false);
  assert.equal(
    validateSignupPayload({ studioName: 'Studio', phone: '11987654321', plan: 'gratis' }).ok,
    false
  );
  assert.equal(
    validateSignupPayload({ studioName: 'Studio', phone: '11987654321', plan: 'pro', segment: 'x' }).ok,
    false
  );
  assert.equal(
    validateSignupPayload({ studioName: 'Studio', phone: 'abc', plan: 'pro' }).ok,
    false
  );
});

test('notificação traz estúdio, dona, plano, área e toque abre o WhatsApp', () => {
  const { data } = validateSignupPayload({
    studioName: 'Studio Teste',
    ownerName: 'Maria Silva',
    phone: '(11) 98765-4321',
    plan: 'premium',
    segment: 'unhas',
  });
  const notification = buildNtfyNotification(data, 'topico-secreto-de-teste');

  assert.equal(notification.topic, 'topico-secreto-de-teste');
  assert.match(notification.title, /Studio Teste/);
  assert.match(notification.message, /Dona: Maria Silva/);
  assert.match(notification.message, /Premium/);
  assert.match(notification.message, /Unhas \/ manicure/);
  assert.match(notification.message, /\+5511987654321/);
  assert.ok(notification.click.startsWith('https://wa.me/5511987654321?text='));
  assert.equal(notification.actions[0].url, notification.click);
  // Nada de e-mail/senha na notificação.
  assert.doesNotMatch(JSON.stringify(notification), /@|senha/i);
});
