import type { SalonPlan, SalonStatus } from '../types';

/**
 * Lógica pura do admin (superadmin): separação de contas internas,
 * urgência do teste grátis, métricas do dashboard e link de WhatsApp.
 * Sem acesso a banco — tudo calculado a partir da lista de salões já
 * carregada, para poder ser testado isoladamente.
 */

export interface AdminSalonLike {
  id: string;
  nome: string;
  email?: string;
  phone?: string;
  plan: SalonPlan;
  status: SalonStatus;
  createdAt?: string;
  trialEndsAt?: string;
}

/**
 * Contas de teste internas conhecidas (criadas pela equipe para validar o
 * sistema). Marcação explícita por nome exato, reversível no admin
 * (menu do salão → "Marcar como cliente real"), sem migration.
 * Cadastro novo entra como cliente real por padrão.
 */
export const INTERNAL_TEST_SALON_NAMES: readonly string[] = [
  'Estúdio Teste Amarok',
  'Studio de Teste',
  'Studio Teste Lume',
];

/** Marcações manuais do superadmin, por id do salão (true = interno). */
export type InternalOverrides = Record<string, boolean>;

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

const INTERNAL_NAME_SET = new Set(INTERNAL_TEST_SALON_NAMES.map(normalizeName));

export function isInternalTestSalon(
  salon: Pick<AdminSalonLike, 'id' | 'nome'>,
  overrides: InternalOverrides = {}
): boolean {
  if (Object.prototype.hasOwnProperty.call(overrides, salon.id)) {
    return overrides[salon.id];
  }
  return INTERNAL_NAME_SET.has(normalizeName(salon.nome));
}

export function splitRealAndInternal<T extends AdminSalonLike>(
  salons: T[],
  overrides: InternalOverrides = {}
): { real: T[]; internal: T[] } {
  const real: T[] = [];
  const internal: T[] = [];
  for (const salon of salons) {
    (isInternalTestSalon(salon, overrides) ? internal : real).push(salon);
  }
  return { real, internal };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseTime(value?: string): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

/** Dias inteiros (fuso America/Sao_Paulo) até o fim do teste. */
export function trialDaysLeft(trialEndsAt: string | undefined, now: Date): number | null {
  const end = parseTime(trialEndsAt);
  if (end === null) return null;
  const dayKey = (time: number) =>
    new Date(time).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const today = Date.parse(`${dayKey(now.getTime())}T00:00:00Z`);
  const endDay = Date.parse(`${dayKey(end)}T00:00:00Z`);
  return Math.round((endDay - today) / DAY_MS);
}

export type TrialUrgencyKind = 'vencido' | 'hoje' | 'amanha' | 'vencendo' | 'ok';

export interface TrialUrgency {
  kind: TrialUrgencyKind;
  label: string;
  daysLeft: number;
}

/** Selo de urgência do teste; null quando não é teste ou não há data. */
export function trialUrgency(
  salon: Pick<AdminSalonLike, 'status' | 'trialEndsAt'>,
  now: Date
): TrialUrgency | null {
  if (salon.status !== 'trial') return null;
  const daysLeft = trialDaysLeft(salon.trialEndsAt, now);
  if (daysLeft === null) return null;

  if (daysLeft < 0) {
    const days = Math.abs(daysLeft);
    return {
      kind: 'vencido',
      daysLeft,
      label: days === 1 ? 'Teste vencido há 1 dia' : `Teste vencido há ${days} dias`,
    };
  }
  if (daysLeft === 0) return { kind: 'hoje', daysLeft, label: 'Teste vence hoje' };
  if (daysLeft === 1) return { kind: 'amanha', daysLeft, label: 'Teste vence amanhã' };
  if (daysLeft <= 2) return { kind: 'vencendo', daysLeft, label: `Teste vence em ${daysLeft} dias` };
  return { kind: 'ok', daysLeft, label: `Teste: faltam ${daysLeft} dias` };
}

export type SalonStatusFilter = 'todos' | 'teste_ativo' | 'vencendo' | 'vencido' | 'pagante';

export function matchesStatusFilter(
  salon: AdminSalonLike,
  filter: SalonStatusFilter,
  now: Date
): boolean {
  if (filter === 'todos') return true;
  if (filter === 'pagante') return salon.status === 'ativo';
  const urgency = trialUrgency(salon, now);
  if (filter === 'teste_ativo') {
    return salon.status === 'trial' && (urgency === null || urgency.daysLeft >= 0);
  }
  if (filter === 'vencendo') {
    return urgency !== null && urgency.daysLeft >= 0 && urgency.daysLeft <= 2;
  }
  return urgency !== null && urgency.daysLeft < 0;
}

export type SalonSort = 'vencimento' | 'recentes' | 'nome';

export function sortSalons<T extends AdminSalonLike>(salons: T[], sort: SalonSort): T[] {
  const byName = (a: T, b: T) =>
    a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });

  if (sort === 'nome') return [...salons].sort(byName);

  if (sort === 'recentes') {
    return [...salons].sort((a, b) => {
      const diff = (parseTime(b.createdAt) ?? 0) - (parseTime(a.createdAt) ?? 0);
      return diff !== 0 ? diff : byName(a, b);
    });
  }

  // Vencimento: testes primeiro, do que vence antes para o que vence depois;
  // depois os demais por cadastro mais recente.
  return [...salons].sort((a, b) => {
    const aEnd = a.status === 'trial' ? parseTime(a.trialEndsAt) : null;
    const bEnd = b.status === 'trial' ? parseTime(b.trialEndsAt) : null;
    if (aEnd !== null && bEnd !== null) return aEnd - bEnd || byName(a, b);
    if (aEnd !== null) return -1;
    if (bEnd !== null) return 1;
    const diff = (parseTime(b.createdAt) ?? 0) - (parseTime(a.createdAt) ?? 0);
    return diff !== 0 ? diff : byName(a, b);
  });
}

