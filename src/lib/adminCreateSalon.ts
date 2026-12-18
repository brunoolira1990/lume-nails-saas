import type { SalonPlan } from '../types';
import { PLAN_LABELS, planPriceLabel } from './plans';
import { formatTrialEndDate, saoPauloDateKey, TRIAL_TIME_ZONE } from './trial';

/**
 * "Criar conta" do Painel Admin (superadmin).
 *
 * O plano Personalizado não tem checkout nem teste direto pelo site: quem
 * cria a conta é o superadmin, a partir do admin. Este módulo concentra a
 * lógica pura do formulário (validação, normalização, fim do teste e a
 * mensagem de WhatsApp para a dona) e a chamada à Edge Function
 * `admin-create-salon`, que é quem de fato cria o usuário (convite do
 * Supabase Auth), o salão e o perfil com a service role.
 *
 * A regra do fim do teste é a mesma do `start_trial` (migração
 * 20261211_trial_7_dias.sql): fim do dia (23:59:59) de hoje + N dias no
 * fuso America/Sao_Paulo. A Edge Function recalcula no servidor com a
 * mesma fórmula — aqui o cálculo serve para validar e mostrar a prévia.
 */

export interface CreateSalonFormInput {
  studioName: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  plan: SalonPlan;
  trialDays: number;
}

export interface CreateSalonPayload {
  studioName: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  plan: SalonPlan;
  trialDays: number;
}

export const CREATE_SALON_PLANS: readonly SalonPlan[] = [
  'basico',
  'pro',
  'premium',
  'personalizado',
];

/** Padrão do formulário: o caso de uso é o Personalizado sob consulta. */
export const DEFAULT_CREATE_SALON_PLAN: SalonPlan = 'personalizado';
export const DEFAULT_CREATE_SALON_TRIAL_DAYS = 7;
export const MIN_CREATE_SALON_TRIAL_DAYS = 1;
export const MAX_CREATE_SALON_TRIAL_DAYS = 90;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function createSalonPlanLabel(plan: SalonPlan): string {
  return `${PLAN_LABELS[plan]} — ${planPriceLabel(plan)}`;
}

/** Só dígitos do telefone/WhatsApp informado. */
export function phoneDigits(value: string): string {
  return (value ?? '').replace(/\D/g, '');
}

/**
 * Número no formato do wa.me: com código do Brasil (55) quando o número
 * foi digitado só com DDD + número (10 ou 11 dígitos).
 */
