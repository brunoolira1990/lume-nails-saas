import { createClient, SupabaseClient, type User, type Session } from '@supabase/supabase-js';
import {
  Appointment,
  Client,
  ServiceItem,
  Transaction,
  PolishItem,
  Profissional,
  Salon,
  SalonPlan,
  SalonUnit,
  WorkingHours,
  ReminderConfig,
} from '../types';
import {
  mapProfessionalFromDb,
  mapProfessionalToDb,
  mapUnitFromDb,
  mapUnitToDb,
} from './units';
import { GoogleBusinessConfig } from '../utils/googleBusiness';
import {
  SALON_ADDRESS_KEYS,
  SALON_CREATED_AT_KEYS,
  SALON_EMAIL_KEYS,
  SALON_LOGO_KEYS,
  SALON_NAME_KEYS,
  SALON_OWNER_KEYS,
  SALON_PHONE_KEYS,
  SALON_PLAN_KEYS,
  SALON_STATUS_KEYS,
  SALON_TRIAL_ENDS_AT_KEYS,
  SALON_SEGMENT_KEYS,
  SALON_TRIAL_STARTED_AT_KEYS,
  SALON_UPDATED_AT_KEYS,
  SALON_WORKING_HOURS_KEYS,
  SALON_REMINDER_CONFIG_KEYS,
  normalizeSalonPlan,
  normalizeSalonStatus,
  readDbString,
  readDbValue,
  type DbRow,
} from './salonFields';
import { normalizeWorkingHours } from './workingHours';
import {
  mapAppointmentFromDb,
  mapAppointmentToDb,
} from './appointmentMapping';

export { mapAppointmentFromDb, mapAppointmentToDb };
import {
  normalizeReminderConfig,
  type ReminderKind,
  type SentReminder,
} from './reminders';

// O .env é a única fonte da verdade: sem fallback embutido no código.
const supabaseUrl: string = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey: string = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://xyzcompany.supabase.co' &&
    !supabaseUrl.includes('placeholder')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

// ---------------------------------------------------------------------------
// Sessão do salão atual (multi-tenant)
// ---------------------------------------------------------------------------
// O ID do salão do usuário logado é armazenado aqui após o login e é lido por
// todas as operações de leitura (filtro) e gravação (inserção automática).
let currentSalonId: string | null = null;
let currentUser: User | null = null;

export function setCurrentSalonId(salonId: string | null) {
  currentSalonId = salonId;
}

export function getCurrentSalonId(): string | null {
  return currentSalonId;
}

export function setCurrentUser(user: User | null) {
  currentUser = user;
}

export function getCurrentUser(): User | null {
  return currentUser;
}

// ---------------------------------------------------------------------------
// Auth (Supabase Auth)
// ---------------------------------------------------------------------------

export async function signInWithPassword(email: string, password: string) {
  if (!supabase) throw new Error('Supabase não inicializado');
  return supabase.auth.signInWithPassword({ email, password });
}

/**
 * Cadastro direto da dona do estúdio para o teste grátis de 7 dias.
 * Só e-mail e senha. Se a confirmação de e-mail estiver ativa
 * no Supabase Auth, a resposta vem sem sessão — nesse caso o salão em
 * teste é criado logo após o primeiro login (ver `startTrial`).
 */
export async function signUpWithPassword(
  email: string,
  password: string,
  metadata: { nome?: string; nomeEstudio?: string } = {}
) {
  if (!supabase) throw new Error('Supabase não inicializado');
  return supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        nome: metadata.nome?.trim() || undefined,
        nome_estudio: metadata.nomeEstudio?.trim() || undefined,
      },
    },
  });
}

export interface StartTrialInput {
  studioName: string;
  phone: string;
  plan: SalonPlan;
  /** Segmento do estúdio (unhas, sobrancelha, estética...), opcional. */
  segment?: string;
}

export interface StartTrialResult {
  salonId: string | null;
  slug: string | null;
  trialEndsAt: string | null;
  error: string | null;
}

/**
 * Cria o salão em teste grátis para a usuária logada, via RPC
 * `start_trial` (SECURITY DEFINER). O banco decide o prazo (fim do 7º dia
 * em America/Sao_Paulo) e recusa um segundo teste para quem já tem salão
 * ou já usou o teste com o mesmo e-mail.
 */
export async function startTrial(input: StartTrialInput): Promise<StartTrialResult> {
  if (!supabase) {
    return { salonId: null, slug: null, trialEndsAt: null, error: 'Supabase não inicializado' };
  }

  const { data, error } = await supabase.rpc('start_trial', {
    p_nome_estudio: input.studioName.trim(),
    p_telefone: input.phone.trim(),
    p_plano: input.plan,
    p_segmento: input.segment?.trim() || null,
  });

  if (error) {
    return { salonId: null, slug: null, trialEndsAt: null, error: error.message };
  }

  const row = (Array.isArray(data) ? data[0] : data) as
    | { salon_id?: unknown; salon_slug?: unknown; trial_ends_at?: unknown }
    | null
    | undefined;

  return {
    salonId: typeof row?.salon_id === 'string' ? row.salon_id : null,
    slug: typeof row?.salon_slug === 'string' ? row.salon_slug : null,
    trialEndsAt: typeof row?.trial_ends_at === 'string' ? row.trial_ends_at : null,
    error: null,
  };
}

/** Define a senha da sessão atual (convite aceito ou recuperação). */
export async function updatePassword(password: string) {
  if (!supabase) throw new Error('Supabase não inicializado');
  return supabase.auth.updateUser({ password });
}

/**
 * Envia e-mail de recuperação de senha. O link volta para a origem do site
 * com type=recovery no hash; o app mostra a tela "Definir sua senha".
 * A origem precisa estar em Authentication > URL Configuration > Redirect URLs.
 */
export async function requestPasswordReset(email: string) {
  if (!supabase) throw new Error('Supabase não inicializado');
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
  return supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
}

export async function signOut() {
  if (!supabase) return;
  await supabase.auth.signOut();
  setCurrentSalonId(null);
  setCurrentUser(null);
}

