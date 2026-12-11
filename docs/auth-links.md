# Links de convite e recuperação de senha (Supabase Auth)

O app trata os retornos `type=invite` e `type=recovery` na tela
"Definir sua senha" (`src/components/SetPasswordView.tsx`, detecção em
`src/lib/passwordSetup.ts`). Para os links chegarem na URL certa, o painel
do Supabase (Authentication > URL Configuration) precisa estar assim:

- **Site URL:** `https://lume-nails-saas.vercel.app`
- **Redirect URLs:**
  - `https://lume-nails-saas.vercel.app/**`
  - `http://localhost:3000/**` (desenvolvimento)
  - `http://127.0.0.1:3000/**` (desenvolvimento)

Convite (Authentication > Users > Invite user) usa a Site URL.
"Esqueci minha senha" no app pede recuperação com
`redirectTo = <origem do site>/`, que precisa estar na lista acima.

Se o link expirar, a própria tela oferece "Receber novo link"
(recuperação pelo e-mail) e o convite pode ser reenviado pelo painel.
