/**
 * Traduz o erro do Supabase Auth no cadastro para uma mensagem que diz a
 * causa real (limite de e-mails, e-mail já cadastrado, senha fraca...),
 * em vez do genérico "confira o e-mail e a senha".
 */
export interface AuthErrorLike {
  message?: string;
  code?: string;
  status?: number;
}

export function friendlySignUpError(error: AuthErrorLike | null | undefined): string {
  const message = String(error?.message ?? '').trim();
  const code = String(error?.code ?? '').toLowerCase();
  const lower = message.toLowerCase();

  if (
    code.includes('over_email_send_rate_limit') ||
    code.includes('email_rate_limit') ||
    lower.includes('email rate limit') ||
    lower.includes('rate limit') ||
    error?.status === 429
  ) {
    return 'Muitas tentativas de cadastro em pouco tempo e o envio de e-mails foi limitado por alguns minutos. Aguarde um pouco e tente de novo — se já criou a conta, é só entrar com seu e-mail e senha.';
  }
  if (
    code.includes('user_already_exists') ||
    code.includes('email_exists') ||
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('already been registered')
  ) {
    return 'Este e-mail já tem cadastro. Entre com sua senha — se o seu estúdio ainda não foi criado, o teste começa logo após o login.';
  }
  if (
    code.includes('weak_password') ||
    lower.includes('password should be') ||
    lower.includes('password is too weak') ||
    lower.includes('weak password')
  ) {
    return 'A senha é muito fraca para o cadastro. Use pelo menos 6 caracteres, misturando letras e números.';
  }
  if (
    code.includes('invalid_email') ||
    lower.includes('invalid email') ||
    lower.includes('unable to validate email')
  ) {
    return 'Esse e-mail não parece válido. Confira se digitou certinho (ex.: voce@exemplo.com) e tente de novo.';
  }
  if (code.includes('signup_disabled') || lower.includes('signups not allowed')) {
    return 'O cadastro de novas contas está pausado neste momento. Fale com nosso time no WhatsApp que a gente ativa seu teste.';
  }
  if (lower.includes('captcha')) {
    return 'A verificação de segurança do cadastro não passou. Atualize a página e tente novamente.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed')
  ) {
    return 'Não conseguimos falar com o servidor agora (parece falha de conexão). Confira sua internet e tente de novo.';
  }
  if (message) {
    return `Não foi possível criar sua conta: ${message}. Tente novamente ou fale com nosso time no WhatsApp.`;
  }
  return 'Não foi possível criar sua conta agora. Tente novamente em alguns instantes ou fale com nosso time no WhatsApp.';
}