export async function getSession() {
  if (!supabase) return { data: { session: null } as any, error: null };
  return supabase.auth.getSession();
}

export function onAuthStateChange(callback: (event: string, session: any) => void) {
  if (!supabase) return { data: { subscription: { unsubscribe: () => {} } } };
  return supabase.auth.onAuthStateChange(callback);
}

// Busca o salão vinculado ao usuário autenticado.
// Tenta primeiro a tabela profiles (padrão Supabase) e, como fallback, salons
// filtrada pelo owner_id. Ajuste os nomes de coluna se seu schema usar outros.
export async function fetchUserSalon(userId: string): Promise<Salon | null> {  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('salon_id')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data?.salon_id) {
      const { data: salon, error: salonError } = await supabase
        .from('salons')
        .select('*')
        .eq('id', data.salon_id)
        .maybeSingle();
      if (!salonError && salon) return mapSalonFromDb(salon);
    }
  } catch {
    // ignora e tenta o fallback abaixo
  }

  try {
    // O schema real pode usar `owner_id` ou `proprietario_id`. Tentamos as duas
    // grafias e usamos a primeira que responder sem erro de coluna inexistente.
    for (const ownerColumn of ['owner_id', 'proprietario_id'] as const) {
      const { data, error } = await supabase
        .from('salons')
        .select('*')
        .eq(ownerColumn, userId)
        .maybeSingle();
      if (!error && data) return mapSalonFromDb(data);
    }
  } catch {
    return null;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Identidade pública do salão (Portal da Cliente)
// ---------------------------------------------------------------------------
// A cliente não tem login, então lê nome/logo/contato por uma RPC pública que
// expõe o mínimo necessário. Se a RPC ainda não existir no projeto, devolve
// null e o portal segue com a marca padrão do Lume Nails.
export interface PublicSalonBranding {
  id: string;
  name: string;
  logoUrl?: string;
  phone?: string;
  address?: string;
  /** Área do estúdio (unhas, sobrancelha, ...): adapta os textos do portal. */
  segment?: string;
}

function mapPublicSalonBranding(
  data: unknown,
  fallbackId: string
): PublicSalonBranding | null {
  const raw = Array.isArray(data) ? data[0] : data;
  if (!raw || typeof raw !== 'object') return null;

  // A RPC pode devolver os 5 campos da migração (`name`, `phone`, ...) ou a
  // linha do salão com as grafias pt-BR (`nome`, `telefone`, `endereco`, ...).
  const row = raw as DbRow;
  const name = readDbString(row, ['name', 'nome']) ?? '';
  const logoUrl = readDbString(row, ['logo_url']) ?? '';
  const phone =
    readDbString(row, ['phone', 'telefone', 'whatsapp', 'celular']) ?? '';
  const address = readDbString(row, ['address', 'endereco']) ?? '';
  const segment = readDbString(row, ['segment', 'segmento']) ?? '';

  return {
    id: readDbString(row, ['salon_id', 'id']) ?? fallbackId,
    name: name || 'Lume Nails',
    logoUrl: logoUrl || undefined,
    phone: phone || undefined,
    address: address || undefined,
    segment: segment || undefined,
  };
}

export async function fetchPublicSalonBranding(
  salonId: string
): Promise<PublicSalonBranding | null> {
  if (!supabase) return null;
  const id = salonId.trim();
  if (!id) return null;

  try {
    const { data, error } = await supabase.rpc('public_salon_branding', {
      p_salon_id: id,
    });

    if (error) {
      console.warn(`Aviso: branding público indisponível (${error.message}).`);
      return null;
    }

    return mapPublicSalonBranding(data, id);
  } catch (error) {
    console.warn('Aviso: falha ao carregar a identidade pública do salão.', error);
    return null;
  }
}

/** Igual a `fetchPublicSalonBranding`, mas localiza o salão pelo slug público. */
export async function fetchPublicSalonBrandingBySlug(
  salonSlug: string
): Promise<PublicSalonBranding | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug) return null;

  try {
    const { data, error } = await supabase.rpc('public_salon_branding_by_slug', {
      salon_slug: slug,
    });

    if (error) {
      console.warn(`Aviso: branding público por slug indisponível (${error.message}).`);
      return null;
    }

    return mapPublicSalonBranding(data, slug);
  } catch (error) {
    console.warn('Aviso: falha ao carregar a identidade pública do salão.', error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Agendamento público pelo link da cliente (/cliente/<slug>)
// ---------------------------------------------------------------------------
// A cliente não tem login: serviços, horários ocupados e a gravação do
// agendamento passam por RPCs SECURITY DEFINER que expõem só o mínimo
// (sem dados de outras clientes) e conferem conflito de horário no banco
// antes de gravar. Ver migração 20261211_trial_7_dias.sql.

export interface PublicBusySlot {
  time: string;
  durationMinutes: number;
  /** Profissional do atendimento (Premium+); null = sem profissional (legado). */
  professionalId?: string | null;
  unitId?: string | null;
}

/** Linha da RPC pública -> serviço do portal (aceita grafia pt e en). */
export function mapPublicServiceRow(row: DbRow): ServiceItem {
  const active = readDbValue(row, ['active', 'ativo']);
  return {
    id: readDbString(row, ['id']) ?? '',
    name: readDbString(row, ['name', 'nome']) ?? '',
    category: readDbString(row, ['category', 'categoria']) ?? 'outros',
    price: Number(readDbValue(row, ['price', 'preco']) ?? 0),
    durationMinutes: Number(
      readDbValue(row, [
        'duration_minutes',
        'durationminutes',
        'duracao_minutos',
        'duracao',
      ]) ?? 60
    ),
    description: readDbString(row, ['description', 'descricao']) ?? '',
    active: active === undefined || active === null ? true : Boolean(active),
    popular: Boolean(readDbValue(row, ['popular'])),
  };
}

export async function fetchPublicSalonServices(
  salonSlug: string
): Promise<ServiceItem[] | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug) return null;
  try {
    const { data, error } = await supabase.rpc('public_salon_services', {
      p_slug: slug,
    });
    if (error) {
      console.warn(`Aviso: serviços públicos indisponíveis (${error.message}).`);
      return null;
    }
    if (!Array.isArray(data)) return null;
    return data
      .map((row: DbRow) => mapPublicServiceRow(row))
      .filter((service) => service.id && service.name);
  } catch (error) {
    console.warn('Aviso: falha ao carregar serviços públicos.', error);
    return null;
  }
}

