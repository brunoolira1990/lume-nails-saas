import type { Appointment, AppointmentStatus, PaymentMethod } from '../types';

/**
 * Conversão agendamento <-> linha do banco, nas duas grafias:
 * real (pt): cliente_id/servico_id/valor_total/data_hora_inicio/fim;
 * app (en): clientid/serviceids/totalprice/date/time.
 * Módulo puro (sem import.meta.env) para ser testável fora do navegador.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Data/hora de um instante no fuso do estúdio (America/Sao_Paulo). */
function saoPauloDateTime(instant: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

export function mapAppointmentFromDb(r: any): Appointment {
  const startRaw = r.data_hora_inicio || r.dataHoraInicio || null;
  const start = startRaw ? new Date(startRaw) : null;
  const startValid = start && !Number.isNaN(start.getTime()) ? start : null;
  const endRaw = r.data_hora_fim || null;
  const end = endRaw ? new Date(endRaw) : null;
  const durationFromRange =
    startValid && end && !Number.isNaN(end.getTime())
      ? Math.max(Math.round((end.getTime() - startValid.getTime()) / 60000), 0)
      : 0;
  // Sem date/time gravados, deriva de data_hora_inicio no fuso do
  // estúdio — não no fuso do navegador de quem abre o painel.
  const fromStart = startValid ? saoPauloDateTime(startValid) : null;
  const serviceIds = Array.isArray(r.serviceids)
    ? r.serviceids
    : Array.isArray(r.serviceIds)
      ? r.serviceIds
      : r.servico_id
        ? [String(r.servico_id)]
        : [];
  return {
    id: r.id,
    salonId: r.salon_id || r.salonId || '',
    unitId: r.unidade_id || r.unit_id || r.unitId || undefined,
    professionalId: r.profissional_id || r.professional_id || r.professionalId || undefined,
    clientId: r.clientid || r.clientId || r.cliente_id || '',
    clientName:
      r.clientname || r.clientName || r.nome_cliente || r.cliente_nome || '',
    clientPhone:
      r.clientphone || r.clientPhone || r.telefone_cliente || '',
    serviceIds,
    serviceNames: Array.isArray(r.servicenames)
      ? r.servicenames
      : Array.isArray(r.serviceNames)
        ? r.serviceNames
        : [],
    date: r.date || fromStart?.date || '',
    time: r.time || fromStart?.time || '',
    durationMinutes: Number(
      r.durationminutes || r.durationMinutes || durationFromRange || 60
    ),
    totalPrice: Number(r.totalprice || r.totalPrice || r.valor_total || 0),
    status: (r.status || 'agendado') as AppointmentStatus,
    notes: r.notes || r.observacoes || '',
    paymentMethod: (r.paymentmethod ||
      r.paymentMethod ||
      r.forma_pagamento ||
      'pendente') as PaymentMethod,
    paid: Boolean(r.paid ?? r.pago),
  };
}

export function mapAppointmentToDb(
  a: Appointment,
  salonId: string | null
): any {
  // Grava nas duas grafias: a tabela real usa cliente_id/servico_id/
  // valor_total/data_hora_inicio; o restante do app lê date/time/etc.
  const start =
    a.date && a.time ? new Date(`${a.date}T${a.time}:00-03:00`) : null;
  const end =
    start && !Number.isNaN(start.getTime())
      ? new Date(
          start.getTime() + Math.max(a.durationMinutes || 60, 1) * 60000
        )
      : null;
  return {
    id: a.id,
    salon_id: salonId || a.salonId || null,
    unidade_id: a.unitId && UUID_PATTERN.test(a.unitId) ? a.unitId : null,
    unit_id: a.unitId && UUID_PATTERN.test(a.unitId) ? a.unitId : null,
    profissional_id:
      a.professionalId && UUID_PATTERN.test(a.professionalId)
        ? a.professionalId
        : null,
    clientid: a.clientId,
    cliente_id: UUID_PATTERN.test(a.clientId || '') ? a.clientId : null,
    clientname: a.clientName,
    clientphone: a.clientPhone,
    serviceids: a.serviceIds,
    servico_id:
      a.serviceIds.find((id) => UUID_PATTERN.test(id || '')) ?? null,
    servicenames: a.serviceNames,
    date: a.date,
    time: a.time,
    data_hora_inicio: start ? start.toISOString() : null,
    data_hora_fim: end ? end.toISOString() : null,
    durationminutes: a.durationMinutes,
    totalprice: a.totalPrice,
    valor_total: a.totalPrice,
    status: a.status,
    notes: a.notes,
    paymentmethod: a.paymentMethod,
    paid: a.paid,
  };
}
