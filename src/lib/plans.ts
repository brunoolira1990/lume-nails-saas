import type { SalonPlan } from '../types';

/**
 * Planos do Lume Nails e o que cada um libera.
 *
 * Fonte única da regra de acesso por plano no frontend — a mesma regra é
 * aplicada no banco (migração 20261212_planos_personalizado.sql: RLS nas
 * tabelas de financeiro/esmalteca/Google e trava no agendamento público),
 * então esconder botão não é a única barreira.
 *
 * - Básico R$ 49: agenda, clientes/fichas, serviços/preços, horários de
 *   funcionamento, acesso pelo celular.
 * - Pro R$ 89: tudo do Básico + financeiro/fluxo de caixa, portal da
 *   cliente (link de agendamento), cartão fidelidade, esmalteca e
 *   mensagens rápidas de WhatsApp.
 * - Premium R$ 149: tudo do Pro + Google (avaliações), simulador de
 *   unhas, várias unidades e equipe de profissionais, suporte
 *   prioritário e acompanhamento de implantação (serviço).
 * - Personalizado (sob consulta): sistema adaptado ao estúdio, acesso a
 *   tudo, incluindo o caixa retroativo (lançar com a data real, inclusive
 *   de dias anteriores). Sem checkout automático e sem teste direto — a
 *   proposta é montada pelo WhatsApp; como demonstração, a interessada
 *   testa o Premium grátis por 7 dias.
 *
 * Conta em teste grátis usa as funcionalidades do plano que escolheu
 * testar (o plano fica gravado no salão desde a criação do teste).
 */

export const PLAN_RANK: Record<SalonPlan, number> = {
  basico: 1,
  pro: 2,
  premium: 3,
  personalizado: 4,
};

export const PLAN_LABELS: Record<SalonPlan, string> = {
  basico: 'Básico',
  pro: 'Pro',
  premium: 'Premium',
  personalizado: 'Personalizado',
};

/** Preço mensal em R$; Personalizado é sob consulta (null). */
export const PLAN_PRICES: Record<SalonPlan, number | null> = {
  basico: 49,
  pro: 89,
  premium: 149,
  personalizado: null,
};

export function planPriceLabel(plan: SalonPlan): string {
  const price = PLAN_PRICES[plan];
  return price === null ? 'Sob consulta' : `R$ ${price}/mês`;
}

/** Planos com teste grátis direto e checkout automático. */
export const TRIALABLE_PLANS: readonly SalonPlan[] = ['basico', 'pro', 'premium'];

export type PlanFeature =
  | 'agenda'
  | 'clientes'
  | 'servicos'
  | 'horarios'
  | 'financeiro'
  | 'portal_cliente'
  | 'fidelidade'
  | 'esmalteca'
  | 'mensagens_whatsapp'
  | 'lembretes'
  | 'lembretes_qr'
  | 'lembretes_api_oficial'
  | 'google_avaliacoes'
  | 'simulador'
  | 'unidades_profissionais'
  | 'caixa_retroativo';

export interface PlanFeatureInfo {
  /** Plano mínimo que libera a funcionalidade. */
  minPlan: SalonPlan;
  label: string;
  /** O que a dona ganha com isso (texto da tela de bloqueio). */
  description: string;
}

