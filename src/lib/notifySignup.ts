/**
 * Avisa o Bruno (push no celular via rota /api/notify-signup) quando um
 * estúdio novo se cadastra. Fire-and-forget: se a notificação falhar,
 * o cadastro não é afetado — só fica um aviso no console.
 *
 * O tópico secreto do ntfy NÃO fica aqui: ele vive na variável de
 * ambiente NTFY_SIGNUP_TOPIC da Vercel, lida só pela rota serverless.
 */
export interface SignupNotification {
  studioName: string;
  ownerName?: string;
  phone: string;
  plan: string;
  segment?: string;
}

export function notifyNewSignup(input: SignupNotification): void {
  try {
    void fetch('/api/notify-signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      keepalive: true,
    }).catch((error) => {
      console.warn('[notify-signup] aviso de cadastro não enviado:', error);
    });
  } catch (error) {
    console.warn('[notify-signup] aviso de cadastro não enviado:', error);
  }
}
