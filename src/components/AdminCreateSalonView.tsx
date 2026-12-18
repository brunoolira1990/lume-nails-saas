import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  MessageCircle,
  UserPlus,
} from 'lucide-react';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { cn } from '@/lib/utils';
import type { SalonPlan } from '../types';
import { PLAN_LABELS } from '../lib/plans';
import { formatTrialEndDate } from '../lib/trial';
import {
  CREATE_SALON_PLANS,
  DEFAULT_CREATE_SALON_PLAN,
  DEFAULT_CREATE_SALON_TRIAL_DAYS,
  MAX_CREATE_SALON_TRIAL_DAYS,
  MIN_CREATE_SALON_TRIAL_DAYS,
  buildCreateSalonPayload,
  computeTrialEndsAt,
  createSalonByAdmin,
  createSalonPlanLabel,
  validateCreateSalonForm,
  type CreatedSalonResult,
} from '../lib/adminCreateSalon';

export interface AdminCreateSalonViewProps {
  /** Volta para a lista de salões. */
  onBack: () => void;
  /** Conta criada: o AdminView recarrega a lista e mostra o aviso. */
  onCreated: (studioName: string) => void;
}

/**
 * Visão dedicada "Criar conta" do admin.
 *
 * Para clientes sob consulta (caso típico: plano Personalizado), que não
 * têm checkout nem teste direto pelo site. O superadmin informa os dados,
 * a Edge Function `admin-create-salon` cria usuário (convite), salão em
 * teste e perfil, e esta tela mostra a mensagem de WhatsApp pronta — com
 * o link onde a dona define a senha — para copiar ou enviar com um toque.
 */
