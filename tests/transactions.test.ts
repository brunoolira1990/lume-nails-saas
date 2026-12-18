import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PLAN_FEATURES,
  featuresForPlan,
  hasFeature,
  upgradeWhatsAppUrl,
} from '../src/lib/plans.ts';
import {
  isRetroactiveDate,
  isValidTransactionDate,
  normalizeTransactionDate,
  resolveTransactionDate,
} from '../src/lib/transactions.ts';

const TODAY = '2026-12-18';

test('isValidTransactionDate aceita datas reais em YYYY-MM-DD', () => {
  assert.equal(isValidTransactionDate('2026-12-18'), true);
  assert.equal(isValidTransactionDate('2024-02-29'), true); // ano bissexto
  assert.equal(isValidTransactionDate('2026-01-01'), true);
});

test('isValidTransactionDate rejeita formato errado e data impossível', () => {
  assert.equal(isValidTransactionDate(''), false);
  assert.equal(isValidTransactionDate('18/12/2026'), false);
  assert.equal(isValidTransactionDate('2026-2-8'), false);
  assert.equal(isValidTransactionDate('2026-13-01'), false);
  assert.equal(isValidTransactionDate('2026-02-30'), false);
  assert.equal(isValidTransactionDate('2025-02-29'), false); // 2025 não é bissexto
  assert.equal(isValidTransactionDate('2026-12-18T00:00:00'), false);
});

test('normalizeTransactionDate mantém data válida e cai para hoje no resto', () => {
  assert.equal(normalizeTransactionDate('2026-12-10', TODAY), '2026-12-10');
  assert.equal(normalizeTransactionDate('', TODAY), TODAY);
  assert.equal(normalizeTransactionDate(null, TODAY), TODAY);
  assert.equal(normalizeTransactionDate(undefined, TODAY), TODAY);
  assert.equal(normalizeTransactionDate(' 2026-12-01 ', TODAY), '2026-12-01');
  assert.equal(normalizeTransactionDate('2026-02-30', TODAY), TODAY);
});

test('sem caixa retroativo, o lançamento é sempre de hoje', () => {
  assert.equal(
    resolveTransactionDate('2026-12-01', { today: TODAY, retroactiveAllowed: false }),
    TODAY
  );
  assert.equal(
    resolveTransactionDate(TODAY, { today: TODAY, retroactiveAllowed: false }),
    TODAY
  );
  assert.equal(
    resolveTransactionDate('', { today: TODAY, retroactiveAllowed: false }),
    TODAY
  );
});

test('com caixa retroativo, vale a data escolhida (passada ou futura)', () => {
  assert.equal(
    resolveTransactionDate('2026-12-01', { today: TODAY, retroactiveAllowed: true }),
    '2026-12-01'
  );
  assert.equal(
    resolveTransactionDate('2026-12-25', { today: TODAY, retroactiveAllowed: true }),
    '2026-12-25'
  );
  // Data quebrada nunca entra no caixa: normaliza para hoje.
  assert.equal(
    resolveTransactionDate('2026-02-30', { today: TODAY, retroactiveAllowed: true }),
    TODAY
  );
  assert.equal(
    resolveTransactionDate(null, { today: TODAY, retroactiveAllowed: true }),
    TODAY
  );
});

test('isRetroactiveDate só marca data válida anterior a hoje', () => {
  assert.equal(isRetroactiveDate('2026-12-17', TODAY), true);
  assert.equal(isRetroactiveDate(TODAY, TODAY), false);
  assert.equal(isRetroactiveDate('2026-12-19', TODAY), false);
  assert.equal(isRetroactiveDate('lixo', TODAY), false);
});

test('caixa retroativo é exclusivo do Personalizado', () => {
  assert.equal(PLAN_FEATURES.caixa_retroativo.minPlan, 'personalizado');
  assert.equal(hasFeature('personalizado', 'caixa_retroativo'), true);
  assert.equal(hasFeature('premium', 'caixa_retroativo'), false);
  assert.equal(hasFeature('pro', 'caixa_retroativo'), false);
  assert.equal(hasFeature('basico', 'caixa_retroativo'), false);
  assert.equal(hasFeature(null, 'caixa_retroativo'), false);
  assert.ok(featuresForPlan('personalizado').includes('caixa_retroativo'));
  assert.ok(!featuresForPlan('premium').includes('caixa_retroativo'));
});

test('CTA de upgrade do caixa retroativo aponta o Personalizado no WhatsApp', () => {
  const url = upgradeWhatsAppUrl('caixa_retroativo', 'premium', 'Estúdio Teste');
  assert.ok(url.startsWith('https://wa.me/'));
  const text = decodeURIComponent(url);
  assert.ok(text.includes('Caixa retroativo'));
  assert.ok(text.includes('plano Personalizado'));
  assert.ok(text.includes('Sob consulta'));
});
