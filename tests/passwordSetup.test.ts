import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanAuthParamsFromUrl,
  friendlyPasswordSetupError,
  isAuthLinkError,
  parseAuthLink,
  validateNewPassword,
} from '../src/lib/passwordSetup.ts';

test('detecta link de convite no hash do Supabase', () => {
  const info = parseAuthLink('#access_token=abc&refresh_token=def&type=invite', '');
  assert.equal(info?.kind, 'invite');
  assert.equal(info?.hasToken, true);
  assert.equal(isAuthLinkError(info), false);
});

test('detecta link de recuperação no hash e na query', () => {
  assert.equal(parseAuthLink('#access_token=abc&type=recovery', '')?.kind, 'recovery');
  assert.equal(parseAuthLink('', '?code=xyz&type=recovery')?.kind, 'recovery');
});

test('detecta link expirado com erro e sem tipo', () => {
  const info = parseAuthLink(
    '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    ''
  );
  assert.equal(info?.kind, null);
  assert.equal(info?.errorCode, 'otp_expired');
  assert.equal(isAuthLinkError(info), true);
});

test('navegação normal não é link de auth', () => {
  assert.equal(parseAuthLink('', '?p=manicure'), null);
  assert.equal(parseAuthLink('#funcionalidades', ''), null);
  assert.equal(parseAuthLink('', ''), null);
});

test('limpa tokens da URL preservando o restante', () => {
  const cleaned = cleanAuthParamsFromUrl(
    'https://lume-nails-saas.vercel.app/?p=manicure#access_token=abc&refresh_token=def&type=invite'
  );
  assert.equal(cleaned, 'https://lume-nails-saas.vercel.app/?p=manicure');
  const cleanedSearch = cleanAuthParamsFromUrl(
    'https://lume-nails-saas.vercel.app/?p=admin&code=xyz&type=recovery'
  );
  assert.equal(cleanedSearch, 'https://lume-nails-saas.vercel.app/?p=admin');
});

test('valida nova senha', () => {
  assert.match(validateNewPassword('', '') ?? '', /Digite/);
  assert.match(validateNewPassword('abc123', 'abc123') ?? '', /pelo menos 8/);
  assert.match(validateNewPassword('abcdefgh', 'abcdefgh') ?? '', /letras e números/);
  assert.match(validateNewPassword('abcd1234', '') ?? '', /Confirme/);
  assert.match(validateNewPassword('abcd1234', 'abcd1235') ?? '', /não são iguais/);
  assert.equal(validateNewPassword('abcd1234', 'abcd1234'), null);
});

test('erro de link expirado orienta pedir novo link', () => {
  assert.match(
    friendlyPasswordSetupError({ code: 'otp_expired', message: 'expired' }, 'invite'),
    /convite expirou/
  );
  assert.match(
    friendlyPasswordSetupError({ status: 401, message: 'unauthorized' }, 'recovery'),
    /novo link/
  );
  assert.match(
    friendlyPasswordSetupError({ code: 'weak_password', message: 'weak' }, 'recovery'),
    /muito fraca/
  );
});
