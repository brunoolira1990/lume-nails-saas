// Rota serverless (Vercel Cron) que avisa o Bruno no celular, via ntfy.sh,
// quando um teste grátis está vencendo: faltando 2 dias e no vencimento
// (último dia). Mesmo tópico secreto do aviso de cadastro
// (NTFY_SIGNUP_TOPIC) — o tópico nunca vai para o navegador.
//
// Ativação (uma vez, na Vercel — ver docs/avisos-trial-e-indicacao.md):
//   NTFY_SIGNUP_TOPIC          já existe (aviso de novo cadastro)
//   CRON_SECRET                segredo que a Vercel manda no header
//                              Authorization das chamadas de cron
//   SUPABASE_SERVICE_ROLE_KEY  chave service_role do projeto Supabase
//   SUPABASE_URL               URL do projeto (ou reaproveita VITE_SUPABASE_URL)
// O agendamento diário está em vercel.json ("crons": 12:00 UTC = 09:00 BRT).
// Sem as variáveis, a rota responde 503 e nada quebra no site.
//
// Dedupe: tabela trial_avisos (unique salon_id+tipo+trial_ends_at). A rota
// "reserva" o aviso inserindo a linha antes de publicar no ntfy; se o ntfy
// falhar, apaga a reserva para a próxima execução tentar de novo.

const PLAN_LABELS = {
  basico: 'Básico (R$ 49/mês)',
  pro: 'Pro (R$ 89/mês)',
  premium: 'Premium (R$ 149/mês)',
  personalizado: 'Personalizado (sob consulta)',
};

export function normalizeWhatsApp(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return digits;
  return null;
}

