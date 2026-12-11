import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, MailCheck, Sparkles, X } from 'lucide-react';
import type { SalonPlan } from '../types';
import type { StartTrialInput, StartTrialResult } from '../lib/supabase';
import { SALES_WHATSAPP, TRIAL_DAYS, TRIAL_PLAN_LABELS, type TrialPlan } from '../lib/trial';
import { PLAN_FEATURES, PLAN_LABELS, featuresForPlan, personalizadoWhatsAppUrl } from '../lib/plans';
import { STUDIO_SEGMENTS, type StudioSegment } from '../lib/serviceCategories';
import { friendlySignUpError } from '../lib/authErrors';
import { notifyNewSignup } from '../lib/notifySignup';

/**
 * Cadastro do teste grátis de 7 dias.
 *
 * Dois modos:
 * - `signup`: visitante da landing cria a conta (e-mail + senha) e o
 *   salão em teste na sequência;
 * - `complete`: usuária já logada, mas ainda sem salão (ex.: confirmou o
 *   e-mail em outro aparelho) — só informa o estúdio e começa o teste.
 *
 * Se o Supabase Auth exigir confirmação de e-mail, o cadastro volta sem
 * sessão: guardamos a intenção em `localStorage` e o App conclui a
 * criação do salão logo após o primeiro login.
 */

export interface PendingTrial {
  email: string;
  studioName: string;
  phone: string;
  plan: SalonPlan;
  segment?: StudioSegment;
}

const PENDING_TRIAL_KEY = 'lume_pending_trial';

export function savePendingTrial(pending: PendingTrial): void {
  try {
    localStorage.setItem(PENDING_TRIAL_KEY, JSON.stringify(pending));
  } catch {
    // Sem localStorage o teste ainda pode ser iniciado pela tela
    // "complete" depois do login.
  }
}

export function readPendingTrial(): PendingTrial | null {
  try {
    const raw = localStorage.getItem(PENDING_TRIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingTrial>;
    if (!parsed.email || !parsed.studioName) return null;
    return {
      email: parsed.email,
      studioName: parsed.studioName,
      phone: parsed.phone ?? '',
      plan:
        parsed.plan === 'basico' || parsed.plan === 'premium' ? parsed.plan : 'pro',
      segment: parsed.segment,
    };
  } catch {
    return null;
  }
}

export function clearPendingTrial(): void {
  try {
    localStorage.removeItem(PENDING_TRIAL_KEY);
  } catch {
    // ignora
  }
}

interface TrialSignupModalProps {
  isOpen: boolean;
  mode: 'signup' | 'complete';
  initialPlan?: SalonPlan;
  onClose: () => void;
  onSignUp: (
    email: string,
    password: string,
    metadata?: { nome?: string; nomeEstudio?: string }
  ) => Promise<{ data: any; error: any }>;
  onStartTrial: (input: StartTrialInput) => Promise<StartTrialResult>;
  /** Teste criado e sessão ativa: abrir o painel do estúdio. */
  onSuccess: (segment?: StudioSegment) => void;
  onGoToLogin: () => void;
}

function friendlyTrialError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('start_trial') || (lower.includes('function') && lower.includes('not exist'))) {
    return 'O teste grátis ainda não foi liberado neste ambiente. Fale com nosso time no WhatsApp que a gente ativa para você.';
  }
  if (lower.includes('já') || lower.includes('ja ')) return message;
  return 'Não foi possível começar o teste agora. Tente novamente ou fale com nosso time no WhatsApp.';
}