export function whatsAppWaNumber(value: string): string {
  const digits = phoneDigits(value);
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

/** Primeira mensagem de erro do formulário, ou null quando está válido. */
export function validateCreateSalonForm(input: CreateSalonFormInput): string | null {
  if ((input.studioName ?? '').trim().length < 2) {
    return 'Informe o nome do estúdio.';
  }
  if ((input.ownerName ?? '').trim().length < 2) {
    return 'Informe o nome da responsável pelo estúdio.';
  }
  const email = (input.email ?? '').trim();
  if (!EMAIL_PATTERN.test(email)) {
    return 'Informe um e-mail válido — é com ele que a responsável define a senha e entra no painel.';
  }
  const digits = phoneDigits(input.whatsapp ?? '');
  if (digits.length < 10 || digits.length > 13) {
    return 'Informe o WhatsApp da responsável com DDD.';
  }
  if (!CREATE_SALON_PLANS.includes(input.plan)) {
    return 'Escolha um plano válido.';
  }
  if (
    !Number.isInteger(input.trialDays) ||
    input.trialDays < MIN_CREATE_SALON_TRIAL_DAYS ||
    input.trialDays > MAX_CREATE_SALON_TRIAL_DAYS
  ) {
    return `Os dias de teste precisam ser um número inteiro entre ${MIN_CREATE_SALON_TRIAL_DAYS} e ${MAX_CREATE_SALON_TRIAL_DAYS}.`;
  }
  return null;
}

/** Payload normalizado que vai para a Edge Function. */
export function buildCreateSalonPayload(input: CreateSalonFormInput): CreateSalonPayload {
  return {
    studioName: input.studioName.trim(),
    ownerName: input.ownerName.trim(),
    email: input.email.trim().toLowerCase(),
    whatsapp: input.whatsapp.trim(),
    plan: input.plan,
    trialDays: input.trialDays,
  };
}

/** Soma dias a uma data AAAA-MM-DD (aritmética em UTC, sem fuso). */
export function addDaysToDateKey(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Diferença (ms) entre o relógio de parede de São Paulo e o UTC num instante. */
export function saoPauloOffsetMs(date: Date): number {
  const inSaoPaulo = new Date(
    date.toLocaleString('en-US', { timeZone: TRIAL_TIME_ZONE })
  );
  const inUtc = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
  return inSaoPaulo.getTime() - inUtc.getTime();
}

/**
 * Fim do teste: 23:59:59 (America/Sao_Paulo) do dia de hoje em São Paulo
 * somado aos dias de teste — mesma conta do `start_trial` no banco.
 * Ex.: criar em 11/12/2026 com 7 dias → 2026-12-19T02:59:59.000Z.
 */
export function computeTrialEndsAt(trialDays: number, now: Date = new Date()): Date {
  const endKey = addDaysToDateKey(saoPauloDateKey(now), trialDays);
  const wallClockAsUtc = new Date(`${endKey}T23:59:59Z`);
  // Duas passadas: a primeira acha o instante aproximado; a segunda corrige
  // o offset caso haja virada de horário de verão entre um e outro.
  const firstPass = new Date(wallClockAsUtc.getTime() - saoPauloOffsetMs(wallClockAsUtc));
  return new Date(wallClockAsUtc.getTime() - saoPauloOffsetMs(firstPass));
}

export function computeTrialEndsAtIso(
  trialDays: number,
  now: Date = new Date()
): string {
  return computeTrialEndsAt(trialDays, now).toISOString();
}

export interface CreatedSalonWhatsAppInput {
  ownerName: string;
  studioName: string;
  plan: SalonPlan;
  trialDays: number;
  trialEndsAt: Date;
  accessLink: string;
}

/**
 * Mensagem pronta para a dona do estúdio, com o link de convite onde ela
 * define a senha (tela "Definir sua senha"). A Edge Function monta a
 * mesma mensagem no servidor e a devolve na resposta.
 */
export function buildCreatedSalonWhatsAppMessage(
  input: CreatedSalonWhatsAppInput
): string {
  const firstName = input.ownerName.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName ? `Olá, ${firstName}!` : 'Olá!';
  const daysLabel =
    input.trialDays === 1 ? '1 dia de teste' : `${input.trialDays} dias de teste`;
  return [
    `${greeting} 💜 Aqui é do Lume Nails.`,
    '',
    `Criei a conta do ${input.studioName.trim()} no plano ${PLAN_LABELS[input.plan]} e liberei ${daysLabel} para você conhecer o sistema — seu teste vai até ${formatTrialEndDate(input.trialEndsAt)}.`,
    '',
    'Para entrar e definir sua senha, é só abrir este link:',
    input.accessLink,
    '',
    'Depois de definir a senha, você entra com o seu e-mail e já pode cadastrar seus serviços, suas unidades e sua equipe. Qualquer dúvida, me chama por aqui!',
  ].join('\n');
}

/** Link wa.me para enviar a mensagem pronta no WhatsApp da responsável. */
export function createdSalonWhatsAppUrl(whatsapp: string, message: string): string {
  const number = whatsAppWaNumber(whatsapp);
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export interface CreatedSalonResult {
  salonId: string;
  salonSlug: string;
  studioName: string;
  ownerName: string;
  ownerEmail: string;
  ownerWhatsapp: string;
  plan: SalonPlan;
  trialDays: number;
  trialEndsAt: string;
  accessLink: string;
  whatsappMessage: string;
  whatsappUrl: string;
}

interface CreateSalonFunctionResponse {
  ok?: boolean;
  error?: string;
  message?: string;
  salon?: {
    id?: string;
    slug?: string;
    nome?: string;
    plano?: SalonPlan;
    trialEndsAt?: string;
  };
  owner?: { nome?: string; email?: string; whatsapp?: string };
  accessLink?: string;
  whatsappMessage?: string;
  whatsappUrl?: string;
}

/**
 * Chama a Edge Function `admin-create-salon` com a sessão do superadmin.
 * A função valida o papel no servidor, cria o usuário por convite, o
 * salão em teste e o perfil da dona.
 */
export async function createSalonByAdmin(
  payload: CreateSalonPayload
): Promise<{ data: CreatedSalonResult | null; error: string | null }> {
  const { supabase } = await import('./supabase');
  if (!supabase) {
    return { data: null, error: 'Supabase não está configurado neste ambiente.' };
  }

  const { data, error } = await supabase.functions.invoke('admin-create-salon', {
    body: { ...payload },
  });

  if (error) {
    // FunctionsHttpError traz a Response em `context`: tenta ler a
    // mensagem amigável devolvida pela função (ex.: e-mail duplicado).
    let serverMessage: string | null = null;
    const context = (error as { context?: unknown }).context;
    if (context && typeof (context as Response).json === 'function') {
      try {
        const body = (await (context as Response).json()) as CreateSalonFunctionResponse;
        if (typeof body?.message === 'string' && body.message.trim()) {
          serverMessage = body.message.trim();
        }
      } catch {
        // Sem corpo legível: cai para a mensagem genérica abaixo.
      }
    }
    return {
      data: null,
      error:
        serverMessage ??
        'Não foi possível criar a conta agora. Confira a conexão e tente novamente.',
    };
  }

  const response = (data ?? {}) as CreateSalonFunctionResponse;
  if (typeof response.error === 'string' && response.error) {
    return { data: null, error: response.message ?? response.error };
  }
  if (!response.salon?.id || !response.accessLink) {
    return { data: null, error: 'A criação respondeu sem os dados da conta. Tente novamente.' };
  }

  const trialEndsAt = response.salon.trialEndsAt ?? '';
  const message =
    response.whatsappMessage ??
    buildCreatedSalonWhatsAppMessage({
      ownerName: response.owner?.nome ?? payload.ownerName,
      studioName: response.salon.nome ?? payload.studioName,
      plan: response.salon.plano ?? payload.plan,
      trialDays: payload.trialDays,
      trialEndsAt: new Date(trialEndsAt),
      accessLink: response.accessLink,
    });

  return {
    data: {
      salonId: response.salon.id,
      salonSlug: response.salon.slug ?? '',
      studioName: response.salon.nome ?? payload.studioName,
      ownerName: response.owner?.nome ?? payload.ownerName,
      ownerEmail: response.owner?.email ?? payload.email,
      ownerWhatsapp: response.owner?.whatsapp ?? payload.whatsapp,
      plan: response.salon.plano ?? payload.plan,
      trialDays: payload.trialDays,
      trialEndsAt,
      accessLink: response.accessLink,
      whatsappMessage: message,
      whatsappUrl:
        response.whatsappUrl ??
        createdSalonWhatsAppUrl(response.owner?.whatsapp ?? payload.whatsapp, message),
    },
    error: null,
  };
}
