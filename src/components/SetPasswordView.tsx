import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  friendlyPasswordSetupError,
  validateNewPassword,
  type PasswordSetupKind,
} from '../lib/passwordSetup';

export interface SetPasswordViewProps {
  kind: PasswordSetupKind | null;
  /** E-mail da sessão criada pelo link (convite/recuperação). */
  email?: string | null;
  /** Sessão ainda sendo validada pelo Supabase. */
  isSessionLoading: boolean;
  /** Existe sessão válida para definir a senha. */
  hasSession: boolean;
  /** O link já chegou com erro (expirado/inválido). */
  linkHasError: boolean;
  onSubmit: (password: string) => Promise<{ error: unknown }>;
  onRequestNewLink: (email: string) => Promise<{ error: unknown }>;
  onContinue: () => void;
  onBackToLogin: () => void;
}

/**
 * Tela "Definir sua senha" para links de convite (invite) e de
 * recuperação (recovery) do Supabase Auth. Sem ela, quem clica no
 * convite cai na landing/painel e nunca cria a senha.
 */
export const SetPasswordView: React.FC<SetPasswordViewProps> = ({
  kind,
  email,
  isSessionLoading,
  hasSession,
  linkHasError,
  onSubmit,
  onRequestNewLink,
  onContinue,
  onBackToLogin,
}) => {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [resetEmail, setResetEmail] = useState(email ?? '');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState('');

  const isInvite = kind === 'invite';
  const linkInvalid = linkHasError || (!isSessionLoading && !hasSession);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateNewPassword(password, confirmation);
    if (validation) {
      setErrorMessage(validation);
      return;
    }
    setErrorMessage('');
    setLoading(true);
    try {
      const { error } = await onSubmit(password);
      if (error) {
        setErrorMessage(friendlyPasswordSetupError(error as never, kind));
        return;
      }
      setDone(true);
    } catch (err) {
      setErrorMessage(friendlyPasswordSetupError(err as never, kind));
    } finally {
      setLoading(false);
    }
  };

  const handleRequestNewLink = async (event: React.FormEvent) => {
    event.preventDefault();
    const target = resetEmail.trim();
    if (!target || !target.includes('@')) {
      setResetError('Digite o e-mail da sua conta para receber um novo link.');
      return;
    }
    setResetError('');
    setResetLoading(true);
    try {
      const { error } = await onRequestNewLink(target);
      if (error) {
        setResetError(friendlyPasswordSetupError(error as never, 'recovery'));
        return;
      }
      setResetSent(true);
    } catch (err) {
      setResetError(friendlyPasswordSetupError(err as never, 'recovery'));
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] font-sans text-stone-800">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-12">
        <BrandLogo size="md" />
        <div className="relative mt-6 w-full overflow-hidden rounded-3xl border border-[#E3DFFD]/80 bg-white p-6 shadow-xl sm:p-8">
          <div className="absolute left-0 right-0 top-0 h-2 bg-gradient-to-r from-[#8B5CF6] via-[#A78BFA] to-[#D97706]" />

          {done ? (
            <div className="pt-2 text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h1 className="text-2xl font-bold text-stone-900">Senha definida!</h1>
              <p className="mt-2 text-sm leading-relaxed text-stone-600">
                Pronto{email ? `, ${email}` : ''}. Da próxima vez é só entrar com seu
                e-mail e essa senha.
              </p>
              <button
                type="button"
                onClick={onContinue}
                className="mt-6 w-full rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] py-3 text-sm font-bold text-white shadow-md shadow-[#8b5cf6]/30 transition-all hover:from-[#7C3AED] hover:to-[#6D28D9] active:scale-[0.98]"
              >
                Continuar para o painel
              </button>
            </div>
          ) : isSessionLoading && !hasSession && !linkHasError ? (
            <div className="py-8 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#8B5CF6]" />
              <p className="mt-4 text-sm text-stone-600">Validando seu link...</p>
            </div>
          ) : linkInvalid ? (
            <div className="pt-2">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-600">
                <AlertCircle className="h-8 w-8" />
              </div>
              <h1 className="text-center text-2xl font-bold text-stone-900">
                Este link não vale mais
              </h1>
              <p className="mt-2 text-center text-sm leading-relaxed text-stone-600">
                {isInvite
                  ? 'O link de convite expirou ou já foi usado. Peça um novo convite ou receba um link para definir sua senha pelo e-mail aqui embaixo.'
                  : 'O link de recuperação expirou ou já foi usado. Peça um novo link aqui embaixo.'}
              </p>

              {resetSent ? (
                <div
                  role="status"
                  className="mt-6 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm leading-relaxed text-emerald-800"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Se esse e-mail tiver conta no Lume, o novo link já está a caminho.
                    Confira a caixa de entrada e o spam.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleRequestNewLink} className="mt-6 space-y-4">
                  {resetError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-relaxed text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{resetError}</span>
                    </div>
                  )}
                  <div>
                    <label htmlFor="reset-email" className="mb-1 block text-xs font-semibold text-stone-700">
                      E-mail da conta
                    </label>
                    <input
                      id="reset-email"
                      type="email"
                      autoComplete="email"
                      value={resetEmail}
                      onChange={(event) => setResetEmail(event.target.value)}
                      placeholder="voce@exemplo.com"
                      className="w-full rounded-xl border border-stone-200 px-4 py-2.5 text-sm outline-hidden focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetLoading}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] py-3 text-sm font-bold text-white shadow-md shadow-[#8b5cf6]/30 transition-all hover:from-[#7C3AED] hover:to-[#6D28D9] active:scale-[0.98] disabled:opacity-50"
                  >
                    {resetLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Mail className="h-4 w-4" />
                    )}
                    Receber novo link
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="pt-2">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#C4B5FD]/60 bg-[#F5F3FF] text-[#8B5CF6]">
                <KeyRound className="h-8 w-8" />
              </div>
              <h1 className="text-center text-2xl font-bold text-stone-900">
                {isInvite ? 'Defina sua senha' : 'Crie uma nova senha'}
              </h1>
              <p className="mt-2 text-center text-sm leading-relaxed text-stone-600">
                {isInvite
                  ? 'Seu convite foi aceito. Agora crie a senha que você vai usar para entrar no Lume.'
                  : 'Escolha uma nova senha para voltar a entrar no Lume.'}
                {email ? (
                  <>
                    {' '}
                    Conta: <strong className="text-stone-800">{email}</strong>
                  </>
                ) : null}
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {errorMessage && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-relaxed text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="new-password" className="mb-1 block text-xs font-semibold text-stone-700">
                    Nova senha
                  </label>
                  <div className="relative">
                    <input
                      id="new-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      autoFocus
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Mínimo 8 caracteres, letras e números"
                      className="w-full rounded-xl border border-stone-200 px-4 py-2.5 pr-11 text-sm outline-hidden focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirm-password" className="mb-1 block text-xs font-semibold text-stone-700">
                    Confirmar nova senha
                  </label>
                  <input
                    id="confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    placeholder="Repita a senha"
                    className="w-full rounded-xl border border-stone-200 px-4 py-2.5 text-sm outline-hidden focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#7C3AED] py-3 text-sm font-bold text-white shadow-md shadow-[#8b5cf6]/30 transition-all hover:from-[#7C3AED] hover:to-[#6D28D9] active:scale-[0.98] disabled:opacity-50"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {loading ? 'Salvando...' : 'Definir senha e entrar'}
                </button>
              </form>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onBackToLogin}
          className="mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 transition-colors hover:text-stone-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para o login
        </button>
      </div>
    </div>
  );
};
