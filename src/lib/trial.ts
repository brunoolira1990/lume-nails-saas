import type { Salon, SalonPlan } from '../types';

/**
 * Teste grátis de 7 dias do Lume Nails.
 *
 * A fonte da verdade é o banco: a RPC `start_trial` (migração
 * `20261211_trial_7_dias.sql`) cria o salão com status `trial` e grava
 * `trial_ends_at` no fim do 7º dia no fuso America/Sao_Paulo. Este módulo
 * só interpreta esse estado para a tela — ele nunca concede nem estende
 * um teste por conta própria.
 */
export const TRIAL_DAYS = 7;
export const TRIAL_TIME_ZONE = 'America/Sao_Paulo';

/** Contato comercial para converter o teste em assinatura. */
export const SALES_WHATSAPP = '5511942733689';
export const SALES_WHATSAPP_LABEL = '(11) 94273-3689';

/** Só estes planos têm teste direto; Personalizado é sob consulta (WhatsApp). */
export type TrialPlan = Exclude<SalonPlan, 'personalizado'>;

export const TRIAL_PLAN_LABELS: Record<TrialPlan, string> = {
  basico: 'Básico — R$ 49/mês',
  pro: 'Pro — R$ 89/mês',
  premium: 'Premium — R$ 149/mês',
};

export type TrialState =
  | { kind: 'none' }
  | { kind: 'active'; endsAt: Date; daysRemaining: number }
  | { kind: 'expired'; endsAt: Date | null };

/** Data (AAAA-MM-DD) de um instante no fuso de São Paulo. */
export function saoPauloDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TRIAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/**
 * Dias de calendário restantes em America/Sao_Paulo até o último dia do
 * teste. Cadastro hoje (fim do 7º dia) = 7; no último dia = 0.
 */
export function trialDaysRemaining(endsAt: Date, now: Date = new Date()): number {
  const today = Date.parse(`${saoPauloDateKey(now)}T00:00:00Z`);
  const lastDay = Date.parse(`${saoPauloDateKey(endsAt)}T00:00:00Z`);
  if (!Number.isFinite(today) || !Number.isFinite(lastDay)) return 0;
  return Math.max(0, Math.round((lastDay - today) / 86_400_000));
}

export function getTrialState(
  salon: Pick<Salon, 'status' | 'trialEndsAt'> | null | undefined,
  now: Date = new Date()
): TrialState {
  if (!salon || salon.status !== 'trial') return { kind: 'none' };

  const endsAt = salon.trialEndsAt ? new Date(salon.trialEndsAt) : null;
  if (!endsAt || Number.isNaN(endsAt.getTime())) {
    // Status trial sem data válida: não libera acesso infinito — trata
    // como expirado e orienta a falar com o suporte.
    return { kind: 'expired', endsAt: null };
  }

  if (endsAt.getTime() <= now.getTime()) return { kind: 'expired', endsAt };
  return { kind: 'active', endsAt, daysRemaining: trialDaysRemaining(endsAt, now) };
}

export function formatTrialEndDate(endsAt: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TRIAL_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(endsAt);
}

export function trialDaysLabel(daysRemaining: number): string {
  if (daysRemaining <= 0) return 'último dia do teste grátis';
  if (daysRemaining === 1) return 'falta 1 dia do teste grátis';
  return `faltam ${daysRemaining} dias do teste grátis`;
}

/** Link do WhatsApp comercial já com a mensagem de conversão do teste. */
export function trialConversionWhatsAppUrl(studioName?: string): string {
  const name = studioName?.trim();
  const text = name
    ? `Olá! Testei o Lume Nails no meu estúdio (${name}) e quero assinar para continuar usando. Pode me passar os planos?`
    : 'Olá! Testei o Lume Nails e quero assinar para continuar usando no meu estúdio. Pode me passar os planos?';
  return `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(text)}`;
}