export const PLAN_FEATURES: Record<PlanFeature, PlanFeatureInfo> = {
  agenda: {
    minPlan: 'basico',
    label: 'Agenda',
    description: 'Agenda do estúdio com bloqueio de horários e visão clara do dia.',
  },
  clientes: {
    minPlan: 'basico',
    label: 'Clientes e fichas',
    description: 'Cadastro de clientes com ficha, preferências e histórico.',
  },
  servicos: {
    minPlan: 'basico',
    label: 'Serviços e preços',
    description: 'Catálogo de serviços do seu estúdio, com preço, duração e categoria.',
  },
  horarios: {
    minPlan: 'basico',
    label: 'Horários de funcionamento',
    description: 'Dias, abertura, fechamento e pausa do estúdio.',
  },
  financeiro: {
    minPlan: 'pro',
    label: 'Financeiro e fluxo de caixa',
    description:
      'Receitas, despesas e fluxo de caixa em tempo real, sem planilha paralela: você enxerga quanto o estúdio realmente rende.',
  },
  portal_cliente: {
    minPlan: 'pro',
    label: 'Portal da cliente',
    description:
      'Link próprio para sua cliente agendar, consultar e cancelar sozinha pelo celular, nos horários livres do seu funcionamento — sem você parar o atendimento para responder mensagem.',
  },
  fidelidade: {
    minPlan: 'pro',
    label: 'Cartão fidelidade digital',
    description:
      'Programa de fidelidade que reconhece suas clientes recorrentes e incentiva o retorno ao estúdio.',
  },
  esmalteca: {
    minPlan: 'pro',
    label: 'Esmalteca (diferencial de unhas)',
    description:
      'Para quem faz unhas: catálogo de esmaltes organizado por cor e marca, para você e suas clientes escolherem sem bagunça. Quem é de outra área nem vê esta tela.',
  },
  mensagens_whatsapp: {
    minPlan: 'pro',
    label: 'Mensagens rápidas de WhatsApp',
    description:
      'Lembretes e mensagens prontas para confirmar horário e reduzir faltas, direto do painel.',
  },
  lembretes: {
    minPlan: 'pro',
    label: 'Lembretes para a cliente',
    description:
      'Central de lembretes: o sistema separa quem tem horário amanhã e nas próximas horas e deixa a mensagem pronta para enviar no WhatsApp com um toque — sem mandar lembrete um por um na mão.',
  },
  lembretes_qr: {
    minPlan: 'pro',
    label: 'Lembrete automático no seu WhatsApp (QR)',
    description:
      'Conecte o WhatsApp do seu estúdio por QR Code e o lembrete sai automático do seu número. É conexão não oficial: existe risco de bloqueio do número pelo WhatsApp, e você aceita esse risco antes de conectar.',
  },
  lembretes_api_oficial: {
    minPlan: 'premium',
    label: 'Lembrete automático via WhatsApp oficial',
    description:
      'Lembrete automático pela API oficial do WhatsApp (Meta), sem risco de bloqueio por automação não oficial. Disponível no Premium e no Personalizado.',
  },
  google_avaliacoes: {
    minPlan: 'premium',
    label: 'Google e avaliações',
    description:
      'Configuração do seu perfil no Google e link/QR Code para suas clientes avaliarem o estúdio, ajudando novas clientes a te encontrarem.',
  },
  simulador: {
    minPlan: 'premium',
    label: 'Simulador de unhas (diferencial de unhas)',
    description:
      'Para manicures: sua cliente visualiza formatos e cores de esmalte antes de decidir — menos dúvida, mais confiança para fechar o serviço.',
  },
  unidades_profissionais: {
    minPlan: 'premium',
    label: 'Unidades e profissionais',
    description:
      'Mais de um endereço ou equipe maior? Cadastre várias unidades do seu negócio, cada uma com suas profissionais e os serviços que cada uma faz. A cliente escolhe a unidade e a profissional pelo seu link, cada profissional tem a própria agenda (duas clientes no mesmo horário, com profissionais diferentes) e você enxerga tudo num painel só.',
  },
  caixa_retroativo: {
    minPlan: 'personalizado',
    label: 'Caixa retroativo',
    description:
      'Ficou lançamento para trás? No Personalizado você registra entradas e saídas com a data em que realmente aconteceram — inclusive de dias anteriores — e fecha o caixa atrasado sem bagunçar o fluxo de hoje: saldo, períodos e relatórios refletem a data real de cada movimento.',
  },
};

/** O plano libera a funcionalidade? Plano ausente/desconhecido = Básico. */
export function hasFeature(
  plan: SalonPlan | null | undefined,
  feature: PlanFeature
): boolean {
  const rank = PLAN_RANK[plan ?? 'basico'] ?? PLAN_RANK.basico;
  return rank >= PLAN_RANK[PLAN_FEATURES[feature].minPlan];
}

/** Funcionalidades liberadas por plano (para tabela/relatório e testes). */
export function featuresForPlan(plan: SalonPlan): PlanFeature[] {
  return (Object.keys(PLAN_FEATURES) as PlanFeature[]).filter((feature) =>
    hasFeature(plan, feature)
  );
}

const SALES_WHATSAPP = '5511942733689';

/** CTA de upgrade: WhatsApp comercial já com a mensagem pronta. */
export function upgradeWhatsAppUrl(
  feature: PlanFeature,
  currentPlan?: SalonPlan | null,
  studioName?: string
): string {
  const info = PLAN_FEATURES[feature];
  const required = PLAN_LABELS[info.minPlan];
  const price = planPriceLabel(info.minPlan);
  const studio = studioName?.trim() ? ` (${studioName.trim()})` : '';
  const current = currentPlan ? ` Hoje estou no plano ${PLAN_LABELS[currentPlan]}.` : '';
  const text =
    `Olá! Uso o Lume Nails no meu estúdio${studio} e quero liberar ` +
    `${info.label}, do plano ${required} (${price}).${current} Pode me ajudar com o upgrade?`;
  return `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

/** CTA do plano Personalizado: proposta montada pelo WhatsApp. */
export function personalizadoWhatsAppUrl(studioName?: string): string {
  const studio = studioName?.trim() ? ` (${studioName.trim()})` : '';
  const text =
    `Olá! Quero conhecer o plano Personalizado do Lume Nails para o meu estúdio${studio}. ` +
    'Quero o sistema adaptado às funções do meu estúdio. Pode montar uma proposta para mim?';
  return `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(text)}`;
}
