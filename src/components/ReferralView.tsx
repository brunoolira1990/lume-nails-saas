import React, { useEffect, useState } from 'react';
import { Check, Copy, Gift, Share2 } from 'lucide-react';
import { fetchMyReferralCode, fetchMyReferrals, type ReferralRow } from '../lib/supabase';
import { referralLink, referralStatusLabel, referralWhatsAppText } from '../lib/referral';

/**
 * Aba Indicação do painel: link próprio da dona para indicar o Lume a
 * outra profissional. Indicada que assina um plano pago rende 1 mês
 * grátis para quem indicou (aplicado pela equipe, ver status na lista).
 */
export const ReferralView: React.FC<{ readOnly?: boolean }> = ({ readOnly = false }) => {
  const [code, setCode] = useState<string | null>(null);
  const [referrals, setReferrals] = useState<ReferralRow[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (readOnly) {
      setLoading(false);
      return;
    }
    let active = true;
    void Promise.all([fetchMyReferralCode(), fetchMyReferrals()]).then(([codeResult, list]) => {
      if (!active) return;
      setLoading(false);
      if (codeResult.error || !codeResult.code) {
        setError(
          'Não foi possível carregar seu link de indicação agora. Tente recarregar a página em instantes.'
        );
        return;
      }
      setCode(codeResult.code);
      setReferrals(list.referrals);
    });
    return () => {
      active = false;
    };
  }, [readOnly]);

  const link = code ? referralLink(code, window.location.origin) : '';
  const whatsappUrl = code
    ? `https://wa.me/?text=${encodeURIComponent(referralWhatsAppText(code, window.location.origin))}`
    : '';

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione o link e copie manualmente.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E3DFFD] shadow-xs">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#8B5CF6] flex items-center justify-center shrink-0">
            <Gift className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-stone-900">Indique e ganhe 1 mês grátis</h2>
            <p className="text-sm text-stone-600 mt-1 max-w-2xl">
              Mande seu link para outra profissional de beleza. Ela testa o Lume por 7 dias
              grátis e, se assinar um plano pago, você ganha <strong>1 mês grátis</strong> na
              sua assinatura — nossa equipe aplica o benefício e você acompanha o status aqui.
            </p>
          </div>
        </div>

        {readOnly ? (
          <p className="mt-5 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4 text-sm text-stone-600">
            Modo de visualização: o link de indicação aparece no painel da dona do estúdio.
          </p>
        ) : loading ? (
          <p className="mt-5 text-sm text-stone-500">Carregando seu link de indicação...</p>
        ) : error ? (
          <p role="alert" className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {error}
          </p>
        ) : (
          <div className="mt-5 flex flex-col sm:flex-row gap-2">
            <input
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
              className="flex-1 px-4 py-2.5 rounded-xl border border-stone-200 bg-stone-50 text-sm text-stone-800"
              aria-label="Seu link de indicação"
            />
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] text-white text-sm font-bold cursor-pointer active:scale-95 transition-all"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copiado!' : 'Copiar link'}
            </button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm font-bold"
            >
              <Share2 className="w-4 h-4" />
              Enviar no WhatsApp
            </a>
          </div>
        )}
      </div>

      {!readOnly && !loading && !error && (
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-stone-200 shadow-xs">
          <h3 className="text-base font-bold text-stone-900 mb-3">Suas indicações</h3>
          {referrals.length === 0 ? (
            <p className="text-sm text-stone-500">
              Nenhuma indicação ainda. Compartilhe seu link com uma colega de profissão e ela
              aparece aqui assim que começar o teste.
            </p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {referrals.map((referral) => (
                <li key={referral.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-stone-800">{referral.indicadaNome}</span>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                      referral.status === 'recompensa_pendente'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : referral.status === 'recompensa_aplicada'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-stone-50 text-stone-600 border-stone-200'
                    }`}
                  >
                    {referralStatusLabel(referral.status)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
