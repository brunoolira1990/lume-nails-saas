import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Loader2, Lock, MessageCircle, QrCode, Save, ShieldCheck, Undo2 } from 'lucide-react';
import type { Appointment, ReminderChannel, ReminderConfig, SalonPlan } from '../types';
import { formatDateBR } from '../utils/formatters';
import {
  QR_RISK_WARNING,
  REMINDER_HOURS_OPTIONS,
  REMINDER_KIND_LABELS,
  buildReminderQueue,
  channelAllowedForPlan,
  dueReminders,
  normalizeReminderConfig,
  reminderProviderFor,
  type ReminderKind,
  type SentReminder,
} from '../lib/reminders';
import { PLAN_LABELS, upgradeWhatsAppUrl } from '../lib/plans';

interface RemindersViewProps {
  appointments: Appointment[];
  studioName: string;
  initialConfig?: ReminderConfig | null;
  sentReminders: SentReminder[];
  onSaveConfig: (config: ReminderConfig) => Promise<{ error: string | null }>;
  onMarkSent: (appointmentId: string, kind: ReminderKind) => Promise<{ error: string | null }>;
  onUnmarkSent: (appointmentId: string, kind: ReminderKind) => Promise<{ error: string | null }>;
  readOnly?: boolean;
  currentPlan?: SalonPlan | null;
  /** Aceite do risco do QR já registrado no banco (ISO) ou null. */
  qrAcceptedAt?: string | null;
  onAcceptQrRisk?: () => Promise<{ error: string | null }>;
  onEnqueueAutomatic?: (
    jobs: ReturnType<typeof buildReminderQueue>
  ) => Promise<{ inserted: number; error: string | null }>;
}

const inputClass =
  'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden disabled:bg-stone-100 disabled:text-stone-400';

/**
 * Central de lembretes: o sistema separa quem precisa ser lembrado
 * (amanhã e/ou nas próximas horas), deixa a mensagem pronta e a dona
 * envia com um toque no WhatsApp da cliente. Quem já foi lembrado sai
 * da lista e fica registrado, para não mandar duas vezes.
 */
