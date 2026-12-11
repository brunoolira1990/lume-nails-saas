import assert from 'node:assert/strict';
import { test } from 'node:test';
import { friendlySignUpError } from '../src/lib/authErrors';
import { ensureUuid, isUuid, newId } from '../src/lib/ids';

// mapServiceToDb/mapPublicServiceRow vivem em lib/supabase, que lê
// import.meta.env — nos testes puros exercitamos as regras equivalentes
// via ids/authErrors e a forma do payload é coberta pelo E2E SQL.

test('newId gera UUID (banco recusa id de texto)', () => {
  const id = newId();
  assert.equal(isUuid(id), true);
  assert.notEqual(newId(), id);
});

test('ensureUuid repara id local antigo e mantém UUID válido', () => {
  assert.equal(isUuid(ensureUuid('srv-fibra-2a68bf99')), true);
  const valid = '2a68bf99-3e7e-4e2d-87a3-34795d2c0a08';
  assert.equal(ensureUuid(valid), valid);
  assert.equal(isUuid('srv-fibra'), false);
  assert.equal(isUuid('cli-123456'), false);
});

test('cadastro: limite de e-mail mostra a causa real', () => {
  const msg = friendlySignUpError({
    message: 'email rate limit exceeded',
    code: 'over_email_send_rate_limit',
    status: 429,
  });
  assert.match(msg, /limitado|limite|Muitas tentativas/);
  assert.doesNotMatch(msg, /Confira o e-mail e a senha/);
});

test('cadastro: e-mail já cadastrado orienta entrar', () => {
  assert.match(
    friendlySignUpError({ message: 'User already registered' }),
    /já tem cadastro/
  );
  assert.match(
    friendlySignUpError({ message: 'x', code: 'user_already_exists' }),
    /já tem cadastro/
  );
});

test('cadastro: senha fraca e e-mail inválido têm mensagem própria', () => {
  assert.match(
    friendlySignUpError({ message: 'Password should be at least 6 characters' }),
    /senha/
  );
  assert.match(
    friendlySignUpError({ message: 'Unable to validate email address: invalid format' }),
    /e-mail não parece válido/
  );
});

test('cadastro: erro desconhecido mostra a causa original', () => {
  const msg = friendlySignUpError({ message: 'Database error saving new user' });
  assert.match(msg, /Database error saving new user/);
});
