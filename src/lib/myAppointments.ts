import type { Appointment } from '../types';

/**
 * "Meus Horários" do Portal da Cliente.
 *
 * A cliente se identifica pelo WhatsApp COMPLETO (com DDD) usado no
 * agendamento — nunca por pedaço do número. No link público quem confere
 * é a RPC `public_my_appointments` no banco (telefone exato, só futuros,
 * só daquele estúdio); este módulo guarda a mesma regra para a prévia
 * interna e para os testes. Cancelamento online só com pelo menos
 * 2 horas de antecedência; depois disso, a cliente fala com o estúdio.
 */
export const CANCEL_MIN_HOURS = 2;

/** Dígitos do telefone sem DDI 55 (aceita com ou sem +55). */
export function normalizeClientPhone(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits.slice(2);
  }
  return digits;
}

export function isValidClientPhone(phone: string | null | undefined): boolean {
  const digits = normalizeClientPhone(phone);
  return digits.length === 10 || digits.length === 11;
}

/** Igualdade exata de telefone (nunca "contém"): privacidade da cliente. */
export function phonesMatch(a: string, b: string): boolean {
  const left = normalizeClientPhone(a);
  return left.length >= 10 && left === normalizeClientPhone(b);
}

/** Início do agendamento como instante (data/hora locais do estúdio). */
export function appointmentStart(apt: Pick<Appointment, 'date' | 'time'>): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(apt.date) || !/^\d{2}:\d{2}$/.test(apt.time)) return null;
  const start = new Date(`${apt.date}T${apt.time}:00`);
  return Number.isNaN(start.getTime()) ? null : start;
}

export function canCancelOnline(
  apt: Pick<Appointment, 'date' | 'time' | 'status'>,
  now: Date = new Date()
): boolean {
  if (apt.status !== 'agendado' && apt.status !== 'confirmado') return false;
  const start = appointmentStart(apt);
  if (!start) return false;
  return start.getTime() - now.getTime() >= CANCEL_MIN_HOURS * 60 * 60 * 1000;
}

/** Futuros (ainda não começaram) daquela cliente, em ordem de data/hora. */
export function futureAppointmentsForPhone(
  appointments: Appointment[],
  phone: string,
  now: Date = new Date()
): Appointment[] {
  if (!isValidClientPhone(phone)) return [];
  return appointments
    .filter((apt) => phonesMatch(apt.clientPhone, phone))
    .filter((apt) => apt.status === 'agendado' || apt.status === 'confirmado')
    .filter((apt) => {
      const start = appointmentStart(apt);
      return start !== null && start.getTime() > now.getTime();
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

export const CANCEL_RULE_TEXT =
  'Você pode cancelar online até 2 horas antes do horário. Faltando menos de 2 horas, fale com o estúdio pelo WhatsApp para desmarcar.';
