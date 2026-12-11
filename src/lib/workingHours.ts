import type { DayWorkingHours, WeekdayKey, WorkingHours } from '../types';

/**
 * Horários de funcionamento por estúdio.
 *
 * A dona configura, no painel (aba Horários), os dias abertos, a abertura e
 * o fechamento de cada dia, uma pausa opcional (ex.: almoço), de quanto em
 * quanto tempo os horários são oferecidos à cliente e um intervalo de
 * respiro entre atendimentos. A configuração fica na coluna
 * `salons.horarios_funcionamento` (jsonb); estúdio sem configuração usa o
 * padrão abaixo, então quem já existe — assinante ou teste grátis — não
 * quebra: segunda a sábado, 9h às 18h, pausa das 12h às 13h, domingo
 * fechado.
 *
 * Este módulo é puro (sem React/Supabase) para ser testável e para o portal
 * da cliente e a tela de configuração usarem exatamente a mesma regra. A
 * garantia definitiva no agendamento público é a RPC
 * `public_book_appointment` no banco, que confere a mesma regra antes de
 * gravar (migração 20261211_horarios_funcionamento.sql).
 */

export const WEEKDAY_KEYS: readonly WeekdayKey[] = [
  'seg',
  'ter',
  'qua',
  'qui',
  'sex',
  'sab',
  'dom',
];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  seg: 'Segunda-feira',
  ter: 'Terça-feira',
  qua: 'Quarta-feira',
  qui: 'Quinta-feira',
  sex: 'Sexta-feira',
  sab: 'Sábado',
  dom: 'Domingo',
};

/** De quanto em quanto tempo um horário de início pode ser oferecido. */
export const SLOT_INTERVAL_OPTIONS = [15, 30, 45, 60, 90] as const;

/** Respiro (limpeza/organização) entre um atendimento e o próximo. */
export const BUFFER_OPTIONS = [0, 10, 15, 30] as const;

function openDay(opensAt: string, closesAt: string): DayWorkingHours {
  return { open: true, opensAt, closesAt, breakStart: '12:00', breakEnd: '13:00' };
}

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  days: {
    seg: openDay('09:00', '18:00'),
    ter: openDay('09:00', '18:00'),
    qua: openDay('09:00', '18:00'),
    qui: openDay('09:00', '18:00'),
    sex: openDay('09:00', '18:00'),
    sab: openDay('09:00', '18:00'),
    dom: { open: false, opensAt: '09:00', closesAt: '18:00', breakStart: null, breakEnd: null },
  },
  slotIntervalMinutes: 30,
  bufferMinutes: 0,
};

