/**
 * Regras puras da data de lançamento financeiro.
 *
 * Sem a função `caixa_retroativo` (plano Personalizado), todo lançamento
 * entra com a data de hoje — comportamento original do caixa. Com a
 * função, a dona escolhe a data real do movimento (inclusive dias
 * anteriores, para fechar o caixa atrasado) e saldo/filtros/relatórios
 * seguem derivados de `tx.date`, como já acontecia.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A string é uma data de calendário válida no formato YYYY-MM-DD? */
export function isValidTransactionDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Normaliza a data escolhida: válida, usa como está; vazia ou inválida,
 * cai para hoje (nunca grava data quebrada no caixa).
 */
export function normalizeTransactionDate(
  value: string | null | undefined,
  today: string
): string {
  const candidate = (value ?? '').trim();
  return isValidTransactionDate(candidate) ? candidate : today;
}

export interface ResolveTransactionDateOptions {
  /** Data de hoje em YYYY-MM-DD (mesma base usada pela tela do caixa). */
  today: string;
  /** O plano libera o caixa retroativo (feature `caixa_retroativo`)? */
  retroactiveAllowed: boolean;
}

/**
 * Data final do lançamento: sem a função, é sempre hoje; com a função,
 * é a data escolhida (passada ou futura), normalizada.
 */
export function resolveTransactionDate(
  value: string | null | undefined,
  options: ResolveTransactionDateOptions
): string {
  if (!options.retroactiveAllowed) return options.today;
  return normalizeTransactionDate(value, options.today);
}

/** O lançamento é retroativo (data anterior a hoje)? */
export function isRetroactiveDate(date: string, today: string): boolean {
  return isValidTransactionDate(date) && date < today;
}
