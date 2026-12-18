import type { Appointment } from '../types';

/**
 * Regras de conflito da agenda.
 *
 * Um horário está ocupado se o atendimento novo sobrepõe qualquer
 * atendimento existente (não cancelado) no mesmo dia — considerando a
 * duração, não só o horário de início. Ex.: um alongamento das 09:00 com
 * 120 min bloqueia o horário das 10:30.
 *
 * Observação: esta checagem roda no navegador com os agendamentos que a
 * tela conhece. A garantia definitiva contra dois agendamentos simultâneos
 * pelo link público é a RPC `public_book_appointment` no banco (migração
 * do teste grátis), que confere a sobreposição antes de gravar.
 */

/**
 * Horários fixos antigos do portal. Não são mais usados: os horários
 * oferecidos vêm dos horários de funcionamento do estúdio
 * (`src/lib/workingHours.ts`). Mantido só para compatibilidade.
 */
export const BOOKING_TIME_SLOTS = ['09:00', '10:30', '13:00', '14:30', '16:00', '17:30'] as const;

export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return NaN;
  return hours * 60 + minutes;
}

export function overlaps(
  startA: string,
  durationA: number,
  startB: string,
  durationB: number
): boolean {
  const aStart = timeToMinutes(startA);
  const bStart = timeToMinutes(startB);
  if (!Number.isFinite(aStart) || !Number.isFinite(bStart)) return false;
  const aEnd = aStart + Math.max(durationA || 0, 0);
  const bEnd = bStart + Math.max(durationB || 0, 0);
  return aStart < bEnd && bStart < aEnd;
}

export function isSlotBooked(
  appointments: Pick<Appointment, 'date' | 'time' | 'durationMinutes' | 'status'>[],
  date: string,
  time: string,
  durationMinutes: number
): boolean {
  return appointments.some(
    (appointment) =>
      appointment.date === date &&
      appointment.status !== 'cancelado' &&
      overlaps(time, durationMinutes, appointment.time, appointment.durationMinutes)
  );
}

// ---------------------------------------------------------------------------
// Conflito POR PROFISSIONAL (função Unidades + Profissionais, Premium+)
//
// Com equipe, a trava deixa de ser do salão inteiro: duas clientes podem
// ocupar o mesmo horário com profissionais diferentes. Um atendimento SEM
// profissional definida (legado, de antes da função) bloqueia todas —
// é a leitura conservadora até a migração atribuir a profissional padrão.
// ---------------------------------------------------------------------------

export type ProfessionalBusySlot = Pick<
  Appointment,
  'date' | 'time' | 'durationMinutes' | 'status'
> & { professionalId?: string | null };

/** A profissional está ocupada nesse horário (sobreposição com a agenda dela)? */
export function isSlotBookedForProfessional(
  appointments: ProfessionalBusySlot[],
  date: string,
  time: string,
  durationMinutes: number,
  professionalId: string
): boolean {
  return appointments.some(
    (appointment) =>
      appointment.date === date &&
      appointment.status !== 'cancelado' &&
      // Sem profissional definida = bloqueia qualquer uma (legado).
      (!appointment.professionalId || appointment.professionalId === professionalId) &&
      overlaps(time, durationMinutes, appointment.time, appointment.durationMinutes)
  );
}

/**
 * "Sem preferência": o horário serve se PELO MENOS UMA das profissionais
 * candidatas estiver livre nele.
 */
export function isSlotFreeForAnyProfessional(
  appointments: ProfessionalBusySlot[],
  date: string,
  time: string,
  durationMinutes: number,
  professionalIds: string[]
): boolean {
  if (professionalIds.length === 0) return false;
  return professionalIds.some(
    (professionalId) =>
      !isSlotBookedForProfessional(appointments, date, time, durationMinutes, professionalId)
  );
}
