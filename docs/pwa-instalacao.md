# Lume como app instalável (PWA) — sem Play Store / App Store

O Lume vira um app na tela inicial do celular direto pelo link, sem loja de
aplicativos, sem custo e sem aprovação. Funciona no Android e no iPhone.

## Como a pessoa instala

**Android (Chrome):** abrir o link do Lume → aparece o convite
"Instale o Lume no seu celular" → tocar em **Instalar o Lume** → confirmar.
Também funciona pelo menu ⋮ do Chrome → **Instalar app**.

**iPhone (Safari):** abrir o link no Safari → tocar em **Compartilhar** →
**Adicionar à Tela de Início** → **Adicionar**. (No iPhone precisa ser pelo
Safari; pelo Chrome do iOS não instala.)

Depois de instalado, o Lume abre em tela cheia pelo ícone, igual a um app.
Sem internet, abre a casca do sistema; os dados da agenda continuam vindo da
rede (nunca ficam cacheados no aparelho).

## Texto pronto para enviar às clientes/estúdios (WhatsApp)

> Oi! 💜 Agora o Lume vira um app no seu celular, sem precisar baixar de loja
> nenhuma. É só abrir este link: https://lume-nails-saas.vercel.app
>
> 📱 **Android:** vai aparecer um convite na tela — toca em "Instalar o Lume" e confirma.
> 🍎 **iPhone:** abre o link no Safari, toca em Compartilhar e depois em
> "Adicionar à Tela de Início".
>
> Pronto: o Lume fica com ícone na sua tela inicial e abre direto, igual app.
> Qualquer dúvida me chama aqui!

## O que foi integrado no código

- `public/manifest.webmanifest` — nome, cores e ícones do app
- `public/sw.js` — service worker: casca offline, navegação sempre atualizada,
  `/api/` e Supabase nunca cacheados
- `public/icons/` — ícones 192/512/maskable + apple-touch-icon (180)
- `src/components/InstallAppPrompt.tsx` — convite de instalação
  (Android: botão instalar; iPhone: passo a passo; some se já instalado ou
  dispensado por 14 dias)
- `index.html` — manifest, theme-color e metas Apple
- `src/main.tsx` — registro do service worker (só em produção) + convite
- `tests/pwa.test.ts` — testes do manifest, service worker e ligações

## Publicação

Nada foi publicado ainda. Para ir ao ar: commit + push na `main`
(a Vercel publica sozinha). Depois, testar abrindo o link num Android e num
iPhone reais.
