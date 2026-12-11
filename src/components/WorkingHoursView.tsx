import React, { useEffect, useState } from 'react';
import { Clock, RotateCcw, Save, Loader2, CheckCircle2 } from 'lucide-react';
import type { WeekdayKey, WorkingHours } from '../types';
import {
  BUFFER_OPTIONS,
  DEFAULT_WORKING_HOURS,
  SLOT_INTERVAL_OPTIONS,
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  cloneWorkingHours,
  normalizeWorkingHours,
  validateWorkingHours,
  workingHoursSummary,
} from '../lib/workingHours';

interface WorkingHoursViewProps {
  /** Configuração atual do estúdio; null/ausente = padrão seg–sáb 9h–18h. */
  initialHours?: WorkingHours | null;
  /** Salva no banco. Devolve mensagem de erro ou null em caso de sucesso. */
  onSave: (hours: WorkingHours) => Promise<{ error: string | null }>;
  /** Modo visualização do superadmin / sem salão: só leitura. */
  readOnly?: boolean;
}

const inputClass =
  'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6] outline-hidden disabled:bg-stone-100 disabled:text-stone-400';

/**
 * Aba "Horários" do painel: a dona define os dias de funcionamento, a
 * abertura/fechamento de cada dia, a pausa (ex.: almoço), de quanto em
 * quanto tempo os horários são oferecidos à cliente e o respiro entre
 * atendimentos. O portal da cliente passa a oferecer só horários dentro
 * dessa configuração.
 */
