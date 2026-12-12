# Avisos de trial vencendo + Indicação (ativação e operação)

## Publicação (ordem)

1. `npx supabase db push --remote` — aplica a migração
   `20261213000001_melhorias_portal_trial_indicacao.sql` (Meus Horários,
   portal por área, `trial_avisos`, `indicacoes`).
2. `git push origin main` — publica o frontend + a rota `/api/trial-alerts`
   e o cron diário do `vercel.json` (12:00 UTC = 09:00 em São Paulo).
3. Se as Edge Functions do Asaas forem redeployadas, publicar também:
   `npx supabase functions deploy asaas-webhook` e
   `npx supabase functions deploy asaas-payment-links`
   (correções: `PAYMENT_CONFIRMED` desbloqueia, estorno/chargeback suspende,
   superadmin não é rebaixado, sync confere valor/ciclo/status do link).

## Avisos de trial no celular (ntfy)

A rota `/api/trial-alerts` roda todo dia às 09:00 (BRT) pelo Vercel Cron e
manda push no **mesmo tópico** do aviso de novo cadastro quando um teste
está faltando 2 dias e no último dia, com estúdio, plano e WhatsApp
(toque abre a conversa). Sem duplicar: a tabela `trial_avisos` registra
cada aviso enviado.

Para ativar, conferir/criar na Vercel (Settings → Environment Variables,
Production) e redeployar:

| Variável | Valor |
| --- | --- |
| `NTFY_SIGNUP_TOPIC` | já existe (aviso de cadastro) — não compartilhar |
| `CRON_SECRET` | um segredo longo qualquer, criado por você |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role do projeto Supabase (Settings → API) — nunca no frontend |
| `SUPABASE_URL` | URL do projeto (se não existir, a rota usa `VITE_SUPABASE_URL`) |

Sem alguma variável a rota responde 503 listando o que falta, e o site
segue normal. Para testar na mão depois de configurar:

```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://lume-nails-saas.vercel.app/api/trial-alerts
```

A resposta lista `sent`/`skipped`/`failed` por estúdio.

## Indicação: 1 mês grátis para quem indicou

- A dona copia o link na aba **Indicação** do painel (`/?ref=LUME-XXXXXXXX`)
  e manda para outra profissional.
- Quem abre o link e cria o estúdio (teste ou assinatura) tem a indicação
  registrada automaticamente.
- Quando a indicada **assina um plano pago** (status vira `ativo`, via
  Asaas ou manual), a indicação aparece no Superadmin → **Indicações**
  como “recompensa pendente”.
- O mês grátis é **manual-assistido**: aplique o desconto/isenção da
  próxima cobrança na assinatura de quem indicou, direto no Asaas, e
  depois clique em “Marcar mês grátis aplicado”. Não há crédito
  automático porque o checkout é Payment Link recorrente do Asaas, sem
  cupom por cliente de forma segura.
- A indicante acompanha o status na aba Indicação do painel dela.

## Meus Horários / cancelamento (portal da cliente)

- A cliente digita o WhatsApp completo (com DDD) usado no agendamento;
  o banco devolve só os horários futuros dela naquele estúdio.
- Cancelamento online até **2 horas antes**; o horário volta a ficar
  livre na grade na hora. Faltando menos de 2h, o portal orienta falar
  com o estúdio no WhatsApp.
