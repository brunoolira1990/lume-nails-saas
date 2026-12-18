import React, { useState, useEffect } from 'react';
import { Navbar, TabType } from './components/Navbar';
import { AppointmentsView } from './components/AppointmentsView';
import { ClientsView } from './components/ClientsView';
import { ServicesView } from './components/ServicesView';
import { FinancialView } from './components/FinancialView';
import { PolishStudioView } from './components/PolishStudioView';
import { WorkingHoursView } from './components/WorkingHoursView';
import { PlanLockedModal, PlanLockedView } from './components/PlanLockedView';
import { RemindersView } from './components/RemindersView';
import {
  QR_RISK_WARNING_VERSION,
  dueReminders,
  normalizeReminderConfig,
  type ReminderKind,
  type SentReminder,
} from './lib/reminders';
import { PLAN_LABELS, hasFeature, type PlanFeature } from './lib/plans';
import { AppointmentModal } from './components/AppointmentModal';
import { QuickMessagesModal } from './components/QuickMessagesModal';
import { LandingPageView } from './components/LandingPageView';
import { ClientPortalView } from './components/ClientPortalView';
import { ManicureLoginModal } from './components/ManicureLoginModal';
import {
  TrialSignupModal,
  clearPendingTrial,
  readPendingTrial,
} from './components/TrialSignupModal';
import {
  formatTrialEndDate,
  getTrialState,
  trialConversionWhatsAppUrl,
  trialDaysLabel,
  SALES_WHATSAPP_LABEL,
} from './lib/trial';
import { suggestedServicesForSegment, type StudioSegment } from './lib/serviceCategories';
import type { SalonPlan } from './types';
import { ShareClientLinkModal } from './components/ShareClientLinkModal';
import { GoogleBusinessAdminView } from './components/GoogleBusinessAdminView';
import { AdminView } from './components/AdminView';
import { ReferralView } from './components/ReferralView';
import { TeamView } from './components/TeamView';
import { showsNailFeatures } from './lib/portalArea';
import { REFERRAL_STORAGE_KEY, normalizeReferralCode } from './lib/referral';
import { AdminLoginView } from './components/AdminLoginView';
import { SetPasswordView } from './components/SetPasswordView';
import {
  cleanAuthParamsFromUrl,
  initialAuthLink,
  isAuthLinkError,
  type AuthLinkInfo,
} from './lib/passwordSetup';
import { SalonContextProvider, useSalon } from './context/SalonContext';
import {
  INITIAL_APPOINTMENTS,
  INITIAL_CLIENTS,
  INITIAL_SERVICES,
  INITIAL_TRANSACTIONS,
} from './data/initialData';
import { Appointment, Client, ServiceItem, Transaction, PolishDraft, PolishItem, AppointmentStatus, Profissional, SalonUnit } from './types';

import {
  db,
  isSupabaseConfigured,
  checkSupabaseConnection,
  getCurrentSalonId,
  setCurrentSalonId,
  saveSalonWorkingHours,
  saveReminderConfig,
  fetchSentReminders,
  markReminderSent,
  unmarkReminderSent,
  acceptReminderQrRisk,
  fetchReminderQrAcceptance,
  enqueueReminders,
  registerReferral,
} from './lib/supabase';
import type { AdminSalon } from './lib/admin';
import { ensureUuid, isUuid, newId } from './lib/ids';
import {
  CheckCircle2,
  RotateCcw,
  Lock,
  Share2,
  Ban,
  ShieldAlert,
  Loader2,
  Eye,
  Sparkles,
} from 'lucide-react';

export type AppViewMode = 'landing' | 'client_portal' | 'manicure_panel' | 'admin';

/** Rota limpa do portal: /cliente/<slug>. Sem React Router, lida no boot. */
const CLIENT_PORTAL_PATH = /^\/cliente\/([^/]+)\/?$/i;

function readClientSlugFromPath(pathname: string): string {
  const match = pathname.match(CLIENT_PORTAL_PATH);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]).trim();
  } catch {
    return match[1].trim();
  }
}

/**
 * AppContent consome o contexto do salão (useSalon) e contém toda a lógica
 * de navegação, persistência e handlers de negócio. Ele é renderizado dentro
 * do <SalonContextProvider> pelo componente App para evitar o erro de hook
 * chamado fora do provider.
 */