export const RemindersView: React.FC<RemindersViewProps> = ({
  appointments,
  studioName,
  initialConfig,
  sentReminders,
  onSaveConfig,
  onMarkSent,
  onUnmarkSent,
  readOnly = false,
  currentPlan,
  qrAcceptedAt,
  onAcceptQrRisk,
  onEnqueueAutomatic,
}) => {
  const [config, setConfig] = useState<ReminderConfig>(() =>
    normalizeReminderConfig(initialConfig ?? null)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [qrRiskChecked, setQrRiskChecked] = useState(false);
  const [isAcceptingQr, setIsAcceptingQr] = useState(false);
  const [isEnqueueing, setIsEnqueueing] = useState(false);

  useEffect(() => {
    setConfig(normalizeReminderConfig(initialConfig ?? null));
  }, [initialConfig]);

  const due = useMemo(
    () => dueReminders(appointments, config, studioName, sentReminders),
    [appointments, config, studioName, sentReminders]
  );

  const sentWithAppointment = useMemo(() => {
    const byId = new Map(appointments.map((appointment) => [appointment.id, appointment]));
    return sentReminders
      .map((sent) => ({ sent, appointment: byId.get(sent.appointmentId) }))
      .filter(
        (item): item is { sent: SentReminder; appointment: Appointment } =>
          Boolean(item.appointment) &&
          item.appointment!.status !== 'cancelado'
      )
      .sort((a, b) =>
        `${a.appointment.date} ${a.appointment.time}`.localeCompare(
          `${b.appointment.date} ${b.appointment.time}`
        )
      );
  }, [appointments, sentReminders]);

  const automaticChannel =
    config.channel === 'manual' ? null : config.channel;
  const automaticQueue = automaticChannel
    ? buildReminderQueue(due, automaticChannel)
    : [];
  const provider = reminderProviderFor(config.channel);
  const officialAllowed = channelAllowedForPlan('api_oficial', currentPlan);

  const handleAcceptQr = async () => {
    if (!onAcceptQrRisk || !qrRiskChecked) return;
    setIsAcceptingQr(true);
    setError('');
    try {
      const result = await onAcceptQrRisk();
      if (result.error) {
        setError('Não foi possível registrar o aceite agora. Tente de novo.');
      } else {
        setFeedback('Aceite registrado. Agora você pode escolher o canal QR e salvar.');
        setConfig((prev) => ({ ...prev, channel: 'qr' }));
      }
    } finally {
      setIsAcceptingQr(false);
    }
  };

  const handleEnqueue = async () => {
    if (!onEnqueueAutomatic || automaticQueue.length === 0) return;
    setIsEnqueueing(true);
    setError('');
    try {
      const result = await onEnqueueAutomatic(automaticQueue);
      if (result.error) {
        setError('Não foi possível enfileirar os lembretes automáticos agora.');
      } else {
        setFeedback(
          result.inserted > 0
            ? `${result.inserted} lembrete(s) na fila de envio automático.`
            : 'Esses lembretes já estavam na fila — nada duplicado.'
        );
      }
    } finally {
      setIsEnqueueing(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback('');
    setError('');
    try {
      const result = await onSaveConfig(config);
      if (result.error) {
        setError('Não foi possível salvar a configuração agora. Tente de novo.');
      } else {
        setFeedback('Configuração de lembretes salva!');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleMark = async (appointmentId: string, kind: ReminderKind) => {
    setError('');
    const result = await onMarkSent(appointmentId, kind);
    if (result.error) {
      setError('Não foi possível registrar o lembrete. Tente de novo.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div className="mb-2 flex items-center gap-2">
          <Bell className="h-5 w-5 text-[#8B5CF6]" />
          <h2 className="font-['Playfair_Display',serif] text-xl font-bold text-stone-900">
            Lembretes para a cliente
          </h2>
        </div>
        <p className="text-sm text-stone-600">
          Nada de mandar lembrete um por um na mão: o sistema separa quem tem horário{' '}
          {config.dayBefore ? 'amanhã' : ''}
          {config.dayBefore && config.hoursBefore > 0 ? ' e ' : ''}
          {config.hoursBefore > 0 ? `nas próximas ${config.hoursBefore}h` : ''}, deixa a
          mensagem pronta e você envia com <strong>um toque</strong> no WhatsApp da cliente.
          Quem já foi lembrado sai da lista, para não duplicar.
        </p>
        {readOnly && (
          <p className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Modo somente leitura: lembretes não podem ser alterados nesta visualização.
          </p>
        )}
      </div>

      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-stone-700">
          Para lembrar agora ({due.length})
        </h3>
        {!config.enabled ? (
          <p className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
            Os lembretes estão desativados na configuração abaixo. Ative para ver aqui quem
            precisa ser lembrado.
          </p>
        ) : due.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Tudo lembrado por aqui. Nenhuma cliente esperando lembrete agora.
          </p>
        ) : (
          <ul className="space-y-3">
            {due.map(({ appointment, kind, whatsappUrl }) => (
              <li
                key={`${appointment.id}-${kind}`}
                className="flex flex-col gap-3 rounded-2xl border border-stone-100 bg-stone-50/60 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-stone-900">
                    {appointment.clientName}
                    <span className="ml-2 rounded-full bg-[#F5F3FF] px-2 py-0.5 text-[11px] font-semibold text-[#7C3AED]">
                      {REMINDER_KIND_LABELS[kind]}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    {appointment.serviceNames.join(', ')} · {formatDateBR(appointment.date)}{' '}
                    às {appointment.time} · {appointment.clientPhone}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (!readOnly) void handleMark(appointment.id, kind);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-95"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Enviar no WhatsApp
                  </a>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => void handleMark(appointment.id, kind)}
                    className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-600 transition-colors hover:border-stone-400 disabled:opacity-50 cursor-pointer"
                    title="Já lembrei por outro caminho"
                  >
                    Já lembrei
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {sentWithAppointment.length > 0 && (
          <div className="mt-6">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-500">
              Já lembradas
            </h4>
            <ul className="space-y-2">
              {sentWithAppointment.map(({ sent, appointment }) => (
                <li
                  key={`${sent.appointmentId}-${sent.kind}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-100 px-4 py-2.5 text-sm text-stone-600"
                >
                  <span className="min-w-0 truncate">
                    <CheckCircle2 className="mr-1.5 inline h-4 w-4 text-emerald-600" />
                    {appointment.clientName} · {formatDateBR(appointment.date)} às{' '}
                    {appointment.time} ({REMINDER_KIND_LABELS[sent.kind]})
                  </span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => void onUnmarkSent(sent.appointmentId, sent.kind)}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-stone-500 underline-offset-2 hover:text-stone-900 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    Desfazer
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <h3 className="mb-1 text-sm font-bold uppercase tracking-wider text-stone-700">
          Como o lembrete sai
        </h3>
        <p className="mb-4 text-xs text-stone-500">
          Seu plano atual: {currentPlan ? PLAN_LABELS[currentPlan] : 'Básico'}.
        </p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className={`cursor-pointer rounded-2xl border p-4 ${config.channel === 'manual' ? 'border-[#8B5CF6] bg-[#F5F3FF]/60 ring-2 ring-[#8B5CF6]/20' : 'border-stone-200 bg-white'}`}>
            <span className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <input
                type="radio"
                name="reminder-channel"
                checked={config.channel === 'manual'}
                disabled={readOnly}
                onChange={() => setConfig((prev) => ({ ...prev, channel: 'manual' as ReminderChannel }))}
                className="h-4 w-4 text-[#8B5CF6] focus:ring-[#8B5CF6]"
              />
              <MessageCircle className="h-4 w-4 text-[#8B5CF6]" />
              Um toque (manual)
            </span>
            <span className="mt-1 block text-xs text-stone-500">
              A central acima deixa a mensagem pronta; você envia com um toque no seu
              WhatsApp. Sem risco de bloqueio. Plano Pro para cima.
            </span>
          </label>

          <label className={`cursor-pointer rounded-2xl border p-4 ${config.channel === 'qr' ? 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-300/40' : 'border-stone-200 bg-white'}`}>
            <span className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <input
                type="radio"
                name="reminder-channel"
                checked={config.channel === 'qr'}
                disabled={readOnly || !qrAcceptedAt}
                onChange={() => setConfig((prev) => ({ ...prev, channel: 'qr' as ReminderChannel }))}
                className="h-4 w-4 text-amber-600 focus:ring-amber-500"
              />
              <QrCode className="h-4 w-4 text-amber-600" />
              Automático no meu WhatsApp (QR)
            </span>
            <span className="mt-1 block text-xs text-stone-500">
              Conecta o WhatsApp do seu estúdio por QR Code e o lembrete sai automático do
              seu número. Conexão não oficial — leia o aviso abaixo. Plano Pro para cima.
            </span>
          </label>

          <label className={`rounded-2xl border p-4 ${officialAllowed ? 'cursor-pointer' : 'opacity-80'} ${config.channel === 'api_oficial' ? 'border-[#8B5CF6] bg-[#F5F3FF]/60 ring-2 ring-[#8B5CF6]/20' : 'border-stone-200 bg-white'}`}>
            <span className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <input
                type="radio"
                name="reminder-channel"
                checked={config.channel === 'api_oficial'}
                disabled={readOnly || !officialAllowed}
                onChange={() => setConfig((prev) => ({ ...prev, channel: 'api_oficial' as ReminderChannel }))}
                className="h-4 w-4 text-[#8B5CF6] focus:ring-[#8B5CF6]"
              />
              <ShieldCheck className="h-4 w-4 text-[#8B5CF6]" />
              Automático oficial (Meta)
              {!officialAllowed && <Lock className="h-3.5 w-3.5 text-stone-400" />}
            </span>
            <span className="mt-1 block text-xs text-stone-500">
              Pela API oficial do WhatsApp, sem risco de bloqueio por automação não oficial.
              Só no Premium e no Personalizado.
            </span>
            {!officialAllowed && (
              <a
                href={upgradeWhatsAppUrl('lembretes_api_oficial', currentPlan, studioName)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-xs font-bold text-[#7C3AED] underline-offset-2 hover:underline"
              >
                Quero o Premium
              </a>
            )}
          </label>
        </div>

        <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="flex items-start gap-2 text-sm font-bold text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Aviso obrigatório antes de conectar por QR
          </p>
          <p className="mt-1 text-xs leading-relaxed text-amber-900">{QR_RISK_WARNING}</p>
          {qrAcceptedAt ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              Aceite registrado em {new Date(qrAcceptedAt).toLocaleString('pt-BR')}.
              Status da conexão: aguardando ativação do serviço de envio — por enquanto,
              use a central de um toque acima.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              <label className="flex cursor-pointer items-start gap-2 text-xs font-semibold text-amber-900">
                <input
                  type="checkbox"
                  checked={qrRiskChecked}
                  disabled={readOnly}
                  onChange={(e) => setQrRiskChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded text-amber-600 focus:ring-amber-500"
                />
                Li e entendi: é conexão não oficial e meu número pode ser bloqueado pelo
                WhatsApp. Aceito esse risco conscientemente.
              </label>
              <button
                type="button"
                disabled={readOnly || !qrRiskChecked || isAcceptingQr}
                onClick={() => void handleAcceptQr()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-all hover:bg-amber-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isAcceptingQr && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Registrar aceite e liberar o QR
              </button>
            </div>
          )}
        </div>

        {automaticChannel && (
          <div className="mt-4 rounded-2xl border border-stone-200 bg-stone-50 p-4">
            <p className="text-sm font-bold text-stone-900">
              Fila de envio automático ({automaticQueue.length})
            </p>
            <p className="mt-1 text-xs text-stone-500">
              Proteções: só lembrete de quem agendou (nunca marketing), envio em horário
              comercial (8h às 20h), limite de 50 por dia e pausa automática em erro.
              {!provider.configured &&
                ' O serviço de envio deste canal ainda não foi ativado: a fila fica preparada e nada sai automático até a ativação.'}
            </p>
            {automaticQueue.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-stone-600">
                {automaticQueue.map((job) => (
                  <li key={`${job.appointmentId}-${job.kind}`}>
                    {job.status === 'pendente' ? 'Na fila' : 'Pausado'} · {job.phone}
                    {job.reason ? ` — ${job.reason}` : ''}
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              disabled={readOnly || isEnqueueing || automaticQueue.length === 0}
              onClick={() => void handleEnqueue()}
              className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 transition-colors hover:border-stone-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isEnqueueing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Enfileirar lembretes automáticos
            </button>
          </div>
        )}
      </div>

      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-stone-700">
          Configuração dos lembretes
        </h3>
        <div className="space-y-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-stone-800">
            <input
              type="checkbox"
              checked={config.enabled}
              disabled={readOnly}
              onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
              className="h-4 w-4 rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
            />
            Lembretes ativados
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-700">
            <input
              type="checkbox"
              checked={config.dayBefore}
              disabled={readOnly || !config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, dayBefore: e.target.checked }))}
              className="h-4 w-4 rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
            />
            Lembrar quem tem horário <strong>amanhã</strong>
          </label>
          <label className="block max-w-xs">
            <span className="mb-1 block text-xs font-bold text-stone-700">
              E também lembrar antes do horário de hoje
            </span>
            <select
              value={config.hoursBefore}
              disabled={readOnly || !config.enabled}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, hoursBefore: Number(e.target.value) }))
              }
              className={inputClass}
            >
              {REMINDER_HOURS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === 0 ? 'Não lembrar no dia' : `${option}h antes do horário`}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-stone-700">
              Texto do lembrete
            </span>
            <textarea
              value={config.template}
              disabled={readOnly || !config.enabled}
              onChange={(e) => setConfig((prev) => ({ ...prev, template: e.target.value }))}
              rows={3}
              className={inputClass}
            />
            <span className="mt-1 block text-[11px] text-stone-400">
              Variáveis que o sistema troca sozinho: {'{cliente}'}, {'{servico}'}, {'{dia}'},{' '}
              {'{horario}'} e {'{estudio}'}.
            </span>
          </label>
        </div>

        {error && (
          <p className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </p>
        )}
        {feedback && (
          <p className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </p>
        )}

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={readOnly || isSaving}
          className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-all hover:bg-[#7C3AED] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Salvar configuração
        </button>
      </div>
    </div>
  );
};
