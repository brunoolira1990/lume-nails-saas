import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatTrialEndDate,
  getTrialState,
  saoPauloDateKey,
  trialConversionWhatsAppUrl,
  trialDaysLabel,
  trialDaysRemaining,
} from '../src/lib/trial.ts';

// Fim do 7º dia em America/Sao_Paulo para um cadastro em 11/12/2026:
// 18/12/2026 23:59:59 -03:00 = 19/12/2026 02:59:59 UTC.
const ENDS_AT = '2026-12-19T02:59:59.000Z';

test('salão sem status trial não está em teste', () => {
  assert.deepEqual(getTrialState(null), { kind: 'none' });
  assert.deepEqual(getTrialState({ status: 'ativo', trialEndsAt: ENDS_AT }), { kind: 'none' });
  assert.deepEqual(getTrialState({ status: 'inativo' }), { kind: 'none' });
});

test('teste ativo conta os dias restantes no fuso de São Paulo', () => {
  // 11/12/2026 12:00 em São Paulo (15:00 UTC): o teste vai até o fim de
  // 18/12, ou seja, 7 dias de calendário a partir de hoje.
  const state = getTrialState(
    { status: 'trial', trialEndsAt: ENDS_AT },
    new Date('2026-12-11T15:00:00.000Z')
  );
  assert.equal(state.kind, 'active');
  if (state.kind === 'active') assert.equal(state.daysRemaining, 7);

  // 18/12/2026 23:00 em São Paulo: último dia, ainda ativo.
  const lastDay = getTrialState(
    { status: 'trial', trialEndsAt: ENDS_AT },
    new Date('2026-12-19T02:00:00.000Z')
  );
  assert.equal(lastDay.kind, 'active');
  if (lastDay.kind === 'active') assert.equal(lastDay.daysRemaining, 0);
});

test('teste expira depois de trial_ends_at', () => {
  const state = getTrialState(
    { status: 'trial', trialEndsAt: ENDS_AT },
    new Date('2026-12-19T03:00:00.000Z') // 19/12 00:00 em São Paulo
  );
  assert.equal(state.kind, 'expired');
});

test('status trial sem data válida não libera acesso infinito', () => {
  assert.equal(getTrialState({ status: 'trial' }).kind, 'expired');
  assert.equal(getTrialState({ status: 'trial', trialEndsAt: 'não é data' }).kind, 'expired');
});

test('data em São Paulo não vira o dia no horário UTC', () => {
  // 19/12 02:30 UTC ainda é 18/12 23:30 em São Paulo.
  assert.equal(saoPauloDateKey(new Date('2026-12-19T02:30:00.000Z')), '2026-12-18');
  assert.equal(formatTrialEndDate(new Date(ENDS_AT)), '18/12/2026');
  assert.equal(
    trialDaysRemaining(new Date(ENDS_AT), new Date('2026-12-17T15:00:00.000Z')),
    1
  );
});

test('textos do teste em português', () => {
  assert.equal(trialDaysLabel(0), 'último dia do teste grátis');
  assert.equal(trialDaysLabel(1), 'falta 1 dia do teste grátis');
  assert.equal(trialDaysLabel(5), 'faltam 5 dias do teste grátis');
  const url = trialConversionWhatsAppUrl('Estúdio da Ana');
  assert.ok(url.startsWith('https://wa.me/5511942733689?text='));
  assert.ok(decodeURIComponent(url).includes('Estúdio da Ana'));
});