function AppContent() {
  const {
    user,
    salon,
    salonId,
    isLoading,
    isRoleLoading,
    isSuperadmin,
    signIn,
    signUp,
    startTrial,
    signOut: handleAuthSignOut,
    updatePassword,
    requestPasswordReset,
    refreshSalon,
  } = useSalon();

  // App View Modes
  const [viewMode, setViewMode] = useState<AppViewMode>(() =>
    readClientSlugFromPath(window.location.pathname) ? 'client_portal' : 'landing'
  );
  const [selectedServiceForBooking, setSelectedServiceForBooking] = useState<string | undefined>(undefined);
  // Salão do link público: rota limpa /cliente/<slug> ou ?salao=<id> legado.
  const [publicSalonId, setPublicSalonId] = useState<string>('');
  const [publicSalonSlug, setPublicSalonSlug] = useState<string>(() =>
    readClientSlugFromPath(window.location.pathname)
  );

  // Manicure Panel Sub-Navigation
  const [currentTab, setCurrentTab] = useState<TabType>('agenda');

  // Auth state derived from Supabase session
  const isManicureAuthenticated = Boolean(user);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isTrialModalOpen, setIsTrialModalOpen] = useState(false);
  const [trialPlan, setTrialPlan] = useState<SalonPlan>('pro');
  const [trialMode, setTrialMode] = useState<'signup' | 'complete'>('signup');
  const [isShareClientLinkModalOpen, setIsShareClientLinkModalOpen] = useState(false);
  const [lockedFeature, setLockedFeature] = useState<PlanFeature | null>(null);
  const [sentReminders, setSentReminders] = useState<SentReminder[]>([]);
  const [qrAcceptedAt, setQrAcceptedAt] = useState<string | null>(null);
  const [impersonatedSalon, setImpersonatedSalon] = useState<AdminSalon | null>(null);
  // Login iniciado pelo CTA "painel": após autenticar, o superadmin segue
  // para /admin e a manicure para o painel operacional.
  const [adminIntentAfterLogin, setAdminIntentAfterLogin] = useState(false);
  // Link de convite/recuperação do Supabase: tela "Definir sua senha" tem
  // prioridade sobre qualquer outra view até a senha ser criada.
  const [passwordSetup, setPasswordSetup] = useState<AuthLinkInfo | null>(initialAuthLink);

  // Limpa o token do hash DEPOIS que a sessão existe (antes o cliente
  // Supabase ainda precisa dele) ou quando o link já chegou com erro.
  useEffect(() => {
    if (!passwordSetup) return;
    if (!user && !isAuthLinkError(passwordSetup)) return;
    const cleaned = cleanAuthParamsFromUrl(window.location.href);
    if (cleaned !== window.location.href) {
      window.history.replaceState(null, '', cleaned);
    }
  }, [passwordSetup, user]);

  const finishPasswordSetup = () => {
    setPasswordSetup(null);
    setIsLoginModalOpen(false);
    setAdminIntentAfterLogin(false);
    if (isSuperadmin) {
      changeViewMode('admin');
      showToast('Senha definida. Bem-vindo ao painel administrativo.');
    } else if (isManicureAuthenticated) {
      changeViewMode('manicure_panel');
      showToast('Senha definida. Bem-vinda ao painel do seu estúdio.');
    } else {
      changeViewMode('landing');
      setIsLoginModalOpen(true);
    }
  };

  // Persistence States - Clean slate for production (services preserved, schedule and clients start fresh)
  const [appointments, setAppointments] = useState<Appointment[]>(() => {
    if (!localStorage.getItem('kethelin_clean_v2')) {
      localStorage.removeItem('kethelin_appointments_v1');
      localStorage.removeItem('kethelin_clients_v1');
      localStorage.removeItem('kethelin_transactions_v1');
      localStorage.setItem('kethelin_clean_v2', 'true');
      return [];
    }
    const saved = localStorage.getItem('kethelin_appointments_v2');
    return saved ? JSON.parse(saved) : [];
  });

  const [clients, setClients] = useState<Client[]>(() => {
    const saved = localStorage.getItem('kethelin_clients_v2');
    return saved ? JSON.parse(saved) : [];
  });

  const [services, setServices] = useState<ServiceItem[]>(() => {
    const saved = localStorage.getItem('kethelin_services_v2');
    return saved ? JSON.parse(saved) : INITIAL_SERVICES;
  });

  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const saved = localStorage.getItem('kethelin_transactions_v2');
    return saved ? JSON.parse(saved) : [];
  });

  // A esmalteca vem da tabela `esmaltes` do salão — nada de cores fixas.
  const [polishes, setPolishes] = useState<PolishItem[]>([]);

  // Unidades & Profissionais (Premium+): tabelas `unidades`/`profissionais`.
  const [units, setUnits] = useState<SalonUnit[]>(() => {
    const saved = localStorage.getItem('kethelin_units_v1');
    return saved ? JSON.parse(saved) : [];
  });

  const [professionals, setProfessionals] = useState<Profissional[]>(() => {
    const saved = localStorage.getItem('kethelin_professionals_v1');
    return saved ? JSON.parse(saved) : [];
  });

  // Modals state
  const [isAppointmentModalOpen, setIsAppointmentModalOpen] = useState(false);
  const [appointmentToEdit, setAppointmentToEdit] = useState<Appointment | null>(null);
  const [defaultAppointmentDate, setDefaultAppointmentDate] = useState<string | undefined>(undefined);

  const [isQuickMessagesOpen, setIsQuickMessagesOpen] = useState(false);
  const [quickMessageClient, setQuickMessageClient] = useState<Client | null>(null);
  const [quickMessageAppointment, setQuickMessageAppointment] = useState<Appointment | null>(null);

  // Toast Notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  // Check Supabase connection & initial cloud fetch on mount
  useEffect(() => {
    async function initSupabase() {
      if (isSupabaseConfigured) {
        const isConnected = await checkSupabaseConnection();

        // useSalon's effect already loads the session + salon + sets currentSalonId.
        // Once the salon is known, fetch the data filtered by that salon —
        // id explícito (não o global, que pode estar velho/nulo na corrida
        // do login) e nunca por cima dos dados de uma impersonation ativa.
        if (isConnected && salonId && !impersonatedSalon) {
          setCurrentSalonId(salonId);
          const [remoteApts, remoteClients, remoteServices, remoteTxs, remotePolishes, remoteUnits, remoteProfessionals] =
            await Promise.all([
              db.fetchAppointments(salonId),
              db.fetchClients(salonId),
              db.fetchServices(salonId),
              db.fetchTransactions(salonId),
              db.fetchPolishes(salonId),
              db.fetchUnits(salonId),
              db.fetchProfessionals(salonId),
            ]);

          setAppointments(remoteApts || []);
          setClients(remoteClients || []);
          if (remoteServices && remoteServices.length > 0) {
            setServices(remoteServices);
          } else if (remoteServices && salonId) {
            // Banco sem serviços, mas o painel tem o catálogo local: é o
            // estúdio criado antes da correção (a gravação era recusada e
            // o portal público vinha vazio). Sobe o catálogo local com
            // IDs UUID para a cliente enxergar os serviços pelo link.
            const localServices = (() => {
              try {
                const saved = localStorage.getItem('kethelin_services_v2');
                return saved ? (JSON.parse(saved) as ServiceItem[]) : services;
              } catch {
                return services;
              }
            })();
            const repaired = (localServices.length > 0 ? localServices : INITIAL_SERVICES).map(
              (service) => ({
                ...service,
                id: ensureUuid(service.id),
                salonId,
              })
            );
            const results = await Promise.all(
              repaired.map((service) => db.saveService(service))
            );
            if (results.every(Boolean)) {
              setServices(repaired);
            } else {
              console.warn('Não foi possível subir os serviços locais para o banco.');
              setServices(repaired);
            }
          }
          setTransactions(remoteTxs || []);
          setPolishes(remotePolishes || []);
          // Equipe: sem retorno do banco (plano sem a função ou migração
          // pendente), mantém o que houver localmente. Banco vazio com a
          // função liberada = cria os padrões (unidade + a dona), como a
          // migração/trigger fariam.
          if (remoteUnits && remoteProfessionals) {
            let finalUnits = remoteUnits;
            let finalProfessionals = remoteProfessionals;
            if (
              finalUnits.length === 0 &&
              salon &&
              hasFeature(salon.plan, 'unidades_profissionais')
            ) {
              const unit: SalonUnit = {
                id: newId(),
                salonId,
                name: 'Unidade principal',
                active: true,
                isDefault: true,
              };
              const professional: Profissional = {
                id: newId(),
                salonId,
                unitId: unit.id,
                name: salon.name || 'Profissional principal',
                serviceIds: [],
                active: true,
                isDefault: true,
              };
              if (
                (await db.saveUnit(unit)) &&
                (await db.saveProfessional(professional))
              ) {
                finalUnits = [unit];
                finalProfessionals = [professional];
              }
            }
            setUnits(finalUnits);
            setProfessionals(finalProfessionals);
          }
        }
      }
    }
    initSupabase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSupabaseConfigured, salonId, impersonatedSalon]);

  // Sync with LocalStorage
  useEffect(() => {
    localStorage.setItem('kethelin_appointments_v2', JSON.stringify(appointments));
  }, [appointments]);

  useEffect(() => {
    localStorage.setItem('kethelin_clients_v2', JSON.stringify(clients));
  }, [clients]);

  useEffect(() => {
    localStorage.setItem('kethelin_services_v2', JSON.stringify(services));
  }, [services]);

  useEffect(() => {
    localStorage.setItem('kethelin_transactions_v2', JSON.stringify(transactions));
  }, [transactions]);

  useEffect(() => {
    localStorage.setItem('kethelin_units_v1', JSON.stringify(units));
  }, [units]);

  useEffect(() => {
    localStorage.setItem('kethelin_professionals_v1', JSON.stringify(professionals));
  }, [professionals]);

  // Lê a URL: rota limpa /cliente/<slug>, ?p=cliente, link da manicure e /admin.
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const portal = urlParams.get('p') || urlParams.get('portal');
    const isAdminPath = window.location.pathname.replace(/\/+$/, '') === '/admin';
    const salao = (urlParams.get('salao') || urlParams.get('salon') || '').trim();
    // Link de indicação (/?ref=LUME-XXXXXXXX): guarda até criar a conta.
    const refCode = normalizeReferralCode(urlParams.get('ref'));
    if (refCode) {
      try { localStorage.setItem(REFERRAL_STORAGE_KEY, refCode); } catch { /* sem storage */ }
    }
    const pathSlug = readClientSlugFromPath(window.location.pathname);
    const slug = (pathSlug || urlParams.get('slug') || '').trim();
    setPublicSalonId(salao);
    setPublicSalonSlug(slug);

    if (isAdminPath || portal === 'admin') {
      setViewMode('admin');
      return;
    }

    if (pathSlug || portal === 'cliente' || portal === 'agendar' || portal === 'client') {
      setViewMode('client_portal');
    } else if (portal === 'manicure') {
      if (isManicureAuthenticated) {
        setViewMode('manicure_panel');
      } else {
        setIsLoginModalOpen(true);
      }
    }
  }, [isManicureAuthenticated]);

  const changeViewMode = (mode: AppViewMode) => {
    if (mode === 'manicure_panel' && !isManicureAuthenticated) {
      setIsLoginModalOpen(true);
      return;
    }
    setViewMode(mode);
    const url = new URL(window.location.href);
    const isAdminPath = url.pathname.replace(/\/+$/, '') === '/admin';
    const isClientPath = Boolean(readClientSlugFromPath(url.pathname));

    if (mode === 'admin') {
      url.pathname = '/admin';
      url.searchParams.delete('p');
      url.searchParams.delete('portal');
      url.searchParams.delete('slug');
      url.searchParams.delete('salao');
    } else {
      // Sai da rota limpa do portal antes de qualquer outro destino.
      if (isAdminPath || isClientPath) url.pathname = '/';
      if (mode === 'client_portal') {
        const brandSlug = impersonatedSalon?.slug || salon?.slug || publicSalonSlug;
        const brandId = impersonatedSalon?.id || salon?.id || publicSalonId;
        if (brandSlug) {
          // Rota limpa: /cliente/<slug> (vercel.json reescreve para index.html).
          url.pathname = `/cliente/${encodeURIComponent(brandSlug)}`;
          url.searchParams.delete('p');
          url.searchParams.delete('portal');
          url.searchParams.delete('slug');
          url.searchParams.delete('salao');
          setPublicSalonSlug(brandSlug);
        } else if (brandId) {
          url.searchParams.set('p', 'cliente');
          url.searchParams.set('salao', brandId);
          url.searchParams.delete('slug');
          setPublicSalonId(brandId);
        } else {
          url.searchParams.set('p', 'cliente');
          url.searchParams.delete('salao');
          url.searchParams.delete('slug');
        }
      } else if (mode === 'manicure_panel') {
        url.searchParams.set('p', 'manicure');
        url.searchParams.delete('slug');
        url.searchParams.delete('salao');
      } else {
        url.searchParams.delete('p');
        url.searchParams.delete('portal');
        url.searchParams.delete('slug');
        url.searchParams.delete('salao');
      }
    }
    window.history.replaceState(null, '', url.toString());
  };

  const handleGoToManicurePanel = () => {
    // O superadmin entra direto no console administrativo; a manicure segue
    // para o painel operacional e nunca é exposta à rota /admin.
    if (isSuperadmin) {
      changeViewMode('admin');
      return;
    }
    if (isManicureAuthenticated) {
      changeViewMode('manicure_panel');
    } else {
      setAdminIntentAfterLogin(true);
      setIsLoginModalOpen(true);
    }
  };

  const handleStartTrial = (plan: SalonPlan = 'pro') => {
    if (isManicureAuthenticated && salon) {
      // Quem já tem estúdio não ganha um segundo teste: vai ao painel.
      changeViewMode('manicure_panel');
      return;
    }
    setTrialPlan(plan);
    setTrialMode(isManicureAuthenticated ? 'complete' : 'signup');
    setIsTrialModalOpen(true);
  };

  const handleTrialSuccess = (segment?: StudioSegment) => {
    setIsTrialModalOpen(false);
    // Veio por link de indicação? Registra quem indicou (idempotente no banco).
    try {
      const refCode = normalizeReferralCode(localStorage.getItem(REFERRAL_STORAGE_KEY));
      if (refCode) {
        void registerReferral(refCode).then((result) => {
          if (result.registered || result.error) {
            try { localStorage.removeItem(REFERRAL_STORAGE_KEY); } catch { /* idem */ }
          }
        });
      }
    } catch { /* indicação nunca trava o cadastro */ }
    setAdminIntentAfterLogin(false);
    // Catálogo inicial gravado no banco (o portal da cliente lê de lá):
    // fora das unhas, exemplos do segmento; nas unhas, o catálogo padrão.
    // IDs únicos por estúdio para o upsert nunca tocar serviço de outra.
    const suggested = suggestedServicesForSegment(segment);
    const seed = suggested.length > 0 ? suggested : INITIAL_SERVICES;
    const currentSalonId = getCurrentSalonId();
    // IDs UUID: a tabela servicos recusa ids de texto ('srv-...').
    const seededServices = seed.map((service) => ({
      ...service,
      id: newId(),
      salonId: currentSalonId || '',
    }));
    setServices(seededServices);
    void Promise.all(seededServices.map((service) => db.saveService(service))).then(
      (results) => {
        if (!results.every(Boolean)) {
          showToast(
            'Seu estúdio foi criado, mas os serviços de exemplo não foram salvos no servidor. Abra a aba Serviços e salve um serviço para o link da cliente funcionar.'
          );
        }
      }
    );
    showToast(
      suggested.length > 0
        ? 'Teste grátis ativado! Deixamos serviços de exemplo do seu segmento — ajuste nomes e preços na aba Serviços.'
        : 'Teste grátis ativado! Bem-vinda ao Lume Nails. Ajuste serviços e preços na aba Serviços.'
    );
    setViewMode('manicure_panel');
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.set('p', 'manicure');
    url.searchParams.delete('slug');
    url.searchParams.delete('salao');
    window.history.replaceState(null, '', url.toString());
  };

  const handleSuccessLogin = () => {
    setIsLoginModalOpen(false);

    // No /admin, a própria view decide entre AdminView e acesso negado.
    if (viewMode === 'admin') {
      const url = new URL(window.location.href);
      url.pathname = '/admin';
      url.searchParams.delete('p');
      url.searchParams.delete('portal');
      url.searchParams.delete('slug');
      url.searchParams.delete('salao');
      window.history.replaceState(null, '', url.toString());
      showToast('Login realizado. Verificando permissões...');
      return;
    }

    // Quem clicou em "painel" aguarda a role carregar para saber se vai
    // para o console administrativo ou para o painel operacional.
    if (adminIntentAfterLogin) {
      showToast('Login realizado. Verificando permissões...');
      return;
    }

    setViewMode('manicure_panel');
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.set('p', 'manicure');
    url.searchParams.delete('slug');
    url.searchParams.delete('salao');
    window.history.replaceState(null, '', url.toString());
    showToast('Acesso autorizado! Bem-vinda ao painel do seu estúdio.');
  };

  const handleLogout = async () => {
    await handleAuthSignOut();
    setImpersonatedSalon(null);
    setViewMode('landing');
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.delete('p');
    url.searchParams.delete('slug');
    url.searchParams.delete('salao');
    window.history.replaceState(null, '', url.toString());
    showToast('Você saiu do painel do estúdio.');
  };

  // Cadastro com confirmação de e-mail: ao logar pela primeira vez sem
  // salão, conclui a criação do estúdio em teste com os dados guardados.
  const [pendingTrialTried, setPendingTrialTried] = useState(false);
  useEffect(() => {
    if (passwordSetup || pendingTrialTried || isLoading || isRoleLoading) return;
    if (!isManicureAuthenticated || salon || isSuperadmin) return;
    const pending = readPendingTrial();
    if (!pending) return;
    if (user?.email && pending.email.toLowerCase() !== user.email.toLowerCase()) return;
    setPendingTrialTried(true);
    void startTrial({
      studioName: pending.studioName,
      phone: pending.phone,
      plan: pending.plan,
      segment: pending.segment,
    }).then((result) => {
      if (!result.error) {
        clearPendingTrial();
        handleTrialSuccess(pending.segment);
      } else {
        // Ex.: já tinha estúdio/teste. Não tenta de novo a cada login.
        clearPendingTrial();
        showToast('Sua conta já existe. Se precisar de ajuda com o acesso, fale no WhatsApp.');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTrialTried, isLoading, isRoleLoading, isManicureAuthenticated, salon, isSuperadmin, user]);

  // Proteção de rota /admin: usuário autenticado sem a role superadmin é
  // enviado ao painel normal com mensagem de acesso negado.
  // isRoleLoading evita negar acesso antes de a role ser lida do banco.
  const isAuthPending = isLoading || isRoleLoading;
  useEffect(() => {
    if (viewMode !== 'admin' || isAuthPending) return;
    if (!isManicureAuthenticated || isSuperadmin) return;

    changeViewMode('manicure_panel');
    showToast('Acesso negado: esta área é exclusiva do superadmin.');
  }, [viewMode, isAuthPending, isManicureAuthenticated, isSuperadmin]);

  // Conclui o login iniciado pelo CTA "painel" assim que a role é conhecida.
  useEffect(() => {
    if (!adminIntentAfterLogin || isAuthPending || !isManicureAuthenticated) return;

    setAdminIntentAfterLogin(false);
    if (isSuperadmin) {
      changeViewMode('admin');
      showToast('Acesso autorizado. Bem-vindo ao painel administrativo.');
    } else {
      changeViewMode('manicure_panel');
      showToast('Acesso autorizado! Bem-vinda ao painel do seu estúdio.');
    }
  }, [adminIntentAfterLogin, isAuthPending, isManicureAuthenticated, isSuperadmin]);

  const handleOpenAdmin = () => {
    if (impersonatedSalon) {
      void handleExitImpersonation();
      return;
    }
    changeViewMode('admin');
  };

  // Impersonation de superadmin: carrega os dados do salão alvo e exibe o
  // painel normal em modo somente leitura. A sessão de autenticação continua
  // sendo a do superadmin — não há troca de usuário no Supabase Auth.
  const handleImpersonate = async (target: AdminSalon): Promise<boolean> => {
    const [remoteApts, remoteClients, remoteServices, remoteTx, remotePolishes] =
      await Promise.all([
        db.fetchAppointments(target.id),
        db.fetchClients(target.id),
        db.fetchServices(target.id),
        db.fetchTransactions(target.id),
        db.fetchPolishes(target.id),
      ]);

    if (!remoteApts || !remoteClients || !remoteServices || !remoteTx) {
      return false;
    }

    setAppointments(remoteApts);
    setClients(remoteClients);
    setServices(remoteServices);
    setTransactions(remoteTx);
    setPolishes(remotePolishes || []);
    setCurrentSalonId(target.id);
    setImpersonatedSalon(target);
    setCurrentTab('agenda');
    setViewMode('manicure_panel');

    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.set('p', 'manicure');
    url.searchParams.delete('slug');
    url.searchParams.delete('salao');
    window.history.replaceState(null, '', url.toString());
    showToast(`Visualizando ${target.nome} — modo somente leitura.`);
    return true;
  };

  const handleExitImpersonation = async () => {
    setImpersonatedSalon(null);
    setCurrentSalonId(salon?.id ?? null);

    if (salon?.id) {
      const [remoteApts, remoteClients, remoteServices, remoteTx, remotePolishes] =
        await Promise.all([
          db.fetchAppointments(salon.id),
          db.fetchClients(salon.id),
          db.fetchServices(salon.id),
          db.fetchTransactions(salon.id),
          db.fetchPolishes(salon.id),
        ]);
      if (remoteApts) setAppointments(remoteApts);
      if (remoteClients) setClients(remoteClients);
      if (remoteServices) setServices(remoteServices);
      if (remoteTx) setTransactions(remoteTx);
      setPolishes(remotePolishes || []);
    } else {
      setAppointments([]);
      setClients([]);
      setServices([]);
      setTransactions([]);
      setPolishes([]);
    }

    changeViewMode('admin');
    showToast('Você saiu da visualização do salão.');
  };

  const blockIfImpersonating = (): boolean => {
    if (!impersonatedSalon) return false;
    showToast('Modo visualização: alterações estão desativadas.');
    return true;
  };

  // Today's count for navbar badge
  const todayStr = new Date().toISOString().split('T')[0];
  const todayAppointmentsCount = appointments.filter(
    (a) => a.date === todayStr && a.status !== 'cancelado'
  ).length;

  // Handlers for Appointments
  const handleOpenNewAppointment = (date?: string) => {
    if (blockIfImpersonating()) return;
    setAppointmentToEdit(null);
    setDefaultAppointmentDate(date || todayStr);
    setIsAppointmentModalOpen(true);
  };

  const handleEditAppointment = (appointment: Appointment) => {
    if (blockIfImpersonating()) return;
    setAppointmentToEdit(appointment);
    setIsAppointmentModalOpen(true);
  };

  const handleDeleteAppointment = async (id: string) => {
    if (blockIfImpersonating()) return;
    if (window.confirm('Tem certeza que deseja remover este agendamento?')) {
      const previous = appointments;
      setAppointments((prev) => prev.filter((a) => a.id !== id));
      const removed = await db.deleteAppointment(id);
      if (!removed) {
        setAppointments(previous);
        showToast('Não foi possível remover no servidor. Tente de novo.');
        return;
      }
      showToast('Agendamento removido.');
    }
  };

  const handleSaveAppointment = async (
    savedApt: Appointment,
    newClientData?: Partial<Client>
  ): Promise<boolean> => {
    if (blockIfImpersonating()) return false;
    const previousAppointments = appointments;
    const previousClients = clients;

    // Cliente nova: a ficha usa o MESMO id que o agendamento aponta
    // (cliente_id). Antes cada um ganhava um UUID diferente e o banco
    // recusava o agendamento em silêncio — confirmação na tela, nada
    // na agenda. Se o telefone já tem ficha, reaproveita aquela.
    let clientId = savedApt.clientId;
    let clientToSave: Client | null = null;
    if (newClientData && newClientData.name) {
      const phoneDigits = (newClientData.phone || '').replace(/\D/g, '');
      const existingClient = phoneDigits
        ? clients.find(
            (c) => c.phone && c.phone.replace(/\D/g, '') === phoneDigits
          )
        : undefined;
      if (existingClient) {
        clientId = existingClient.id;
      } else {
        clientId =
          newClientData.id && isUuid(newClientData.id)
            ? newClientData.id
            : isUuid(savedApt.clientId)
              ? savedApt.clientId
              : newId();
        clientToSave = {
          id: clientId,
          salonId: salonId || '',
          name: newClientData.name,
          phone: newClientData.phone || '',
          createdAt: todayStr,
          totalSpent: 0,
          appointmentsCount: 1,
          lastVisit: savedApt.date,
          preferredNailShape:
            (newClientData.preferredNailShape as any) || 'amendoada',
          cuticleType: 'normal',
        };
        setClients((prev) =>
          prev.some((c) => c.id === clientToSave!.id)
            ? prev
            : [clientToSave!, ...prev]
        );
      }
    }

    const aptToSave: Appointment = {
      ...savedApt,
      clientId,
      salonId: savedApt.salonId || salonId || '',
    };
    setAppointments((prev) => {
      const exists = prev.some((a) => a.id === aptToSave.id);
      if (exists) {
        return prev.map((a) => (a.id === aptToSave.id ? aptToSave : a));
      }
      return [aptToSave, ...prev];
    });

    // Grava a ficha ANTES do agendamento (a chave cliente_id precisa
    // existir) e só confirma depois que o banco aceitou os dois.
    if (clientToSave) {
      const clientSaved = await db.saveClient(clientToSave);
      if (!clientSaved) {
        setAppointments(previousAppointments);
        setClients(previousClients);
        showToast(
          'Não foi possível salvar a cliente no servidor. O agendamento não foi gravado — tente de novo.'
        );
        return false;
      }
    }
    const appointmentSaved = await db.saveAppointment(aptToSave);
    if (!appointmentSaved) {
      setAppointments(previousAppointments);
      setClients(previousClients);
      showToast(
        'Não foi possível salvar o agendamento no servidor. Ele não entrou na agenda — tente de novo.'
      );
      return false;
    }

    showToast(
      appointmentToEdit
        ? 'Agendamento atualizado com sucesso!'
        : 'Novo agendamento confirmado na agenda!'
    );
    return true;
  };

  const handleClientSelfBooking = async (
    newApt: Appointment,
    clientData: Partial<Client>
  ) => {
    if (blockIfImpersonating()) return;
    const saved = await handleSaveAppointment(newApt, clientData);
    if (saved) {
      showToast('Agendamento recebido! Você pode enviar a confirmação pelo WhatsApp.');
    }
  };

  const handleUpdateStatus = async (
    id: string,
    newStatus: AppointmentStatus,
    markPaid?: boolean
  ) => {
    if (blockIfImpersonating()) return;
    const apt = appointments.find((a) => a.id === id);
    if (!apt) return;

    const updatedApt = {
      ...apt,
      salonId: apt.salonId || salonId || '',
      status: newStatus,
      paid: markPaid ? true : apt.paid,
    };

    const previousAppointments = appointments;
    setAppointments((prev) => prev.map((a) => (a.id === id ? updatedApt : a)));
    // Cancelar (ou qualquer status) só vale depois de gravar: é essa
    // gravação que libera o horário no Portal da Cliente.
    const statusSaved = await db.saveAppointment(updatedApt);
    if (!statusSaved) {
      setAppointments(previousAppointments);
      showToast(
        'Não foi possível atualizar o status no servidor. Nada foi alterado — tente de novo.'
      );
      return;
    }

    // If marked as finished & paid, auto-register transaction and update client stats
    if (newStatus === 'concluido' && markPaid) {
      const newTx: Transaction = {
        id: newId(),
        salonId: salonId || '',
        date: todayStr,
        time: new Date().toTimeString().substring(0, 5),
        type: 'entrada',
        description: `Atendimento ${apt.clientName} - ${apt.serviceNames.join(', ')}`,
        amount: apt.totalPrice,
        category: 'servico',
        paymentMethod: apt.paymentMethod === 'pendente' ? 'pix' : apt.paymentMethod || 'pix',
        appointmentId: apt.id,
      };

      setTransactions((prev) => [newTx, ...prev]);
      db.saveTransaction(newTx);

      // Update client stats
      setClients((prev) =>
        prev.map((c) => {
          if (c.id === apt.clientId || c.name === apt.clientName) {
            const updatedClient = {
              ...c,
              salonId: c.salonId || salonId || '',
              totalSpent: (c.totalSpent || 0) + apt.totalPrice,
              appointmentsCount: (c.appointmentsCount || 0) + 1,
              lastVisit: todayStr,
            };
            db.saveClient(updatedClient);
            return updatedClient;
          }
          return c;
        })
      );

      showToast(`Atendimento concluído e R$ ${apt.totalPrice.toFixed(2)} lançado no Caixa!`);
    } else {
      showToast(`Status atualizado para: ${newStatus.replace('_', ' ')}`);
    }
  };

  // Quick WhatsApp Message modal opener
  const handleOpenQuickMessages = (client?: Client, appointment?: Appointment) => {
    if (salon && !hasFeature(salon.plan, 'mensagens_whatsapp')) {
      setLockedFeature('mensagens_whatsapp');
      return;
    }
    setQuickMessageClient(client || null);
    setQuickMessageAppointment(appointment || null);
    setIsQuickMessagesOpen(true);
  };

  // Handlers for Clients
  const handleSaveClient = (client: Client) => {
    if (blockIfImpersonating()) return;
    const clientWithSalon: Client = {
      ...client,
      salonId: client.salonId || salonId || '',
    };
    setClients((prev) => {
      const exists = prev.some((c) => c.id === client.id);
      if (exists) {
        return prev.map((c) => (c.id === client.id ? clientWithSalon : c));
      }
      return [clientWithSalon, ...prev];
    });
    db.saveClient(clientWithSalon);
    showToast('Ficha da cliente salva com sucesso!');
  };

  const handleDeleteClient = (id: string) => {
    if (blockIfImpersonating()) return;
    if (window.confirm('Excluir o cadastro desta cliente?')) {
      setClients((prev) => prev.filter((c) => c.id !== id));
      db.deleteClient(id);
      showToast('Cliente removida.');
    }
  };

  const handleNewAppointmentWithClient = (client: Client) => {
    if (blockIfImpersonating()) return;
    setAppointmentToEdit(null);
    setDefaultAppointmentDate(todayStr);
    setIsAppointmentModalOpen(true);
  };

  // Handlers for Services
  const handleSaveService = (service: ServiceItem) => {
    if (blockIfImpersonating()) return;
    const serviceWithSalon: ServiceItem = {
      ...service,
      salonId: service.salonId || salonId || '',
    };
    setServices((prev) => {
      const exists = prev.some((s) => s.id === service.id);
      if (exists) {
        return prev.map((s) => (s.id === service.id ? serviceWithSalon : s));
      }
      return [serviceWithSalon, ...prev];
    });
    db.saveService(serviceWithSalon);
    showToast('Procedimento salvo na tabela de preços!');
  };

  const handleDeleteService = (id: string) => {
    if (blockIfImpersonating()) return;
    if (window.confirm('Remover este serviço do catálogo?')) {
      setServices((prev) => prev.filter((s) => s.id !== id));
      db.deleteService(id);
      showToast('Serviço removido.');
    }
  };

  const handleToggleActiveService = (id: string) => {
    if (blockIfImpersonating()) return;
    setServices((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const updated = { ...s, active: !s.active, salonId: s.salonId || salonId || '' };
          db.saveService(updated);
          return updated;
        }
        return s;
      })
    );
  };

  // Handlers for Unidades & Profissionais (Premium+)
  const handleSaveUnit = async (unit: SalonUnit) => {
    if (blockIfImpersonating()) return;
    const unitWithSalon: SalonUnit = {
      ...unit,
      salonId: unit.salonId || salonId || '',
    };
    const saved = await db.saveUnit(unitWithSalon);
    if (!saved && isSupabaseConfigured) {
      showToast('Não foi possível salvar a unidade no servidor. Tente de novo.');
      return;
    }
    setUnits((prev) => {
      const exists = prev.some((u) => u.id === unit.id);
      if (exists) {
        return prev.map((u) => (u.id === unit.id ? unitWithSalon : u));
      }
      return [...prev, unitWithSalon];
    });
    showToast('Unidade salva!');
  };

  const handleDeleteUnit = async (id: string) => {
    if (blockIfImpersonating()) return;
    const unit = units.find((u) => u.id === id);
    if (!unit) return;
    if (unit.isDefault) {
      showToast('A unidade principal não pode ser excluída — você pode desativá-la.');
      return;
    }
    if (professionals.some((p) => p.unitId === id)) {
      showToast(
        'Esta unidade tem profissionais cadastradas. Mova ou exclua as profissionais dela antes de excluir a unidade.'
      );
      return;
    }
    if (!window.confirm(`Excluir a unidade "${unit.name}"?`)) return;
    const removed = await db.deleteUnit(id);
    if (!removed && isSupabaseConfigured) {
      showToast('Não foi possível excluir a unidade no servidor. Tente de novo.');
      return;
    }
    setUnits((prev) => prev.filter((u) => u.id !== id));
    showToast('Unidade removida.');
  };

  const handleToggleUnitActive = (id: string) => {
    if (blockIfImpersonating()) return;
    setUnits((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const updated = { ...u, active: !u.active, salonId: u.salonId || salonId || '' };
          db.saveUnit(updated);
          return updated;
        }
        return u;
      })
    );
  };

  const handleSaveProfessional = async (professional: Profissional) => {
    if (blockIfImpersonating()) return;
    const professionalWithSalon: Profissional = {
      ...professional,
      salonId: professional.salonId || salonId || '',
    };
    const saved = await db.saveProfessional(professionalWithSalon);
    if (!saved && isSupabaseConfigured) {
      showToast('Não foi possível salvar a profissional no servidor. Tente de novo.');
      return;
    }
    setProfessionals((prev) => {
      const exists = prev.some((p) => p.id === professional.id);
      if (exists) {
        return prev.map((p) => (p.id === professional.id ? professionalWithSalon : p));
      }
      return [...prev, professionalWithSalon];
    });
    showToast('Profissional salva!');
  };

  const handleDeleteProfessional = async (id: string) => {
    if (blockIfImpersonating()) return;
    const professional = professionals.find((p) => p.id === id);
    if (!professional) return;
    if (professional.isDefault) {
      showToast('O seu cadastro de profissional (dona) não pode ser excluído.');
      return;
    }
    if (!window.confirm(`Excluir a profissional "${professional.name}"?`)) return;
    const removed = await db.deleteProfessional(id);
    if (!removed && isSupabaseConfigured) {
      showToast('Não foi possível excluir a profissional no servidor. Tente de novo.');
      return;
    }
    setProfessionals((prev) => prev.filter((p) => p.id !== id));
    showToast('Profissional removida.');
  };

  const handleToggleProfessionalActive = (id: string) => {
    if (blockIfImpersonating()) return;
    setProfessionals((prev) =>
      prev.map((p) => {
        if (p.id === id) {
          const updated = {
            ...p,
            active: !(p.active ?? true),
            salonId: p.salonId || salonId || '',
          };
          db.saveProfessional(updated);
          return updated;
        }
        return p;
      })
    );
  };

  // Handlers for Finances
  const handleAddTransaction = (tx: Transaction) => {
    if (blockIfImpersonating()) return;
    const txWithSalon: Transaction = {
      ...tx,
      salonId: tx.salonId || salonId || '',
    };
    setTransactions((prev) => [txWithSalon, ...prev]);
    db.saveTransaction(txWithSalon);
    showToast(tx.type === 'entrada' ? 'Receita lançada no Caixa!' : 'Despesa registrada no Caixa!');
  };

  const handleDeleteTransaction = (id: string) => {
    if (blockIfImpersonating()) return;
    setTransactions((prev) => prev.filter((t) => t.id !== id));
    db.deleteTransaction(id);
    showToast('Lançamento removido.');
  };

  // Handlers for Polishes (tabela `esmaltes`)
  const handleAddPolish = async (draft: PolishDraft): Promise<boolean> => {
    if (blockIfImpersonating()) return false;
    if (!isSupabaseConfigured) {
      showToast('Supabase não está configurado: não foi possível salvar o esmalte.');
      return false;
    }

    const newPolish: PolishItem = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : newId(),
      salonId: salonId || undefined,
      name: draft.name,
      brand: draft.brand,
      colorHex: draft.colorHex,
    };

    const saved = await db.savePolish(newPolish);
    if (!saved) {
      showToast('Erro ao salvar o esmalte. Tente novamente.');
      return false;
    }

    setPolishes((prev) => [newPolish, ...prev]);
    showToast('Esmalte cadastrado na esmalteca!');
    return true;
  };

  const handleDeletePolish = async (id: string): Promise<boolean> => {
    if (blockIfImpersonating()) return false;

    const removed = await db.deletePolish(id);
    if (!removed) {
      showToast('Erro ao excluir o esmalte. Tente novamente.');
      return false;
    }

    setPolishes((prev) => prev.filter((p) => p.id !== id));
    showToast('Esmalte removido da esmalteca.');
    return true;
  };

  // Reset to initial sample data helper
  const handleResetData = () => {
    if (blockIfImpersonating()) return;
    if (
      window.confirm(
        'Deseja restaurar os dados de demonstração do Lume Nails (clientes, agenda, financeiro e esmalteca)?'
      )
    ) {
      setAppointments(INITIAL_APPOINTMENTS);
      setClients(INITIAL_CLIENTS);
      setServices(INITIAL_SERVICES);
      setTransactions(INITIAL_TRANSACTIONS);
      setPolishes([]);
      localStorage.clear();
      showToast('Dados restaurados com sucesso!');
    }
  };

  const trialState = getTrialState(salon);
  const currentPlan = impersonatedSalon?.plan ?? salon?.plan ?? 'basico';
  const isTrialAccount = salon?.status === 'trial' && !impersonatedSalon;
  const canUse = (feature: PlanFeature) => hasFeature(currentPlan, feature);
  const lockedViewProps = {
    currentPlan,
    studioName: impersonatedSalon?.nome || salon?.name,
    isTrial: isTrialAccount,
  };

  const canUseTeam = canUse('unidades_profissionais');

  // Modo local (sem Supabase configurado): semeia a unidade e a
  // profissional padrão para a dona conhecer a função. Com banco, a
  // migração e o trigger de conta nova fazem esse papel.
  useEffect(() => {
    if (!canUseTeam || isSupabaseConfigured || impersonatedSalon || units.length > 0) {
      return;
    }
    const unit: SalonUnit = {
      id: newId(),
      salonId: salonId || '',
      name: 'Unidade principal',
      active: true,
      isDefault: true,
    };
    const professional: Profissional = {
      id: newId(),
      salonId: salonId || '',
      unitId: unit.id,
      name: salon?.name || 'Profissional principal',
      serviceIds: [],
      active: true,
      isDefault: true,
    };
    setUnits([unit]);
    setProfessionals([professional]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canUseTeam, units.length, salonId]);

  // Compartilhar o link e mensagens rápidas são do Portal/Pro: sem o plano,
  // abre a explicação de upgrade em vez de fingir que funciona.
  useEffect(() => {
    if (!salon || !canUse('lembretes')) {
      setSentReminders([]);
      return;
    }
    let active = true;
    void fetchSentReminders().then((result) => {
      if (active) setSentReminders(result);
    });
    void fetchReminderQrAcceptance().then((result) => {
      if (active) setQrAcceptedAt(result);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salon?.id, currentPlan]);

  const remindersDueCount =
    salon && canUse('lembretes')
      ? dueReminders(
          appointments,
          normalizeReminderConfig(salon.reminderConfig ?? null),
          salon.name,
          sentReminders
        ).length
      : 0;

  const handleMarkReminder = async (appointmentId: string, kind: ReminderKind) => {
    const result = await markReminderSent(appointmentId, kind);
    if (!result.error) {
      setSentReminders((prev) =>
        prev.some((item) => item.appointmentId === appointmentId && item.kind === kind)
          ? prev
          : [
              ...prev,
              {
                appointmentId,
                kind,
                channel: 'whatsapp_manual',
                sentAt: new Date().toISOString(),
              },
            ]
      );
    }
    return result;
  };

  const handleUnmarkReminder = async (appointmentId: string, kind: ReminderKind) => {
    const result = await unmarkReminderSent(appointmentId, kind);
    if (!result.error) {
      setSentReminders((prev) =>
        prev.filter((item) => !(item.appointmentId === appointmentId && item.kind === kind))
      );
    }
    return result;
  };

  const handleShareClientLink = () => {
    if (salon && !canUse('portal_cliente')) {
      setLockedFeature('portal_cliente');
      return;
    }
    setIsShareClientLinkModalOpen(true);
  };
  const isTrialExpired = trialState.kind === 'expired' && !isSuperadmin && !impersonatedSalon;
  const hasNoSalonYet =
    isManicureAuthenticated && !salon && !isSuperadmin && !impersonatedSalon && !isLoading && !isRoleLoading;

  // Convite/recuperação: definir a senha vem antes de qualquer outra tela.
  if (passwordSetup) {
    return (
      <SetPasswordView
        kind={passwordSetup.kind}
        email={user?.email ?? null}
        isSessionLoading={isLoading || isRoleLoading}
        hasSession={isManicureAuthenticated}
        linkHasError={isAuthLinkError(passwordSetup)}
        onSubmit={updatePassword}
        onRequestNewLink={requestPasswordReset}
        onContinue={finishPasswordSetup}
        onBackToLogin={() => {
          setPasswordSetup(null);
          changeViewMode('landing');
          setIsLoginModalOpen(true);
        }}
      />
    );
  }

  // While Supabase auth session is loading, show a neutral loading state
  if (isLoading && !isManicureAuthenticated && viewMode === 'landing') {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 rounded-full border-4 border-[#E3DFFD] border-t-[#8B5CF6] animate-spin mx-auto mb-4" />
          <p className="text-xs text-stone-500">Conectando ao estúdio...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-stone-800 flex flex-col font-sans">
      {/* 0. ADMIN VIEW (Superadmin only) */}
      {viewMode === 'admin' &&
        (isSuperadmin ? (
          <AdminView
            onBackToPanel={() => changeViewMode('manicure_panel')}
            onImpersonate={handleImpersonate}
          />
        ) : isAuthPending ? (
          <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-zinc-950 px-4">
            <Loader2 className="h-6 w-6 animate-spin text-purple-400" />
            <p className="text-sm font-medium text-zinc-300">
              Validando credenciais administrativas...
            </p>
          </div>
        ) : !isManicureAuthenticated ? (
          <AdminLoginView
            onSignIn={signIn}
            onRequestPasswordReset={requestPasswordReset}
            onSuccessLogin={handleSuccessLogin}
            onBackToSite={() => changeViewMode('landing')}
          />
        ) : (
          <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-4">
            <div className="w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900 p-8 text-center shadow-2xl shadow-black/40">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/25">
                <ShieldAlert className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">Acesso negado</h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                Sua conta não possui a role superadmin. Redirecionando para o painel normal...
              </p>
            </div>
          </div>
        ))}

      {/* 1. LANDING PAGE VIEW */}
      {viewMode === 'landing' && (
        <LandingPageView
          services={services}
          onGoToBooking={(serviceId) => {
            setSelectedServiceForBooking(serviceId);
            changeViewMode('client_portal');
          }}
          onGoToClientPortal={() => changeViewMode('client_portal')}
          onGoToManicurePanel={handleGoToManicurePanel}
          onStartTrial={handleStartTrial}
          onShareClientLink={handleShareClientLink}
          isManicureLoggedIn={isManicureAuthenticated}
        />
      )}

      {/* 2. CLIENT PORTAL VIEW (Self-booking, My Appointments, Loyalty Card, Care Tips) */}
      {viewMode === 'client_portal' && (
        <ClientPortalView
          services={services}
          appointments={appointments}
          clients={clients}
          salon={
            impersonatedSalon
              ? { id: impersonatedSalon.id, name: impersonatedSalon.nome, phone: impersonatedSalon.phone }
              : salon
                ? {
                    id: salon.id,
                    name: salon.name,
                    logoUrl: salon.logoUrl,
                    phone: salon.phone,
                    address: salon.address,
                    workingHours: salon.workingHours ?? null,
                    plan: salon.plan,
                    segment: salon.segment,
                  }
                : null
          }
          salonId={impersonatedSalon?.id || salon?.id || publicSalonId || undefined}
          salonSlug={impersonatedSalon?.slug || salon?.slug || publicSalonSlug || undefined}
          units={canUseTeam ? units : undefined}
          professionals={canUseTeam ? professionals : undefined}
          initialSelectedServiceId={selectedServiceForBooking}
          onBookAppointment={handleClientSelfBooking}
          onBackToHome={() => changeViewMode('landing')}
          onGoToManicurePanel={handleGoToManicurePanel}
          onShareClientLink={handleShareClientLink}
        />
      )}

      {/* 3. MANICURE PANEL VIEW (Protected with Login) */}
      {viewMode === 'manicure_panel' && !isManicureAuthenticated && (
        <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white p-8 rounded-3xl border border-[#E3DFFD]/80 text-center shadow-xl">
            <div className="w-16 h-16 rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] flex items-center justify-center mx-auto mb-4 border border-[#C4B5FD]/60 shadow-xs">
              <Lock className="w-8 h-8" />
            </div>
            <span className="text-[10px] uppercase font-bold tracking-widest text-[#7C3AED] bg-[#F5F3FF] px-2.5 py-0.5 rounded-full border border-[#E3DFFD]">
              Acesso Protegido
            </span>
            <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900 mt-2 mb-2">
              Painel Lume
            </h2>
            <p className="text-xs text-stone-600 mb-6 leading-relaxed">
              Esta área contém os dados da agenda, controle de clientes e o fluxo de caixa do estúdio <strong>Lume Nails</strong>. Faça o login para prosseguir.
            </p>
            <div className="space-y-3">
              <button
                onClick={() => setIsLoginModalOpen(true)}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] hover:from-[#7C3AED] hover:to-[#6D28D9] text-white font-bold text-sm shadow-md shadow-[#8b5cf6]/30 hover:shadow-lg transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>Fazer Login do Painel</span>
              </button>
              <button
                onClick={() => changeViewMode('landing')}
                className="w-full py-2.5 rounded-xl border border-stone-200 text-stone-600 text-xs font-semibold hover:bg-stone-50 transition-colors cursor-pointer"
              >
                Voltar para a Página Inicial
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2.0 LOGADA, MAS SEM ESTÚDIO: concluir o teste grátis */}
      {viewMode === 'manicure_panel' && hasNoSalonYet && (
        <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-[#E3DFFD]/80 bg-white p-8 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] ring-1 ring-[#C4B5FD]/60">
              <Sparkles className="h-8 w-8" />
            </div>
            <span className="rounded-full border border-[#E3DFFD] bg-[#F5F3FF] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[#7C3AED]">
              Falta um passo
            </span>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-zinc-900">
              Crie o seu estúdio e comece o teste grátis
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">
              Sua conta já está pronta. Informe o nome do estúdio e o que você faz (unhas,
              sobrancelha, estética...) para usar o Lume Nails grátis por 7 dias. Depois, você assina só se quiser continuar.
            </p>
            <div className="mt-6 space-y-2">
              <button
                onClick={() => handleStartTrial('pro')}
                className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 py-3 text-sm font-semibold text-white shadow-md shadow-purple-600/20 transition-all hover:from-purple-700 hover:to-purple-800 cursor-pointer"
              >
                Começar teste grátis de 7 dias
              </button>
              <button
                onClick={() => void handleLogout()}
                className="w-full rounded-xl border border-zinc-200 py-2.5 text-xs font-semibold text-zinc-600 transition-colors hover:bg-zinc-50 cursor-pointer"
              >
                Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2.0.1 TESTE GRÁTIS EXPIRADO: bloqueio suave, dados preservados */}
      {viewMode === 'manicure_panel' && isManicureAuthenticated && isTrialExpired && salon && (
        <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-purple-200 bg-white p-8 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-purple-50 text-purple-700 ring-1 ring-purple-200">
              <Sparkles className="h-8 w-8" />
            </div>
            <span className="rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-purple-800">
              Teste grátis encerrado
            </span>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-zinc-900">
              Seu teste de 7 dias terminou
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">
              {trialState.kind === 'expired' && trialState.endsAt
                ? `O teste do estúdio ${salon.name} foi até ${formatTrialEndDate(trialState.endsAt)}. `
                : `O teste do estúdio ${salon.name} chegou ao fim. `}
              Seus dados (agenda, clientes e serviços) continuam salvos. Assine um plano para
              voltar a usar o painel de onde parou.
            </p>
            <div className="mt-6 space-y-2">
              <a
                href={trialConversionWhatsAppUrl(salon.name)}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-all hover:bg-emerald-700"
              >
                Assinar pelo WhatsApp {SALES_WHATSAPP_LABEL}
              </a>
              <button
                onClick={() => {
                  changeViewMode('landing');
                  window.setTimeout(() => {
                    document.getElementById('planos')?.scrollIntoView({ behavior: 'smooth' });
                  }, 50);
                }}
                className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 py-3 text-sm font-semibold text-white shadow-md shadow-purple-600/20 transition-all hover:from-purple-700 hover:to-purple-800 cursor-pointer"
              >
                Ver planos e assinar online
              </button>
              <button
                onClick={() => void handleLogout()}
                className="w-full rounded-xl border border-zinc-200 py-2.5 text-xs font-semibold text-zinc-600 transition-colors hover:bg-zinc-50 cursor-pointer"
              >
                Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2.1 SUSPENDED SALON (billing block) */}
      {viewMode === 'manicure_panel' &&
        isManicureAuthenticated &&
        salon?.status === 'inativo' &&
        !isSuperadmin && (
          <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-xl">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 ring-1 ring-amber-200">
                <Ban className="h-8 w-8" />
              </div>
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-800">
                Assinatura suspensa
              </span>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-zinc-900">
                Painel temporariamente bloqueado
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                O acesso do salão <strong>{salon.name}</strong> está suspenso. Regularize a
                assinatura com o suporte para voltar a usar agenda, clientes e financeiro.
              </p>
              <div className="mt-6 space-y-2">
                <button
                  onClick={() => void handleLogout()}
                  className="w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 py-3 text-sm font-semibold text-white shadow-md shadow-purple-600/20 transition-all hover:from-purple-700 hover:to-purple-800"
                >
                  Sair da conta
                </button>
                <button
                  onClick={() => changeViewMode('landing')}
                  className="w-full rounded-xl border border-zinc-200 py-2.5 text-xs font-semibold text-zinc-600 transition-colors hover:bg-zinc-50"
                >
                  Voltar ao site
                </button>
              </div>
            </div>
          </div>
        )}

      {viewMode === 'manicure_panel' &&
        isManicureAuthenticated &&
        !hasNoSalonYet &&
        !isTrialExpired &&
        !(salon?.status === 'inativo' && !isSuperadmin) && (
        <>
          {/* Top Navigation */}
          <Navbar
            currentTab={currentTab}
            onSelectTab={setCurrentTab}
            onNewAppointment={() => handleOpenNewAppointment()}
            todayAppointmentsCount={todayAppointmentsCount}
            onSwitchToPublic={() => changeViewMode('landing')}
            onShareClientLink={handleShareClientLink}
            onLogout={handleLogout}
            salonName={impersonatedSalon?.nome || salon?.name}
            salonLogoUrl={impersonatedSalon ? undefined : salon?.logoUrl}
            isSuperadmin={isSuperadmin}
            onOpenAdmin={handleOpenAdmin}
            lockedTabs={{
              lembretes: !canUse('lembretes'),
              financeiro: !canUse('financeiro'),
              estudio: !canUse('esmalteca'),
              google: !canUse('google_avaliacoes'),
              equipe: !canUseTeam,
            }}
            planLabel={`Plano ${PLAN_LABELS[currentPlan]}${isTrialAccount ? ' (teste grátis)' : ''}`}
            remindersDueCount={remindersDueCount}
            hidePolishStudio={Boolean(salon?.segment) && !showsNailFeatures(salon?.segment)}
          />

          {impersonatedSalon && (
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 sm:px-6 lg:px-8">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Eye className="h-3.5 w-3.5" />
                  Visualizando <strong>{impersonatedSalon.nome}</strong> — modo somente leitura.
                </span>
                <button
                  onClick={() => void handleExitImpersonation()}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 transition-colors hover:bg-amber-100 cursor-pointer"
                >
                  Sair da visualização
                </button>
              </div>
            </div>
          )}

          {trialState.kind === 'active' && !impersonatedSalon && (
            <div className="border-b border-purple-200 bg-purple-50 px-4 py-2.5 text-xs text-purple-950 sm:px-6 lg:px-8">
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Sparkles className="h-3.5 w-3.5 text-purple-700" />
                  Teste grátis do plano {PLAN_LABELS[currentPlan]}: {trialDaysLabel(trialState.daysRemaining)} (até{' '}
                  {formatTrialEndDate(trialState.endsAt)}). Depois, você assina só se quiser continuar.
                </span>
                <a
                  href={trialConversionWhatsAppUrl(salon?.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-purple-300 bg-white px-2.5 py-1 font-bold text-purple-900 transition-colors hover:bg-purple-100"
                >
                  Quero assinar
                </a>
              </div>
            </div>
          )}

          {/* Faixa de sessão: status + atalhos do portal (nome/plano já estão no cabeçalho) */}
          <div className="bg-white border-b border-[#E3DFFD]/60 px-4 sm:px-6 lg:px-8 text-xs text-stone-600">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 shrink-0 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="truncate">
                  <strong className="text-stone-800">
                    {impersonatedSalon ? 'Visualizando estúdio' : 'Sessão ativa'}
                  </strong>
                  <span className="hidden sm:inline"> · Gerenciamento protegido de agenda, clientes e caixa.</span>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  onClick={handleShareClientLink}
                  className="text-[#7C3AED] hover:text-[#6D28D9] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Compartilhar Link da Cliente</span>
                </button>
                <span className="text-stone-300">|</span>
                <button
                  onClick={() => changeViewMode('client_portal')}
                  className="text-stone-600 hover:text-stone-900 font-semibold underline cursor-pointer whitespace-nowrap"
                >
                  Ver como Cliente →
                </button>
              </div>
            </div>
          </div>

          {/* Main Container */}
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
            {currentTab === 'agenda' && (
              <AppointmentsView
                appointments={appointments}
                clients={clients}
                services={services}
                units={canUseTeam ? units : []}
                professionals={canUseTeam ? professionals : []}
                onNewAppointment={handleOpenNewAppointment}
                onEditAppointment={handleEditAppointment}
                onDeleteAppointment={handleDeleteAppointment}
                onUpdateStatus={handleUpdateStatus}
                onOpenQuickMessages={handleOpenQuickMessages}
              />
            )}

            {currentTab === 'clientes' && (
              <ClientsView
                clients={clients}
                appointments={appointments}
                onSaveClient={handleSaveClient}
                onDeleteClient={handleDeleteClient}
                onNewAppointmentWithClient={handleNewAppointmentWithClient}
              />
            )}

            {currentTab === 'servicos' && (
              <ServicesView
                services={services}
                onSaveService={handleSaveService}
                onDeleteService={handleDeleteService}
                onToggleActive={handleToggleActiveService}
              />
            )}

            {currentTab === 'equipe' && !canUseTeam && (
              <PlanLockedView feature="unidades_profissionais" {...lockedViewProps} />
            )}
            {currentTab === 'equipe' && canUseTeam && (
              <TeamView
                units={units}
                professionals={professionals}
                services={services}
                readOnly={Boolean(impersonatedSalon)}
                onSaveUnit={handleSaveUnit}
                onDeleteUnit={handleDeleteUnit}
                onToggleUnitActive={handleToggleUnitActive}
                onSaveProfessional={handleSaveProfessional}
                onDeleteProfessional={handleDeleteProfessional}
                onToggleProfessionalActive={handleToggleProfessionalActive}
              />
            )}

            {currentTab === 'horarios' && (
              <WorkingHoursView
                initialHours={salon?.workingHours ?? null}
                readOnly={Boolean(impersonatedSalon) || !salon}
                onSave={async (hours) => {
                  const result = await saveSalonWorkingHours(hours);
                  if (!result.error) {
                    await refreshSalon();
                    showToast('Horários de funcionamento salvos!');
                  }
                  return result;
                }}
              />
            )}

            {currentTab === 'lembretes' && !canUse('lembretes') && (
              <PlanLockedView feature="lembretes" {...lockedViewProps} />
            )}
            {currentTab === 'lembretes' && canUse('lembretes') && (
              <RemindersView
                appointments={appointments}
                studioName={impersonatedSalon?.nome || salon?.name || 'Lume Nails'}
                initialConfig={salon?.reminderConfig ?? null}
                sentReminders={sentReminders}
                readOnly={Boolean(impersonatedSalon) || !salon}
                onSaveConfig={async (config) => {
                  const result = await saveReminderConfig(config);
                  if (!result.error) {
                    await refreshSalon();
                    showToast('Configuração de lembretes salva!');
                  }
                  return result;
                }}
                onMarkSent={handleMarkReminder}
                onUnmarkSent={handleUnmarkReminder}
                currentPlan={currentPlan}
                qrAcceptedAt={qrAcceptedAt}
                onAcceptQrRisk={async () => {
                  const result = await acceptReminderQrRisk(QR_RISK_WARNING_VERSION);
                  if (!result.error) {
                    setQrAcceptedAt(result.acceptedAt ?? new Date().toISOString());
                  }
                  return { error: result.error };
                }}
                onEnqueueAutomatic={(jobs) => enqueueReminders(jobs)}
              />
            )}

            {currentTab === 'financeiro' && !canUse('financeiro') && (
              <PlanLockedView feature="financeiro" {...lockedViewProps} />
            )}
            {currentTab === 'financeiro' && canUse('financeiro') && (
              <FinancialView
                transactions={transactions}
                onAddTransaction={handleAddTransaction}
                onDeleteTransaction={handleDeleteTransaction}
                canRetroactive={canUse('caixa_retroativo')}
                currentPlan={currentPlan}
                studioName={lockedViewProps.studioName}
              />
            )}

            {currentTab === 'indicacao' && (
              <ReferralView readOnly={Boolean(impersonatedSalon)} />
            )}

            {currentTab === 'estudio' && salon?.segment && !showsNailFeatures(salon.segment) && (
              <div className="bg-white rounded-3xl p-8 border border-stone-200 text-center text-sm text-stone-600">
                A esmalteca e o simulador são diferenciais para quem trabalha com unhas.
                No seu estúdio, os serviços da sua área ficam na aba Serviços &amp; Preços.
              </div>
            )}
            {currentTab === 'estudio' && (!salon?.segment || showsNailFeatures(salon.segment)) && !canUse('esmalteca') && (
              <PlanLockedView feature="esmalteca" {...lockedViewProps} />
            )}
            {currentTab === 'estudio' && (!salon?.segment || showsNailFeatures(salon.segment)) && canUse('esmalteca') && (
              <PolishStudioView
                polishes={polishes}
                onAddPolish={handleAddPolish}
                onDeletePolish={handleDeletePolish}
                canUseSimulator={canUse('simulador')}
                currentPlan={currentPlan}
                studioName={impersonatedSalon?.nome || salon?.name}
                isTrial={isTrialAccount}
              />
            )}

            {currentTab === 'google' && !canUse('google_avaliacoes') && (
              <PlanLockedView feature="google_avaliacoes" {...lockedViewProps} />
            )}
            {currentTab === 'google' && canUse('google_avaliacoes') && (
              <GoogleBusinessAdminView />
            )}
          </main>

          {/* Footer */}
          <footer className="border-t border-stone-200/80 bg-white/70 py-4 mt-12 mb-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-stone-500">
              <p>
                <strong>Lume Nails</strong> • Sistema de Gestão para Estúdios de Beleza
              </p>
              <div className="flex items-center gap-4">
                <button
                  onClick={handleResetData}
                  className="inline-flex items-center gap-1 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restaurar dados demo</span>
                </button>
                <span>v2.0</span>
              </div>
            </div>
          </footer>
        </>
      )}

      {/* Appointment Modal */}
      <AppointmentModal
        isOpen={isAppointmentModalOpen}
        onClose={() => setIsAppointmentModalOpen(false)}
        onSave={handleSaveAppointment}
        appointmentToEdit={appointmentToEdit}
        clients={clients}
        services={services}
        units={canUseTeam ? units : undefined}
        professionals={canUseTeam ? professionals : undefined}
        defaultDate={defaultAppointmentDate}
      />

      {/* Quick Messages WhatsApp Modal */}
      <QuickMessagesModal
        isOpen={isQuickMessagesOpen}
        onClose={() => setIsQuickMessagesOpen(false)}
        clients={clients}
        appointments={appointments}
        preselectedClient={quickMessageClient}
        preselectedAppointment={quickMessageAppointment}
      />

      {/* Manicure Login Modal */}
      <ManicureLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => {
          setIsLoginModalOpen(false);
          setAdminIntentAfterLogin(false);
        }}
        onSuccessLogin={handleSuccessLogin}
        onSignIn={signIn}
        onRequestPasswordReset={requestPasswordReset}
        onStartTrial={() => handleStartTrial('pro')}
      />

      <TrialSignupModal
        isOpen={isTrialModalOpen}
        mode={trialMode}
        initialPlan={trialPlan}
        onClose={() => setIsTrialModalOpen(false)}
        onSignUp={signUp}
        onStartTrial={startTrial}
        onSuccess={handleTrialSuccess}
        onGoToLogin={() => setIsLoginModalOpen(true)}
      />

      {/* Share Client Link Modal */}
      <ShareClientLinkModal
        isOpen={isShareClientLinkModalOpen}
        onClose={() => setIsShareClientLinkModalOpen(false)}
        salonSlug={impersonatedSalon?.slug || salon?.slug || publicSalonSlug || undefined}
        salonId={impersonatedSalon?.id || salon?.id || publicSalonId || undefined}
        studioName={impersonatedSalon?.nome || salon?.name}
      />

      <PlanLockedModal
        isOpen={lockedFeature !== null}
        onClose={() => setLockedFeature(null)}
        feature={lockedFeature ?? 'portal_cliente'}
        {...lockedViewProps}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="pointer-events-none fixed left-1/2 top-5 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2 bg-stone-900 text-white px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold animate-in fade-in slide-in-from-top-2 duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}

/**
 * App é o ponto de entrada. Ele envolve toda a aplicação no
 * <SalonContextProvider> para que o hook useSalon() possa ser consumido
 * com segurança por AppContent e seus filhos.
 */
export default function App() {
  return (
    <SalonContextProvider>
      <AppContent />
    </SalonContextProvider>
  );
}