export async function fetchPublicBusySlots(
  salonSlug: string,
  date: string
): Promise<PublicBusySlot[] | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug || !date) return null;
  try {
    const { data, error } = await supabase.rpc('public_salon_busy_slots', {
      p_slug: slug,
      p_date: date,
    });
    if (error) {
      console.warn(`Aviso: horários ocupados indisponíveis (${error.message}).`);
      return null;
    }
    if (!Array.isArray(data)) return null;
    return data
      .map((row: DbRow) => ({
        time: readDbString(row, ['slot_time', 'time', 'horario']) ?? '',
        durationMinutes: Number(
          readDbValue(row, ['duration_minutes', 'durationminutes', 'duracao']) ?? 60
        ),
        professionalId: readDbString(row, ['professional_id', 'profissional_id']) ?? null,
        unitId: readDbString(row, ['unit_id', 'unidade_id']) ?? null,
      }))
      .filter((slot) => slot.time);
  } catch (error) {
    console.warn('Aviso: falha ao carregar horários ocupados.', error);
    return null;
  }
}

export interface PublicBookingInput {
  salonSlug: string;
  clientName: string;
  clientPhone: string;
  serviceIds: string[];
  date: string;
  time: string;
  notes: string;
  /**
   * Unidade/profissional escolhidas no link (Premium+). Só são enviadas
   * quando o estúdio tem a função de equipe: a RPC com esses parâmetros
   * é a sobrecarga nova da migração 20261218000001.
   */
  unitId?: string | null;
  professionalId?: string | null;
}

export interface PublicBookingResult {
  appointmentId: string | null;
  totalPrice: number | null;
  durationMinutes: number | null;
  error: string | null;
}

export async function publicBookAppointment(
  input: PublicBookingInput
): Promise<PublicBookingResult> {
  if (!supabase) {
    return { appointmentId: null, totalPrice: null, durationMinutes: null, error: 'Supabase não inicializado' };
  }
  const args: Record<string, unknown> = {
    p_slug: input.salonSlug.trim(),
    p_client_name: input.clientName.trim(),
    p_client_phone: input.clientPhone.trim(),
    p_service_ids: input.serviceIds,
    p_date: input.date,
    p_time: input.time,
    p_notes: input.notes.trim(),
  };
  // Equipe (Premium+): com unidade ou profissional, chama a sobrecarga
  // nova da RPC (9 argumentos). Sem equipe, mantém a chamada original.
  if (input.unitId || input.professionalId) {
    args.p_unit_id = input.unitId ?? null;
    args.p_professional_id = input.professionalId ?? null;
  }
  const { data, error } = await supabase.rpc('public_book_appointment', args);
  if (error) {
    return { appointmentId: null, totalPrice: null, durationMinutes: null, error: error.message };
  }
  const row = (Array.isArray(data) ? data[0] : data) as DbRow | null | undefined;
  return {
    appointmentId: row ? readDbString(row, ['appointment_id', 'id']) ?? null : null,
    totalPrice: row ? Number(readDbValue(row, ['total_price', 'totalprice']) ?? NaN) || null : null,
    durationMinutes: row
      ? Number(readDbValue(row, ['duration_minutes', 'durationminutes']) ?? NaN) || null
      : null,
    error: null,
  };
}

/**
 * Horários de funcionamento do estúdio para o portal público. A RPC devolve
 * a configuração gravada ou null (estúdio sem configuração / RPC ainda não
 * aplicada): nos dois casos o portal usa o padrão seg–sáb 9h–18h.
 */
export async function fetchPublicSalonWorkingHours(
  salonSlug: string
): Promise<WorkingHours | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug) return null;
  try {
    const { data, error } = await supabase.rpc('public_salon_working_hours', {
      p_slug: slug,
    });
    if (error) {
      console.warn(`Aviso: horários de funcionamento indisponíveis (${error.message}).`);
      return null;
    }
    const raw = Array.isArray(data) ? data[0] : data;
    if (!raw) return null;
    // A RPC pode devolver o jsonb direto ou uma linha { horarios_funcionamento }.
    const config =
      typeof raw === 'object' && raw !== null && 'horarios_funcionamento' in raw
        ? (raw as DbRow).horarios_funcionamento
        : raw;
    return config ? normalizeWorkingHours(config) : null;
  } catch (error) {
    console.warn('Aviso: falha ao carregar horários de funcionamento.', error);
    return null;
  }
}

/**
 * Plano do estúdio para o portal público decidir se o agendamento online
 * está liberado (Portal da Cliente é do Pro para cima). RPC ainda não
 * aplicada ou salão não encontrado devolve null e o portal não bloqueia
 * por plano — quem barra de verdade é o banco ao gravar.
 */
export async function fetchPublicSalonPlan(
  salonSlug: string
): Promise<SalonPlan | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug) return null;
  try {
    const { data, error } = await supabase.rpc('public_salon_plan', { p_slug: slug });
    if (error) {
      console.warn(`Aviso: plano público indisponível (${error.message}).`);
      return null;
    }
    const raw = Array.isArray(data) ? data[0] : data;
    const plan =
      typeof raw === 'string'
        ? raw
        : raw && typeof raw === 'object'
          ? readDbString(raw as DbRow, ['plano', 'plan', 'public_salon_plan'])
          : undefined;
    return plan ? normalizeSalonPlan(plan) : null;
  } catch (error) {
    console.warn('Aviso: falha ao carregar o plano público.', error);
    return null;
  }
}


// ---------------------------------------------------------------------------
// Meus Horários + cancelamento online (telefone exato, mínimo 2h)
// ---------------------------------------------------------------------------
export interface PublicSalonTeam {
  units: SalonUnit[];
  professionals: Profissional[];
}

