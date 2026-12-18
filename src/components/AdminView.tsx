import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  Gift,
  CalendarClock,
  FlaskConical,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Store,
  TrendingDown,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuChevron,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { BrandLogo } from './BrandLogo';
import { AdminCreateSalonView } from './AdminCreateSalonView';
import { cn } from '@/lib/utils';
import type { SalonPlan, SalonStatus } from '../types';
import {
  type AdminSalon,
  fetchAllSalons,
  formatBRL,
  LOGO_MIME_TYPES,
  MAX_LOGO_BYTES,
  PLAN_LABELS,
  PLAN_PRICES,
  sendOwnerPasswordReset,
  setSalonPlan,
  setSalonStatus,
  STATUS_LABELS,
  updateSalonProfile,
  uploadSalonLogo,
} from '../lib/admin';
import {
  EMPTY_SAAS_SETTINGS,
  fetchSaasSettings,
  generateAsaasLinks,
  saveSaasSettings,
  type SaasSettings,
} from '../lib/saasSettings';
import {
  adminUpdateReferral,
  fetchAdminReferrals,
  type ReferralRow,
} from '../lib/supabase';
import { referralStatusLabel } from '../lib/referral';
import {
  dashboardMetrics,
  isInternalTestSalon,
  matchesStatusFilter,
  sortSalons,
  splitRealAndInternal,
  trialUrgency,
  whatsappFollowUpLink,
  type InternalOverrides,
  type SalonSort,
  type SalonStatusFilter,
  type TrialUrgencyKind,
} from '../lib/adminInsights';

export interface AdminViewProps {
  onBackToPanel: () => void;
  onImpersonate: (salon: AdminSalon) => Promise<boolean>;
}

type AdminSection = 'dashboard' | 'salons' | 'criar-conta' | 'indicacoes' | 'settings';

type ActionKind = 'status' | 'impersonate' | 'plan' | 'reset';

interface Feedback {
  kind: 'success' | 'error';
  message: string;
}

const PLAN_ORDER: SalonPlan[] = ['basico', 'pro', 'premium', 'personalizado'];
/** Só estes têm Payment Link no Asaas; Personalizado é sob consulta. */
const ASAAS_PLAN_ORDER: SalonPlan[] = ['basico', 'pro', 'premium'];

const NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Receita, churn e crescimento',
    icon: LayoutDashboard,
  },
  {
    id: 'salons',
    label: 'Salões',
    description: 'Assinaturas e acessos',
    icon: Store,
  },
  {
    id: 'criar-conta',
    label: 'Criar conta',
    description: 'Sob consulta (Personalizado)',
    icon: UserPlus,
  },
  {
    id: 'indicacoes',
    label: 'Indicações',
    description: 'Mês grátis de quem indicou',
    icon: Gift,
  },
  {
    id: 'settings',
    label: 'Configurações',
    description: 'Asaas e webhook',
    icon: Settings,
  },
];

const STATUS_STYLES: Record<SalonStatus, string> = {
  ativo: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  trial: 'border-purple-200 bg-purple-50 text-purple-700',
  inadimplente: 'border-amber-200 bg-amber-50 text-amber-800',
  inativo: 'border-zinc-200 bg-zinc-100 text-zinc-600',
};

const PLAN_STYLES: Record<SalonPlan, string> = {
  basico: 'border-zinc-200 bg-white text-zinc-700',
  pro: 'border-purple-200 bg-purple-50 text-purple-700',
  premium: 'border-purple-300 bg-purple-100 text-purple-800',
  personalizado: 'border-amber-300 bg-amber-50 text-amber-800',
};

const URGENCY_STYLES: Record<TrialUrgencyKind, string> = {
  vencido: 'border-rose-200 bg-rose-50 text-rose-700',
  hoje: 'border-rose-200 bg-rose-50 text-rose-700',
  amanha: 'border-amber-200 bg-amber-50 text-amber-800',
  vencendo: 'border-amber-200 bg-amber-50 text-amber-800',
  ok: 'border-purple-200 bg-purple-50 text-purple-700',
};

type AudienceFilter = 'reais' | 'internos' | 'todos';

const AUDIENCE_OPTIONS: Array<{ id: AudienceFilter; label: string }> = [
  { id: 'reais', label: 'Clientes reais' },
  { id: 'internos', label: 'Testes internos' },
  { id: 'todos', label: 'Todos' },
];

const STATUS_FILTER_OPTIONS: Array<{ id: SalonStatusFilter; label: string }> = [
  { id: 'todos', label: 'Todos os status' },
  { id: 'teste_ativo', label: 'Teste ativo' },
  { id: 'vencendo', label: 'Vencendo em até 2 dias' },
  { id: 'vencido', label: 'Teste vencido' },
  { id: 'pagante', label: 'Pagante' },
];

const SORT_OPTIONS: Array<{ id: SalonSort; label: string }> = [
  { id: 'vencimento', label: 'Vencimento do teste' },
  { id: 'recentes', label: 'Cadastros recentes' },
  { id: 'nome', label: 'Nome' },
];

const INTERNAL_OVERRIDES_KEY = 'lume-admin-internal-overrides';

function loadInternalOverrides(): InternalOverrides {
  try {
    const raw = window.localStorage.getItem(INTERNAL_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === 'boolean'
      )
    );
  } catch {
    return {};
  }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface StatCardProps {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
  iconClassName: string;
  onClick?: () => void;
  highlight?: boolean;
}

const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  hint,
  icon: Icon,
  iconClassName,
  onClick,
  highlight,
}) => (
  <Card
    className={cn(
      'gap-0 rounded-2xl border bg-white p-5 ring-0 shadow-sm',
      highlight ? 'border-amber-300 ring-1 ring-amber-200' : 'border-zinc-200',
      onClick && 'cursor-pointer transition-colors hover:border-purple-300'
    )}
    onClick={onClick}
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onKeyDown={
      onClick
        ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onClick();
            }
          }
        : undefined
    }
  >
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
        <p className="mt-2 text-3xl font-extrabold tracking-tight text-zinc-950">{value}</p>
      </div>
      <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full', iconClassName)}>
        <Icon className="h-5 w-5" />
      </div>
    </div>
    <p className="mt-3 text-xs leading-relaxed text-zinc-500">{hint}</p>
  </Card>
);