function saoPauloDateKey(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Dias de calendário (America/Sao_Paulo) até o último dia do teste. */
export function trialDaysRemaining(endsAt, now = new Date()) {
  const today = Date.parse(`${saoPauloDateKey(now)}T00:00:00Z`);
  const lastDay = Date.parse(`${saoPauloDateKey(endsAt)}T00:00:00Z`);
  if (!Number.isFinite(today) || !Number.isFinite(lastDay)) return null;
  return Math.round((lastDay - today) / 86_400_000);
}

function pick(row, keys) {
  for (const key of keys) {
    const value = row?.[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** Normaliza a linha de `salons` (grafias pt/en) para o aviso. */
export function normalizeTrialSalon(row) {
  const status = pick(row, ['status_assinatura', 'status']).toLowerCase();
  const endsAtRaw = pick(row, ['trial_ends_at']);
  const endsAt = endsAtRaw ? new Date(endsAtRaw) : null;
  return {
    id: String(row?.id ?? ''),
    name: pick(row, ['nome', 'name']) || 'Estúdio sem nome',
    plan: pick(row, ['plano', 'plano_assinatura', 'plan']).toLowerCase() || 'pro',
    status,
    endsAt: endsAt && !Number.isNaN(endsAt.getTime()) ? endsAt : null,
    whatsapp: normalizeWhatsApp(pick(row, ['telefone', 'whatsapp', 'celular', 'phone'])),
  };
}

/**
 * Qual aviso cabe agora: 'faltam_2_dias' quando faltam exatamente 2 dias,
 * 'vencimento' no último dia (e, se o cron falhou um dia, até 36h depois
 * do fim). Fora disso, null. Só estúdio ainda em trial.
 */
export function trialAlertKind(salon, now = new Date()) {
  if (!salon || salon.status !== 'trial' || !salon.endsAt) return null;
  const days = trialDaysRemaining(salon.endsAt, now);
  if (days === 2) return 'faltam_2_dias';
  if (days === 0) return 'vencimento';
  const msSinceEnd = now.getTime() - salon.endsAt.getTime();
  if (msSinceEnd > 0 && msSinceEnd <= 36 * 60 * 60 * 1000) return 'vencimento';
  return null;
}

export function buildTrialNtfyNotification(salon, kind, topic) {
  const planLabel = PLAN_LABELS[salon.plan] ?? salon.plan;
  const endLabel = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(salon.endsAt);
  const title =
    kind === 'faltam_2_dias'
      ? `Teste vencendo em 2 dias: ${salon.name}`
      : `Teste vencendo hoje: ${salon.name}`;
  const lines = [
    `Estúdio: ${salon.name}`,
    `Plano em teste: ${planLabel}`,
    `Teste até: ${endLabel}`,
    salon.whatsapp ? `WhatsApp: +${salon.whatsapp}` : 'WhatsApp: não cadastrado',
    kind === 'faltam_2_dias'
      ? 'Faltam 2 dias: boa hora de chamar e ajudar a assinar.'
      : 'Último dia do teste: chamar hoje para não perder a cliente.',
  ];
  const waUrl = salon.whatsapp
    ? `https://wa.me/${salon.whatsapp}?text=${encodeURIComponent(
        `Oi! Aqui é o Bruno, do Lume. Seu teste do ${salon.name} está chegando ao fim — quer que eu te ajude a assinar e continuar com a agenda organizada?`
      )}`
    : null;
  return {
    topic,
    title,
    message: lines.join('\n'),
    priority: 5,
    tags: ['hourglass_flowing_sand'],
    ...(waUrl
      ? { click: waUrl, actions: [{ action: 'view', label: 'Chamar no WhatsApp', url: waUrl }] }
      : {}),
  };
}

async function supabaseRest(path, { method = 'GET', body, prefer } = {}, env) {
  const response = await fetch(`${env.supabaseUrl}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.serviceRoleKey,
      Authorization: `Bearer ${env.serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, data };
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'método não permitido' });
    return;
  }

  const topic = process.env.NTFY_SIGNUP_TOPIC?.trim();
  const cronSecret = process.env.CRON_SECRET?.trim();
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  const missing = [
    !topic && 'NTFY_SIGNUP_TOPIC',
    !cronSecret && 'CRON_SECRET',
    !supabaseUrl && 'SUPABASE_URL',
    !serviceRoleKey && 'SUPABASE_SERVICE_ROLE_KEY',
  ].filter(Boolean);
  if (missing.length > 0) {
    console.warn(`[trial-alerts] variáveis ausentes: ${missing.join(', ')}`);
    res.status(503).json({ ok: false, error: 'avisos de trial não configurados', missing });
    return;
  }

  // Vercel Cron manda "Authorization: Bearer <CRON_SECRET>".
  const auth = String(req.headers?.authorization ?? '');
  if (auth !== `Bearer ${cronSecret}`) {
    res.status(401).json({ ok: false, error: 'não autorizado' });
    return;
  }

  const env = { supabaseUrl, serviceRoleKey };
  const now = new Date();

  const list = await supabaseRest(
    'salons?select=*&trial_ends_at=not.is.null&limit=500',
    {},
    env
  );
  if (!list.ok || !Array.isArray(list.data)) {
    console.error(`[trial-alerts] falha ao listar salons (${list.status})`);
    res.status(502).json({ ok: false, error: 'falha ao consultar estúdios em teste' });
    return;
  }

  const sent = [];
  const skipped = [];
  const failed = [];

  for (const row of list.data) {
    const salon = normalizeTrialSalon(row);
    const kind = trialAlertKind(salon, now);
    if (!kind || !salon.id) continue;

    // Reserva (dedupe): unique salon_id+tipo+trial_ends_at.
    const claim = await supabaseRest(
      'trial_avisos',
      {
        method: 'POST',
        body: {
          salon_id: salon.id,
          tipo: kind,
          trial_ends_at: salon.endsAt.toISOString(),
        },
        prefer: 'return=representation',
      },
      env
    );
    if (!claim.ok) {
      // 409 = já avisado; outro erro também não deve travar os demais.
      skipped.push({ salon: salon.name, kind, status: claim.status });
      continue;
    }
    const claimId = Array.isArray(claim.data) ? claim.data[0]?.id : null;

    try {
      const response = await fetch('https://ntfy.sh/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildTrialNtfyNotification(salon, kind, topic)),
      });
      if (!response.ok) throw new Error(`ntfy respondeu ${response.status}`);
      sent.push({ salon: salon.name, kind });
    } catch (error) {
      console.error(`[trial-alerts] ntfy falhou para ${salon.name}:`, error);
      failed.push({ salon: salon.name, kind });
      // Libera a reserva para a próxima execução tentar de novo.
      if (claimId) {
        await supabaseRest(`trial_avisos?id=eq.${encodeURIComponent(claimId)}`, {
          method: 'DELETE',
        }, env).catch(() => {});
      }
    }
  }

  res.status(200).json({ ok: true, sent, skipped, failed });
}
