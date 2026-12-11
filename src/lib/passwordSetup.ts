/**
 * Links de convite/recuperação do Supabase Auth.
 *
 * O Supabase redireciona para a Site URL com os tokens no hash
 * (#access_token=...&type=invite|recovery). O cliente do Supabase consome
 * esse hash para criar a sessão, mas o app precisa saber que a pessoa veio
 * de um convite/recuperação para mostrar a tela "Definir sua senha" —
 * sem isso, ela cai na landing/painel e nunca cria a senha.
 *
 * Por isso este módulo é importado ANTES do App em main.tsx: a captura do
 * link acontece antes de qualquer outro código (inclusive da criação do
 * cliente Supabase, que pode limpar o hash ao processar a sessão).
 */

export type PasswordSetupKind = 'invite' | 'recovery';

export interface AuthLinkInfo {
  /** invite = convite novo; recovery = esqueci minha senha; null = link com erro sem tipo. */
  kind: PasswordSetupKind | null;
  /** Código de erro devolvido pelo Supabase (ex.: otp_expired), se houver. */
  errorCode: string | null;
  /** Descrição do erro devolvida pelo Supabase, se houver. */
  errorDescription: string | null;
  /** O link trouxe token/código de sessão. */
  hasToken: boolean;
}

function paramsFrom(raw: string): URLSearchParams {
  return new URLSearchParams(raw.replace(/^[#?]/, ''));
}

/**
 * Lê o hash e a query da URL de retorno do Supabase Auth.
 * Retorna null quando não é um link de convite/recuperação/erro de auth
 * (navegação normal do site não é afetada).
 */
export function parseAuthLink(hash: string, search: string): AuthLinkInfo | null {
  const hashParams = paramsFrom(hash || '');
  const searchParams = paramsFrom(search || '');
  const get = (key: string) => hashParams.get(key) ?? searchParams.get(key);

  const rawType = (get('type') || '').toLowerCase();
  const kind: PasswordSetupKind | null =
    rawType === 'invite' ? 'invite' : rawType === 'recovery' ? 'recovery' : null;

  const errorCode = get('error_code') || get('error');
  const errorDescription = get('error_description');
  const hasToken = Boolean(
    get('access_token') || get('refresh_token') || get('code') || get('token_hash')
  );

  if (!kind && !errorCode && !errorDescription) return null;
  return { kind, errorCode, errorDescription, hasToken };
}

/** Link de auth capturado no carregamento da página (antes do Supabase limpar o hash). */
export const initialAuthLink: AuthLinkInfo | null =
  typeof window !== 'undefined'
    ? parseAuthLink(window.location.hash, window.location.search)
    : null;

const AUTH_PARAM_KEYS = [
  'access_token',
  'refresh_token',
  'expires_at',
  'expires_in',
  'token_type',
  'provider_token',
  'provider_refresh_token',
  'type',
  'code',
  'token_hash',
  'error',
  'error_code',
  'error_description',
];

/**
 * Remove os parâmetros de auth (tokens/erro) da URL, preservando o restante
 * (ex.: ?p=manicure). Só deve ser chamada DEPOIS que a sessão foi criada —
 * antes disso o cliente Supabase ainda precisa do hash para autenticar.
 */
export function cleanAuthParamsFromUrl(url: string): string {
  const parsed = new URL(url);
  const hashParams = paramsFrom(parsed.hash);
  const searchParams = parsed.searchParams;
  const hashHasAuth = AUTH_PARAM_KEYS.some((key) => hashParams.has(key));
  const searchHasAuth = AUTH_PARAM_KEYS.some((key) => searchParams.has(key));
  if (hashHasAuth) parsed.hash = '';
  if (searchHasAuth) {
    for (const key of AUTH_PARAM_KEYS) searchParams.delete(key);
  }
  return parsed.toString();
}

export const MIN_PASSWORD_LENGTH = 8;

/** Valida a nova senha. Retorna a mensagem de erro ou null se estiver ok. */
export function validateNewPassword(password: string, confirmation: string): string | null {
  if (!password) return 'Digite a nova senha.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Use letras e números na senha para ela ficar mais forte.';
  }
  if (!confirmation) return 'Confirme a nova senha.';
  if (password !== confirmation) return 'As senhas não são iguais. Confira e tente de novo.';
  return null;
}

export interface PasswordSetupErrorLike {
  message?: string;
  code?: string;
  status?: number;
}

/** Traduz o erro ao definir a senha para uma mensagem clara. */
export function friendlyPasswordSetupError(
  error: PasswordSetupErrorLike | null | undefined,
  kind: PasswordSetupKind | null
): string {
  const message = String(error?.message ?? '').trim();
  const code = String(error?.code ?? '').toLowerCase();
  const lower = message.toLowerCase();

  if (
    code.includes('otp_expired') ||
    code.includes('expired') ||
    lower.includes('expired') ||
    (lower.includes('invalid') && lower.includes('token')) ||
    error?.status === 401 ||
    error?.status === 403
  ) {
    return kind === 'invite'
      ? 'Este link de convite expirou ou já foi usado. Peça um novo convite ou use “Receber novo link” aqui embaixo para definir sua senha pelo e-mail.'
      : 'Este link expirou ou já foi usado. Peça um novo link de recuperação aqui embaixo.';
  }
  if (
    code.includes('weak_password') ||
    lower.includes('password should be') ||
    lower.includes('weak password') ||
    lower.includes('password is too weak')
  ) {
    return `A senha é muito fraca. Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres, misturando letras e números.`;
  }
  if (lower.includes('same password') || code.includes('same_password')) {
    return 'A nova senha precisa ser diferente da atual.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed')
  ) {
    return 'Não conseguimos falar com o servidor agora (parece falha de conexão). Confira sua internet e tente de novo.';
  }
  if (message) {
    return `Não foi possível definir a senha: ${message}. Tente novamente ou peça um novo link.`;
  }
  return 'Não foi possível definir a senha agora. Tente novamente ou peça um novo link.';
}

/** O link já chegou com erro (expirado/inválido) do Supabase. */
export function isAuthLinkError(info: AuthLinkInfo | null): boolean {
  return Boolean(info && (info.errorCode || info.errorDescription));
}
