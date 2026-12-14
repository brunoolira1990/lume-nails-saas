import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dashboardMetrics,
  isInternalTestSalon,
  matchesStatusFilter,
  sortSalons,
  splitRealAndInternal,
  trialUrgency,
  whatsappFollowUpLink,
  whatsappNumber,
  type AdminSalonLike,
} from '../src/lib/adminInsights';

const PRICES = { basico: 49, pro: 89, premium: 149, personalizado: null } as const;
// Segunda 14/12/2026, 10h em São Paulo (13h UTC).
const NOW = new Date('2026-12-14T13:00:00Z');

function salon(partial: Partial<AdminSalonLike>): AdminSalonLike {
  return {
    id: 'id-1',
    nome: 'Studio Real',
    plan: 'pro',
    status: 'trial',
    ...partial,
  };
}

test('contas internas conhecidas ficam separadas dos clientes reais', () => {
  const salons = [
    salon({ id: 'a', nome: 'Estúdio Teste Amarok' }),
    salon({ id: 'b', nome: 'Studio de Teste' }),
    salon({ id: 'c', nome: 'Studio Teste Lume' }),
    salon({ id: 'd', nome: 'Studio da Ana' }),
  ];
  const { real, internal } = splitRealAndInternal(salons);
  assert.deepEqual(real.map((s) => s.id), ['d']);
  assert.deepEqual(internal.map((s) => s.id), ['a', 'b', 'c']);
});

test('marcação manual do admin é reversível e cadastro novo entra como real', () => {
  assert.equal(isInternalTestSalon(salon({ id: 'x', nome: 'Studio Novo' })), false);
  assert.equal(
    isInternalTestSalon(salon({ id: 'x', nome: 'Studio Novo' }), { x: true }),
    true
  );
  assert.equal(
    isInternalTestSalon(salon({ id: 'a', nome: 'Studio de Teste' }), { a: false }),
    false
  );
});

test('urgência do teste: vence hoje, amanhã, em 2 dias e vencido', () => {
  const at = (trialEndsAt: string) => trialUrgency(salon({ trialEndsAt }), NOW);
  assert.equal(at('2026-12-14T23:59:59-03:00')?.label, 'Teste vence hoje');
  assert.equal(at('2026-12-15T23:59:59-03:00')?.label, 'Teste vence amanhã');
  assert.equal(at('2026-12-16T23:59:59-03:00')?.label, 'Teste vence em 2 dias');
  assert.equal(at('2026-12-20T23:59:59-03:00')?.label, 'Teste: faltam 6 dias');
  assert.equal(at('2026-12-11T23:59:59-03:00')?.label, 'Teste vencido há 3 dias');
  assert.equal(trialUrgency(salon({ status: 'ativo' }), NOW), null);
});

test('filtro por status separa teste ativo, vencendo, vencido e pagante', () => {
  const vencendo = salon({ trialEndsAt: '2026-12-15T23:59:59-03:00' });
  const vencido = salon({ trialEndsAt: '2026-12-10T23:59:59-03:00' });
  const pagante = salon({ status: 'ativo' });
  assert.equal(matchesStatusFilter(vencendo, 'vencendo', NOW), true);
  assert.equal(matchesStatusFilter(vencendo, 'teste_ativo', NOW), true);
  assert.equal(matchesStatusFilter(vencido, 'teste_ativo', NOW), false);
  assert.equal(matchesStatusFilter(vencido, 'vencido', NOW), true);
  assert.equal(matchesStatusFilter(pagante, 'pagante', NOW), true);
  assert.equal(matchesStatusFilter(pagante, 'vencendo', NOW), false);
});

test('ordenação por vencimento coloca o teste mais urgente primeiro', () => {
  const sorted = sortSalons(
    [
      salon({ id: 'pagante', status: 'ativo', createdAt: '2026-12-13T00:00:00Z' }),
      salon({ id: 'longe', trialEndsAt: '2026-12-20T23:59:59-03:00' }),
      salon({ id: 'perto', trialEndsAt: '2026-12-15T23:59:59-03:00' }),
    ],
    'vencimento'
  );
  assert.deepEqual(sorted.map((s) => s.id), ['perto', 'longe', 'pagante']);
});

test('métricas do dashboard contam só clientes reais', () => {
  const metrics = dashboardMetrics(
    [
      salon({ id: '1', trialEndsAt: '2026-12-15T23:59:59-03:00', createdAt: '2026-12-12T12:00:00Z' }),
      salon({ id: '2', trialEndsAt: '2026-12-20T23:59:59-03:00', createdAt: '2026-11-01T12:00:00Z' }),
      salon({ id: '3', trialEndsAt: '2026-12-10T23:59:59-03:00', createdAt: '2026-12-03T12:00:00Z' }),
      salon({ id: '4', status: 'ativo', plan: 'basico', createdAt: '2026-12-13T12:00:00Z' }),
      salon({ id: '5', status: 'ativo', plan: 'premium', createdAt: '2026-10-01T12:00:00Z' }),
      salon({ id: '6', status: 'inadimplente', plan: 'pro' }),
    ],
    PRICES,
    NOW
  );
  assert.equal(metrics.trialActive, 2);
  assert.equal(metrics.trialExpiringSoon, 1);
  assert.equal(metrics.trialExpired, 1);
  assert.equal(metrics.signupsLast7Days, 2);
  assert.equal(metrics.paying, 2);
  assert.equal(metrics.mrr, 49 + 149);
  assert.equal(metrics.delinquent, 1);
  assert.deepEqual(
    metrics.payingByPlan.map((row) => [row.plan, row.count, row.revenue]),
    [
      ['basico', 1, 49],
      ['pro', 0, 0],
      ['premium', 1, 149],
      ['personalizado', 0, 0],
    ]
  );
});

test('WhatsApp normaliza telefone e monta mensagem de acompanhamento', () => {
  assert.equal(whatsappNumber('(11) 94273-3689'), '5511942733689');
  assert.equal(whatsappNumber('+55 11 94273-3689'), '5511942733689');
  assert.equal(whatsappNumber('123'), null);
  assert.equal(whatsappNumber(undefined), null);

  const link = whatsappFollowUpLink(
    salon({ nome: 'Studio da Ana', phone: '(11) 99999-0000', trialEndsAt: '2026-12-15T23:59:59-03:00' }),
    NOW
  );
  assert.ok(link?.startsWith('https://wa.me/5511999990000?text='));
  assert.match(decodeURIComponent(link ?? ''), /teste do Studio da Ana está acabando/);
  assert.equal(whatsappFollowUpLink(salon({ phone: undefined }), NOW), null);
});
