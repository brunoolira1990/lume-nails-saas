/**
 * Indicação entre estúdios: quem indica ganha 1 mês grátis quando a
 * indicada fecha um plano pago.
 *
 * Fluxo: a dona copia o link `/?ref=CODIGO` no painel (aba Indicação) e
 * manda para outra profissional. Quem abre o link e começa o teste tem a
 * indicação registrada no banco (RPC `register_referral`). Quando a
 * indicada paga (status vira `ativo`), a indicação passa a
 * "recompensa pendente" e o Bruno aplica o mês grátis no Asaas e marca
 * como aplicada no Superadmin — ver docs/avisos-trial-e-indicacao.md.
 */
export type ReferralStatus =
  | 'pendente'
  | 'recompensa_pendente'
  | 'recompensa_aplicada'
  | 'cancelada';

export const REFERRAL_STATUS_LABELS: Record<string, string> = {
  pendente: 'Em teste / aguardando assinatura',
  recompensa_pendente: 'Assinou! Mês grátis a aplicar',
  recompensa_aplicada: 'Mês grátis aplicado',
  cancelada: 'Cancelada',
};

export function referralStatusLabel(status: string): string {
  return REFERRAL_STATUS_LABELS[status] ?? status;
}

/** Código guardado no navegador entre abrir o link e criar a conta. */
export const REFERRAL_STORAGE_KEY = 'lume_ref_code';

/** Aceita só o formato gerado pelo banco (LUME-XXXXXXXX), sem lixo de URL. */
export function normalizeReferralCode(raw: string | null | undefined): string | null {
  const code = String(raw ?? '').trim().toUpperCase();
  return /^LUME-[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

export function referralLink(code: string, origin: string): string {
  return `${origin.replace(/\/$/, '')}/?ref=${encodeURIComponent(code)}`;
}

export function referralWhatsAppText(code: string, origin: string): string {
  return (
    'Oi! Eu uso o Lume Nails para organizar a agenda do meu estúdio e recomendo. ' +
    `Você pode testar 7 dias grátis por este link: ${referralLink(code, origin)}`
  );
}
