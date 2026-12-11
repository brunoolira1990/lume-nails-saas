import type { Appointment, ReminderChannel, ReminderConfig, SalonPlan } from '../types';
// Data local 'YYYY-MM-DD' (mesma regra de workingHours.ts; duplicada aqui
// para este módulo puro não depender de outro arquivo nos testes).
function localDateString(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Lembretes para a cliente (central de lembretes do painel).
 *
 * Hoje não há envio automático de verdade no Lume: não existe e-mail
 * transacional, API oficial do WhatsApp nem agendador (cron) no projeto.
 * O que esta etapa entrega é a central de um toque: o sistema calcula
 * quem precisa ser lembrado (amanhã e/ou nas próximas horas, conforme a
 * configuração do estúdio), monta a mensagem pronta e a dona toca uma
 * vez para abrir o WhatsApp da cliente com o texto preenchido. Quem já
 * foi lembrado fica registrado e não aparece de novo na mesma janela.
 *
 * A tabela de registro já guarda o canal, então quando houver WhatsApp
 * oficial (conta Meta Business, número dedicado, template de utilidade
 * aprovado) ou e-mail transacional, o disparo automático reaproveita a
 * mesma fila/configuração sem duplicar lembrete.
 */

export const DEFAULT_REMINDER_TEMPLATE =
  'Olá, {cliente}! Passando para lembrar do seu horário no {estudio}: {servico}, {dia} às {horario}. Se precisar remarcar, é só responder aqui. Te esperamos!';

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  enabled: true,
  channel: 'manual',
  dayBefore: true,
  hoursBefore: 2,
  template: DEFAULT_REMINDER_TEMPLATE,
};

export const REMINDER_HOURS_OPTIONS = [0, 1, 2, 3, 6] as const;

export function normalizeReminderConfig(raw: unknown): ReminderConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_REMINDER_CONFIG };
  const input = raw as Record<string, unknown>;
  const hours = Number(input.hoursBefore);
  const template = typeof input.template === 'string' ? input.template.trim() : '';
  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
    channel:
      input.channel === 'qr' || input.channel === 'api_oficial' ? input.channel : 'manual',
    dayBefore: typeof input.dayBefore === 'boolean' ? input.dayBefore : true,
    hoursBefore: (REMINDER_HOURS_OPTIONS as readonly number[]).includes(hours) ? hours : 2,
    template: template || DEFAULT_REMINDER_TEMPLATE,
  };
}

export type ReminderKind = 'dia_anterior' | 'horas_antes';

export const REMINDER_KIND_LABELS: Record<ReminderKind, string> = {
  dia_anterior: 'Lembrete de amanhã',
  horas_antes: 'Lembrete de hoje',
};

export interface SentReminder {
  appointmentId: string;
  kind: ReminderKind;
  channel: string;
  sentAt: string;
}

export function reminderKey(appointmentId: string, kind: ReminderKind): string {
  return `${appointmentId}:${kind}`;
}

export interface ReminderVariables {
  cliente: string;
  servico: string;
  dia: string;
  horario: string;
  estudio: string;
}

/** Substitui {cliente}, {servico}, {dia}, {horario} e {estudio}. */
export function renderReminderTemplate(
  template: string,
  variables: ReminderVariables
): string {
  return (template || DEFAULT_REMINDER_TEMPLATE)
    .replaceAll('{cliente}', variables.cliente)
    .replaceAll('{servico}', variables.servico)
    .replaceAll('{dia}', variables.dia)
    .replaceAll('{horario}', variables.horario)
    .replaceAll('{estudio}', variables.estudio)
    .trim();
}

