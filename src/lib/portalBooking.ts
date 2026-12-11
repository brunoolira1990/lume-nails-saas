/**
 * Decide se o Portal da Cliente grava pelo caminho público (RPC
 * `public_book_appointment`, com trava de conflito no banco).
 *
 * Regra: havendo slug do estúdio na rota (/cliente/<slug>), é sempre
 * agendamento público — mesmo que a dona esteja logada no mesmo
 * navegador (aba nova restaura a sessão dela). Antes a regra exigia
 * "sem sessão da dona": abrindo o link direto logada, o agendamento
 * caía no caminho local do painel, mostrava confirmação, mas a
 * gravação falhava em silêncio e nada aparecia na agenda (11/12/2026).
 * Sem slug (prévia interna sem link), vale o caminho local do painel.
 */
export function isPublicPortalBooking(
  salonSlug: string | null | undefined
): boolean {
  return Boolean(salonSlug?.trim());
}