/**
 * Equipe pública do estúdio (unidades + profissionais ativas) para o link
 * da cliente montar as escolhas de unidade/profissional. RPC devolve
 * vazio quando o plano não tem a função (Básico/Pro) ou quando a
 * migração 20261218000001 ainda não foi aplicada — nos dois casos o
 * portal segue o fluxo de sempre, sem as escolhas de equipe.
 */
export async function fetchPublicSalonTeam(
  salonSlug: string
): Promise<PublicSalonTeam | null> {
  if (!supabase) return null;
  const slug = salonSlug.trim();
  if (!slug) return null;
  try {
    const { data, error } = await supabase.rpc('public_salon_team', {
      p_slug: slug,
    });
    if (error) {
      console.warn(`Aviso: equipe pública indisponível (${error.message}).`);
      return null;
    }
    if (!Array.isArray(data)) return null;
    const unitsById = new Map<string, SalonUnit>();
    const professionals: Profissional[] = [];
    for (const row of data as DbRow[]) {
      const unitId = readDbString(row, ['unit_id', 'unidade_id']);
      if (unitId && !unitsById.has(unitId)) {
        unitsById.set(unitId, {
          id: unitId,
          name: readDbString(row, ['unit_name', 'unidade_nome']) ?? '',
          address: readDbString(row, ['unit_address', 'unidade_endereco']),
          active: true,
          isDefault: Boolean(readDbValue(row, ['unit_is_default', 'unidade_padrao'])),
        });
      }
      const professionalId = readDbString(row, ['professional_id', 'profissional_id']);
      if (professionalId) {
        professionals.push({
          id: professionalId,
          salonId: '',
          unitId: unitId ?? undefined,
          name: readDbString(row, ['professional_name', 'profissional_nome']) ?? '',
          photoUrl: readDbString(row, ['professional_photo_url', 'profissional_foto_url']),
          serviceIds: Array.isArray(row.professional_service_ids)
            ? (row.professional_service_ids as unknown[]).filter(
                (item): item is string => typeof item === 'string'
              )
            : Array.isArray(row.service_ids)
              ? (row.service_ids as unknown[]).filter(
                  (item): item is string => typeof item === 'string'
                )
              : [],
          active: true,
          isDefault: Boolean(
            readDbValue(row, ['professional_is_default', 'profissional_padrao'])
          ),
        });
      }
    }
    return {
      units: [...unitsById.values()].filter((unit) => unit.name),
      professionals: professionals.filter((professional) => professional.name),
    };
  } catch (error) {
    console.warn('Aviso: falha ao carregar equipe pública.', error);
    return null;
  }
}

export interface MyAppointment {
  id: string;
  serviceNames: string[];
  date: string;
  time: string;
  durationMinutes: number;
  totalPrice: number;
  status: string;
  canCancel: boolean;
}

export async function fetchMyAppointments(
  salonSlug: string,
  phone: string
): Promise<{ appointments: MyAppointment[] | null; error: string | null }> {
  if (!supabase) return { appointments: null, error: 'Supabase não configurado.' };
  const { data, error } = await supabase.rpc('public_my_appointments', {
    p_slug: salonSlug.trim(),
    p_phone: phone.trim(),
  });
  if (error) return { appointments: null, error: error.message };
  const rows = Array.isArray(data) ? (data as DbRow[]) : [];
  return {
    appointments: rows.map((row) => ({
      id: readDbString(row, ['appointment_id', 'id']) ?? '',
      serviceNames: Array.isArray(row.service_names)
        ? (row.service_names as unknown[]).map(String)
        : [],
      date: readDbString(row, ['appointment_date', 'date']) ?? '',
      time: readDbString(row, ['appointment_time', 'time']) ?? '',
      durationMinutes: Number(readDbValue(row, ['duration_minutes']) ?? 60),
      totalPrice: Number(readDbValue(row, ['total_price']) ?? 0),
      status: readDbString(row, ['appointment_status', 'status']) ?? 'agendado',
      canCancel: Boolean(readDbValue(row, ['can_cancel'])),
    })),
    error: null,
  };
}

export async function cancelMyAppointment(
  salonSlug: string,
  phone: string,
  appointmentId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase não configurado.' };
  const { error } = await supabase.rpc('public_cancel_appointment', {
    p_slug: salonSlug.trim(),
    p_phone: phone.trim(),
    p_appointment_id: appointmentId,
  });
  return { error: error?.message ?? null };
}

// ---------------------------------------------------------------------------
// Indicação entre estúdios (ver lib/referral.ts)
// ---------------------------------------------------------------------------
export interface ReferralRow {
  id: string;
  indicadaNome: string;
  indicanteNome?: string;
  codigo?: string;
  status: string;
  createdAt?: string;
  convertidaEm?: string;
  recompensaAplicadaEm?: string;
  observacoes?: string;
}

function mapReferralRow(row: DbRow): ReferralRow {
  return {
    id: readDbString(row, ['id']) ?? '',
    indicadaNome: readDbString(row, ['indicada_nome']) ?? 'Estúdio indicado',
    indicanteNome: readDbString(row, ['indicante_nome']),
    codigo: readDbString(row, ['codigo']),
    status: readDbString(row, ['status']) ?? 'pendente',
    createdAt: readDbString(row, ['created_at']),
    convertidaEm: readDbString(row, ['convertida_em']),
    recompensaAplicadaEm: readDbString(row, ['recompensa_aplicada_em']),
    observacoes: readDbString(row, ['observacoes']),
  };
}

export async function fetchMyReferralCode(): Promise<{ code: string | null; error: string | null }> {
  if (!supabase) return { code: null, error: 'Supabase não configurado.' };
  const { data, error } = await supabase.rpc('my_referral_code');
  if (error) return { code: null, error: error.message };
  return { code: typeof data === 'string' ? data : null, error: null };
}

export async function fetchMyReferrals(): Promise<{ referrals: ReferralRow[]; error: string | null }> {
  if (!supabase) return { referrals: [], error: 'Supabase não configurado.' };
  const { data, error } = await supabase.rpc('my_referrals');
  if (error) return { referrals: [], error: error.message };
  return {
    referrals: (Array.isArray(data) ? (data as DbRow[]) : []).map(mapReferralRow),
    error: null,
  };
}

