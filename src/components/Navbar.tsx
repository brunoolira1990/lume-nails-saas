import React from 'react';
import {
  Calendar,
  Users,
  Sparkles,
  DollarSign,
  Palette,
  Plus,
  Phone,
  Instagram,
  MapPin,
  Globe,
  Share2,
  LogOut,
  ShieldCheck,
  Store,
  Clock,
  Lock,
  Bell,
  Gift,
  Building2,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export type TabType = 'agenda' | 'clientes' | 'servicos' | 'horarios' | 'lembretes' | 'financeiro' | 'estudio' | 'google' | 'indicacao' | 'equipe';

interface NavbarProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
  onNewAppointment: () => void;
  todayAppointmentsCount: number;
  onSwitchToPublic: () => void;
  onShareClientLink: () => void;
  onLogout: () => void;
  /** Nome do salão logado (fallback: Lume Nails). */
  salonName?: string;
  /** Logo do salão logado (fallback: logo padrão do Lume Nails). */
  salonLogoUrl?: string;
  isSuperadmin?: boolean;
  onOpenAdmin?: () => void;
  /** Abas fora do plano atual: mostram cadeado e abrem a tela de upgrade. */
  lockedTabs?: Partial<Record<TabType, boolean>>;
  /** Rótulo do plano atual, exibido uma única vez como selo ao lado do nome do estúdio. */
  planLabel?: string;
  /** Quantas clientes esperando lembrete (selo na aba Lembretes). */
  remindersDueCount?: number;
  /** Estúdio fora das unhas: esmalteca/simulador não aparecem no painel. */
  hidePolishStudio?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  onNewAppointment,
  todayAppointmentsCount,
  onSwitchToPublic,
  onShareClientLink,
  onLogout,
  salonName,
  salonLogoUrl,
  isSuperadmin = false,
  onOpenAdmin,
  lockedTabs,
  planLabel,
  remindersDueCount,
  hidePolishStudio = false,
}) => {
  const studioName = salonName?.trim() || 'Lume Nails';

  const tabs = [
    {
      id: 'agenda' as TabType,
      label: 'Agenda',
      icon: Calendar,
      badge: todayAppointmentsCount > 0 ? todayAppointmentsCount : undefined,
    },
    { id: 'clientes' as TabType, label: 'Clientes & Ficha', icon: Users },
    { id: 'servicos' as TabType, label: 'Serviços & Preços', icon: Sparkles },
    { id: 'equipe' as TabType, label: 'Equipe & Unidades', icon: Building2 },
    { id: 'horarios' as TabType, label: 'Horários', icon: Clock },
    {
      id: 'lembretes' as TabType,
      label: 'Lembretes',
      icon: Bell,
      badge: remindersDueCount && remindersDueCount > 0 ? remindersDueCount : undefined,
    },
    { id: 'financeiro' as TabType, label: 'Financeiro', icon: DollarSign },
    ...(hidePolishStudio
      ? []
      : [{ id: 'estudio' as TabType, label: 'Esmalteca', icon: Palette }]),
    { id: 'google' as TabType, label: 'Google Meu Negócio', icon: Store },
    { id: 'indicacao' as TabType, label: 'Indicação', icon: Gift },
  ];

  return (
    <>
      {/* Faixa de contato/suporte (rola junto com a página, fora do cabeçalho fixo) */}
      <div className="bg-[#F5F3FF] border-b border-[#E3DFFD]/60 py-1.5 px-4 sm:px-6 lg:px-8 text-[11px] text-[#6B21A8] hidden sm:block">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <span className="flex items-center gap-1.5 font-medium whitespace-nowrap">
              <MapPin className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
              <span>Seu estúdio, sua gestão</span>
            </span>
            <span className="text-stone-300">•</span>
            <a
              href="https://wa.me/5511942733689"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Fale conosco pelo WhatsApp"
              className="flex items-center gap-1.5 hover:text-stone-900 transition-colors font-medium whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>(11) 94273-3689</span>
            </a>
          </div>

          <a
            href="https://instagram.com/lumenails.app"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 hover:text-[#8B5CF6] font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Instagram className="w-3.5 h-3.5 text-[#8B5CF6]" />
            <span>@lumenails.app</span>
          </a>
        </div>
      </div>

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E3DFFD]/60 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Linha 1: logo + estúdio/plano à esquerda, ações à direita */}
          <div className="flex items-center justify-between gap-3 sm:gap-4 h-16">
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <BrandLogo size="sm" showText={false} src={salonLogoUrl} alt={studioName} className="shrink-0" />
              <div className="hidden min-[480px]:flex flex-col justify-center gap-1 min-w-0 border-l border-stone-200 pl-3 sm:pl-4">
                <span
                  className="text-sm font-bold leading-tight text-stone-900 truncate max-w-[180px] sm:max-w-[260px]"
                  title={studioName}
                >
                  {studioName}
                </span>
                {planLabel && (
                  <span className="inline-flex w-fit items-center rounded-full bg-[#F5F3FF] border border-[#E3DFFD] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide leading-none text-[#7C3AED] whitespace-nowrap">
                    {planLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Ações */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                onClick={onShareClientLink}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl text-[#7C3AED] bg-[#F5F3FF]/80 border border-[#E3DFFD]/80 hover:bg-[#EEEBFF]/80 hover:border-[#C4B5FD]/80 text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95 whitespace-nowrap"
                title="Copiar e compartilhar o link do Portal da Cliente"
              >
                <Share2 className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                <span className="hidden md:inline">Link da Cliente</span>
              </button>

              <button
                onClick={onSwitchToPublic}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl text-stone-700 bg-white border border-stone-200 hover:border-[#8B5CF6] hover:text-[#8B5CF6] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="Visualizar a Landing Page pública"
              >
                <Globe className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                <span className="hidden lg:inline">Ver Site</span>
              </button>

              <button
                id="btn-novo-agendamento-nav"
                onClick={onNewAppointment}
                className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] hover:from-[#7C3AED] hover:to-[#6D28D9] text-white text-xs sm:text-sm font-semibold shadow-sm shadow-[#8b5cf6]/30 hover:shadow-md transition-all active:scale-98 cursor-pointer whitespace-nowrap"
                title="Novo agendamento"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden min-[480px]:inline">Novo</span>
              </button>

              {isSuperadmin && onOpenAdmin && (
                <button
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-xl text-[#7C3AED] bg-[#F5F3FF] border border-[#C4B5FD]/70 hover:bg-[#EEEBFF] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  title="Abrir o Painel Superadmin"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" />
                  <span className="hidden xl:inline">Superadmin</span>
                </button>
              )}

              <button
                onClick={onLogout}
                className="inline-flex items-center justify-center h-9 w-9 rounded-xl text-stone-500 hover:text-[#8B5CF6] hover:bg-[#F5F3FF] border border-stone-200 transition-colors cursor-pointer shrink-0"
                title="Sair / Bloquear Painel do Estúdio"
                aria-label="Sair do painel"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Linha 2: abas do painel, linha própria com rolagem horizontal quando não couber */}
          <nav aria-label="Seções do painel" className="pb-2.5 -mt-0.5">
            <div className="flex items-center gap-1 overflow-x-auto scrollbar-none rounded-xl border border-stone-200/70 bg-stone-100/80 p-1">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = currentTab === tab.id;
                const isLocked = Boolean(lockedTabs?.[tab.id]);
                return (
                  <button
                    key={tab.id}
                    id={`nav-tab-${tab.id}`}
                    onClick={() => onSelectTab(tab.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={isLocked ? `${tab.label} — fora do plano atual` : tab.label}
                    className={`relative flex flex-1 items-center justify-center gap-1.5 shrink-0 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-white text-[#7C3AED] shadow-xs shadow-stone-200 font-bold'
                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#8B5CF6]' : 'text-stone-400'}`} />
                    <span>{tab.label}</span>
                    {isLocked && <Lock className="w-3 h-3 shrink-0 text-stone-400" aria-label="Fora do plano atual" />}
                    {tab.badge !== undefined && (
                      <span className="bg-[#8B5CF6] text-white text-[10px] font-bold px-1.5 py-0.5 leading-none rounded-full min-w-4 text-center shrink-0">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </header>
    </>
  );
};