export interface DashboardMetrics {
  trialActive: number;
  trialExpiringSoon: number;
  trialExpired: number;
  signupsLast7Days: number;
  paying: number;
  delinquent: number;
  suspended: number;
  mrr: number;
  churnPercent: number;
  payingByPlan: Array<{ plan: SalonPlan; count: number; revenue: number }>;
}

const PLAN_ORDER: SalonPlan[] = ['basico', 'pro', 'premium', 'personalizado'];

/** Métricas só de clientes reais (quem chama já separou os internos). */
export function dashboardMetrics(
  realSalons: AdminSalonLike[],
  planPrices: Record<SalonPlan, number | null>,
  now: Date
): DashboardMetrics {
  let trialActive = 0;
  let trialExpiringSoon = 0;
  let trialExpired = 0;
  let signupsLast7Days = 0;
  const weekAgo = now.getTime() - 7 * DAY_MS;

  for (const salon of realSalons) {
    const urgency = trialUrgency(salon, now);
    if (salon.status === 'trial') {
      if (urgency !== null && urgency.daysLeft < 0) trialExpired += 1;
      else {
        trialActive += 1;
        if (urgency !== null && urgency.daysLeft <= 2) trialExpiringSoon += 1;
      }
    }
    const created = parseTime(salon.createdAt);
    if (created !== null && created >= weekAgo && created <= now.getTime()) {
      signupsLast7Days += 1;
    }
  }

  const payingSalons = realSalons.filter((salon) => salon.status === 'ativo');
  const suspended = realSalons.filter((salon) => salon.status === 'inativo').length;

  return {
    trialActive,
    trialExpiringSoon,
    trialExpired,
    signupsLast7Days,
    paying: payingSalons.length,
    delinquent: realSalons.filter((salon) => salon.status === 'inadimplente').length,
    suspended,
    mrr: payingSalons.reduce((total, salon) => total + (planPrices[salon.plan] ?? 0), 0),
    churnPercent:
      realSalons.length === 0 ? 0 : Math.round((suspended / realSalons.length) * 100),
    payingByPlan: PLAN_ORDER.map((plan) => {
      const count = payingSalons.filter((salon) => salon.plan === plan).length;
      return { plan, count, revenue: count * (planPrices[plan] ?? 0) };
    }),
  };
}

/** Telefone brasileiro normalizado para wa.me (com DDI 55) ou null. */
export function whatsappNumber(phone?: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return digits;
  return null;
}

/** Link de WhatsApp com mensagem pronta de acompanhamento. */
export function whatsappFollowUpLink(salon: AdminSalonLike, now: Date): string | null {
  const number = whatsappNumber(salon.phone);
  if (!number) return null;

  const urgency = trialUrgency(salon, now);
  let message: string;
  if (salon.status === 'trial' && urgency !== null && urgency.daysLeft < 0) {
    message = `Oi! Aqui é do Lume. Vi que o teste do ${salon.nome} terminou e o painel ficou pausado. Quer que eu te ajude a ativar um plano e continuar de onde parou?`;
  } else if (salon.status === 'trial' && urgency !== null && urgency.daysLeft <= 2) {
    message = `Oi! Aqui é do Lume. O teste do ${salon.nome} está acabando (${urgency.label.toLowerCase()}). Conseguiu testar a agenda e o link das clientes? Se quiser, te mostro os planos para não pausar.`;
  } else if (salon.status === 'trial') {
    message = `Oi! Aqui é do Lume. Como está indo o teste do ${salon.nome}? Se travar em alguma parte, me chama aqui que eu te ajudo.`;
  } else if (salon.status === 'inadimplente') {
    message = `Oi! Aqui é do Lume. Vi uma pendência na assinatura do ${salon.nome}. Quer que eu te passe o caminho para regularizar e manter tudo funcionando?`;
  } else {
    message = `Oi! Aqui é do Lume. Como está a rotina do ${salon.nome} com o sistema? Se precisar de qualquer ajuda, é só chamar.`;
  }

  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