export const WorkingHoursView: React.FC<WorkingHoursViewProps> = ({
  initialHours,
  onSave,
  readOnly = false,
}) => {
  const [hours, setHours] = useState<WorkingHours>(() =>
    normalizeWorkingHours(initialHours ?? null)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [savedMessage, setSavedMessage] = useState('');

  // Se o salão (re)carregar depois da tela abrir, reflete a configuração dele.
  useEffect(() => {
    setHours(normalizeWorkingHours(initialHours ?? null));
  }, [initialHours]);

  const updateDay = (key: WeekdayKey, patch: Partial<WorkingHours['days'][WeekdayKey]>) => {
    setSavedMessage('');
    setHours((prev) => ({
      ...prev,
      days: { ...prev.days, [key]: { ...prev.days[key], ...patch } },
    }));
  };

  const handleRestoreDefault = () => {
    setSavedMessage('');
    setErrors([]);
    setHours(cloneWorkingHours(DEFAULT_WORKING_HOURS));
  };

  const handleSave = async () => {
    const validation = validateWorkingHours(hours);
    setErrors(validation);
    setSavedMessage('');
    if (validation.length > 0) return;
    setIsSaving(true);
    try {
      const { error } = await onSave(hours);
      if (error) {
        setErrors([
          'Não foi possível salvar os horários agora. Confira sua conexão e tente de novo. Se continuar, fale com o suporte do Lume Nails.',
        ]);
      } else {
        setSavedMessage(
          'Horários salvos! O portal da cliente já oferece somente horários dentro do seu funcionamento.'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div className="mb-2 flex items-center gap-2">
          <Clock className="h-5 w-5 text-[#8B5CF6]" />
          <h2 className="font-['Playfair_Display',serif] text-xl font-bold text-stone-900">
            Horários de funcionamento
          </h2>
        </div>
        <p className="text-sm text-stone-600">
          Defina os dias e horários em que seu estúdio atende. No link de agendamento, sua
          cliente só vai ver horários dentro desse funcionamento — respeitando a duração do
          serviço, sua pausa e os horários já ocupados.
        </p>
        <p className="mt-2 text-xs font-semibold text-[#7C3AED]">
          Hoje o portal mostra: {workingHoursSummary(hours)}
        </p>
        {!initialHours && (
          <p className="mt-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-3 text-xs text-stone-600">
            Você ainda não configurou: está valendo o padrão de segunda a sábado, das 09:00 às
            18:00, com pausa das 12:00 às 13:00. Ajuste abaixo e salve para usar os seus
            horários.
          </p>
        )}
        {readOnly && (
          <p className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Modo somente leitura: os horários não podem ser alterados nesta visualização.
          </p>
        )}
      </div>

      <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-xs sm:p-8">
        <div className="space-y-3">
          {WEEKDAY_KEYS.map((key) => {
            const day = hours.days[key];
            const hasBreak = Boolean(day.breakStart && day.breakEnd);
            return (
              <div
                key={key}
                className="grid grid-cols-2 items-end gap-3 rounded-2xl border border-stone-100 bg-stone-50/60 p-4 sm:grid-cols-[150px_1fr_1fr_auto_1fr_1fr]"
              >
                <label className="col-span-2 flex cursor-pointer items-center gap-2 text-sm font-bold text-stone-800 sm:col-span-1">
                  <input
                    type="checkbox"
                    checked={day.open}
                    disabled={readOnly}
                    onChange={(e) => updateDay(key, { open: e.target.checked })}
                    className="h-4 w-4 rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
                  />
                  {WEEKDAY_LABELS[key]}
                  <span className={`text-[11px] font-semibold ${day.open ? 'text-emerald-600' : 'text-stone-400'}`}>
                    {day.open ? 'Aberto' : 'Fechado'}
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">Abre</span>
                  <input
                    type="time"
                    value={day.opensAt}
                    disabled={readOnly || !day.open}
                    onChange={(e) => updateDay(key, { opensAt: e.target.value })}
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">Fecha</span>
                  <input
                    type="time"
                    value={day.closesAt}
                    disabled={readOnly || !day.open}
                    onChange={(e) => updateDay(key, { closesAt: e.target.value })}
                    className={inputClass}
                  />
                </label>

                <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs font-semibold text-stone-700">
                  <input
                    type="checkbox"
                    checked={hasBreak}
                    disabled={readOnly || !day.open}
                    onChange={(e) =>
                      updateDay(
                        key,
                        e.target.checked
                          ? { breakStart: '12:00', breakEnd: '13:00' }
                          : { breakStart: null, breakEnd: null }
                      )
                    }
                    className="h-4 w-4 rounded text-[#8B5CF6] focus:ring-[#8B5CF6]"
                  />
                  Pausa
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">
                    Pausa de
                  </span>
                  <input
                    type="time"
                    value={day.breakStart ?? ''}
                    disabled={readOnly || !day.open || !hasBreak}
                    onChange={(e) => updateDay(key, { breakStart: e.target.value || null })}
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-stone-500">
                    Pausa até
                  </span>
                  <input
                    type="time"
                    value={day.breakEnd ?? ''}
                    disabled={readOnly || !day.open || !hasBreak}
                    onChange={(e) => updateDay(key, { breakEnd: e.target.value || null })}
                    className={inputClass}
                  />
                </label>
              </div>
            );
          })}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-stone-700">
              Oferecer horários de quanto em quanto tempo?
            </span>
            <select
              value={hours.slotIntervalMinutes}
              disabled={readOnly}
              onChange={(e) => {
                setSavedMessage('');
                setHours((prev) => ({ ...prev, slotIntervalMinutes: Number(e.target.value) }));
              }}
              className={inputClass}
            >
              {SLOT_INTERVAL_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  A cada {option} minutos
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-stone-400">
              Ex.: a cada 30 minutos, a cliente vê 09:00, 09:30, 10:00…
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-stone-700">
              Respiro entre atendimentos
            </span>
            <select
              value={hours.bufferMinutes}
              disabled={readOnly}
              onChange={(e) => {
                setSavedMessage('');
                setHours((prev) => ({ ...prev, bufferMinutes: Number(e.target.value) }));
              }}
              className={inputClass}
            >
              {BUFFER_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option === 0 ? 'Sem respiro (um encostado no outro)' : `${option} minutos`}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-stone-400">
              Tempo de limpeza e organização antes do próximo atendimento.
            </span>
          </label>
        </div>

        {errors.length > 0 && (
          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <ul className="list-inside list-disc space-y-1">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        {savedMessage && (
          <p className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {savedMessage}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={readOnly || isSaving}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#8B5CF6] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-all hover:bg-[#7C3AED] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Salvar horários
          </button>
          <button
            type="button"
            onClick={handleRestoreDefault}
            disabled={readOnly || isSaving}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-600 transition-colors hover:border-stone-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            Voltar ao padrão (seg–sáb, 9h–18h)
          </button>
        </div>
      </div>
    </div>
  );
};
