export type NailShape = 'quadrada' | 'amendoada' | 'bailarina' | 'stiletto' | 'oval' | 'redonda';

export type CuticleType = 'normal' | 'fina' | 'grossa' | 'ressecada';

export type AppointmentStatus = 'agendado' | 'confirmado' | 'em_andamento' | 'concluido' | 'cancelado';

export type PaymentMethod = 'pix' | 'cartao_credito' | 'cartao_debito' | 'dinheiro' | 'pendente';

/** Personalizado: sob consulta, acesso a tudo, sem checkout/teste direto. */
export type SalonPlan = 'basico' | 'pro' | 'premium' | 'personalizado';

export type SalonStatus = 'ativo' | 'trial' | 'inadimplente' | 'inativo';

/** Dia da semana na configuração de horários (segunda a domingo). */
export type WeekdayKey = 'seg' | 'ter' | 'qua' | 'qui' | 'sex' | 'sab' | 'dom';

/** Funcionamento de um dia: abertura, fechamento e pausa opcional. */
export interface DayWorkingHours {
  open: boolean;
  /** 'HH:mm' */
  opensAt: string;
  /** 'HH:mm' */
  closesAt: string;
  /** Início da pausa (ex.: almoço), 'HH:mm', ou null sem pausa. */
  breakStart: string | null;
  /** Fim da pausa, 'HH:mm', ou null sem pausa. */
  breakEnd: string | null;
}

/**
 * Horários de funcionamento do estúdio (coluna
 * `salons.horarios_funcionamento`). Ausente = padrão seg–sáb 9h–18h com
 * pausa 12h–13h. Ver `src/lib/workingHours.ts`.
 */
export interface WorkingHours {
  days: Record<WeekdayKey, DayWorkingHours>;
  /** De quanto em quanto tempo oferecer horários de início (15–90 min). */
  slotIntervalMinutes: number;
  /** Respiro entre atendimentos, em minutos (0 = encostado pode). */
  bufferMinutes: number;
}

export interface Salon {
  id: string;
  name: string;
  /** Slug público do salão (ex: studio-de-teste), usado nos links da cliente. */
  slug?: string;
  email?: string;
  phone?: string;
  address?: string;
  logoUrl?: string;
  ownerId?: string;
  plan?: SalonPlan;
  status?: SalonStatus;
  /** Início do teste grátis de 7 dias (status `trial`), ISO 8601. */
  trialStartedAt?: string;
  /** Fim do teste grátis: fim do 7º dia em America/Sao_Paulo, ISO 8601. */
  trialEndsAt?: string;
  /** Segmento principal do estúdio (ex.: 'unhas', 'sobrancelha'), opcional. */
  segment?: string;
  /** Horários de funcionamento; ausente/null = padrão (seg–sáb 9h–18h). */
  workingHours?: WorkingHours | null;
  /** Configuração de lembretes; ausente/null = padrão (amanhã + 2h antes). */
  reminderConfig?: ReminderConfig | null;
  createdAt?: string;
  updated_at?: string;
}

/** Lembretes para a cliente (central de um toque; ver lib/reminders.ts). */
/** Canal do lembrete: um toque manual, QR do WhatsApp da dona ou API oficial. */
export type ReminderChannel = 'manual' | 'qr' | 'api_oficial';

export interface ReminderConfig {
  enabled: boolean;
  /** manual = central de um toque; qr = WhatsApp da dona via QR (não oficial); api_oficial = Meta (Premium+). */
  channel: ReminderChannel;
  /** Lembrar quem tem horário amanhã. */
  dayBefore: boolean;
  /** Lembrar quem tem horário nas próximas X horas (0 = desligado). */
  hoursBefore: number;
  /** Texto com variáveis {cliente} {servico} {dia} {horario} {estudio}. */
  template: string;
}

/**
 * Unidade do salão (tabela `unidades`). Função Unidades + Profissionais,
 * dos planos Premium/Personalizado: um salão pode ter várias unidades,
 * cada uma com a sua equipe. Toda conta tem uma unidade padrão (a
 * original), criada na migração/conta nova. Ver `src/lib/units.ts`.
 */
export interface SalonUnit {
  id: string;
  salonId?: string;
  name: string;
  address?: string;
  active: boolean;
  /** Unidade original do salão (não pode ser excluída). */
  isDefault?: boolean;
  createdAt?: string;
}

export interface Profissional {
  id: string;
  salonId: string;
  /** Unidade a que a profissional pertence (uma só). */
  unitId?: string;
  name: string;
  email?: string;
  phone?: string;
  /** URL da foto (opcional). */
  photoUrl?: string;
  /**
   * Serviços que ela realiza (ids de `servicos`). Lista vazia = atende
   * todos os serviços do salão.
   */
  serviceIds?: string[];
  active?: boolean;
  /** A dona do salão (não pode ser excluída). */
  isDefault?: boolean;
  createdAt?: string;
}

export interface Client {
  id: string;
  salonId?: string;
  name: string;
  phone: string;
  instagram?: string;
  email?: string;
  birthDate?: string;
  notes?: string;
  allergies?: string[];
  preferredNailShape?: NailShape;
  preferredColors?: string;
  cuticleType?: CuticleType;
  nailIssues?: string[];
  createdAt: string;
  totalSpent: number;
  appointmentsCount: number;
  lastVisit?: string;
}

/**
 * Categoria do serviço: texto livre editável pela dona do estúdio
 * (ex.: 'manicure', 'sobrancelha', 'limpeza_de_pele' ou uma categoria
 * própria). Sugestões em `src/lib/serviceCategories.ts`.
 */
export type ServiceCategory = string;

export interface ServiceItem {
  id: string;
  salonId?: string;
  name: string;
  category: ServiceCategory;
  price: number;
  durationMinutes: number;
  description: string;
  active: boolean;
  popular?: boolean;
}

export interface Appointment {
  id: string;
  salonId?: string;
  /** Unidade do atendimento (Premium+); ausente = unidade padrão. */
  unitId?: string;
  /** Profissional do atendimento (Premium+); ausente = profissional padrão. */
  professionalId?: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  serviceIds: string[];
  serviceNames: string[];
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  durationMinutes: number;
  totalPrice: number;
  status: AppointmentStatus;
  notes?: string;
  nailArtNotes?: string;
  paymentMethod?: PaymentMethod;
  paid: boolean;
}

export type TransactionType = 'entrada' | 'saida';

export interface Transaction {
  id: string;
  salonId?: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  type: TransactionType;
  description: string;
  amount: number;
  category: 'servico' | 'produto' | 'materiais' | 'aluguel_fixo' | 'cursos' | 'outros';
  paymentMethod: PaymentMethod;
  appointmentId?: string;
}

/** Esmalte da tabela `esmaltes` (id, salon_id, marca, nome, cor_hex). */
export interface PolishItem {
  id: string;
  salonId?: string;
  name: string;
  brand: string;
  colorHex: string;
  createdAt?: string;
}

/** Dados mínimos do formulário de cadastro de esmalte. */
export type PolishDraft = Pick<PolishItem, 'name' | 'brand' | 'colorHex'>;