export function cloneWorkingHours(hours: WorkingHours): WorkingHours {
  return JSON.parse(JSON.stringify(hours)) as WorkingHours;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTime(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

/** 'HH:mm' -> minutos desde a meia-noite. Inválido devolve NaN. */
export function timeToMinutes(time: string): number {
  if (!isValidTime(time)) return NaN;
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function normalizeDay(raw: unknown, fallback: DayWorkingHours): DayWorkingHours {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const day = raw as Record<string, unknown>;
  const opensAt = isValidTime(day.opensAt) ? day.opensAt : fallback.opensAt;
  const closesAt = isValidTime(day.closesAt) ? day.closesAt : fallback.closesAt;
  const breakStart = isValidTime(day.breakStart) ? day.breakStart : null;
  const breakEnd = isValidTime(day.breakEnd) ? day.breakEnd : null;
  return {
    open: typeof day.open === 'boolean' ? day.open : fallback.open,
    opensAt,
    closesAt,
    // Pausa só vale completa e dentro do expediente; senão, sem pausa.
    breakStart:
      breakStart && breakEnd && breakStart < breakEnd && breakStart > opensAt && breakEnd < closesAt
        ? breakStart
        : null,
    breakEnd:
      breakStart && breakEnd && breakStart < breakEnd && breakStart > opensAt && breakEnd < closesAt
        ? breakEnd
        : null,
  };
}

/**
 * Lê a configuração gravada (jsonb do banco ou objeto qualquer) de forma
 * tolerante: campo ausente/inválido cai para o padrão daquele campo, sem
 * quebrar o portal. `null`/ausente = padrão completo.
 */
export function normalizeWorkingHours(raw: unknown): WorkingHours {
  if (!raw || typeof raw !== 'object') return cloneWorkingHours(DEFAULT_WORKING_HOURS);
  const input = raw as Record<string, unknown>;
  const rawDays =
    input.days && typeof input.days === 'object'
      ? (input.days as Record<string, unknown>)
      : {};
  const days = {} as Record<WeekdayKey, DayWorkingHours>;
  for (const key of WEEKDAY_KEYS) {
    days[key] = normalizeDay(rawDays[key], DEFAULT_WORKING_HOURS.days[key]);
  }
  const slotInterval = Number(input.slotIntervalMinutes);
  const buffer = Number(input.bufferMinutes);
  return {
    days,
    slotIntervalMinutes: (SLOT_INTERVAL_OPTIONS as readonly number[]).includes(slotInterval)
      ? slotInterval
      : DEFAULT_WORKING_HOURS.slotIntervalMinutes,
    bufferMinutes: (BUFFER_OPTIONS as readonly number[]).includes(buffer)
      ? buffer
      : DEFAULT_WORKING_HOURS.bufferMinutes,
  };
}

/** Erros de preenchimento para a tela de configuração (lista vazia = ok). */
export function validateWorkingHours(hours: WorkingHours): string[] {
  const errors: string[] = [];
  for (const key of WEEKDAY_KEYS) {
    const day = hours.days[key];
    if (!day.open) continue;
    const label = WEEKDAY_LABELS[key];
    if (!isValidTime(day.opensAt) || !isValidTime(day.closesAt)) {
      errors.push(`${label}: informe a abertura e o fechamento.`);
      continue;
    }
    if (day.opensAt >= day.closesAt) {
      errors.push(`${label}: o fechamento precisa ser depois da abertura.`);
      continue;
    }
    const hasBreakStart = Boolean(day.breakStart);
    const hasBreakEnd = Boolean(day.breakEnd);
    if (hasBreakStart !== hasBreakEnd) {
      errors.push(`${label}: informe o início e o fim da pausa, ou desmarque a pausa.`);
    } else if (day.breakStart && day.breakEnd) {
      if (!isValidTime(day.breakStart) || !isValidTime(day.breakEnd) || day.breakStart >= day.breakEnd) {
        errors.push(`${label}: o fim da pausa precisa ser depois do início.`);
      } else if (day.breakStart <= day.opensAt || day.breakEnd >= day.closesAt) {
        errors.push(`${label}: a pausa precisa ficar dentro do horário de funcionamento.`);
      }
    }
  }
  if (!WEEKDAY_KEYS.some((key) => hours.days[key].open)) {
    errors.push('Abra pelo menos um dia da semana, senão a cliente não consegue agendar.');
  }
  return errors;
}

/** Dia da semana de uma data 'YYYY-MM-DD', sem depender do fuso do aparelho. */
export function weekdayKeyForDate(date: string): WeekdayKey | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  // Meio-dia UTC: o dia da semana não muda com o fuso.
  const parsed = new Date(Date.UTC(year, month - 1, day, 12));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  const byJsDay: WeekdayKey[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
  return byJsDay[parsed.getUTCDay()];
}

/** Data local de hoje em 'YYYY-MM-DD' (não usa UTC, que vira o dia à noite). */
export function localDateString(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface BusySlot {
  time: string;
  durationMinutes: number;
  status?: string;
}

export interface AvailableSlotsInput {
  /** Data escolhida, 'YYYY-MM-DD'. */
  date: string;
  /** Duração total do(s) serviço(s) escolhido(s), em minutos. */
  durationMinutes: number;
  /** Configuração do estúdio; ausente/inválida usa o padrão. */
  workingHours?: WorkingHours | null;
  /** Agendamentos existentes nesse dia (cancelados são ignorados). */
  busy?: BusySlot[];
  /** Agora (injetável para teste). Horário passado de hoje não é oferecido. */
  now?: Date;
}

/**
 * Horários de início que a cliente pode escolher nesse dia:
 * dentro do funcionamento, terminando antes da pausa/fechamento, sem
 * sobrepor agendamento existente (respeitando o respiro) e sem horário
 * que já passou no dia atual. Dia fechado ou data passada devolve [].
 */
export function generateAvailableSlots(input: AvailableSlotsInput): string[] {
  const hours = normalizeWorkingHours(input.workingHours ?? null);
  const duration = Math.max(Math.round(input.durationMinutes) || 0, 1);
  const weekday = weekdayKeyForDate(input.date);
  if (!weekday) return [];

  const now = input.now ?? new Date();
  const today = localDateString(now);
  if (input.date < today) return [];
  const isToday = input.date === today;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const day = hours.days[weekday];
  if (!day.open) return [];

  const opens = timeToMinutes(day.opensAt);
  const closes = timeToMinutes(day.closesAt);
  if (!Number.isFinite(opens) || !Number.isFinite(closes) || opens >= closes) return [];

  // Trechos de atendimento: abertura->pausa e fim da pausa->fechamento.
  const segments: Array<[number, number]> =
    day.breakStart && day.breakEnd
      ? [
          [opens, timeToMinutes(day.breakStart)],
          [timeToMinutes(day.breakEnd), closes],
        ]
      : [[opens, closes]];

  const busy = (input.busy ?? [])
    .filter((slot) => slot.status !== 'cancelado' && isValidTime(slot.time))
    .map((slot) => ({
      start: timeToMinutes(slot.time),
      end: timeToMinutes(slot.time) + Math.max(slot.durationMinutes || 0, 0),
    }));

  const buffer = hours.bufferMinutes;
  const slots: string[] = [];
  for (const [segmentStart, segmentEnd] of segments) {
    // Inícios alinhados à abertura do dia (9h, 9h30, 10h... no padrão),
    // mesmo depois da pausa.
    const firstStart =
      segmentStart === opens
        ? opens
        : opens + Math.ceil((segmentStart - opens) / hours.slotIntervalMinutes) * hours.slotIntervalMinutes;
    for (
      let start = firstStart;
      start + duration <= segmentEnd;
      start += hours.slotIntervalMinutes
    ) {
      if (start < segmentStart) continue;
      if (isToday && start <= nowMinutes) continue;
      const end = start + duration;
      const conflicts = busy.some(
        (slot) => start < slot.end + buffer && slot.start < end + buffer
      );
      if (!conflicts) slots.push(minutesToTime(start));
    }
  }
  return slots;
}

/** O atendimento cabe no funcionamento desse dia? (trava do envio) */
export function isWithinWorkingHours(
  date: string,
  time: string,
  durationMinutes: number,
  workingHours?: WorkingHours | null
): boolean {
  const hours = normalizeWorkingHours(workingHours ?? null);
  const weekday = weekdayKeyForDate(date);
  if (!weekday || !isValidTime(time)) return false;
  const day = hours.days[weekday];
  if (!day.open) return false;
  const start = timeToMinutes(time);
  const end = start + Math.max(Math.round(durationMinutes) || 0, 1);
  if (start < timeToMinutes(day.opensAt) || end > timeToMinutes(day.closesAt)) return false;
  if (day.breakStart && day.breakEnd) {
    const breakStart = timeToMinutes(day.breakStart);
    const breakEnd = timeToMinutes(day.breakEnd);
    if (start < breakEnd && breakStart < end) return false;
  }
  return true;
}

/** Resumo curto para a cliente, ex.: "Segunda a sábado, das 09:00 às 18:00". */
export function workingHoursSummary(workingHours?: WorkingHours | null): string {
  const hours = normalizeWorkingHours(workingHours ?? null);
  const openKeys = WEEKDAY_KEYS.filter((key) => hours.days[key].open);
  if (openKeys.length === 0) return 'Agendamento online fechado no momento.';
  const short: Record<WeekdayKey, string> = {
    seg: 'segunda',
    ter: 'terça',
    qua: 'quarta',
    qui: 'quinta',
    sex: 'sexta',
    sab: 'sábado',
    dom: 'domingo',
  };
  const first = hours.days[openKeys[0]];
  const sameTimeEveryDay = openKeys.every(
    (key) => hours.days[key].opensAt === first.opensAt && hours.days[key].closesAt === first.closesAt
  );
  const isContiguous =
    WEEKDAY_KEYS.indexOf(openKeys[openKeys.length - 1]) - WEEKDAY_KEYS.indexOf(openKeys[0]) ===
    openKeys.length - 1;
  const daysLabel =
    openKeys.length === 1
      ? short[openKeys[0]]
      : isContiguous
        ? `${short[openKeys[0]]} a ${short[openKeys[openKeys.length - 1]]}`
        : openKeys.map((key) => short[key]).join(', ');
  const label = daysLabel.charAt(0).toUpperCase() + daysLabel.slice(1);
  return sameTimeEveryDay
    ? `${label}, das ${first.opensAt} às ${first.closesAt}.`
    : `${label} (horário varia por dia).`;
}