export const AdminCreateSalonView: React.FC<AdminCreateSalonViewProps> = ({
  onBack,
  onCreated,
}) => {
  const [studioName, setStudioName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [plan, setPlan] = useState<SalonPlan>(DEFAULT_CREATE_SALON_PLAN);
  const [trialDaysText, setTrialDaysText] = useState(
    String(DEFAULT_CREATE_SALON_TRIAL_DAYS)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedSalonResult | null>(null);
  const [copied, setCopied] = useState<'message' | 'link' | null>(null);

  const trialDays = useMemo(() => {
    const parsed = Number(trialDaysText);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }, [trialDaysText]);

  const trialPreview = useMemo(() => {
    if (
      !Number.isInteger(trialDays) ||
      trialDays < MIN_CREATE_SALON_TRIAL_DAYS ||
      trialDays > MAX_CREATE_SALON_TRIAL_DAYS
    ) {
      return null;
    }
    return formatTrialEndDate(computeTrialEndsAt(trialDays));
  }, [trialDays]);

  const copyText = async (text: string, which: 'message' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      window.setTimeout(() => setCopied((current) => (current === which ? null : current)), 2500);
    } catch {
      setErrorMessage('Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.');
    }
  };

  const resetForm = () => {
    setStudioName('');
    setOwnerName('');
    setEmail('');
    setWhatsapp('');
    setPlan(DEFAULT_CREATE_SALON_PLAN);
    setTrialDaysText(String(DEFAULT_CREATE_SALON_TRIAL_DAYS));
    setCreated(null);
    setErrorMessage(null);
    setCopied(null);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);

    const formError = validateCreateSalonForm({
      studioName,
      ownerName,
      email,
      whatsapp,
      plan,
      trialDays,
    });
    if (formError) {
      setErrorMessage(formError);
      return;
    }

    setSubmitting(true);
    try {
      const result = await createSalonByAdmin(
        buildCreateSalonPayload({ studioName, ownerName, email, whatsapp, plan, trialDays })
      );
      if (result.error || !result.data) {
        setErrorMessage(result.error ?? 'Não foi possível criar a conta agora.');
        return;
      }
      setCreated(result.data);
    } catch {
      setErrorMessage('Não foi possível criar a conta agora. Tente novamente em alguns instantes.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass = 'h-10 rounded-xl border-zinc-300 bg-white text-sm';
  const selectClass =
    'h-10 w-full rounded-xl border border-zinc-300 bg-white px-2 text-sm font-medium text-zinc-700';

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-purple-700 hover:text-purple-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar aos salões
          </button>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
            Criar conta
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-600">
            Para clientes sob consulta — como o plano Personalizado, que não tem checkout
            pelo site. Você cria a conta já em teste e envia o link para a responsável
            definir a senha e entrar.
          </p>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {created ? (
        <Card className="mt-6 gap-0 rounded-2xl border border-emerald-200 bg-white p-0 ring-0 shadow-sm">
          <div className="border-b border-emerald-100 bg-emerald-50/60 px-5 py-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold text-zinc-950">
                  Conta criada para {created.studioName}
                </h2>
                <p className="mt-0.5 text-sm text-zinc-600">
                  Plano {PLAN_LABELS[created.plan]} em teste até{' '}
                  {formatTrialEndDate(new Date(created.trialEndsAt))} · Responsável:{' '}
                  {created.ownerName} ({created.ownerEmail})
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4 px-5 py-4">
            <div>
              <Label className="text-xs font-bold tracking-wide text-zinc-500 uppercase">
                Mensagem pronta para a responsável
              </Label>
              <p className="mt-1 text-xs text-zinc-500">
                Ela recebe o link, define a senha e já entra no painel. Envie pelo WhatsApp
                dela ({created.ownerWhatsapp}) ou copie para mandar por onde preferir.
              </p>
              <div className="mt-2 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm whitespace-pre-wrap text-zinc-800">
                {created.whatsappMessage}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={created.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  Enviar no WhatsApp
                </a>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                  onClick={() => void copyText(created.whatsappMessage, 'message')}
                >
                  {copied === 'message' ? (
                    <Check className="mr-1.5 h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="mr-1.5 h-4 w-4" />
                  )}
                  {copied === 'message' ? 'Mensagem copiada' : 'Copiar mensagem'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                  onClick={() => void copyText(created.accessLink, 'link')}
                >
                  {copied === 'link' ? (
                    <Check className="mr-1.5 h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="mr-1.5 h-4 w-4" />
                  )}
                  {copied === 'link' ? 'Link copiado' : 'Copiar só o link'}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-zinc-100 pt-4">
              <Button
                type="button"
                className="h-9 rounded-xl bg-purple-600 text-sm font-semibold text-white hover:bg-purple-700"
                onClick={() => onCreated(created.studioName)}
              >
                Ver na lista de salões
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl border-zinc-300 bg-white text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
                onClick={resetForm}
              >
                <UserPlus className="mr-1.5 h-4 w-4" />
                Criar outra conta
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="mt-6 gap-0 rounded-2xl border border-zinc-200 bg-white p-0 ring-0 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="create-studio">Nome do estúdio *</Label>
                <Input
                  id="create-studio"
                  value={studioName}
                  onChange={(event) => setStudioName(event.target.value)}
                  placeholder="Ex.: Loucas por Esmaltes"
                  className={inputClass}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-owner">Nome da responsável *</Label>
                <Input
                  id="create-owner"
                  value={ownerName}
                  onChange={(event) => setOwnerName(event.target.value)}
                  placeholder="Quem vai usar o painel"
                  className={inputClass}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-email">E-mail de acesso *</Label>
                <Input
                  id="create-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="responsavel@estudio.com.br"
                  className={inputClass}
                  required
                />
                <p className="text-[11px] text-zinc-400">
                  É com este e-mail que ela define a senha e entra no painel.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-whatsapp">WhatsApp (com DDD) *</Label>
                <Input
                  id="create-whatsapp"
                  type="tel"
                  value={whatsapp}
                  onChange={(event) => setWhatsapp(event.target.value)}
                  placeholder="(11) 99999-9999"
                  className={inputClass}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-plan">Plano</Label>
                <select
                  id="create-plan"
                  value={plan}
                  onChange={(event) => setPlan(event.target.value as SalonPlan)}
                  className={selectClass}
                >
                  {CREATE_SALON_PLANS.map((planId) => (
                    <option key={planId} value={planId}>
                      {createSalonPlanLabel(planId)}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-zinc-400">
                  {plan === 'personalizado'
                    ? 'Personalizado é sob consulta: sem checkout — a cobrança é combinada direto com a cliente.'
                    : 'Durante o teste ela usa as funcionalidades deste plano; a assinatura só começa se ela decidir continuar.'}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-trial-days">Dias de teste</Label>
                <Input
                  id="create-trial-days"
                  type="number"
                  min={MIN_CREATE_SALON_TRIAL_DAYS}
                  max={MAX_CREATE_SALON_TRIAL_DAYS}
                  step={1}
                  value={trialDaysText}
                  onChange={(event) => setTrialDaysText(event.target.value)}
                  className={inputClass}
                  required
                />
                <p className="text-[11px] text-zinc-400">
                  {trialPreview
                    ? `Criando hoje, o teste vai até ${trialPreview} (fim do dia, horário de Brasília).`
                    : `Informe um número inteiro entre ${MIN_CREATE_SALON_TRIAL_DAYS} e ${MAX_CREATE_SALON_TRIAL_DAYS}.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4">
              <Button
                type="submit"
                disabled={submitting}
                className={cn(
                  'h-10 rounded-xl bg-purple-600 px-5 text-sm font-semibold text-white hover:bg-purple-700',
                  submitting && 'opacity-60'
                )}
              >
                {submitting ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <UserPlus className="mr-1.5 h-4 w-4" />
                )}
                {submitting ? 'Criando conta...' : 'Criar conta em teste'}
              </Button>
              <p className="text-xs text-zinc-500">
                A conta nasce com a unidade principal e a profissional padrão já criadas.
              </p>
            </div>
          </form>
        </Card>
      )}
    </section>
  );
};