function formatDayLabel(date: string, now: Date): string {
  const today = localDateString(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  if (date === today) return 'hoje';
  if (date === localDateString(tomorrowDate)) return 'amanhã';
  const [year, month, day] = date.split('-');
  return `dia ${day}/${month}/${year}`;
}

export function reminderMessageFor(
  appointment: Pick<Appointment, 'clientName' | 'serviceNames' | 'date' | 'time'>,
  studioName: string,
  template: string,
  now: Date = new Date()
): string {
  return renderReminderTemplate(template, {
    cliente: appointment.clientName.trim().split(/\s+/)[0] || appointment.clientName,
    servico: appointment.serviceNames.join(', ') || 'seu atendimento',
    dia: formatDayLabel(appointment.date, now),
    horario: appointment.time,
    estudio: studioName,
  });
}

/** Link wa.me da cliente com a mensagem pronta (um toque para enviar). */
export function reminderWhatsAppUrl(phone: string, message: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export interface DueReminder {
  appointment: Appointment;
  kind: ReminderKind;
  message: string;
  whatsappUrl: string;
}

/**
 * Quem precisa ser lembrado agora, conforme a configuração:
 * - `dayBefore`: agendamentos de amanhã;
 * - `hoursBefore` > 0: agendamentos que começam dentro dessa janela.
 * Cancelado/concluído não recebe, sem WhatsApp válido não entra, e quem
 * já foi lembrado na mesma janela não duplica. Se as duas janelas se
 * cruzam, vale o lembrete de horas antes (o mais urgente).
 */
export function dueReminders(
  appointments: Appointment[],
  config: ReminderConfig,
  studioName: string,
  sent: Pick<SentReminder, 'appointmentId' | 'kind'>[] = [],
  now: Date = new Date()
): DueReminder[] {
  const normalized = normalizeReminderConfig(config);
  if (!normalized.enabled) return [];

  const sentKeys = new Set(sent.map((item) => reminderKey(item.appointmentId, item.kind)));
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = localDateString(tomorrowDate);

  const due: DueReminder[] = [];
  for (const appointment of appointments) {
    if (appointment.status === 'cancelado' || appointment.status === 'concluido') continue;
    if (appointment.clientPhone.replace(/\D/g, '').length < 10) continue;

    const start = new Date(`${appointment.date}T${appointment.time}:00`);
    if (Number.isNaN(start.getTime()) || start.getTime() <= now.getTime()) continue;

    const hoursUntil = (start.getTime() - now.getTime()) / 3_600_000;
    let kind: ReminderKind | null = null;
    if (normalized.hoursBefore > 0 && hoursUntil <= normalized.hoursBefore) {
      kind = 'horas_antes';
    } else if (normalized.dayBefore && appointment.date === tomorrow) {
      kind = 'dia_anterior';
    }
    if (!kind) continue;
    if (sentKeys.has(reminderKey(appointment.id, kind))) continue;

    const message = reminderMessageFor(appointment, studioName, normalized.template, now);
    due.push({
      appointment,
      kind,
      message,
      whatsappUrl: reminderWhatsAppUrl(appointment.clientPhone, message),
    });
  }

  return due.sort((a, b) =>
    `${a.appointment.date} ${a.appointment.time}`.localeCompare(
      `${b.appointment.date} ${b.appointment.time}`
    )
  );
}

// ---------------------------------------------------------------------------
// Camadas por plano e provedor plugável de envio
// ---------------------------------------------------------------------------
// 1. manual (Pro+): central de um toque, wa.me com mensagem pronta.
// 2. qr (Pro+): WhatsApp da própria dona conectado por QR Code (ex.:
//    Evolution API/Baileys self-hosted). NÃO oficial: risco de bloqueio
//    do número, aceite registrado no banco antes de conectar. Exige
//    serviço sempre ligado (VPS com Docker + Postgres + Redis) — não
//    roda na Vercel. Sem esse serviço configurado, a fila fica preparada
//    e nada é enviado automaticamente.
// 3. api_oficial (Premium/Personalizado): WhatsApp Business Platform
//    (Meta), template de utilidade aprovado. Também depende de conta
//    Meta Business, número dedicado e agendador — arquitetura pronta,
//    ativação pendente.

export const QR_RISK_WARNING_VERSION = 'qr-risco-v1';

export const QR_RISK_WARNING =
  'Atenção: conectar seu WhatsApp por QR Code é uma conexão não oficial. ' +
  'O WhatsApp pode bloquear temporariamente ou banir o seu número por uso de automação não oficial, ' +
  'mesmo enviando só lembretes para quem agendou. O Lume Nails reduz o risco (só lembrete de agendamento, ' +
  'horário comercial, limite de volume e pausa automática em erro), mas não elimina. ' +
  'Nunca conecte um número que você não pode perder. Ao continuar, você aceita esse risco conscientemente.';

/** Canal permitido para o plano? QR é Pro+; API oficial só Premium+. */
export function channelAllowedForPlan(
  channel: ReminderChannel,
  plan: SalonPlan | null | undefined
): boolean {
  const rank = { basico: 1, pro: 2, premium: 3, personalizado: 4 }[plan ?? 'basico'] ?? 1;
  if (channel === 'api_oficial') return rank >= 3;
  return rank >= 2; // manual e qr: planos com lembrete (Pro+)
}

export interface ReminderJob {
  appointmentId: string;
  kind: ReminderKind;
  channel: Exclude<ReminderChannel, 'manual'>;
  phone: string;
  message: string;
  /** Quando pode sair (janela comercial aplicada). */
  scheduledFor: string;
  status: 'pendente' | 'pausado';
  reason?: string;
}

export interface ReminderQueueOptions {
  /** Limite de lembretes automáticos por dia e por estúdio. */
  dailyLimit?: number;
  /** Já enviados/enfileirados hoje (conta no limite). */
  alreadyToday?: number;
  /** Pausa automática após erro do provedor. */
  providerPaused?: boolean;
  now?: Date;
}

/** Janela comercial de envio automático: 8h às 20h (hora local). */
export function withinSendWindow(now: Date): boolean {
  const hour = now.getHours();
  return hour >= 8 && hour < 20;
}

/**
 * Monta a fila de envio automático a partir dos lembretes devidos, com
 * as proteções: só lembrete de agendamento (a lista já é só de quem
 * agendou, sem cancelado), horário comercial, limite diário e pausa
 * automática em erro. Fora da janela ou acima do limite, o job nasce
 * pausado com o motivo — nunca some em silêncio.
 */
export function buildReminderQueue(
  due: DueReminder[],
  channel: Exclude<ReminderChannel, 'manual'>,
  options: ReminderQueueOptions = {}
): ReminderJob[] {
  const now = options.now ?? new Date();
  const dailyLimit = options.dailyLimit ?? 50;
  let remaining = Math.max(dailyLimit - (options.alreadyToday ?? 0), 0);
  const inWindow = withinSendWindow(now);

  return due.map((item) => {
    let status: ReminderJob['status'] = 'pendente';
    let reason: string | undefined;
    if (options.providerPaused) {
      status = 'pausado';
      reason = 'Envio pausado após erro do provedor. Confira a conexão do WhatsApp.';
    } else if (!inWindow) {
      status = 'pausado';
      reason = 'Fora do horário comercial de envio (8h às 20h).';
    } else if (remaining <= 0) {
      status = 'pausado';
      reason = `Limite diário de ${dailyLimit} lembretes automáticos atingido.`;
    } else {
      remaining -= 1;
    }
    return {
      appointmentId: item.appointment.id,
      kind: item.kind,
      channel,
      phone: item.appointment.clientPhone,
      message: item.message,
      scheduledFor: now.toISOString(),
      status,
      reason,
    };
  });
}

/**
 * Provedor de envio plugável. O manual abre o wa.me (um toque). QR e API
 * oficial dependem de serviço externo ainda não configurado neste
 * ambiente: `send` recusa com o motivo em vez de fingir que enviou.
 */
export interface ReminderProvider {
  channel: ReminderChannel;
  /** Serviço de envio configurado e pronto? */
  configured: boolean;
  send(job: ReminderJob): Promise<{ ok: boolean; error?: string }>;
}

export const manualReminderProvider: ReminderProvider = {
  channel: 'manual',
  configured: true,
  async send() {
    return { ok: false, error: 'Canal manual: envie pela central com um toque.' };
  },
};

export const qrReminderProvider: ReminderProvider = {
  channel: 'qr',
  // Ligar exige o serviço Evolution API/Baileys rodando em VPS própria
  // (Docker + Postgres + Redis) e a instância do estúdio conectada.
  configured: false,
  async send() {
    return {
      ok: false,
      error:
        'Serviço de envio por QR ainda não ativado. Use a central de um toque por enquanto.',
    };
  },
};

export const officialReminderProvider: ReminderProvider = {
  channel: 'api_oficial',
  // Ligar exige conta Meta Business, número dedicado na WhatsApp
  // Business Platform, template de utilidade aprovado e agendador.
  configured: false,
  async send() {
    return {
      ok: false,
      error:
        'API oficial do WhatsApp ainda não ativada. Use a central de um toque por enquanto.',
    };
  },
};

export function reminderProviderFor(channel: ReminderChannel): ReminderProvider {
  if (channel === 'qr') return qrReminderProvider;
  if (channel === 'api_oficial') return officialReminderProvider;
  return manualReminderProvider;
}