export const AdminView: React.FC<AdminViewProps> = ({ onBackToPanel, onImpersonate }) => {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [salons, setSalons] = useState<AdminSalon[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [acting, setActing] = useState<{ id: string; action: ActionKind } | null>(null);
  const [query, setQuery] = useState('');
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>('reais');
  const [statusFilter, setStatusFilter] = useState<SalonStatusFilter>('todos');
  const [salonSort, setSalonSort] = useState<SalonSort>('vencimento');
  const [internalOverrides, setInternalOverrides] = useState<InternalOverrides>(() =>
    loadInternalOverrides()
  );
  const [referrals, setReferrals] = useState<ReferralRow[]>([]);
  const [referralsLoading, setReferralsLoading] = useState(false);
  const [referralsError, setReferralsError] = useState<string | null>(null);
  const [paymentsSalon, setPaymentsSalon] = useState<AdminSalon | null>(null);

  const [editSalon, setEditSalon] = useState<AdminSalon | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const logoObjectUrl = useRef<string | null>(null);

  const [settings, setSettings] = useState<SaasSettings>(EMPTY_SAAS_SETTINGS);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [linksGenerating, setLinksGenerating] = useState<'create' | 'sync' | null>(null);
  const settingsRequested = useRef(false);

  const loadSalons = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const result = await fetchAllSalons();
    setSalons(result.salons);
    setLoadError(result.error);
    setLoading(false);
  }, []);

  const loadReferrals = useCallback(async () => {
    setReferralsLoading(true);
    const result = await fetchAdminReferrals();
    setReferrals(result.referrals);
    setReferralsError(result.error);
    setReferralsLoading(false);
  }, []);

  useEffect(() => {
    // Carrega já na abertura para o Dashboard destacar indicações pendentes.
    void loadReferrals();
  }, [loadReferrals]);

  const handleReferralStatus = async (referral: ReferralRow, status: string) => {
    const result = await adminUpdateReferral(referral.id, status);
    if (result.error) {
      setFeedback({ kind: 'error', message: `Não foi possível atualizar a indicação: ${result.error}` });
      return;
    }
    setFeedback({
      kind: 'success',
      message:
        status === 'recompensa_aplicada'
          ? `Mês grátis marcado como aplicado para quem indicou ${referral.indicadaNome}.`
          : 'Indicação atualizada.',
    });
    await loadReferrals();
  };

  // Recarrega a lista sem exibir o skeleton (usado depois de editar um salão).
  const reloadSalons = useCallback(async () => {
    const result = await fetchAllSalons();
    if (result.error) {
      setLoadError(result.error);
      return;
    }
    setSalons(result.salons);
    setLoadError(null);
  }, []);

  useEffect(() => {
    void loadSalons();
  }, [loadSalons]);

  useEffect(() => {
    // Libera o blob do preview se o modal for desmontado com arquivo pendente.
    return () => {
      if (logoObjectUrl.current) URL.revokeObjectURL(logoObjectUrl.current);
    };
  }, []);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError(null);

    try {
      const result = await fetchSaasSettings();
      if (result.settings) setSettings(result.settings);
      setSettingsError(result.error);
    } catch (error) {
      setSettingsError(
        error instanceof Error ? error.message : 'Erro inesperado ao carregar as configurações.'
      );
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Carrega uma única vez ao abrir a aba. Não depende de settingsLoading:
    // antes, o próprio setSettingsLoading(true) cancelava o efeito e os
    // skeletons ficavam na tela indefinidamente.
    if (section !== 'settings' || settingsRequested.current) return;
    settingsRequested.current = true;
    void loadSettings();
  }, [section, loadSettings]);

  const { real: realSalons, internal: internalSalons } = useMemo(
    () => splitRealAndInternal(salons, internalOverrides),
    [salons, internalOverrides]
  );

  const now = useMemo(() => new Date(), [salons]);

  const stats = useMemo(
    () => dashboardMetrics(realSalons, PLAN_PRICES, now),
    [realSalons, now]
  );

  const pendingReferrals = useMemo(
    () => referrals.filter((referral) => referral.status === 'recompensa_pendente').length,
    [referrals]
  );

  const growth = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const start = date.getTime();
      const end = new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
      const count = realSalons.filter((salon) => {
        if (!salon.createdAt) return false;
        const created = new Date(salon.createdAt).getTime();
        return Number.isFinite(created) && created >= start && created < end;
      }).length;

      return {
        key: `${date.getFullYear()}-${date.getMonth()}`,
        label: date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''),
        count,
      };
    });

    const max = Math.max(1, ...months.map((month) => month.count));

    return months.map((month) => ({
      ...month,
      height: month.count === 0 ? 4 : Math.max(12, Math.round((month.count / max) * 100)),
    }));
  }, [realSalons, now]);

  const filteredSalons = useMemo(() => {
    const term = normalizeText(query);
    const audience =
      audienceFilter === 'reais'
        ? realSalons
        : audienceFilter === 'internos'
          ? internalSalons
          : salons;

    const filtered = audience.filter((salon) => {
      if (!matchesStatusFilter(salon, statusFilter, now)) return false;
      if (!term) return true;
      return (
        normalizeText(salon.nome).includes(term) ||
        normalizeText(salon.email ?? '').includes(term) ||
        normalizeText(salon.phone ?? '').includes(term)
      );
    });

    return sortSalons(filtered, salonSort);
  }, [salons, realSalons, internalSalons, audienceFilter, statusFilter, query, salonSort, now]);

  const toggleInternalMark = (salon: AdminSalon) => {
    const nextValue = !isInternalTestSalon(salon, internalOverrides);
    setInternalOverrides((prev) => {
      const next = { ...prev, [salon.id]: nextValue };
      try {
        window.localStorage.setItem(INTERNAL_OVERRIDES_KEY, JSON.stringify(next));
      } catch {
        // Sem localStorage a marcação vale só nesta sessão.
      }
      return next;
    });
    setFeedback({
      kind: 'success',
      message: nextValue
        ? `${salon.nome} marcado como conta de teste interna e fora das métricas.`
        : `${salon.nome} marcado como cliente real e de volta às métricas.`,
    });
  };

  const handleToggleStatus = async (salon: AdminSalon) => {
    const nextStatus: SalonStatus = salon.status === 'inativo' ? 'ativo' : 'inativo';

    if (
      nextStatus === 'inativo' &&
      !window.confirm(
        `Suspender o acesso de "${salon.nome}"? As clientes e o painel do salão ficarão bloqueados.`
      )
    ) {
      return;
    }

    setActing({ id: salon.id, action: 'status' });
    setFeedback(null);
    const { error } = await setSalonStatus(salon.id, nextStatus);
    setActing(null);

    if (error) {
      setFeedback({ kind: 'error', message: error });
      return;
    }

    setSalons((prev) =>
      prev.map((item) => (item.id === salon.id ? { ...item, status: nextStatus } : item))
    );
    setFeedback({
      kind: 'success',
      message:
        nextStatus === 'inativo'
          ? `${salon.nome} foi suspenso e o acesso está bloqueado.`
          : `${salon.nome} foi reativado.`,
    });
  };

  const handleImpersonate = async (salon: AdminSalon) => {
    setActing({ id: salon.id, action: 'impersonate' });
    setFeedback(null);

    try {
      const opened = await onImpersonate(salon);
      if (!opened) {
        setFeedback({
          kind: 'error',
          message:
            'Não foi possível carregar os dados deste salão. Confirme se a migração de RLS foi aplicada.',
        });
      }
    } catch {
      setFeedback({ kind: 'error', message: 'Erro inesperado ao abrir o salão.' });
    } finally {
      setActing(null);
    }
  };

  const handleChangePlan = async (salon: AdminSalon, plan: SalonPlan) => {
    if (salon.plan === plan) return;

    setActing({ id: salon.id, action: 'plan' });
    setFeedback(null);
    const { error } = await setSalonPlan(salon.id, plan);
    setActing(null);

    if (error) {
      setFeedback({ kind: 'error', message: error });
      return;
    }

    setSalons((prev) =>
      prev.map((item) => (item.id === salon.id ? { ...item, plan } : item))
    );
    setFeedback({
      kind: 'success',
      message:
        PLAN_PRICES[plan] === null
          ? `${salon.nome} agora está no plano ${PLAN_LABELS[plan]} (sob consulta, acesso a tudo).`
          : `${salon.nome} agora está no plano ${PLAN_LABELS[plan]} (${formatBRL(
              PLAN_PRICES[plan] as number
            )}/mês).`,
    });
  };

  const handleResetPassword = async (salon: AdminSalon) => {
    setActing({ id: salon.id, action: 'reset' });
    setFeedback(null);
    const { error } = await sendOwnerPasswordReset(salon.email ?? '');
    setActing(null);

    if (error) {
      setFeedback({ kind: 'error', message: error });
      return;
    }

    setFeedback({
      kind: 'success',
      message: `Se houver uma conta cadastrada para ${salon.email}, o e-mail de redefinição de senha foi enviado.`,
    });
  };

  const releaseLogoPreview = () => {
    if (logoObjectUrl.current) {
      URL.revokeObjectURL(logoObjectUrl.current);
      logoObjectUrl.current = null;
    }
  };

  const closeEditSalon = () => {
    releaseLogoPreview();
    setEditSalon(null);
    setLogoFile(null);
    setLogoPreview(null);
    setEditError(null);
    setEditSaving(false);
  };

  const openEditSalon = (salon: AdminSalon) => {
    releaseLogoPreview();
    setEditSalon(salon);
    setEditName(salon.nome);
    setEditPhone(salon.phone ?? '');
    setEditAddress(salon.address ?? '');
    setLogoFile(null);
    setLogoPreview(salon.logoUrl ?? null);
    setEditError(null);
  };

  const handleLogoPicked = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Permite escolher o mesmo arquivo novamente depois de um erro.
    event.target.value = '';
    if (!file) return;

    const allowedTypes: readonly string[] = LOGO_MIME_TYPES;
    if (!allowedTypes.includes(file.type)) {
      setEditError('Envie uma imagem PNG, JPEG ou WebP.');
      return;
    }

    if (file.size > MAX_LOGO_BYTES) {
      setEditError('A imagem deve ter no máximo 2 MB.');
      return;
    }

    releaseLogoPreview();
    const objectUrl = URL.createObjectURL(file);
    logoObjectUrl.current = objectUrl;
    setLogoFile(file);
    setLogoPreview(objectUrl);
    setEditError(null);
  };

  const handleSaveSalon = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editSalon || editSaving) return;

    const nome = editName.trim();
    if (!nome) {
      setEditError('Informe o nome do salão.');
      return;
    }

    setEditSaving(true);
    setEditError(null);

    let logoUrl = editSalon.logoUrl ?? '';

    if (logoFile) {
      const upload = await uploadSalonLogo(editSalon.id, logoFile);
      if (upload.error || !upload.url) {
        setEditSaving(false);
        setEditError(upload.error ?? 'Não foi possível enviar o logo.');
        return;
      }
      logoUrl = upload.url;
    }

    const phone = editPhone.trim();
    const address = editAddress.trim();
    const { error } = await updateSalonProfile(editSalon.id, {
      nome,
      phone,
      address,
      logoUrl,
    });

    if (error) {
      setEditSaving(false);
      setEditError(error);
      return;
    }

    const salonId = editSalon.id;
    setSalons((prev) =>
      prev.map((item) =>
        item.id === salonId
          ? {
              ...item,
              nome,
              phone: phone || undefined,
              address: address || undefined,
              logoUrl: logoUrl || undefined,
            }
          : item
      )
    );
    setEditSaving(false);
    setFeedback({ kind: 'success', message: `Dados de ${nome} atualizados.` });
    closeEditSalon();

    // A lista local já reflete a edição; o reload confirma o banco.
    await reloadSalons();
  };

  const updateSettings = (field: keyof SaasSettings, value: string) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSettingsSaving(true);
    setSettingsError(null);
    setFeedback(null);

    const { error } = await saveSaasSettings(settings);
    setSettingsSaving(false);

    if (error) {
      setFeedback({ kind: 'error', message: `Não foi possível salvar: ${error}` });
      return;
    }

    setFeedback({ kind: 'success', message: 'Configurações do Asaas salvas com sucesso.' });
  };

  const handleGenerateLinks = async (action: 'create' | 'sync') => {
    setLinksGenerating(action);
    setSettingsError(null);
    setFeedback(null);

    try {
      const result = await generateAsaasLinks(action);

      if (result.error) {
        setFeedback({
          kind: 'error',
          message: `Falha ao ${action === 'create' ? 'gerar' : 'sincronizar'} os links: ${result.error}`,
        });
        return;
      }

      const refreshed = await fetchSaasSettings();
      if (refreshed.settings) setSettings(refreshed.settings);

      const inLinks = Object.values(result.links);
      const created = inLinks.filter((link) => link?.created).length;
      const synced = inLinks.length - created;

      if (result.failures.length > 0) {
        setFeedback({
          kind: 'error',
          message: `Links atualizados (${created} criados, ${synced} sincronizados), mas ${result.failures.length} plano(s) falharam: ${result.failures
            .map((failure) => `${PLAN_LABELS[failure.plan as SalonPlan] ?? failure.plan}: ${failure.message}`)
            .join(' | ')}`,
        });
        return;
      }

      if (inLinks.length === 0) {
        setFeedback({
          kind: 'error',
          message:
            'Nenhum link foi gerado. Confira se a ASAAS_API_KEY está configurada nos secrets da Edge Function.',
        });
        return;
      }

      setFeedback({
        kind: 'success',
        message:
          action === 'create'
            ? `${created} link(s) criado(s) e ${synced} sincronizado(s) no Asaas.`
            : `${synced} link(s) sincronizado(s) com o Asaas.`,
      });
    } catch (error) {
      setFeedback({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Erro inesperado ao falar com o Asaas.',
      });
    } finally {
      setLinksGenerating(null);
    }
  };

  const isBusy = acting !== null;

  return (
    <div className="min-h-screen bg-zinc-50 font-sans text-zinc-900">
      <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <Badge
              variant="outline"
              className="hidden h-auto gap-1 rounded-full border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-semibold text-purple-700 sm:inline-flex"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Superadmin
            </Badge>
          </div>

          <Button
            variant="outline"
            className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
            onClick={onBackToPanel}
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Voltar ao painel
          </Button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl gap-8 px-4 py-8 sm:px-6 lg:px-8">
        {/* Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-24 space-y-1">
            <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
              Administração
            </p>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors',
                    active
                      ? 'bg-purple-50 text-purple-800 ring-1 ring-purple-100'
                      : 'text-zinc-600 hover:bg-white hover:text-zinc-900'
                  )}
                >
                  <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', active ? 'text-purple-600' : 'text-zinc-500')} />
                  <span>
                    <span className="block text-sm font-semibold">{item.label}</span>
                    <span className="mt-0.5 block text-[11px] text-zinc-500">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })}

            <Card className="mt-6 gap-0 rounded-2xl border border-purple-100 bg-purple-50/60 p-4 ring-0">
              <ShieldCheck className="h-5 w-5 text-purple-600" />
              <p className="mt-2 text-xs font-bold text-purple-900">Acesso protegido por RLS</p>
              <p className="mt-1 text-[11px] leading-relaxed text-purple-800">
                Somente a role superadmin lê os dados de todos os salões. O isolamento por{' '}
                <code className="font-mono">salon_id</code> continua valendo para as manicures.
              </p>
            </Card>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          {/* Mobile navigation */}
          <div className="mb-6 grid grid-cols-2 sm:grid-cols-5 gap-2 lg:hidden">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors',
                    active
                      ? 'border-purple-200 bg-purple-50 text-purple-800'
                      : 'border-zinc-200 bg-white text-zinc-600'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {feedback && (
            <div
              role="status"
              className={cn(
                'mb-6 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm',
                feedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              )}
            >
              {feedback.kind === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          {section === 'dashboard' && (
            <section>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
                    Dashboard
                  </h1>
                  <p className="mt-1 text-sm text-zinc-600">
                    Testes, receita e evolução dos clientes reais do Lume. Contas de teste
                    internas ficam fora destas métricas.
                  </p>
                </div>
                <Button
                  variant="outline"
                  className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                  onClick={() => {
                    void loadSalons();
                    void loadReferrals();
                  }}
                  disabled={loading}
                >
                  <RefreshCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} />
                  Atualizar
                </Button>
              </div>

              {!loading && stats.trialExpiringSoon > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAudienceFilter('reais');
                    setStatusFilter('vencendo');
                    setSection('salons');
                  }}
                  className="mt-6 flex w-full items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 transition-colors hover:bg-amber-100"
                >
                  <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    <strong>
                      {stats.trialExpiringSoon} teste(s) vencendo em até 2 dias.
                    </strong>{' '}
                    Toque para ver quem é e chamar no WhatsApp antes de pausar.
                  </span>
                </button>
              )}

              {loading ? (
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {[0, 1, 2, 3].map((index) => (
                    <div
                      key={index}
                      className="h-36 animate-pulse rounded-2xl border border-zinc-200 bg-white"
                    />
                  ))}
                </div>
              ) : (
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard
                    label="Testes ativos"
                    value={String(stats.trialActive)}
                    hint={
                      stats.trialExpired > 0
                        ? `${stats.trialExpired} teste(s) já vencido(s) aguardando decisão`
                        : 'Estúdios reais testando o Lume agora'
                    }
                    icon={FlaskConical}
                    iconClassName="bg-purple-50 text-purple-600"
                    onClick={() => {
                      setAudienceFilter('reais');
                      setStatusFilter('teste_ativo');
                      setSection('salons');
                    }}
                  />
                  <StatCard
                    label="Vencendo em até 2 dias"
                    value={String(stats.trialExpiringSoon)}
                    hint="Chame no WhatsApp antes de o teste pausar"
                    icon={CalendarClock}
                    iconClassName="bg-amber-50 text-amber-700"
                    highlight={stats.trialExpiringSoon > 0}
                    onClick={() => {
                      setAudienceFilter('reais');
                      setStatusFilter('vencendo');
                      setSection('salons');
                    }}
                  />
                  <StatCard
                    label="Cadastros em 7 dias"
                    value={String(stats.signupsLast7Days)}
                    hint={`${realSalons.length} cliente(s) real(is) no total · ${internalSalons.length} conta(s) interna(s) fora da conta`}
                    icon={UserPlus}
                    iconClassName="bg-sky-50 text-sky-700"
                    onClick={() => {
                      setAudienceFilter('reais');
                      setStatusFilter('todos');
                      setSalonSort('recentes');
                      setSection('salons');
                    }}
                  />
                  <StatCard
                    label="Indicações pendentes"
                    value={String(pendingReferrals)}
                    hint={
                      pendingReferrals > 0
                        ? 'Mês grátis aguardando aplicação no Asaas'
                        : 'Nenhum mês grátis aguardando aplicação'
                    }
                    icon={Gift}
                    iconClassName="bg-rose-50 text-rose-600"
                    highlight={pendingReferrals > 0}
                    onClick={() => setSection('indicacoes')}
                  />
                  <StatCard
                    label="MRR estimado"
                    value={formatBRL(stats.mrr)}
                    hint="Receita recorrente mensal dos pagantes reais"
                    icon={Wallet}
                    iconClassName="bg-purple-50 text-purple-600"
                  />
                  <StatCard
                    label="Pagantes"
                    value={String(stats.paying)}
                    hint="Estúdios reais com assinatura ativa"
                    icon={Users}
                    iconClassName="bg-emerald-50 text-emerald-700"
                    onClick={() => {
                      setAudienceFilter('reais');
                      setStatusFilter('pagante');
                      setSection('salons');
                    }}
                  />
                  <StatCard
                    label="Inadimplentes"
                    value={String(stats.delinquent)}
                    hint="Assinaturas aguardando regularização"
                    icon={AlertTriangle}
                    iconClassName="bg-amber-50 text-amber-700"
                  />
                  <StatCard
                    label="Churn"
                    value={`${stats.churnPercent}%`}
                    hint={`${stats.suspended} salão(ões) suspenso(s) de ${realSalons.length} cliente(s) real(is)`}
                    icon={TrendingDown}
                    iconClassName="bg-rose-50 text-rose-600"
                  />
                </div>
              )}

              {!loading && realSalons.length === 0 && (
                <div className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white px-5 py-6 text-center">
                  <UserPlus className="mx-auto h-8 w-8 text-purple-500" />
                  <p className="mt-2 text-sm font-semibold text-zinc-900">
                    Nenhum cliente real ainda
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
                    As {internalSalons.length} conta(s) de teste internas estão separadas e não
                    entram nestas métricas. Quando o primeiro estúdio criar uma conta, ele
                    aparece aqui e o aviso chega no seu celular.
                  </p>
                </div>
              )}

              <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-5">
                <Card className="gap-0 rounded-2xl border border-zinc-200 bg-white p-0 ring-0 shadow-sm xl:col-span-3">
                  <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-bold text-zinc-900">Crescimento de salões</h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        Novos salões cadastrados nos últimos 6 meses.
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className="h-auto rounded-full border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-600"
                    >
                      {realSalons.length} cliente(s) real(is)
                    </Badge>
                  </div>

                  <div className="px-5 pt-6 pb-5">
                    <div className="flex h-48 items-stretch gap-2 sm:gap-3">
                      {growth.map((month) => (
                        <div
                          key={month.key}
                          className="flex h-full flex-1 flex-col items-center justify-end gap-2"
                        >
                          <span className="text-[11px] font-semibold text-zinc-600">
                            {month.count}
                          </span>
                          <div className="flex w-full flex-1 items-end">
                            <div
                              className={cn(
                                'w-full rounded-t-lg transition-all',
                                month.count === 0
                                  ? 'bg-zinc-200'
                                  : 'bg-gradient-to-t from-purple-600 to-purple-400'
                              )}
                              style={{ height: `${month.height}%` }}
                              title={`${month.count} salão(ões) em ${month.label}`}
                            />
                          </div>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                            {month.label}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 text-[11px] leading-relaxed text-zinc-500">
                      Contagem baseada em <code className="font-mono">created_at</code>. Salões sem
                      data de criação não entram no gráfico.
                    </p>
                  </div>
                </Card>

                <Card className="gap-0 rounded-2xl border border-zinc-200 bg-white p-0 ring-0 shadow-sm xl:col-span-2">
                  <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
                    <div>
                      <h2 className="text-sm font-bold text-zinc-900">Resumo por plano</h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        Pagantes reais por plano e receita de cada plano.
                      </p>
                    </div>
                    <TrendingUp className="h-4 w-4 text-purple-600" />
                  </div>
                  <ul className="divide-y divide-zinc-100">
                    {stats.payingByPlan.map((row) => (
                      <li key={row.plan} className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge
                            variant="outline"
                            className={cn(
                              'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                              PLAN_STYLES[row.plan]
                            )}
                          >
                            {PLAN_LABELS[row.plan]}
                          </Badge>
                          <span className="text-sm font-bold text-zinc-900">
                            {PLAN_PRICES[row.plan] === null
                              ? 'Sob consulta'
                              : `${formatBRL(row.revenue)}/mês`}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-zinc-500">
                          {row.count} pagante(s) ·{' '}
                          {PLAN_PRICES[row.plan] === null
                            ? 'valor sob consulta'
                            : `${formatBRL(PLAN_PRICES[row.plan] as number)}/mês cada`}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            </section>
          )}

          {section === 'salons' && (
            <section>
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
                    Salões
                  </h1>
                  <p className="mt-1 text-sm text-zinc-600">
                    Clientes reais separados das contas de teste internas. Acompanhe o teste,
                    chame no WhatsApp e gerencie planos e acessos.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="h-9 rounded-xl bg-purple-600 text-sm font-semibold text-white hover:bg-purple-700"
                    onClick={() => setSection('criar-conta')}
                  >
                    <UserPlus className="mr-1.5 h-4 w-4" />
                    Criar conta
                  </Button>
                  <Button
                    variant="outline"
                    className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                    onClick={() => void loadSalons()}
                    disabled={loading}
                  >
                    <RefreshCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} />
                    Atualizar
                  </Button>
                </div>
              </div>

              {loadError && (
                <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Não foi possível carregar os salões: {loadError}. Verifique a migração de RLS e
                    se o seu usuário tem a role superadmin.
                  </span>
                </div>
              )}

              <Card className="mt-6 gap-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white p-0 ring-0 shadow-sm">
                <div className="space-y-3 border-b border-zinc-100 px-5 py-4">
                  <div
                    className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1"
                    role="tablist"
                    aria-label="Separar clientes reais e testes internos"
                  >
                    {AUDIENCE_OPTIONS.map((option) => {
                      const count =
                        option.id === 'reais'
                          ? realSalons.length
                          : option.id === 'internos'
                            ? internalSalons.length
                            : salons.length;
                      const active = audienceFilter === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setAudienceFilter(option.id)}
                          className={cn(
                            'rounded-lg px-2 py-2 text-xs font-semibold transition-colors sm:text-sm',
                            active
                              ? 'bg-white text-purple-800 shadow-sm'
                              : 'text-zinc-600 hover:text-zinc-900'
                          )}
                        >
                          {option.label} ({count})
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:max-w-sm sm:flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                      <Input
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Buscar por nome, e-mail ou telefone"
                        aria-label="Buscar salões por nome, e-mail ou telefone"
                        className="h-9 rounded-xl border-zinc-300 bg-white pl-9 text-sm"
                      />
                    </div>
                    <select
                      value={statusFilter}
                      onChange={(event) =>
                        setStatusFilter(event.target.value as SalonStatusFilter)
                      }
                      aria-label="Filtrar por status"
                      className="h-9 flex-1 rounded-xl border border-zinc-300 bg-white px-2 text-sm font-medium text-zinc-700 sm:flex-none"
                    >
                      {STATUS_FILTER_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={salonSort}
                      onChange={(event) => setSalonSort(event.target.value as SalonSort)}
                      aria-label="Ordenar salões"
                      className="h-9 flex-1 rounded-xl border border-zinc-300 bg-white px-2 text-sm font-medium text-zinc-700 sm:flex-none"
                    >
                      {SORT_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          Ordenar: {option.label}
                        </option>
                      ))}
                    </select>
                    <Badge
                      variant="outline"
                      className="h-auto rounded-full border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-600"
                    >
                      {filteredSalons.length} exibido(s)
                    </Badge>
                  </div>
                </div>

                {/* Cartões no celular: mesma lista, sem tabela apertada */}
                <div className="divide-y divide-zinc-100 md:hidden">
                  {loading &&
                    [0, 1, 2].map((index) => (
                      <div key={`card-skeleton-${index}`} className="px-5 py-4">
                        <div className="h-20 animate-pulse rounded-lg bg-zinc-100" />
                      </div>
                    ))}
                  {!loading &&
                    filteredSalons.map((salon) => {
                      const internal = isInternalTestSalon(salon, internalOverrides);
                      const urgency = trialUrgency(salon, now);
                      const whatsappLink = whatsappFollowUpLink(salon, now);
                      return (
                        <article key={salon.id} className="px-5 py-4">
                          <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-50 text-[11px] font-bold text-purple-700 ring-1 ring-purple-100">
                              {initials(salon.nome)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-1.5 font-semibold text-zinc-900">
                                <span>{salon.nome}</span>
                                {internal && (
                                  <Badge
                                    variant="outline"
                                    className="h-auto rounded-full border-zinc-300 bg-zinc-100 px-2 py-0 text-[10px] font-semibold text-zinc-600"
                                  >
                                    Teste interno
                                  </Badge>
                                )}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-zinc-500">
                                {salon.email ?? 'sem e-mail'}
                                {salon.phone ? ` · ${salon.phone}` : ''}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                    PLAN_STYLES[salon.plan]
                                  )}
                                >
                                  {PLAN_LABELS[salon.plan]}
                                </Badge>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                    STATUS_STYLES[salon.status]
                                  )}
                                >
                                  {STATUS_LABELS[salon.status]}
                                </Badge>
                                {urgency && (
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                      URGENCY_STYLES[urgency.kind]
                                    )}
                                  >
                                    {urgency.label}
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2">
                                {whatsappLink ? (
                                  <Button
                                    asChild
                                    size="sm"
                                    className="h-9 rounded-lg bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                                  >
                                    <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                                      <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                      WhatsApp
                                    </a>
                                  </Button>
                                ) : (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled
                                    className="h-9 rounded-lg border-zinc-200 bg-white text-xs font-semibold text-zinc-400"
                                  >
                                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                    Sem WhatsApp
                                  </Button>
                                )}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-9 rounded-lg border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                                  onClick={() => void handleImpersonate(salon)}
                                  disabled={isBusy}
                                >
                                  <Eye className="mr-1.5 h-3.5 w-3.5" />
                                  Entrar como
                                </Button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  {!loading && filteredSalons.length === 0 && (
                    <div className="px-5 py-12 text-center">
                      <Store className="mx-auto h-8 w-8 text-purple-500" />
                      <p className="mt-3 text-sm font-semibold text-zinc-900">
                        {audienceFilter === 'reais' && realSalons.length === 0
                          ? 'Nenhum cliente real ainda'
                          : 'Nenhum salão neste filtro'}
                      </p>
                      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                        {audienceFilter === 'reais' && realSalons.length === 0
                          ? `As ${internalSalons.length} conta(s) de teste internas estão na aba "Testes internos".`
                          : 'Ajuste a busca, o status ou a aba acima.'}
                      </p>
                    </div>
                  )}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <thead className="bg-zinc-50/80 text-[11px] uppercase tracking-wide text-zinc-500">
                      <tr>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Salão
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          E-mail
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Plano
                        </th>
                        <th scope="col" className="px-5 py-3 font-semibold">
                          Status
                        </th>
                        <th scope="col" className="px-5 py-3 text-right font-semibold">
                          Ações
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {loading &&
                        [0, 1, 2].map((index) => (
                          <tr key={`skeleton-${index}`}>
                            <td colSpan={5} className="px-5 py-4">
                              <div className="h-10 animate-pulse rounded-lg bg-zinc-100" />
                            </td>
                          </tr>
                        ))}

                      {!loading &&
                        filteredSalons.map((salon) => {
                          const busyStatus =
                            acting?.id === salon.id && acting.action === 'status';
                          const busyImpersonate =
                            acting?.id === salon.id && acting.action === 'impersonate';
                          const busyPlan = acting?.id === salon.id && acting.action === 'plan';
                          const busyReset = acting?.id === salon.id && acting.action === 'reset';
                          const suspended = salon.status === 'inativo';
                          const internal = isInternalTestSalon(salon, internalOverrides);
                          const urgency = trialUrgency(salon, now);
                          const whatsappLink = whatsappFollowUpLink(salon, now);

                          return (
                            <tr key={salon.id} className="transition-colors hover:bg-zinc-50/70">
                              <td className="px-5 py-4">
                                <div className="flex items-center gap-3">
                                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-50 text-[11px] font-bold text-purple-700 ring-1 ring-purple-100">
                                    {initials(salon.nome)}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-zinc-900">
                                      <span className="truncate">{salon.nome}</span>
                                      {internal && (
                                        <Badge
                                          variant="outline"
                                          className="h-auto rounded-full border-zinc-300 bg-zinc-100 px-2 py-0 text-[10px] font-semibold text-zinc-600"
                                        >
                                          Teste interno
                                        </Badge>
                                      )}
                                    </p>
                                    {salon.phone && (
                                      <p className="truncate text-xs text-zinc-500">{salon.phone}</p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-4 text-zinc-600">{salon.email ?? '—'}</td>
                              <td className="px-5 py-4">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                    PLAN_STYLES[salon.plan]
                                  )}
                                >
                                  {PLAN_LABELS[salon.plan]}
                                </Badge>
                              </td>
                              <td className="px-5 py-4">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'h-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                                    STATUS_STYLES[salon.status]
                                  )}
                                >
                                  {STATUS_LABELS[salon.status]}
                                </Badge>
                                {urgency && (
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'mt-1.5 h-auto rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                      URGENCY_STYLES[urgency.kind]
                                    )}
                                  >
                                    {urgency.label}
                                  </Badge>
                                )}
                                {salon.status === 'trial' && salon.trialEndsAt && (
                                  <p className="mt-1 text-[11px] text-zinc-500">
                                    até{' '}
                                    {new Date(salon.trialEndsAt).toLocaleDateString('pt-BR', {
                                      timeZone: 'America/Sao_Paulo',
                                    })}
                                  </p>
                                )}
                              </td>
                              <td className="px-5 py-4">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  {whatsappLink ? (
                                    <Button
                                      asChild
                                      size="sm"
                                      className="h-8 rounded-lg bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                                    >
                                      <a
                                        href={whatsappLink}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={`Chamar ${salon.nome} no WhatsApp com mensagem pronta`}
                                      >
                                        <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                        WhatsApp
                                      </a>
                                    </Button>
                                  ) : (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled
                                      className="h-8 rounded-lg border-zinc-200 bg-white text-xs font-semibold text-zinc-400"
                                      title="Sem telefone/WhatsApp cadastrado"
                                    >
                                      <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                                      Sem WhatsApp
                                    </Button>
                                  )}
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 rounded-lg border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                                    onClick={() => void handleImpersonate(salon)}
                                    disabled={isBusy}
                                    title={`Visualizar o sistema como ${salon.nome} (somente leitura)`}
                                  >
                                    {busyImpersonate ? (
                                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Eye className="mr-1.5 h-3.5 w-3.5" />
                                    )}
                                    Entrar como
                                  </Button>

                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className={cn(
                                      'h-8 rounded-lg text-xs font-semibold',
                                      suspended
                                        ? 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                                        : 'border-amber-200 bg-white text-amber-800 hover:bg-amber-50'
                                    )}
                                    onClick={() => void handleToggleStatus(salon)}
                                    disabled={isBusy}
                                  >
                                    {busyStatus ? (
                                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                    ) : suspended ? (
                                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                    ) : (
                                      <Ban className="mr-1.5 h-3.5 w-3.5" />
                                    )}
                                    {suspended ? 'Reativar' : 'Suspender'}
                                  </Button>

                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="text-zinc-600 hover:bg-zinc-100"
                                        aria-label={`Mais ações para ${salon.nome}`}
                                      >
                                        {busyPlan || busyReset ? (
                                          <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                          <MoreHorizontal className="h-4 w-4" />
                                        )}
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-60">
                                      <DropdownMenuLabel>{salon.nome}</DropdownMenuLabel>

                                      <DropdownMenuItem
                                        onSelect={() => openEditSalon(salon)}
                                        disabled={isBusy}
                                      >
                                        <Pencil />
                                        Editar Salão
                                      </DropdownMenuItem>

                                      <DropdownMenuItem
                                        onSelect={() => toggleInternalMark(salon)}
                                        disabled={isBusy}
                                      >
                                        <FlaskConical />
                                        {internal
                                          ? 'Marcar como cliente real'
                                          : 'Marcar como teste interno'}
                                      </DropdownMenuItem>

                                      <DropdownMenuSeparator />

                                      <DropdownMenuSub>
                                        <DropdownMenuSubTrigger disabled={isBusy}>
                                          <CreditCard />
                                          Mudar plano
                                          <DropdownMenuChevron />
                                        </DropdownMenuSubTrigger>
                                        <DropdownMenuSubContent>
                                          {PLAN_ORDER.map((plan) => (
                                            <DropdownMenuItem
                                              key={plan}
                                              onSelect={() => void handleChangePlan(salon, plan)}
                                              disabled={isBusy || salon.plan === plan}
                                            >
                                              {salon.plan === plan ? (
                                                <Check />
                                              ) : (
                                                <span className="h-4 w-4" />
                                              )}
                                              <span className="flex-1">
                                                {PLAN_LABELS[plan]}
                                              </span>
                                              <span className="text-xs text-zinc-500">
                                                {PLAN_PRICES[plan] === null
                                                  ? 'Sob consulta'
                                                  : formatBRL(PLAN_PRICES[plan] as number)}
                                              </span>
                                            </DropdownMenuItem>
                                          ))}
                                        </DropdownMenuSubContent>
                                      </DropdownMenuSub>

                                      <DropdownMenuItem
                                        onSelect={() => void handleResetPassword(salon)}
                                        disabled={isBusy || !salon.email}
                                      >
                                        <RotateCcw />
                                        Resetar senha do dono
                                      </DropdownMenuItem>

                                      <DropdownMenuSeparator />

                                      <DropdownMenuItem
                                        onSelect={() => setPaymentsSalon(salon)}
                                      >
                                        <Wallet />
                                        Ver histórico de pagamentos
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </td>
                            </tr>
                          );
                        })}

                      {!loading && filteredSalons.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-5 py-12">
                            <div className="flex flex-col items-center text-center">
                              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-50 text-purple-600">
                                {query ? (
                                  <Search className="h-6 w-6" />
                                ) : (
                                  <Store className="h-6 w-6" />
                                )}
                              </div>
                              <p className="mt-3 text-sm font-semibold text-zinc-900">
                                {loadError
                                  ? 'Salões indisponíveis'
                                  : audienceFilter === 'reais' && realSalons.length === 0
                                    ? 'Nenhum cliente real ainda'
                                    : 'Nenhum salão neste filtro'}
                              </p>
                              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                                {loadError
                                  ? 'Aplique a migração de superadmin no Supabase e recarregue esta página.'
                                  : audienceFilter === 'reais' && realSalons.length === 0
                                    ? `As ${internalSalons.length} conta(s) de teste internas estão na aba "Testes internos". Quando o primeiro estúdio real criar uma conta, ele aparece aqui.`
                                    : 'Ajuste a busca, o status ou a aba acima.'}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>

              <p className="mt-4 text-xs leading-relaxed text-zinc-500">
                Suspender altera o status para <strong>inativo</strong> e bloqueia o acesso do salão
                via RLS. "Entrar como" abre uma visualização somente leitura dos dados do salão,
                mantendo a sua sessão de superadmin.
              </p>
            </section>
          )}

          {section === 'criar-conta' && (
            <AdminCreateSalonView
              onBack={() => setSection('salons')}
              onCreated={(studioName) => {
                setFeedback({
                  kind: 'success',
                  message: `Conta de ${studioName} criada em teste. Envie a mensagem com o link de acesso para a responsável definir a senha.`,
                });
                setSection('salons');
                void reloadSalons();
              }}
            />
          )}

          {section === 'indicacoes' && (
            <section>
              <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
                Indicações
              </h1>
              <p className="mt-1 text-sm text-zinc-600 max-w-3xl">
                Quando a indicada assina um plano pago, a indicação fica como
                “recompensa pendente”. Aplique <strong>1 mês grátis</strong> para quem indicou
                direto no Asaas (desconto/isenção da próxima cobrança da assinatura dela) e
                depois marque aqui como aplicada — o Payment Link recorrente não tem crédito
                automático seguro, então este passo é manual-assistido.
              </p>

              {referralsLoading ? (
                <p className="mt-8 text-sm text-zinc-500">Carregando indicações...</p>
              ) : referralsError ? (
                <p role="alert" className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  Não foi possível carregar as indicações ({referralsError}). Confira se a
                  migração de indicações já foi aplicada no banco.
                </p>
              ) : referrals.length === 0 ? (
                <p className="mt-8 rounded-xl border border-dashed border-zinc-300 bg-white p-6 text-sm text-zinc-500">
                  Nenhuma indicação registrada ainda. As donas compartilham o link na aba
                  Indicação do painel.
                </p>
              ) : (
                <div className="mt-8 space-y-3">
                  {referrals.map((referral) => (
                    <Card key={referral.id} className="gap-0 rounded-2xl border border-zinc-200 bg-white p-5 ring-0 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm">
                          <p className="font-bold text-zinc-900">
                            {referral.indicanteNome ?? 'Indicante'} → {referral.indicadaNome}
                          </p>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            Código {referral.codigo ?? '—'}
                            {referral.createdAt
                              ? ` • indicada em ${new Date(referral.createdAt).toLocaleDateString('pt-BR')}`
                              : ''}
                            {referral.convertidaEm
                              ? ` • assinou em ${new Date(referral.convertidaEm).toLocaleDateString('pt-BR')}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className={
                            referral.status === 'recompensa_pendente'
                              ? 'border-amber-300 bg-amber-50 text-amber-800'
                              : referral.status === 'recompensa_aplicada'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-zinc-200 bg-white text-zinc-600'
                          }>
                            {referralStatusLabel(referral.status)}
                          </Badge>
                          {referral.status === 'recompensa_pendente' && (
                            <Button
                              className="h-9 rounded-xl bg-purple-600 px-3 text-sm font-semibold hover:bg-purple-700"
                              onClick={() => void handleReferralStatus(referral, 'recompensa_aplicada')}
                            >
                              Marcar mês grátis aplicado
                            </Button>
                          )}
                          {referral.status === 'pendente' && (
                            <Button
                              variant="outline"
                              className="h-9 rounded-xl border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-700"
                              onClick={() => void handleReferralStatus(referral, 'cancelada')}
                            >
                              Cancelar
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          )}

          {section === 'settings' && (
            <section>
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
                  Configurações
                </h1>
                <p className="mt-1 text-sm text-zinc-600">
                  Payment Links do Asaas e token do webhook de provisionamento.
                </p>
              </div>

              {settingsError && (
                <div className="mt-6 flex flex-wrap items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    Não foi possível carregar as configurações: {settingsError}. Confirme se as
                    migrações <code className="font-mono">20261118_admin_enterprise.sql</code> e{' '}
                    <code className="font-mono">20261120_asaas_integration.sql</code> foram
                    aplicadas.
                  </span>
                  <button
                    type="button"
                    onClick={() => void loadSettings()}
                    disabled={settingsLoading}
                    className="text-xs font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950 disabled:opacity-60"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              <Card className="mt-6 gap-0 rounded-2xl border border-zinc-200 bg-white p-0 ring-0 shadow-sm">
                <div className="border-b border-zinc-100 px-5 py-4">
                  <h2 className="text-sm font-bold text-zinc-900">Assinaturas no Asaas</h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Gere os Payment Links recorrentes ou cole o ID de um link já existente. A
                    landing page usa a URL devolvida pelo Asaas nos botões de assinatura.
                  </p>
                </div>

                <form onSubmit={(event) => void handleSaveSettings(event)} className="px-5 py-5">
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    {ASAAS_PLAN_ORDER.map((plan) => {
                      const field =
                        plan === 'basico'
                          ? 'linkBasicoId'
                          : plan === 'pro'
                            ? 'linkProId'
                            : 'linkPremiumId';
                      const urlField =
                        plan === 'basico'
                          ? 'linkBasicoUrl'
                          : plan === 'pro'
                            ? 'linkProUrl'
                            : 'linkPremiumUrl';
                      const checkoutUrl = settings[urlField];

                      return (
                        <div key={plan} className="space-y-2">
                          <Label
                            htmlFor={`asaas-link-${plan}`}
                            className="text-xs font-semibold text-zinc-800"
                          >
                            ID do Link de Pagamento - {PLAN_LABELS[plan]}
                          </Label>
                          <Input
                            id={`asaas-link-${plan}`}
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="ID do Payment Link no Asaas"
                            value={settings[field]}
                            onChange={(event) => updateSettings(field, event.target.value)}
                            disabled={settingsLoading || linksGenerating !== null}
                            className="h-10 rounded-xl border-zinc-300 bg-white font-mono text-sm text-zinc-900 placeholder:font-sans placeholder:text-zinc-500"
                          />
                          <p className="text-[11px] text-zinc-500">
                            Plano de {formatBRL(PLAN_PRICES[plan] as number)}/mês.
                          </p>
                          {checkoutUrl ? (
                            <a
                              href={checkoutUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block truncate text-[11px] font-medium text-purple-700 underline-offset-2 hover:underline"
                              title={checkoutUrl}
                            >
                              Abrir link gerado
                            </a>
                          ) : (
                            <p className="text-[11px] text-zinc-400">Nenhuma URL gerada ainda.</p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-6 border-t border-zinc-100 pt-5">
                    <div className="max-w-xl space-y-2">
                      <Label
                        htmlFor="asaas-webhook-token"
                        className="text-xs font-semibold text-zinc-800"
                      >
                        Token do Webhook (asaas-access-token)
                      </Label>
                      <div className="relative">
                        <Input
                          id="asaas-webhook-token"
                          type={showToken ? 'text' : 'password'}
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="Token configurado no painel do Asaas"
                          value={settings.asaasWebhookToken}
                          onChange={(event) =>
                            updateSettings('asaasWebhookToken', event.target.value)
                          }
                          disabled={settingsLoading || linksGenerating !== null}
                          className="h-10 rounded-xl border-zinc-300 bg-white pr-11 font-mono text-sm text-zinc-900 placeholder:font-sans placeholder:text-zinc-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowToken((prev) => !prev)}
                          aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800"
                        >
                          {showToken ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-zinc-500">
                        O webhook valida o header{' '}
                        <code className="font-mono">asaas-access-token</code> contra este valor.
                        Se estiver vazio, a Edge Function usa o secret{' '}
                        <code className="font-mono">ASAAS_WEBHOOK_TOKEN</code>. Visível apenas para
                        superadmins.
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-col gap-3 border-t border-zinc-100 pt-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        onClick={() => void handleGenerateLinks('create')}
                        disabled={settingsLoading || linksGenerating !== null}
                        className="h-10 rounded-xl bg-purple-600 px-5 text-sm font-semibold text-white shadow-sm shadow-purple-600/25 hover:bg-purple-700"
                      >
                        {linksGenerating === 'create' ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-1.5 h-4 w-4" />
                        )}
                        Gerar links no Asaas
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void handleGenerateLinks('sync')}
                        disabled={settingsLoading || linksGenerating !== null}
                        className="h-10 rounded-xl border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                      >
                        {linksGenerating === 'sync' ? (
                          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="mr-1.5 h-4 w-4" />
                        )}
                        Sincronizar
                      </Button>
                      <p className="text-[11px] text-zinc-500">
                        {settingsLoading
                          ? 'Carregando configurações...'
                          : settings.updatedAt
                            ? `Última atualização: ${new Date(settings.updatedAt).toLocaleString('pt-BR')}`
                            : 'Nenhuma configuração salva até agora.'}
                      </p>
                    </div>
                    <Button
                      type="submit"
                      disabled={settingsSaving || settingsLoading || linksGenerating !== null}
                      className="h-10 w-full rounded-xl bg-zinc-900 px-5 text-sm font-semibold text-white shadow-sm hover:bg-zinc-800 sm:w-auto"
                    >
                      {settingsSaving ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Check className="mr-1.5 h-4 w-4" />
                      )}
                      Salvar configurações
                    </Button>
                  </div>
                </form>
              </Card>
            </section>
          )}
        </main>
      </div>

      <Dialog
        open={paymentsSalon !== null}
        onOpenChange={(open) => {
          if (!open) setPaymentsSalon(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Histórico de pagamentos</DialogTitle>
            <DialogDescription>
              {paymentsSalon ? paymentsSalon.nome : ''} · {paymentsSalon?.email ?? 'sem e-mail'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-center">
            <Wallet className="mx-auto h-8 w-8 text-zinc-400" />
            <p className="mt-2 text-sm font-semibold text-zinc-900">
              Faturas de assinatura ainda não sincronizadas
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              O banco atual não possui uma tabela de cobranças do SaaS. Quando o Asaas for
              integrada por API, cada compra e renovação aparecerá aqui. A tabela{' '}
              <code className="font-mono">transacoes</code> existe, mas registra o caixa do salão —
              não as assinaturas do Lume Nails.
            </p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
              onClick={() => setPaymentsSalon(null)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editSalon !== null}
        onOpenChange={(open) => {
          if (!open) closeEditSalon();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Salão</DialogTitle>
            <DialogDescription>
              Nome, telefone, endereço e logo aparecem no portal público da cliente.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSalon} className="mt-5 space-y-4">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50">
                {logoPreview ? (
                  <img
                    src={logoPreview}
                    alt={`Logo de ${editName || 'salão'}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Store className="h-6 w-6 text-zinc-400" />
                )}
              </div>
              <div className="min-w-0">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={editSaving}
                >
                  <Upload className="mr-1.5 h-4 w-4" />
                  {logoPreview ? 'Trocar logo' : 'Enviar logo'}
                </Button>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                  PNG, JPEG ou WebP, até 2 MB.
                </p>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept={LOGO_MIME_TYPES.join(',')}
                  className="hidden"
                  onChange={handleLogoPicked}
                  disabled={editSaving}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="edit-salon-name"
                className="text-xs font-semibold text-zinc-800"
              >
                Nome do salão
              </Label>
              <Input
                id="edit-salon-name"
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
                placeholder="Studio de beleza"
                className="h-10 rounded-xl border-zinc-300 bg-white"
                required
                disabled={editSaving}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-salon-phone"
                  className="text-xs font-semibold text-zinc-800"
                >
                  Telefone
                </Label>
                <Input
                  id="edit-salon-phone"
                  value={editPhone}
                  onChange={(event) => setEditPhone(event.target.value)}
                  placeholder="(11) 99999-9999"
                  inputMode="tel"
                  className="h-10 rounded-xl border-zinc-300 bg-white"
                  disabled={editSaving}
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="edit-salon-address"
                  className="text-xs font-semibold text-zinc-800"
                >
                  Endereço
                </Label>
                <Input
                  id="edit-salon-address"
                  value={editAddress}
                  onChange={(event) => setEditAddress(event.target.value)}
                  placeholder="Rua, número, bairro"
                  className="h-10 rounded-xl border-zinc-300 bg-white"
                  disabled={editSaving}
                />
              </div>
            </div>

            {editError && (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {editError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                onClick={closeEditSalon}
                disabled={editSaving}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="h-9 rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-zinc-800"
                disabled={editSaving}
              >
                {editSaving ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Check className="mr-1.5 h-4 w-4" />
                )}
                Salvar alterações
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