export async function registerReferral(code: string): Promise<{ registered: boolean; error: string | null }> {
  if (!supabase) return { registered: false, error: 'Supabase não configurado.' };
  const { data, error } = await supabase.rpc('register_referral', { p_codigo: code });
  if (error) return { registered: false, error: error.message };
  return { registered: data === true, error: null };
}

export async function fetchAdminReferrals(): Promise<{ referrals: ReferralRow[]; error: string | null }> {
  if (!supabase) return { referrals: [], error: 'Supabase não configurado.' };
  const { data, error } = await supabase.rpc('admin_list_referrals');
  if (error) return { referrals: [], error: error.message };
  return {
    referrals: (Array.isArray(data) ? (data as DbRow[]) : []).map(mapReferralRow),
    error: null,
  };
}

export async function adminUpdateReferral(
  id: string,
  status: string,
  observacoes?: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase não configurado.' };
  const { error } = await supabase.rpc('admin_update_referral', {
    p_id: id,
    p_status: status,
    p_observacoes: observacoes ?? null,
  });
  return { error: error?.message ?? null };
}

/**
 * Salva os horários de funcionamento do próprio estúdio (aba Horários do
 * painel). Vai por RPC SECURITY DEFINER porque o update direto em `salons`
 * é revogado para usuárias autenticadas; o banco resolve qual é o salão da
 * usuária logada e valida a configuração.
 */
export async function saveSalonWorkingHours(
  workingHours: WorkingHours
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase não está configurado neste ambiente.' };
  }
  const { error } = await supabase.rpc('set_salon_working_hours', {
    p_horarios: workingHours,
  });
  return { error: error?.message ?? null };
}

// ---------------------------------------------------------------------------
// Lembretes para a cliente (central de um toque; ver lib/reminders.ts)
// ---------------------------------------------------------------------------

/** Salva a configuração de lembretes do próprio estúdio (RPC, Pro+). */
export async function saveReminderConfig(
  config: ReminderConfig
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase não está configurado neste ambiente.' };
  const { error } = await supabase.rpc('set_salon_reminder_config', {
    p_config: config,
  });
  return { error: error?.message ?? null };
}

/** Lembretes já registrados do estúdio (para não duplicar). */
export async function fetchSentReminders(): Promise<SentReminder[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase.rpc('list_salon_reminders');
    if (error || !Array.isArray(data)) {
      if (error) console.warn(`Aviso: lembretes indisponíveis (${error.message}).`);
      return [];
    }
    return data
      .map((row: DbRow) => ({
        appointmentId: readDbString(row, ['agendamento_id', 'appointment_id']) ?? '',
        kind: (readDbString(row, ['tipo', 'kind']) ?? 'dia_anterior') as ReminderKind,
        channel: readDbString(row, ['canal', 'channel']) ?? 'whatsapp_manual',
        sentAt: readDbString(row, ['enviado_em', 'sent_at']) ?? '',
      }))
      .filter((item) => item.appointmentId);
  } catch (error) {
    console.warn('Aviso: falha ao carregar lembretes.', error);
    return [];
  }
}

/** Registra que a cliente foi lembrada (idempotente no banco). */
export async function markReminderSent(
  appointmentId: string,
  kind: ReminderKind
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase não está configurado neste ambiente.' };
  const { error } = await supabase.rpc('mark_reminder_sent', {
    p_agendamento_id: appointmentId,
    p_tipo: kind,
  });
  return { error: error?.message ?? null };
}

/** Desfaz o registro de lembrete (a cliente volta para a lista). */
export async function unmarkReminderSent(
  appointmentId: string,
  kind: ReminderKind
): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Supabase não está configurado neste ambiente.' };
  const { error } = await supabase.rpc('unmark_reminder_sent', {
    p_agendamento_id: appointmentId,
    p_tipo: kind,
  });
  return { error: error?.message ?? null };
}

/** Registra o aceite consciente do risco de bloqueio do QR (não oficial). */
export async function acceptReminderQrRisk(
  warningVersion: string
): Promise<{ acceptedAt: string | null; error: string | null }> {
  if (!supabase) return { acceptedAt: null, error: 'Supabase não está configurado.' };
  const { data, error } = await supabase.rpc('accept_reminder_qr_risk', {
    p_versao_aviso: warningVersion,
  });
  return {
    acceptedAt: typeof data === 'string' ? data : null,
    error: error?.message ?? null,
  };
}