export const TrialSignupModal: React.FC<TrialSignupModalProps> = ({
  isOpen,
  mode,
  initialPlan = 'pro',
  onClose,
  onSignUp,
  onStartTrial,
  onSuccess,
  onGoToLogin,
}) => {
  const [studioName, setStudioName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Personalizado não tem teste direto: cai para o Premium como demonstração.
  const [plan, setPlan] = useState<TrialPlan>(
    initialPlan === 'personalizado' ? 'premium' : initialPlan
  );
  const [segment, setSegment] = useState<StudioSegment>('unhas');
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [awaitingEmailConfirmation, setAwaitingEmailConfirmation] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPlan(initialPlan === 'personalizado' ? 'premium' : initialPlan);
      setErrorMessage('');
      setAwaitingEmailConfirmation(false);
    }
  }, [isOpen, initialPlan]);

  if (!isOpen) return null;

  const whatsappUrl = `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(
    'Olá! Quero testar o Lume Nails grátis por 7 dias no meu estúdio.'
  )}`;

  const beginTrial = async (): Promise<boolean> => {
    const result = await onStartTrial({ studioName, phone, plan, segment });
    if (result.error) {
      setErrorMessage(friendlyTrialError(result.error));
      return false;
    }
    clearPendingTrial();
    // Push para o celular do Bruno (fire-and-forget, nao trava o cadastro).
    notifyNewSignup({ studioName, ownerName, phone, plan, segment });
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (studioName.trim().length < 2) {
      setErrorMessage('Informe o nome do seu estúdio.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      setErrorMessage('Informe seu WhatsApp com DDD para a gente poder ajudar na implantação.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'complete') {
        if (await beginTrial()) onSuccess(segment);
        return;
      }

      if (password.length < 6) {
        setErrorMessage('A senha precisa ter pelo menos 6 caracteres.');
        return;
      }

      const { data, error } = await onSignUp(email.trim(), password, {
        nome: ownerName,
        nomeEstudio: studioName,
      });

      if (error) {
        setErrorMessage(friendlySignUpError(error));
        return;
      }

      // E-mail já cadastrado: o Supabase pode responder sem erro, mas com
      // a lista de identidades vazia (para não vazar quem tem conta).
      const identities = data?.user?.identities;
      if (Array.isArray(identities) && identities.length === 0) {
        setErrorMessage(
          'Este e-mail já tem cadastro. Entre com sua senha — se o seu estúdio ainda não foi criado, o teste começa logo após o login.'
        );
        return;
      }

      if (!data?.session) {
        // Confirmação de e-mail ativa: o salão em teste é criado após o
        // primeiro login, usando a intenção guardada aqui.
        savePendingTrial({ email: email.trim(), studioName, phone, plan, segment });
        setAwaitingEmailConfirmation(true);
        return;
      }

      if (await beginTrial()) onSuccess(segment);
    } catch {
      setErrorMessage('Erro ao começar o teste. Tente novamente em alguns instantes.');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full px-4 py-2.5 rounded-xl border border-stone-200 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden';
  const labelClass = 'block text-xs font-semibold text-stone-700 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 bg-stone-950/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative my-auto w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-[#E3DFFD]/60 overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#8B5CF6] via-[#A78BFA] to-[#D97706]" />

        <button
          onClick={onClose}
          className="absolute top-5 right-5 text-stone-400 hover:text-stone-700 p-1.5 rounded-full hover:bg-stone-100 transition-colors cursor-pointer"
          aria-label="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        {awaitingEmailConfirmation ? (
          <div className="pt-4 text-center">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] flex items-center justify-center mb-3 border border-[#C4B5FD]/60">
              <MailCheck className="w-7 h-7" />
            </div>
            <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900">
              Confirme seu e-mail
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              Enviamos um link de confirmação para <strong>{email}</strong>. Depois de
              confirmar, entre com seu e-mail e senha que o seu teste grátis de {TRIAL_DAYS}{' '}
              dias começa na hora.
            </p>
            <button
              onClick={() => {
                onClose();
                onGoToLogin();
              }}
              className="mt-6 w-full py-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] text-white font-bold text-sm shadow-md shadow-[#8b5cf6]/30 cursor-pointer"
            >
              Já confirmei, quero entrar
            </button>
          </div>
        ) : (
          <>
            <div className="text-center pb-5 border-b border-stone-100">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] flex items-center justify-center mb-3 shadow-xs border border-[#C4B5FD]/60">
                <Sparkles className="w-7 h-7" />
              </div>
              <span className="text-[10px] uppercase font-bold tracking-widest text-[#7C3AED] bg-[#F5F3FF] px-2.5 py-0.5 rounded-full border border-[#E3DFFD]">
                Teste grátis de {TRIAL_DAYS} dias
              </span>
              <h2 className="text-2xl font-bold font-['Playfair_Display',serif] text-stone-900 mt-2">
                {mode === 'complete' ? 'Crie o seu estúdio' : 'Teste o Lume Nails grátis'}
              </h2>
              <p className="text-xs text-stone-500 mt-1">
                Agenda, clientes e financeiro do seu estúdio de beleza por {TRIAL_DAYS} dias.
                Depois, você assina só se quiser continuar.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="pt-5 space-y-4">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-[#F5F3FF] border border-[#C4B5FD]/60 text-[#7C3AED] text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {errorMessage}{' '}
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold underline underline-offset-2"
                    >
                      Falar no WhatsApp
                    </a>
                  </span>
                </div>
              )}

              <div>
                <label className={labelClass} htmlFor="trial-studio">Nome do estúdio *</label>
                <input
                  id="trial-studio"
                  type="text"
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  placeholder="Ex.: Estúdio da Ana"
                  className={inputClass}
                  required
                  autoFocus
                />
              </div>

              {mode === 'signup' && (
                <div>
                  <label className={labelClass} htmlFor="trial-owner">Seu nome</label>
                  <input
                    id="trial-owner"
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Como podemos te chamar?"
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label className={labelClass} htmlFor="trial-phone">WhatsApp (com DDD) *</label>
                <input
                  id="trial-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className={inputClass}
                  required
                />
              </div>

              {mode === 'signup' && (
                <>
                  <div>
                    <label className={labelClass} htmlFor="trial-email">E-mail *</label>
                    <input
                      id="trial-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@seuestudio.com.br"
                      className={inputClass}
                      required
                    />
                  </div>

                  <div>
                    <label className={labelClass} htmlFor="trial-password">Senha *</label>
                    <div className="relative">
                      <input
                        id="trial-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Pelo menos 6 caracteres"
                        className={`${inputClass} pr-11`}
                        required
                        minLength={6}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 p-1 cursor-pointer"
                        title={showPassword ? 'Ocultar senha' : 'Ver senha digitada'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className={labelClass} htmlFor="trial-segment">
                  O que você faz no seu estúdio?
                </label>
                <select
                  id="trial-segment"
                  value={segment}
                  onChange={(e) => setSegment(e.target.value as StudioSegment)}
                  className={inputClass}
                >
                  {STUDIO_SEGMENTS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-stone-400">
                  Não é só para manicure: você cadastra os seus serviços (sobrancelha, limpeza
                  de pele, cílios...) do seu jeito.
                </p>
              </div>

              <div>
                <label className={labelClass} htmlFor="trial-plan">Plano para testar</label>
                <select
                  id="trial-plan"
                  value={plan}
                  onChange={(e) => setPlan(e.target.value as TrialPlan)}
                  className={inputClass}
                >
                  {(Object.keys(TRIAL_PLAN_LABELS) as TrialPlan[]).map((planId) => (
                    <option key={planId} value={planId}>
                      {TRIAL_PLAN_LABELS[planId]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-stone-400">
                  Durante os 7 dias você usa as funcionalidades do plano{' '}
                  {PLAN_LABELS[plan]}:{' '}
                  {featuresForPlan(plan)
                    .map((feature) => PLAN_FEATURES[feature].label)
                    .join(', ')}
                  . O valor só vale se você assinar depois dos 7 dias.
                </p>
                <p className="mt-1 text-[11px] text-stone-400">
                  Quer o sistema adaptado ao seu estúdio? O plano Personalizado é sob
                  consulta:{' '}
                  <a
                    href={personalizadoWhatsAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#7C3AED] underline-offset-2 hover:underline"
                  >
                    monte sua proposta no WhatsApp
                  </a>
                  .
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] hover:from-[#7C3AED] hover:to-[#6D28D9] text-white font-bold text-sm shadow-md shadow-[#8b5cf6]/30 hover:shadow-lg transition-all active:scale-98 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Criando seu estúdio...'
                    : `Começar teste grátis de ${TRIAL_DAYS} dias`}
                </span>
              </button>

              <p className="text-center text-[11px] leading-relaxed text-stone-400">
                Sem compromisso: depois dos 7 dias, você assina só se quiser continuar. Seus
                dados ficam salvos se você decidir assinar depois.
              </p>

              {mode === 'signup' && (
                <p className="text-center text-xs text-stone-500">
                  Já tem conta?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToLogin();
                    }}
                    className="font-bold text-[#7C3AED] underline-offset-4 hover:underline cursor-pointer"
                  >
                    Entrar no painel
                  </button>
                </p>
              )}
            </form>
          </>
        )}
      </div>
    </div>
  );
};
