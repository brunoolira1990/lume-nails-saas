import React, { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Gift,
  Instagram,
  LayoutDashboard,
  Lock,
  Menu,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './ui/accordion';
import { cn } from '@/lib/utils';
import { fetchPublicCheckoutLinks, type CheckoutLinks } from '@/lib/saasSettings';
import { personalizadoWhatsAppUrl } from '../lib/plans';
import type { SalonPlan, ServiceItem } from '../types';

/**
 * Contato comercial do site de vendas do Lume Nails (suporte a quem quer
 * assinar). Não é dado de salão: os dados do estúdio vêm da tabela `salons`.
 */
const SALES_WHATSAPP = '5511942733689';
const SALES_WHATSAPP_LABEL = '(11) 94273-3689';
const SALES_INSTAGRAM_URL = 'https://instagram.com/lumenails.app';
const SALES_INSTAGRAM_LABEL = '@lumenails.app';

/** Links de seção da landing — usados no desktop e no menu mobile. */
const NAV_LINKS = [
  { href: '#beneficios', label: 'Benefícios' },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#planos', label: 'Planos' },
  { href: '#faq', label: 'Perguntas' },
] as const;

const AREAS = [
  'Manicure e unhas',
  'Sobrancelha',
  'Limpeza de pele e estética facial',
  'Cílios',
  'Depilação',
  'Massagem e bem-estar',
  'Cabelo',
  'Maquiagem',
];

export interface LandingPageViewProps {
  services: ServiceItem[];
  onGoToBooking: (serviceId?: string) => void;
  onGoToClientPortal: () => void;
  onGoToManicurePanel: () => void;
  /** Abre o cadastro do teste grátis de 7 dias (plano pré-selecionado). */
  onStartTrial?: (plan?: SalonPlan) => void;
  onShareClientLink?: () => void;
  isManicureLoggedIn?: boolean;
}

export interface LandingFeature {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

export interface LandingPlan {
  id: SalonPlan;
  name: string;
  /** null = sob consulta (Personalizado, sem checkout automático). */
  price: number | null;
  description: string;
  features: string[];
  cta: string;
  highlighted?: boolean;
}

export interface LandingFaq {
  question: string;
  answer: string;
}

const FEATURES: LandingFeature[] = [
  {
    id: 'agenda-cheia',
    title: 'Agenda cheia sem viver no WhatsApp',
    description:
      'Sua cliente escolhe serviço, dia e horário pelo seu link, só nos horários livres do seu funcionamento. Você para de interromper o atendimento para responder “tem horário?”.',
    icon: CalendarDays,
  },
  {
    id: 'lembrete',
    title: 'Lembrete pra cliente não esquecer, pronto para enviar',
    description:
      'O Lume separa quem tem horário amanhã e nas próximas horas e deixa a mensagem pronta no WhatsApp. Menos esquecimento, menos horário vago.',
    icon: Clock,
  },
  {
    id: 'cliente-sozinha',
    title: 'A cliente se vira sozinha',
    description:
      'Ela agenda, consulta os próximos horários e cancela online até 2 horas antes pelo portal — o horário liberado volta para a grade na hora.',
    icon: Smartphone,
  },
  {
    id: 'financeiro',
    title: 'Dinheiro do estúdio sob controle',
    description:
      'Receitas, despesas e fluxo de caixa no mesmo lugar da agenda, sem planilha paralela e sem adivinhar quanto o mês rendeu.',
    icon: Wallet,
  },
];

const PLANS: LandingPlan[] = [
  {
    id: 'basico',
    name: 'Básico',
    price: 49,
    description: 'O essencial para sair do caderno, em qualquer área da beleza',
    features: [
      'Agenda do estúdio',
      'Clientes e fichas da sua área',
      'Serviços e preços do seu jeito',
      'Horários de funcionamento',
      'Acesso pelo celular e computador',
    ],
    cta: 'Assinar Agora',
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 89,
    description: 'Para encher a agenda e profissionalizar o estúdio',
    features: [
      'Tudo do plano Básico',
      'Portal da Cliente: ela agenda e cancela sozinha',
      'Lembretes pra cliente não esquecer, no WhatsApp',
      'Financeiro e fluxo de caixa',
      'Cartão fidelidade digital',
      'Esmalteca — diferencial para quem faz unhas',
    ],
    cta: 'Assinar Pro',
    highlighted: true,
  },
  {
    id: 'premium',
    name: 'Premium',
    price: 149,
    description: 'Para crescer com Google, automação e acompanhamento',
    features: [
      'Tudo do plano Pro',
      'Google e avaliações do estúdio',
      'Simulador de unhas — diferencial para manicures',
      'Lembrete automático via WhatsApp oficial',
      'Várias unidades e equipe: cada profissional com sua agenda',
      'Suporte prioritário no WhatsApp',
      'Acompanhamento de implantação',
    ],
    cta: 'Assinar Premium',
  },
  {
    id: 'personalizado',
    name: 'Personalizado',
    price: null,
    description: 'Sob medida para o seu estúdio e a sua área',
    features: [
      'Tudo do plano Premium',
      'Várias unidades e equipe: cada profissional com sua agenda',
      'Caixa retroativo: feche dias anteriores lançando na data real',
      'Adaptado às funções da sua área',
      'Fluxos próprios do seu atendimento',
      'Implantação acompanhada de perto',
      'Proposta montada com você no WhatsApp',
    ],
    cta: 'Montar minha proposta',
  },
];

const FAQS: LandingFaq[] = [
  {
    question: 'Só serve para manicure?',
    answer:
      'Não. O Lume nasceu com as manicures (tem até esmalteca e simulador de unhas como diferenciais), mas serve para estúdio de beleza em geral: sobrancelha, limpeza de pele, cílios, depilação, massagem, cabelo, maquiagem e o que mais você atender. Você cadastra seus serviços com nome, preço, duração e categoria próprios — e no teste grátis já começa com exemplos da sua área.',
  },
  {
    question: 'Já uso caderno e WhatsApp. Por que mudar?',
    answer:
      'Porque o caderno não avisa a cliente, não mostra horário livre para ela agendar sozinha e não soma o financeiro. No Lume, sua cliente agenda pelo seu link nos horários livres, o lembrete pra cliente não esquecer fica pronto para enviar e você enxerga agenda e caixa no celular. Você continua usando seu WhatsApp normalmente.',
  },
  {
    question: 'Minha cliente vai saber usar o link de agendamento?',
    answer:
      'Vai: ela abre o link, escolhe o serviço, o dia e o horário e confirma com nome e WhatsApp — sem baixar aplicativo e sem criar conta. Depois ela consulta e cancela os próprios horários pelo mesmo link, até 2 horas antes.',
  },
  {
    question: 'Como funciona o teste grátis de 7 dias?',
    answer:
      'Você cria sua conta aqui no site, escolhe sua área e usa o sistema por 7 dias no seu estúdio, com seus serviços e horários reais. Depois dos 7 dias, você assina só se quiser continuar — pelo site ou pelo WhatsApp, com seus dados salvos. Se não quiser, é só não assinar.',
  },
  {
    question: 'Preciso instalar algum programa ou trocar de número?',
    answer:
      'Não. O Lume funciona no navegador, no celular e no computador, e o WhatsApp continua sendo o seu número de sempre.',
  },
  {
    question: 'E se eu não gostar ou quiser mudar de plano?',
    answer:
      'Você pode evoluir ou ajustar o plano conforme a rotina do estúdio cresce, falando com nosso time. E o teste de 7 dias existe justamente para você decidir com o sistema rodando na sua rotina, não no achismo.',
  },
  {
    question: 'Qual plano é o certo para mim?',
    answer:
      'Se você quer só organizar agenda, clientes e serviços, o Básico resolve. Se quer que a cliente agende sozinha, lembrete pra cliente não esquecer e financeiro, o Pro é o mais escolhido. Premium adiciona Google/avaliações e lembrete automático oficial. E se o seu estúdio tem um fluxo próprio, o Personalizado adapta o sistema à sua área — a proposta é montada no WhatsApp.',
  },
];

const WEEK_BARS = [
  { day: 'Seg', height: 42 },
  { day: 'Ter', height: 64 },
  { day: 'Qua', height: 48 },
  { day: 'Qui', height: 78 },
  { day: 'Sex', height: 92 },
  { day: 'Sáb', height: 70 },
  { day: 'Dom', height: 36 },
];

const MOCK_APPOINTMENTS = [
  { time: '09:00', name: 'Ana Souza', service: 'Alongamento em fibra', status: 'Confirmado' },
  { time: '11:30', name: 'Marina Alves', service: 'Esmaltação em gel', status: 'Confirmado' },
  { time: '14:00', name: 'Camila Reis', service: 'Banho de gel', status: 'Aguardando' },
];

const SIDEBAR_ITEMS = [
  { label: 'Visão geral', icon: LayoutDashboard, active: true },
  { label: 'Agenda', icon: CalendarDays, active: false },
  { label: 'Clientes', icon: Users, active: false },
  { label: 'Financeiro', icon: Wallet, active: false },
  { label: 'Portal', icon: Smartphone, active: false },
];

interface CheckoutButtonProps {
  href: string;
  variant?: React.ComponentProps<typeof Button>['variant'];
  size?: React.ComponentProps<typeof Button>['size'];
  className?: string;
  children: React.ReactNode;
  onMissingLink: () => void;
}

/**
 * Botão de assinatura: abre o checkout do Asaas em nova aba quando o link
 * está configurado em `saas_settings`; sem link, preserva o fluxo anterior.
 */
const CheckoutButton: React.FC<CheckoutButtonProps> = ({
  href,
  variant = 'default',
  size,
  className,
  children,
  onMissingLink,
}) => {
  if (!href) {
    return (
      <Button variant={variant} size={size} className={className} onClick={onMissingLink}>
        {children}
      </Button>
    );
  }

  return (
    <Button asChild variant={variant} size={size} className={className}>
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    </Button>
  );
};

export const LandingPageView: React.FC<LandingPageViewProps> = ({
  onGoToBooking,
  onGoToClientPortal,
  onGoToManicurePanel,
  onStartTrial,
  isManicureLoggedIn = false,
}) => {
  const [checkoutLinks, setCheckoutLinks] = useState<CheckoutLinks | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    let active = true;

    fetchPublicCheckoutLinks()
      .then((result) => {
        if (!active) return;
        if (result.links) {
          setCheckoutLinks(result.links);
        } else if (result.error) {
          console.warn('[Landing] Não foi possível carregar os links de checkout:', result.error);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.warn('[Landing] Falha ao carregar os links de checkout:', error);
      });

    return () => {
      active = false;
    };
  }, []);

  const checkoutUrlFor = (planId: string): string => {
    if (!checkoutLinks) return '';
    if (planId === 'basico') return checkoutLinks.basico;
    if (planId === 'pro') return checkoutLinks.pro;
    if (planId === 'premium') return checkoutLinks.premium;
    return '';
  };

  const proCheckoutUrl = checkoutUrlFor('pro');

  const whatsappUrl = `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(
    'Olá! Gostaria de saber mais sobre o Lume Nails para o meu estúdio de beleza.'
  )}`;

  return (
    <div className="min-h-screen bg-[#FAFAFA] font-sans text-zinc-900">
      {/* Navigation */}
      <header className="sticky top-0 z-50 border-b border-zinc-200/70 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <a href="#" className="flex items-center" aria-label="Lume Nails">
              <BrandLogo size="sm" />
            </a>
            <nav className="hidden items-center gap-6 md:flex">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="text-sm font-medium text-zinc-600 transition-colors hover:text-zinc-900"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              className="hidden h-9 rounded-xl px-3 text-sm font-medium text-zinc-600 hover:text-zinc-900 sm:inline-flex"
              onClick={onGoToManicurePanel}
            >
              <Lock className="mr-1.5 h-3.5 w-3.5 text-purple-600" />
              {isManicureLoggedIn ? 'Painel' : 'Entrar'}
            </Button>
            <Button
              className="h-9 rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 px-2.5 text-xs font-semibold shadow-sm shadow-purple-600/20 hover:from-purple-700 hover:to-purple-800 sm:px-4 sm:text-sm"
              onClick={() => onStartTrial?.('pro')}
            >
              Testar 7 dias grátis
              <ArrowRight className="ml-1 hidden h-3.5 w-3.5 sm:inline" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-xl text-zinc-700 hover:bg-zinc-100 md:hidden"
              aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-menu"
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div
            id="landing-mobile-menu"
            className="border-t border-zinc-200/70 bg-white/95 backdrop-blur-xl md:hidden"
          >
            <nav
              aria-label="Navegação principal"
              className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3 sm:px-6"
            >
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
                >
                  {link.label}
                  <ChevronRight className="h-4 w-4 text-zinc-400" />
                </a>
              ))}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onGoToManicurePanel();
                }}
                className="mt-2 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-sm font-semibold text-zinc-800 transition-colors hover:bg-zinc-50"
              >
                <Lock className="h-3.5 w-3.5 text-purple-600" />
                {isManicureLoggedIn ? 'Ir para o Painel' : 'Entrar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onStartTrial?.('pro');
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:from-purple-700 hover:to-purple-800"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Testar 7 dias grátis
              </button>
            </nav>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-zinc-200/60">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-40 h-[34rem] w-[34rem] rounded-full bg-purple-200/40 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-40 top-40 h-80 w-80 rounded-full bg-violet-100/60 blur-3xl"
        />

        <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 pb-14 pt-10 sm:px-6 sm:pt-16 lg:grid-cols-2 lg:gap-16 lg:px-8 lg:pb-24">
          {/* Hero copy */}
          <div className="text-center lg:text-left">
            <Badge
              variant="outline"
              className="h-auto gap-2 rounded-full border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-700"
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple-500 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-purple-600" />
              </span>
              Para manicure, sobrancelha, pele, cílios e mais
            </Badge>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-zinc-950 sm:text-5xl lg:text-6xl">
              Sua agenda no WhatsApp virou bagunça?{' '}
              <span className="bg-gradient-to-r from-purple-600 to-purple-900 bg-clip-text text-transparent">
                {'Sua cliente agenda sozinha'}
              </span>
{' '}
              e você só atende.
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-zinc-600 lg:mx-0">
              Link de agendamento do seu estúdio, lembrete pra cliente não esquecer do horário e
              financeiro sob controle. Para manicure, sobrancelha, limpeza de pele, cílios,
              depilação, massagem, cabelo e maquiagem. Teste grátis por 7 dias na sua rotina real.
            </p>

            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
              <Button
                size="lg"
                className="h-12 w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 px-6 text-base font-semibold shadow-lg shadow-purple-600/20 hover:from-purple-700 hover:to-purple-800 sm:w-auto"
                onClick={() => onStartTrial?.('pro')}
              >
                Testar 7 dias grátis
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
              <CheckoutButton
                href={proCheckoutUrl}
                variant="outline"
                size="lg"
                className="h-12 w-full rounded-xl border-zinc-300 bg-white px-6 text-base font-semibold text-zinc-800 hover:bg-zinc-50 sm:w-auto"
                onMissingLink={onGoToManicurePanel}
              >
                Assinar Agora
              </CheckoutButton>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              7 dias grátis no plano que você escolher. Depois, assina só se quiser continuar.
            </p>

            <button
              type="button"
              onClick={onGoToManicurePanel}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-purple-700 underline-offset-4 hover:underline"
            >
              <Lock className="h-3.5 w-3.5" />
              {isManicureLoggedIn ? 'Já sou cliente — abrir meu painel' : 'Já sou cliente e quero acessar'}
            </button>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-zinc-500 lg:justify-start">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-purple-600" />
                Sem instalação
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5 text-purple-600" />
                Funciona no celular
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                Suporte humano
              </span>
            </div>

            <button
              type="button"
              onClick={() => onGoToBooking()}
              className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-purple-700 underline-offset-4 hover:underline"
            >
              Ver como sua cliente agenda
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Product mockup */}
          <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
            <div
              aria-hidden="true"
              className="absolute inset-x-8 -bottom-6 h-24 rounded-full bg-purple-600/10 blur-2xl"
            />

            <div className="relative overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl shadow-zinc-900/10">
              {/* Browser bar */}
              <div className="flex items-center gap-3 border-b border-zinc-200 bg-zinc-50/80 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-300" />
                </div>
                <div className="mx-auto flex w-full max-w-[240px] items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-500">
                  <Lock className="h-2.5 w-2.5" />
                  app.lumenails.com
                </div>
                <div className="w-8" />
              </div>

              <div className="flex">
                {/* Sidebar */}
                <aside className="hidden w-40 shrink-0 border-r border-zinc-100 bg-zinc-50/60 p-3 sm:block">
                  <div className="mb-4 flex items-center gap-2 px-1">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-purple-600 to-purple-800 text-[10px] font-bold text-white">
                      LN
                    </div>
                    <div>
                      <p className="text-[10px] font-bold text-zinc-800">Lume Nails</p>
                      <p className="text-[9px] text-zinc-500">Studio Lume</p>
                    </div>
                  </div>
                  <nav className="space-y-0.5">
                    {SIDEBAR_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.label}
                          className={cn(
                            'flex items-center gap-2 rounded-lg px-2 py-1.5 text-[10px] font-medium',
                            item.active
                              ? 'bg-purple-100 text-purple-700'
                              : 'text-zinc-500'
                          )}
                        >
                          <Icon className="h-3 w-3" />
                          {item.label}
                        </div>
                      );
                    })}
                  </nav>
                </aside>

                {/* Dashboard */}
                <div className="min-w-0 flex-1 p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] text-zinc-500">Bom dia, Studio Lume</p>
                      <p className="text-sm font-bold tracking-tight text-zinc-900">Visão geral</p>
                    </div>
                    <Badge
                      variant="outline"
                      className="h-5 rounded-md border-zinc-200 bg-white px-2 text-[9px] font-medium text-zinc-500"
                    >
                      Hoje
                    </Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-zinc-100 bg-white p-2">
                      <p className="text-[9px] text-zinc-500">Financeiro</p>
                      <p className="mt-0.5 text-xs font-bold text-zinc-900">Em dia</p>
                      <p className="mt-0.5 flex items-center gap-0.5 text-[9px] font-medium text-emerald-600">
                        <TrendingUp className="h-2.5 w-2.5" />
                        sem planilha
                      </p>
                    </div>
                    <div className="rounded-lg border border-zinc-100 bg-white p-2">
                      <p className="text-[9px] text-zinc-500">Agenda de hoje</p>
                      <p className="mt-0.5 text-xs font-bold text-zinc-900">Organizada</p>
                      <p className="mt-0.5 text-[9px] font-medium text-purple-600">sem conflito</p>
                    </div>
                    <div className="rounded-lg border border-zinc-100 bg-white p-2">
                      <p className="text-[9px] text-zinc-500">Portal da cliente</p>
                      <p className="mt-0.5 text-xs font-bold text-zinc-900">Ativo</p>
                      <p className="mt-0.5 text-[9px] font-medium text-zinc-500">ela agenda sozinha</p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-zinc-100 bg-white p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-700">
                        <BarChart3 className="h-3 w-3 text-purple-600" />
                        Semana do estúdio
                      </p>
                      <span className="text-[9px] font-medium text-emerald-600">agenda + caixa</span>
                    </div>
                    <div className="flex h-20 items-end gap-1.5">
                      {WEEK_BARS.map((bar) => (
                        <div key={bar.day} className="flex flex-1 flex-col items-center gap-1">
                          <div className="flex h-16 w-full items-end">
                            <div
                              className="w-full rounded-t-sm bg-gradient-to-t from-purple-600 to-purple-300"
                              style={{ height: `${bar.height}%` }}
                            />
                          </div>
                          <span className="text-[8px] text-zinc-500">{bar.day}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-zinc-100 bg-white p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-700">
                        <Clock className="h-3 w-3 text-purple-600" />
                        Próximos agendamentos
                      </p>
                      <span className="text-[9px] font-medium text-zinc-500">Hoje</span>
                    </div>
                    <div className="space-y-2">
                      {MOCK_APPOINTMENTS.map((appointment) => (
                        <div key={appointment.time} className="flex items-center gap-2">
                          <span className="w-8 shrink-0 text-[9px] font-semibold text-zinc-500">
                            {appointment.time}
                          </span>
                          <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-50 text-[8px] font-bold text-purple-700">
                            {appointment.name.charAt(0)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[9px] font-semibold text-zinc-800">
                              {appointment.name}
                            </p>
                            <p className="truncate text-[8px] text-zinc-500">
                              {appointment.service}
                            </p>
                          </div>
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-1.5 py-0.5 text-[8px] font-semibold',
                              appointment.status === 'Confirmado'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            )}
                          >
                            {appointment.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-zinc-100 bg-zinc-50/60 px-4 py-2 text-center text-[9px] text-zinc-500">
                Prévia ilustrativa do painel Lume Nails
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="beneficios" className="scroll-mt-20 py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Badge
              variant="outline"
              className="h-auto rounded-full border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-purple-700"
            >
              Benefícios
            </Badge>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-4xl">
              Menos mensagem perdida. Mais horário preenchido.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-zinc-600">
              Feito para a rotina de quem atende o dia todo e ainda precisa cuidar da agenda,
              das clientes e do caixa — em qualquer área da beleza.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.id}
                  className="group h-full gap-0 rounded-2xl border border-zinc-200 bg-white p-6 ring-0 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-purple-200 hover:shadow-lg"
                >
                  <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-purple-50 text-purple-600 ring-1 ring-purple-100 transition-colors group-hover:bg-purple-100">
                    <Icon className="h-7 w-7" />
                  </div>
                  <h3 className="text-base font-bold tracking-tight text-zinc-900">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">{feature.description}</p>
                </Card>
              );
            })}
          </div>

          <p className="mt-8 text-center text-xs text-zinc-500">
            Para quem faz unhas, ainda tem esmalteca e simulador como diferenciais. Para todo
            estúdio: cartão fidelidade, portal da cliente e Google/avaliações nos planos certos.
          </p>
        </div>
      </section>

      {/* Áreas atendidas */}
      <section className="border-y border-zinc-200/80 bg-white py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <p className="text-center text-xs font-semibold uppercase tracking-[0.2em] text-purple-700">
            Feito para a sua área
          </p>
          <h2 className="mx-auto mt-3 max-w-2xl text-center text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl">
            Um sistema para o estúdio de beleza inteiro
          </h2>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {AREAS.map((area) => (
              <span
                key={area}
                className="inline-flex items-center gap-1.5 rounded-full border border-purple-200 bg-purple-50 px-3.5 py-1.5 text-xs font-semibold text-purple-800"
              >
                <Check className="h-3.5 w-3.5" />
                {area}
              </span>
            ))}
          </div>
          <p className="mx-auto mt-5 max-w-xl text-center text-sm text-zinc-500">
            Seus serviços, preços e durações do seu jeito — e os textos do portal da cliente
            acompanham a área do seu estúdio.
          </p>
        </div>
      </section>

      {/* Como funciona + vídeo */}
      <section id="como-funciona" className="scroll-mt-20 py-16 sm:py-24">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:px-8">
          <div>
            <Badge
              variant="outline"
              className="h-auto rounded-full border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-purple-700"
            >
              Como funciona
            </Badge>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-4xl">
              Em 3 passos, sua cliente já agenda sozinha
            </h2>
            <ol className="mt-8 space-y-5">
              {[
                {
                  title: 'Crie sua conta e escolha sua área',
                  text: 'Teste grátis de 7 dias no plano que você escolher, já com serviços de exemplo da sua área para ajustar nomes, preços e durações.',
                },
                {
                  title: 'Compartilhe seu link de agendamento',
                  text: 'Coloque na bio do Instagram e mande no WhatsApp. A cliente escolhe serviço e horário livre, sem baixar aplicativo.',
                },
                {
                  title: 'Atenda com a agenda organizada',
                  text: 'Os agendamentos caem na sua agenda, o lembrete pra cliente não esquecer fica pronto para enviar e o financeiro acompanha cada atendimento.',
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-600 text-sm font-bold text-white shadow-sm shadow-purple-600/30">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-zinc-900">{step.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-600">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <Button
              size="lg"
              className="mt-8 h-12 w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 px-6 text-base font-semibold shadow-lg shadow-purple-600/20 hover:from-purple-700 hover:to-purple-800 sm:w-auto"
              onClick={() => onStartTrial?.('pro')}
            >
              Começar meu teste de 7 dias
              <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </div>

          <div className="mx-auto w-full max-w-[320px]">
            <div className="overflow-hidden rounded-[2rem] border border-zinc-200 bg-zinc-950 shadow-2xl shadow-purple-900/20">
              <video
                className="aspect-[9/16] w-full object-cover"
                src="/lume-demo.mp4"
                poster="/lume-demo-poster.jpg"
                preload="none"
                controls
                playsInline
                aria-label="Vídeo de demonstração do Lume Nails"
              />
            </div>
            <p className="mt-3 text-center text-xs text-zinc-500">
              Veja o Lume em ação: agenda, portal da cliente e lembretes.
            </p>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="planos" className="scroll-mt-20 py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Badge
              variant="outline"
              className="h-auto rounded-full border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-purple-700"
            >
              Planos
            </Badge>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-4xl">
              Escolha o plano do seu estúdio
            </h2>
            <p className="mt-4 text-base leading-relaxed text-zinc-600">
              Compare pelo que sua rotina pede hoje. Básico, Pro e Premium você testa grátis
              por 7 dias e assina só se quiser continuar. O Personalizado é montado com você,
              para o fluxo da sua área.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 xl:grid-cols-4 lg:gap-6">
            {PLANS.map((plan) => (
              <Card
                key={plan.id}
                className={cn(
                  'relative flex h-full flex-col gap-0 overflow-visible rounded-3xl p-6 ring-0 sm:p-8',
                  plan.highlighted
                    ? 'border-2 border-purple-500 bg-purple-50/60 shadow-xl shadow-purple-600/10 lg:-mt-3 lg:mb-3'
                    : plan.id === 'personalizado'
                      ? 'border-2 border-amber-400 bg-amber-50/50 shadow-lg shadow-amber-600/10 lg:-mt-3 lg:mb-3'
                      : 'border border-zinc-200 bg-white shadow-sm'
                )}
              >
                {plan.highlighted && (
                  <Badge className="absolute -top-3 left-1/2 z-10 h-6 -translate-x-1/2 rounded-full bg-purple-600 px-3 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
                    Mais escolhido
                  </Badge>
                )}
                {plan.id === 'personalizado' && (
                  <Badge className="absolute -top-3 left-1/2 z-10 h-6 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-500 px-3 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
                    Sob medida
                  </Badge>
                )}

                <div>
                  <h3 className="text-lg font-bold tracking-tight text-zinc-900">{plan.name}</h3>
                  <p className="mt-1 text-sm text-zinc-500">{plan.description}</p>

                  <div className="mt-6 flex items-baseline gap-1">
                    {plan.price === null ? (
                      <span className="text-3xl font-extrabold tracking-tight text-zinc-950">
                        Sob consulta
                      </span>
                    ) : (
                      <>
                        <span className="text-sm font-medium text-zinc-500">R$</span>
                        <span className="text-4xl font-extrabold tracking-tight text-zinc-950">
                          {plan.price}
                        </span>
                        <span className="text-sm font-medium text-zinc-500">/mês</span>
                      </>
                    )}
                  </div>

                  <ul className="mt-6 space-y-3 border-t border-zinc-200/80 pt-6">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5 text-sm text-zinc-600">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-auto space-y-2 pt-8">
                  {plan.id === 'personalizado' ? (
                    <>
                      <Button
                        asChild
                        className="h-11 w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 text-sm font-semibold shadow-md shadow-purple-600/20 hover:from-purple-700 hover:to-purple-800"
                      >
                        <a
                          href={personalizadoWhatsAppUrl()}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Phone className="mr-1 h-4 w-4" />
                          {plan.cta}
                        </a>
                      </Button>
                      <Button
                        variant="outline"
                        className="h-11 w-full rounded-xl border-purple-300 bg-purple-50 text-sm font-semibold text-purple-800 hover:bg-purple-100"
                        onClick={() => onStartTrial?.('premium')}
                      >
                        <Sparkles className="mr-1 h-4 w-4" />
                        Testar o Premium grátis
                      </Button>
                      <p className="text-center text-[11px] text-zinc-500">
                        Sem checkout automático: a proposta é montada no WhatsApp. O teste
                        grátis do Premium serve como demonstração.
                      </p>
                    </>
                  ) : (
                    <>
                      <Button
                        variant={plan.highlighted ? 'default' : 'outline'}
                        className={cn(
                          'h-11 w-full rounded-xl text-sm font-semibold',
                          plan.highlighted
                            ? 'bg-gradient-to-r from-purple-600 to-purple-700 shadow-md shadow-purple-600/20 hover:from-purple-700 hover:to-purple-800'
                            : 'border-purple-300 bg-purple-50 text-purple-800 hover:bg-purple-100'
                        )}
                        onClick={() => onStartTrial?.(plan.id)}
                      >
                        <Sparkles className="mr-1 h-4 w-4" />
                        Testar 7 dias grátis
                      </Button>
                      <CheckoutButton
                        href={checkoutUrlFor(plan.id)}
                        variant="outline"
                        className="h-11 w-full rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
                        onMissingLink={onGoToManicurePanel}
                      >
                        {plan.cta}
                        <ArrowRight className="ml-1 h-4 w-4" />
                      </CheckoutButton>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>

          <p className="mt-8 text-center text-sm text-zinc-500">
            Precisa de ajuda para escolher?{' '}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-purple-700 underline-offset-4 hover:underline"
            >
              Fale com nosso time no WhatsApp
            </a>
            .
          </p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-t border-zinc-200/80 bg-white py-24">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20 lg:px-8">
          <div>
            <Badge
              variant="outline"
              className="h-auto rounded-full border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-purple-700"
            >
              Perguntas frequentes
            </Badge>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-4xl">
              Ainda tem dúvidas?
            </h2>
            <p className="mt-4 text-base leading-relaxed text-zinc-600">
              Se não encontrar o que procura, fale com nosso time. A gente ajuda a entender se o
              Lume Nails faz sentido para o seu estúdio.
            </p>
            <Button
              variant="outline"
              asChild
              className="mt-6 h-11 rounded-xl border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <Phone className="mr-2 h-4 w-4 text-emerald-600" />
                Falar no WhatsApp
              </a>
            </Button>
          </div>

          <Accordion type="single" collapsible className="w-full">
            {FAQS.map((faq, index) => (
              <AccordionItem
                key={faq.question}
                value={`faq-${index}`}
                className="border-zinc-200"
              >
                <AccordionTrigger className="py-5 text-left text-base font-semibold text-zinc-900 hover:no-underline">
                  {faq.question}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-relaxed text-zinc-600">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="bg-white px-4 py-24 sm:px-6 lg:px-8">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-purple-700 via-purple-800 to-purple-950 px-6 py-16 text-center shadow-2xl shadow-purple-900/20 sm:px-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-purple-400/20 blur-3xl"
          />
          <div className="relative">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-white ring-1 ring-white/20">
              <Sparkles className="h-7 w-7" />
            </div>
            <h2 className="mx-auto mt-6 max-w-2xl text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Pronto para parar de organizar horário na mão?
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-purple-100">
              Comece com 7 dias grátis: sua cliente agenda sozinha, o lembrete pra cliente não esquecer fica
              pronto e o caixa sai da planilha. Depois, você assina só se quiser continuar.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button
                size="lg"
                className="h-12 w-full rounded-xl bg-white px-6 text-base font-semibold text-purple-900 shadow-lg hover:bg-zinc-100 sm:w-auto"
                onClick={() => onStartTrial?.('pro')}
              >
                Testar 7 dias grátis
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
              <CheckoutButton
                href={proCheckoutUrl}
                variant="outline"
                size="lg"
                className="h-12 w-full rounded-xl border-white/30 bg-white/5 px-6 text-base font-semibold text-white hover:bg-white/10 hover:text-white sm:w-auto"
                onMissingLink={onGoToManicurePanel}
              >
                Assinar Agora
              </CheckoutButton>
              <Button
                variant="outline"
                size="lg"
                asChild
                className="h-12 w-full rounded-xl border-white/30 bg-white/5 px-6 text-base font-semibold text-white hover:bg-white/10 hover:text-white sm:w-auto"
              >
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                  <Phone className="mr-2 h-4 w-4" />
                  Falar no WhatsApp
                </a>
              </Button>
            </div>
            <p className="mt-5 text-xs text-purple-200">
              Sem instalação · Funciona no navegador · Suporte humano
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-12 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center">
            <BrandLogo size="sm" />
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-zinc-500">
            <a href="#beneficios" className="transition-colors hover:text-zinc-900">
              Benefícios
            </a>
            <a href="#como-funciona" className="transition-colors hover:text-zinc-900">
              Como funciona
            </a>
            <a href="#planos" className="transition-colors hover:text-zinc-900">
              Planos
            </a>
            <a href="#faq" className="transition-colors hover:text-zinc-900">
              Perguntas
            </a>
            <button
              type="button"
              onClick={onGoToClientPortal}
              className="transition-colors hover:text-zinc-900"
            >
              Portal da Cliente
            </button>
            <button
              type="button"
              onClick={onGoToManicurePanel}
              className="transition-colors hover:text-zinc-900"
            >
              {isManicureLoggedIn ? 'Painel' : 'Entrar'}
            </button>
          </div>

          <div className="flex items-center gap-4 text-sm text-zinc-500">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-zinc-900"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-600" />
              {SALES_WHATSAPP_LABEL}
            </a>
            <a
              href={SALES_INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-zinc-900"
            >
              <Instagram className="h-3.5 w-3.5 text-purple-600" />
              {SALES_INSTAGRAM_LABEL}
            </a>
          </div>
        </div>

        <div className="border-t border-zinc-200">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-zinc-500 sm:flex-row sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} Lume Nails. Todos os direitos reservados.</p>
            <p>Gestão inteligente para estúdios de beleza</p>
          </div>
        </div>
      </footer>

      {/* CTA fixo no celular: teste grátis sempre ao alcance do polegar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-purple-100 bg-white/95 px-4 py-3 backdrop-blur-md sm:hidden">
        <Button
          className="h-12 w-full rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 text-base font-semibold shadow-lg shadow-purple-600/25"
          onClick={() => onStartTrial?.('pro')}
        >
          Testar 7 dias grátis
          <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
      <div aria-hidden="true" className="h-20 sm:hidden" />
    </div>
  );
};
