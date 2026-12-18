import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PLAN_FEATURES,
  TRIALABLE_PLANS,
  featuresForPlan,
  hasFeature,
  personalizadoWhatsAppUrl,
  planPriceLabel,
  upgradeWhatsAppUrl,
} from '../src/lib/plans.ts';

test('Básico: agenda/clientes/serviços/horários, sem financeiro nem portal', () => {
  assert.equal(hasFeature('basico', 'agenda'), true);
  assert.equal(hasFeature('basico', 'clientes'), true);
  assert.equal(hasFeature('basico', 'servicos'), true);
  assert.equal(hasFeature('basico', 'horarios'), true);
  assert.equal(hasFeature('basico', 'financeiro'), false);
  assert.equal(hasFeature('basico', 'portal_cliente'), false);
  assert.equal(hasFeature('basico', 'fidelidade'), false);
  assert.equal(hasFeature('basico', 'esmalteca'), false);
  assert.equal(hasFeature('basico', 'mensagens_whatsapp'), false);
  assert.equal(hasFeature('basico', 'google_avaliacoes'), false);
  assert.equal(hasFeature('basico', 'simulador'), false);
});

test('Pro: financeiro, portal, fidelidade, esmalteca e mensagens; sem Premium', () => {
  assert.equal(hasFeature('pro', 'financeiro'), true);
  assert.equal(hasFeature('pro', 'portal_cliente'), true);
  assert.equal(hasFeature('pro', 'fidelidade'), true);
  assert.equal(hasFeature('pro', 'esmalteca'), true);
  assert.equal(hasFeature('pro', 'mensagens_whatsapp'), true);
  assert.equal(hasFeature('pro', 'google_avaliacoes'), false);
  assert.equal(hasFeature('pro', 'simulador'), false);
});

test('Premium: tudo, incluindo Google e simulador — exceto o exclusivo do Personalizado', () => {
  for (const feature of Object.keys(PLAN_FEATURES) as Array<keyof typeof PLAN_FEATURES>) {
    // Caixa retroativo é o único exclusivo do Personalizado (decisão de 18/12/2026).
    const expected = feature !== 'caixa_retroativo';
    assert.equal(hasFeature('premium', feature), expected, feature);
  }
});

test('Personalizado: acesso a tudo, sob consulta, sem teste direto', () => {
  for (const feature of Object.keys(PLAN_FEATURES) as Array<keyof typeof PLAN_FEATURES>) {
    assert.equal(hasFeature('personalizado', feature), true, feature);
  }
  assert.equal(planPriceLabel('personalizado'), 'Sob consulta');
  assert.deepEqual([...TRIALABLE_PLANS], ['basico', 'pro', 'premium']);
  assert.ok(personalizadoWhatsAppUrl().startsWith('https://wa.me/'));
  assert.ok(decodeURIComponent(personalizadoWhatsAppUrl()).includes('Personalizado'));
});

test('teste grátis segue o plano escolhido para testar', () => {
  // A conta em teste tem o plano gravado no salão: o gating é o do plano.
  assert.equal(hasFeature('basico', 'financeiro'), false); // testando Básico
  assert.equal(hasFeature('pro', 'financeiro'), true); // testando Pro
  assert.equal(hasFeature('premium', 'simulador'), true); // testando Premium
});

test('plano ausente/desconhecido cai para o Básico (não libera tudo)', () => {
  assert.equal(hasFeature(null, 'agenda'), true);
  assert.equal(hasFeature(undefined, 'financeiro'), false);
  assert.equal(hasFeature('plano-inventado' as never, 'financeiro'), false);
});

test('featuresForPlan cresce com o plano', () => {
  assert.ok(featuresForPlan('basico').length < featuresForPlan('pro').length);
  assert.ok(featuresForPlan('pro').length < featuresForPlan('premium').length);
  // Personalizado = Premium + caixa retroativo (exclusivo, decisão de 18/12/2026).
  assert.equal(featuresForPlan('personalizado').length, featuresForPlan('premium').length + 1);
  assert.deepEqual(
    featuresForPlan('personalizado').filter((f) => !featuresForPlan('premium').includes(f)),
    ['caixa_retroativo']
  );
});

test('CTA de upgrade aponta o plano necessário no WhatsApp', () => {
  const url = upgradeWhatsAppUrl('financeiro', 'basico', 'Estúdio Teste');
  assert.ok(url.startsWith('https://wa.me/'));
  const text = decodeURIComponent(url);
  assert.ok(text.includes('Financeiro'));
  assert.ok(text.includes('plano Pro'));
  assert.ok(text.includes('R$ 89/mês'));
});
