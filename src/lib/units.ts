import type { Profissional, SalonUnit } from '../types';

/**
 * Unidades + Profissionais (planos Premium/Personalizado).
 *
 * Módulo puro (sem import.meta.env) para ser testável fora do navegador:
 * mapeadores banco <-> app e as regras de equipe (quem atende qual
 * serviço, unidade/profissional padrão, candidatas do agendamento).
 *
 * Modelo:
 * - Toda conta tem UMA unidade padrão (a original) e UMA profissional
 *   padrão (a dona). Contas antigas ganham as duas na migração
 *   20261218000001; contas novas, na criação (trigger no banco).
 * - Cada profissional pertence a UMA unidade.
 * - `serviceIds` vazio na profissional = ela atende TODOS os serviços.
 * - Horários de funcionamento são do salão inteiro nesta versão (não
 *   variam por unidade nem por profissional).
 */

type Row = Record<string, any>;

function readString(row: Row, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row?.[key];
    if (typeof value === 'string' && value.trim()) return value;
    if (typeof value === 'number') return String(value);
  }
  return undefined;
}

function readBool(row: Row, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = row?.[key];
    if (typeof value === 'boolean') return value;
  }
  return undefined;
}

function readIdList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && Boolean(item));
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return readIdList(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

// ---------------------------------------------------------------------------
// Mapeadores
// ---------------------------------------------------------------------------

export function mapUnitFromDb(r: Row): SalonUnit {
  return {
    id: readString(r, ['id']) ?? '',
    salonId: readString(r, ['salon_id', 'salonId']),
    name: readString(r, ['name', 'nome']) ?? '',
    address: readString(r, ['address', 'endereco']),
    active: readBool(r, ['active', 'ativo']) ?? true,
    isDefault: readBool(r, ['is_default', 'padrao']) ?? false,
    createdAt: readString(r, ['created_at', 'createdAt']),
  };
}

export function mapUnitToDb(unit: SalonUnit, salonId?: string | null): Row {
  return {
    id: unit.id,
    salon_id: salonId || unit.salonId || null,
    name: unit.name,
    nome: unit.name,
    address: unit.address ?? null,
    endereco: unit.address ?? null,
    active: unit.active,
    ativo: unit.active,
    padrao: Boolean(unit.isDefault),
  };
}

export function mapProfessionalFromDb(r: Row): Profissional {
  return {
    id: readString(r, ['id']) ?? '',
    salonId: readString(r, ['salon_id', 'salonId']) ?? '',
    unitId: readString(r, ['unit_id', 'unidade_id', 'unitId']),
    name: readString(r, ['name', 'nome']) ?? '',
    email: readString(r, ['email']),
    phone: readString(r, ['phone', 'telefone']),
    photoUrl: readString(r, ['photo_url', 'foto_url', 'photoUrl']),
    serviceIds: readIdList(r?.service_ids ?? r?.servico_ids ?? r?.serviceIds),
    active: readBool(r, ['active', 'ativo']) ?? true,
    isDefault: readBool(r, ['is_default', 'padrao']) ?? false,
    createdAt: readString(r, ['created_at', 'createdAt']),
  };
}

export function mapProfessionalToDb(
  professional: Profissional,
  salonId?: string | null
): Row {
  const serviceIds = professional.serviceIds ?? [];
  return {
    id: professional.id,
    salon_id: salonId || professional.salonId || null,
    unit_id: professional.unitId ?? null,
    unidade_id: professional.unitId ?? null,
    name: professional.name,
    nome: professional.name,
    email: professional.email ?? null,
    phone: professional.phone ?? null,
    telefone: professional.phone ?? null,
    photo_url: professional.photoUrl ?? null,
    foto_url: professional.photoUrl ?? null,
    service_ids: serviceIds,
    servico_ids: serviceIds,
    active: professional.active ?? true,
    ativo: professional.active ?? true,
    padrao: Boolean(professional.isDefault),
  };
}

// ---------------------------------------------------------------------------
// Regras de equipe
// ---------------------------------------------------------------------------

export function activeUnits(units: SalonUnit[]): SalonUnit[] {
  return units.filter((unit) => unit.active);
}

export function activeProfessionals(professionals: Profissional[]): Profissional[] {
  return professionals.filter((professional) => professional.active ?? true);
}

/** Unidade padrão do salão (fallback: a primeira ativa / a primeira). */
export function defaultUnit(units: SalonUnit[]): SalonUnit | null {
  return (
    units.find((unit) => unit.isDefault) ??
    activeUnits(units)[0] ??
    units[0] ??
    null
  );
}

export function professionalsOfUnit(
  professionals: Profissional[],
  unitId: string | null | undefined
): Profissional[] {
  if (!unitId) return professionals;
  return professionals.filter(
    (professional) => !professional.unitId || professional.unitId === unitId
  );
}

/**
 * Profissional padrão: a dona da unidade dada; sem dona na unidade, a
 * primeira ativa DELA (nunca a dona de outra unidade); sem unidade,
 * a dona do salão.
 */
export function defaultProfessional(
  professionals: Profissional[],
  unitId?: string | null
): Profissional | null {
  const inUnit = unitId ? professionalsOfUnit(professionals, unitId) : professionals;
  return (
    inUnit.find((professional) => professional.isDefault) ??
    activeProfessionals(inUnit)[0] ??
    professionals.find((professional) => professional.isDefault) ??
    inUnit[0] ??
    null
  );
}

/** A profissional realiza o serviço? Lista vazia = todos os serviços. */
export function professionalDoesService(
  professional: Profissional,
  serviceId: string | null | undefined
): boolean {
  if (!serviceId) return true;
  const serviceIds = professional.serviceIds ?? [];
  return serviceIds.length === 0 || serviceIds.includes(serviceId);
}

export interface BookingCandidates {
  unit: SalonUnit | null;
  /** Profissionais ativas da unidade que realizam o serviço principal. */
  professionals: Profissional[];
}

/**
 * Quem pode atender um agendamento: profissionais ativas da unidade
 * escolhida que realizam o serviço principal. Sem unidade escolhida,
 * vale a unidade padrão.
 */
export function bookingCandidates(
  units: SalonUnit[],
  professionals: Profissional[],
  input: { unitId?: string | null; serviceId?: string | null }
): BookingCandidates {
  const unit =
    (input.unitId ? units.find((u) => u.id === input.unitId) : null) ??
    defaultUnit(units);
  const inUnit = activeProfessionals(
    unit ? professionalsOfUnit(professionals, unit.id) : professionals
  );
  return {
    unit,
    professionals: inUnit.filter((professional) =>
      professionalDoesService(professional, input.serviceId)
    ),
  };
}

/** Nome de exibição: "Nome — Unidade" (o que a cliente vê no link). */
export function professionalDisplayName(
  professional: Profissional,
  units: SalonUnit[]
): string {
  const unit = units.find((u) => u.id === professional.unitId);
  return unit ? `${professional.name} — ${unit.name}` : professional.name;
}

export function unitNameById(
  units: SalonUnit[],
  unitId: string | null | undefined
): string | null {
  if (!unitId) return null;
  return units.find((unit) => unit.id === unitId)?.name ?? null;
}

export function professionalNameById(
  professionals: Profissional[],
  professionalId: string | null | undefined
): string | null {
  if (!professionalId) return null;
  return professionals.find((p) => p.id === professionalId)?.name ?? null;
}