/** Quando a dona aceitou o risco do QR (null = ainda não aceitou). */
export async function fetchReminderQrAcceptance(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_reminder_qr_acceptance');
    if (error) return null;
    return typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

/** Enfileira lembretes automáticos (QR/API oficial) já protegidos. */
export async function enqueueReminders(
  jobs: Array<{
    appointmentId: string;
    kind: ReminderKind;
    channel: 'qr' | 'api_oficial';
    phone: string;
    message: string;
    scheduledFor: string;
    status: 'pendente' | 'pausado';
    reason?: string;
  }>
): Promise<{ inserted: number; error: string | null }> {
  if (!supabase) return { inserted: 0, error: 'Supabase não está configurado.' };
  const { data, error } = await supabase.rpc('enqueue_reminders', {
    p_jobs: jobs.map((job) => ({
      agendamento_id: job.appointmentId,
      tipo: job.kind,
      canal: job.channel,
      telefone: job.phone,
      mensagem: job.message,
      agendado_para: job.scheduledFor,
      status: job.status,
      motivo: job.reason ?? null,
    })),
  });
  return {
    inserted: typeof data === 'number' ? data : 0,
    error: error?.message ?? null,
  };
}

// Lê o papel do usuário na tabela profiles. Retorna null se a coluna
// `role` ainda não existir (migração não aplicada) ou em caso de erro.
export async function fetchUserRole(userId: string): Promise<string | null> {
  if (!supabase) return null;

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) return null;
    return typeof data.role === 'string' ? data.role : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Helpers de normalização (banco <-> TypeScript)
// ---------------------------------------------------------------------------

function mapSalonFromDb(r: DbRow): Salon {
  return {
    id: readDbString(r, ['id']) ?? '',
    name: readDbString(r, SALON_NAME_KEYS) ?? '',
    slug: readDbString(r, ['slug']),
    email: readDbString(r, SALON_EMAIL_KEYS),
    phone: readDbString(r, SALON_PHONE_KEYS),
    address: readDbString(r, SALON_ADDRESS_KEYS),
    logoUrl: readDbString(r, SALON_LOGO_KEYS),
    ownerId: readDbString(r, SALON_OWNER_KEYS),
    plan: normalizeSalonPlan(readDbValue(r, SALON_PLAN_KEYS)),
    status: normalizeSalonStatus(readDbValue(r, SALON_STATUS_KEYS)),
    trialStartedAt: readDbString(r, SALON_TRIAL_STARTED_AT_KEYS),
    trialEndsAt: readDbString(r, SALON_TRIAL_ENDS_AT_KEYS),
    segment: readDbString(r, SALON_SEGMENT_KEYS),
    // Sem configuração gravada, null = padrão seg–sáb 9h–18h (workingHours.ts).
    workingHours: (() => {
      const raw = readDbValue(r, SALON_WORKING_HOURS_KEYS);
      return raw ? normalizeWorkingHours(raw) : null;
    })(),
    reminderConfig: (() => {
      const raw = readDbValue(r, SALON_REMINDER_CONFIG_KEYS);
      return raw ? normalizeReminderConfig(raw) : null;
    })(),
    createdAt: readDbString(r, SALON_CREATED_AT_KEYS),
    updated_at: readDbString(r, SALON_UPDATED_AT_KEYS),
  };
}

export function mapClientFromDb(r: any): Client {
  let allergiesArray: string[] = [];
  const allergiesRaw = r.allergies ?? r.alergias;
  if (Array.isArray(allergiesRaw)) {
    allergiesArray = allergiesRaw;
  } else if (typeof allergiesRaw === 'string' && allergiesRaw.trim() && allergiesRaw !== 'Nenhuma') {
    allergiesArray = allergiesRaw.split(',').map((s: string) => s.trim());
  }

  return {
    id: r.id,
    salonId: r.salon_id || r.salonId || '',
    name: r.name || r.nome || '',
    phone: r.phone || r.telefone || r.whatsapp || '',
    instagram: r.instagram || undefined,
    email: r.email || undefined,
    birthDate: r.birthdate || r.birthDate || r.data_nascimento || undefined,
    allergies: allergiesArray,
    notes: r.notes || r.observacoes || '',
    preferredNailShape: (r.preferrednailshape || r.preferredNailShape || 'amendoada') as any,
    preferredColors: r.preferredcolors || r.preferredColors || '',
    cuticleType: (r.cuticletype || r.cuticleType || 'normal') as any,
    nailIssues: Array.isArray(r.nailissues) ? r.nailissues : (Array.isArray(r.nailIssues) ? r.nailIssues : []),
    totalSpent: Number(r.totalspent || r.totalSpent || 0),
    appointmentsCount: Number(r.appointmentscount || r.appointmentsCount || 0),
    lastVisit: r.lastvisit || r.lastVisit || undefined,
    createdAt: r.createdat || r.createdAt || r.created_at || new Date().toISOString().split('T')[0],
  };
}

export function mapClientToDb(c: Client): any {
  return {
    id: c.id,
    salon_id: currentSalonId || c.salonId || null,
    name: c.name,
    nome: c.name,
    phone: c.phone,
    telefone: c.phone,
    instagram: c.instagram || null,
    email: c.email || null,
    birthdate: c.birthDate || null,
    data_nascimento: c.birthDate || null,
    allergies: c.allergies && c.allergies.length > 0 ? c.allergies.join(', ') : 'Nenhuma',
    notes: c.notes || '',
    observacoes: c.notes || '',
    preferrednailshape: c.preferredNailShape || 'amendoada',
    cuticletype: c.cuticleType || 'normal',
    totalspent: c.totalSpent || 0,
    appointmentscount: c.appointmentsCount || 0,
    lastvisit: c.lastVisit || null,
    createdat: c.createdAt || new Date().toISOString().split('T')[0],
  };
}

export function mapServiceFromDb(r: any): ServiceItem {
  // Banco real (pt): nome/categoria/preco/duracao_minutos/descricao/ativo.
  return {
    id: r.id,
    salonId: r.salon_id || r.salonId || '',
    name: r.name || r.nome || '',
    category: r.category || r.categoria || 'outros',
    price: Number(r.price ?? r.preco ?? 0),
    durationMinutes: Number(
      r.durationminutes ?? r.durationMinutes ?? r.duracao_minutos ?? r.duracao ?? 60
    ),
    description: r.description || r.descricao || '',
    active: (r.active ?? r.ativo) !== false,
    popular: Boolean(r.popular),
  };
}

export function mapServiceToDb(s: ServiceItem): any {
  // As duas grafias: sem as colunas pt a gravação era recusada pelo banco
  // real e o serviço nunca saía do navegador da dona.
  return {
    id: s.id,
    salon_id: currentSalonId || s.salonId || null,
    name: s.name,
    nome: s.name,
    category: s.category,
    categoria: s.category,
    price: s.price,
    preco: s.price,
    durationminutes: s.durationMinutes,
    duracao_minutos: s.durationMinutes,
    description: s.description,
    descricao: s.description,
    active: s.active,
    ativo: s.active,
    popular: s.popular,
  };
}

function mapTransactionFromDb(r: any): Transaction {
  return {
    id: r.id,
    salonId: r.salon_id || r.salonId || '',
    date: r.date,
    time: r.time,
    type: r.type as any,
    description: r.description,
    amount: Number(r.amount),
    category: r.category as any,
    paymentMethod: (r.paymentmethod || r.paymentMethod) as any,
    appointmentId: r.appointmentid || r.appointmentId || undefined,
  };
}

function mapTransactionToDb(t: Transaction): any {
  return {
    id: t.id,
    salon_id: currentSalonId || t.salonId || null,
    date: t.date,
    time: t.time,
    type: t.type,
    description: t.description,
    amount: t.amount,
    category: t.category,
    paymentmethod: t.paymentMethod,
    appointmentid: t.appointmentId || null,
  };
}

function mapPolishFromDb(r: DbRow): PolishItem {
  return {
    id: String(r.id ?? ''),
    salonId: readDbString(r, ['salon_id']) ?? '',
    name: readDbString(r, ['nome', 'name']) ?? '',
    brand: readDbString(r, ['marca', 'brand']) ?? '',
    colorHex: readDbString(r, ['cor_hex', 'colorhex']) ?? '',
    createdAt: readDbString(r, ['created_at']) ?? undefined,
  };
}

interface PolishDbRow {
  id: string;
  salon_id: string | null;
  marca: string;
  nome: string;
  cor_hex: string;
}

function mapPolishToDb(p: PolishItem): PolishDbRow {
  return {
    id: p.id,
    salon_id: currentSalonId || p.salonId || null,
    marca: p.brand,
    nome: p.name,
    cor_hex: p.colorHex,
  };
}

// ---------------------------------------------------------------------------
// Filtro multi-tenant: aplica salon_id quando houver um salão ativo
// ---------------------------------------------------------------------------

function withSalonFilter<T>(query: T, salonId: string | null): T {
  // @ts-ignore - a query do supabase-js encadeia .eq dinamicamente
  return salonId ? (query as any).eq('salon_id', salonId) : query;
}

// Permite que o superadmin carregue os dados de um salão específico durante a
// impersonation. Sem override, mantém o salão da sessão atual.
function resolveSalonFilter(salonIdOverride?: string | null): string | null {
  return salonIdOverride === undefined ? currentSalonId : salonIdOverride;
}

// ---------------------------------------------------------------------------
// Operações de sincronização com o banco (todas multi-tenant por salon_id)
// ---------------------------------------------------------------------------

export const db = {
  // ---------- Appointments ----------
  async fetchAppointments(salonIdOverride?: string | null): Promise<Appointment[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase.from('agendamentos').select('*').order('created_at', { ascending: true });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchAppointments error:', error.message);
        return null;
      }
      return (data || []).map(mapAppointmentFromDb);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveAppointment(apt: Appointment): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapAppointmentToDb(apt, currentSalonId);
      const { error } = await supabase.from('agendamentos').upsert(payload);
      if (!error) return true;
      console.warn('Supabase saveAppointment error:', error.message);
      // Banco ainda sem as colunas de equipe (migração 20261218000001
      // pendente): grava sem unidade/profissional, como sempre foi.
      const { unidade_id, unit_id, profissional_id, ...legacyPayload } = payload;
      void unidade_id;
      void unit_id;
      void profissional_id;
      const { error: retryError } = await supabase
        .from('agendamentos')
        .upsert(legacyPayload);
      if (retryError) {
        console.warn('Supabase saveAppointment retry error:', retryError.message);
      }
      return !retryError;
    } catch (err) {
      console.warn('Supabase saveAppointment error:', err);
      return false;
    }
  },

  async deleteAppointment(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('agendamentos').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase deleteAppointment error:', err);
      return false;
    }
  },

  // ---------- Clients ----------
  async fetchClients(salonIdOverride?: string | null): Promise<Client[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase.from('clientes').select('*').order('nome', { ascending: true });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchClients error:', error.message);
        return null;
      }
      return (data || []).map(mapClientFromDb);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveClient(client: Client): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapClientToDb(client);
      const { error } = await supabase.from('clientes').upsert(payload);
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase saveClient error:', err);
      return false;
    }
  },

  async deleteClient(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('clientes').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase deleteClient error:', err);
      return false;
    }
  },

  // ---------- Services ----------
  async fetchServices(salonIdOverride?: string | null): Promise<ServiceItem[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase.from('servicos').select('*').order('preco', { ascending: true });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchServices error:', error.message);
        return null;
      }
      return (data || []).map(mapServiceFromDb);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveService(service: ServiceItem): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapServiceToDb(service);
      const { error } = await supabase.from('servicos').upsert(payload);
      if (!error) return true;
      console.warn('Supabase saveService error:', error.message);
      // Banco ainda sem as colunas novas (migração pendente): tenta só com
      // as colunas pt que já existem, para o portal enxergar o serviço.
      const ptPayload = {
        id: payload.id,
        salon_id: payload.salon_id,
        nome: payload.nome,
        preco: payload.preco,
        duracao_minutos: payload.duracao_minutos,
        ativo: payload.ativo,
      };
      const { error: retryError } = await supabase
        .from('servicos')
        .upsert(ptPayload);
      if (retryError) {
        console.warn('Supabase saveService retry error:', retryError.message);
      }
      return !retryError;
    } catch (err) {
      console.warn('Supabase saveService error:', err);
      return false;
    }
  },

  async deleteService(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('servicos').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      return !error;
    } catch (err) {
      console.warn('Supabase deleteService error:', err);
      return false;
    }
  },

  // ---------- Unidades (Premium+) ----------
  async fetchUnits(salonIdOverride?: string | null): Promise<SalonUnit[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase
        .from('unidades')
        .select('*')
        .order('created_at', { ascending: true });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchUnits error:', error.message);
        return null;
      }
      return (data || [])
        .map((row) => mapUnitFromDb(row as DbRow))
        .filter((unit) => unit.id && unit.name);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveUnit(unit: SalonUnit): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapUnitToDb(unit, currentSalonId);
      const { error } = await supabase.from('unidades').upsert(payload);
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase saveUnit error:', err);
      return false;
    }
  },

  async deleteUnit(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('unidades').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      return !error;
    } catch (err) {
      console.warn('Supabase deleteUnit error:', err);
      return false;
    }
  },

  // ---------- Profissionais (Premium+) ----------
  async fetchProfessionals(
    salonIdOverride?: string | null
  ): Promise<Profissional[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase
        .from('profissionais')
        .select('*')
        .order('created_at', { ascending: true });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchProfessionals error:', error.message);
        return null;
      }
      return (data || [])
        .map((row) => mapProfessionalFromDb(row as DbRow))
        .filter((professional) => professional.id && professional.name);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveProfessional(professional: Profissional): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapProfessionalToDb(professional, currentSalonId);
      const { error } = await supabase.from('profissionais').upsert(payload);
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase saveProfessional error:', err);
      return false;
    }
  },

  async deleteProfessional(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('profissionais').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      return !error;
    } catch (err) {
      console.warn('Supabase deleteProfessional error:', err);
      return false;
    }
  },

  // ---------- Transactions ----------
  async fetchTransactions(salonIdOverride?: string | null): Promise<Transaction[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase.from('transacoes').select('*').order('date', { ascending: false });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchTransactions error:', error.message);
        return null;
      }
      return (data || []).map(mapTransactionFromDb);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async saveTransaction(tx: Transaction): Promise<boolean> {
    if (!supabase) return false;
    try {
      const payload = mapTransactionToDb(tx);
      const { error } = await supabase.from('transacoes').upsert(payload);
      return !error;
    } catch (err) {
      console.warn('Supabase saveTransaction error:', err);
      return false;
    }
  },

  async deleteTransaction(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('transacoes').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      return !error;
    } catch (err) {
      console.warn('Supabase deleteTransaction error:', err);
      return false;
    }
  },

  // ---------- Esmaltes ----------
  async fetchPolishes(salonIdOverride?: string | null): Promise<PolishItem[] | null> {
    if (!supabase) return null;
    try {
      let query = supabase
        .from('esmaltes')
        .select('*')
        .order('created_at', { ascending: false });
      query = withSalonFilter(query, resolveSalonFilter(salonIdOverride));
      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetchPolishes error:', error.message);
        return null;
      }
      return (data || [])
        .map((row) => mapPolishFromDb(row as DbRow))
        .filter((p) => p.id && p.name);
    } catch (err) {
      console.warn('Supabase error:', err);
      return null;
    }
  },

  async savePolish(polish: PolishItem): Promise<boolean> {
    if (!supabase) return false;
    try {
      const { error } = await supabase.from('esmaltes').upsert(mapPolishToDb(polish));
      if (error) throw error;
      return true;
    } catch (err) {
      console.warn('Supabase savePolish error:', err);
      return false;
    }
  },

  async deletePolish(id: string): Promise<boolean> {
    if (!supabase) return false;
    try {
      let query = supabase.from('esmaltes').delete().eq('id', id);
      query = withSalonFilter(query, currentSalonId);
      const { error } = await query;
      return !error;
    } catch (err) {
      console.warn('Supabase deletePolish error:', err);
      return false;
    }
  },

  // ---------- Google Business Configuration ----------
  async fetchGoogleConfig(): Promise<Partial<GoogleBusinessConfig> | null> {
    if (!supabase) return null;
    try {
      const { data, error } = await supabase
        .from('google_business_config')
        .select('*')
        .eq('id', 'default')
        .maybeSingle();

      if (!error && data) {
        return {
          apiKey: data.api_key || data.apiKey || '',
          locationId: data.location_id || data.locationId || data.place_id || '',
          placeId: data.place_id || data.placeId || data.location_id || '',
          businessName: data.business_name || data.businessName || 'Kethelin Beauty Nails',
          reviewUrl: data.review_url || data.reviewUrl || '',
          updatedAt: data.updated_at || data.updatedAt || undefined,
        };
      }

      const { data: settingsData, error: settingsError } = await supabase
        .from('app_settings')
        .select('*')
        .eq('key', 'google_business')
        .maybeSingle();

      if (!settingsError && settingsData && settingsData.value) {
        const val =
          typeof settingsData.value === 'string' ? JSON.parse(settingsData.value) : settingsData.value;
        return {
          apiKey: val.apiKey || val.api_key || '',
          locationId: val.locationId || val.location_id || '',
          placeId: val.placeId || val.location_id || '',
          businessName: val.businessName || 'Kethelin Beauty Nails',
          reviewUrl: val.reviewUrl || '',
          updatedAt: val.updatedAt,
        };
      }

      return null;
    } catch (err) {
      console.warn('Supabase fetchGoogleConfig error:', err);
      return null;
    }
  },

  async saveGoogleConfig(config: GoogleBusinessConfig): Promise<{ success: boolean; error?: string }> {
    if (!supabase) {
      return { success: false, error: 'Supabase não inicializado' };
    }

    try {
      const now = new Date().toISOString();
      const payload = {
        id: 'default',
        api_key: config.apiKey || '',
        location_id: config.locationId || config.placeId || '',
        place_id: config.placeId || config.locationId || '',
        business_name: config.businessName || 'Kethelin Beauty Nails',
        review_url: config.reviewUrl || '',
        updated_at: now,
      };

      const { error } = await supabase
        .from('google_business_config')
        .upsert(payload, { onConflict: 'id' });

      if (!error) {
        return { success: true };
      }

      console.info('google_business_config table note, trying app_settings:', error.message);
      const { error: settingsError } = await supabase
        .from('app_settings')
        .upsert(
          {
            key: 'google_business',
            value: {
              apiKey: config.apiKey,
              locationId: config.locationId || config.placeId,
              placeId: config.placeId || config.locationId,
              businessName: config.businessName,
              reviewUrl: config.reviewUrl,
              updatedAt: now,
            },
            updated_at: now,
          },
          { onConflict: 'key' }
        );

      if (!settingsError) {
        return { success: true };
      }

      return {
        success: false,
        error: error.message || settingsError.message || 'Erro ao gravar no Supabase',
      };
    } catch (err: any) {
      console.warn('Supabase saveGoogleConfig exception:', err);
      return {
        success: false,
        error: err?.message || 'Falha de comunicação com o Supabase',
      };
    }
  },
};

// Helper de conexão (mantido para retrocompatibilidade)
export async function checkSupabaseConnection(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.rpc('public_salon_plan', { p_slug: '' });
    return !error;
  } catch {
    return false;
  }
}
