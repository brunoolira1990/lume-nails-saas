import React from 'react';
import { Lock, MessageCircle, X } from 'lucide-react';
import type { SalonPlan } from '../types';
import {
  PLAN_FEATURES,
  PLAN_LABELS,
  personalizadoWhatsAppUrl,
  planPriceLabel,
  upgradeWhatsAppUrl,
  type PlanFeature,
} from '../lib/plans';

interface PlanLockedViewProps {
  feature: PlanFeature;
  currentPlan?: SalonPlan | null;
  studioName?: string;
  /** Conta em teste grátis: o bloqueio segue o plano escolhido para testar. */
  isTrial?: boolean;
}

/**
 * Tela de funcionalidade fora do plano: não esconde sem explicar — mostra
 * o que é, qual plano libera e o CTA de upgrade pelo WhatsApp.
 */
export const PlanLockedView: React.FC<PlanLockedViewProps> = ({
  feature,
  currentPlan,
  studioName,
  isTrial = false,
}) => {
  const info = PLAN_FEATURES[feature];
  const requiredLabel = PLAN_LABELS[info.minPlan];
  return (
    <div className="mx-auto max-w-2xl rounded-3xl border border-purple-200 bg-white p-8 text-center shadow-xs sm:p-10">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F3FF]">
        <Lock className="h-7 w-7 text-[#8B5CF6]" />
      </div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C3AED]">
        Plano {requiredLabel} · {planPriceLabel(info.minPlan)}
      </p>
      <h2 className="mt-1 font-['Playfair_Display',serif] text-2xl font-bold text-stone-900">
        {info.label}
      </h2>
      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-stone-600">
        {info.description}
      </p>
      <p className="mt-4 text-sm text-stone-500">
        {isTrial
          ? `Você está testando o plano ${currentPlan ? PLAN_LABELS[currentPlan] : 'escolhido'} — esta funcionalidade entra a partir do plano ${requiredLabel}.`
          : `Seu plano atual é o ${currentPlan ? PLAN_LABELS[currentPlan] : 'Básico'} — esta funcionalidade entra a partir do plano ${requiredLabel}.`}
      </p>
      <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
        <a
          href={upgradeWhatsAppUrl(feature, currentPlan, studioName)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-all hover:bg-[#7C3AED] active:scale-95"
        >
          <MessageCircle className="h-4 w-4" />
          Quero o plano {requiredLabel}
        </a>
        <a
          href={personalizadoWhatsAppUrl(studioName)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-semibold text-[#7C3AED] underline-offset-4 hover:underline"
        >
          Ou monte o Personalizado para o seu estúdio
        </a>
      </div>
      <p className="mt-4 text-[11px] text-stone-400">
        Seus dados continuam salvos — ao fazer upgrade, tudo que você já cadastrou segue no
        painel.
      </p>
    </div>
  );
};

interface PlanLockedModalProps extends PlanLockedViewProps {
  isOpen: boolean;
  onClose: () => void;
}

/** Mesmo bloqueio em modal (ex.: botão de compartilhar o link da cliente). */
export const PlanLockedModal: React.FC<PlanLockedModalProps> = ({
  isOpen,
  onClose,
  ...props
}) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4">
      <div className="relative w-full max-w-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 rounded-full bg-white p-1.5 text-stone-500 shadow-xs transition-colors hover:text-stone-900 cursor-pointer"
          aria-label="Fechar"
        >
          <X className="h-4 w-4" />
        </button>
        <PlanLockedView {...props} />
      </div>
    </div>
  );
};
