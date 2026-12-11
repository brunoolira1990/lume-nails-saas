// Rota serverless (Vercel) que avisa o Bruno no celular, via ntfy.sh,
// a cada novo cadastro de estúdio no Lume.
//
// O tópico do ntfy é secreto e vive só na variável de ambiente
// NTFY_SIGNUP_TOPIC do servidor — nunca vai para o bundle do navegador.
// Sem a variável, a rota responde 503 e o cadastro segue normalmente
// (o disparo no frontend é fire-and-forget).
//
// Por que não webhook do Supabase: exigiria trigger no banco + segredo
// compartilhado e uma migração; o cadastro já passa pelo frontend logo
// após a RPC start_trial confirmar, então disparar daqui é simples,
// sem custo e sem tocar no banco. O risco aceito é alguém forjar um
// POST direto nesta rota — mitigado com validação estrita de campos,
// allowlists e rate-limit básico por IP. O pior caso é uma notificação
// falsa no celular do Bruno; nenhum dado vaza.

const PLAN_LABELS = {
  basico: 'Básico (R$ 49/mês)',
  pro: 'Pro (R$ 89/mês)',
  premium: 'Premium (R$ 149/mês)',
  personalizado: 'Personalizado (sob consulta)',
};

const SEGMENT_LABELS = {
  unhas: 'Unhas / manicure',
  sobrancelha: 'Sobrancelha',
  estetica_facial: 'Estética facial / limpeza de pele',
  cilios: 'Cílios',
  depilacao: 'Depilação',
  massagem: 'Massagem / bem-estar',
  cabelo: 'Cabelo',
  maquiagem: 'Maquiagem',
  varios: 'Vários serviços de beleza',
  outro: 'Outro',
};

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/** Normaliza o WhatsApp para dígitos com DDI 55 (formato do wa.me). */
export function normalizeWhatsApp(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return digits;
  return null;
}

/**
 * Valida o payload do cadastro. Retorna { ok: true, data } ou
 * { ok: false, error }. Só aceita os campos esperados, com allowlist
 * de plano/área e limites de tamanho — nada de e-mail ou senha aqui.
 */
export function validateSignupPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'payload inválido' };
  }

  const studioName = cleanText(body.studioName, 80);
  const ownerName = cleanText(body.ownerName, 80);
  const plan = cleanText(body.plan, 20).toLowerCase();
  const segment = cleanText(body.segment, 30).toLowerCase();
  const whatsapp = normalizeWhatsApp(body.phone);

  if (studioName.length < 2) return { ok: false, error: 'nome do estúdio inválido' };
  if (!whatsapp) return { ok: false, error: 'whatsapp inválido' };
  if (!Object.prototype.hasOwnProperty.call(PLAN_LABELS, plan)) {
    return { ok: false, error: 'plano inválido' };
  }
  if (segment && !Object.prototype.hasOwnProperty.call(SEGMENT_LABELS, segment)) {
    return { ok: false, error: 'área inválida' };
  }

  return { ok: true, data: { studioName, ownerName, whatsapp, plan, segment } };
}

/** Monta a notificação do ntfy; toque abre a conversa no WhatsApp. */
export function buildNtfyNotification(data, topic) {
  const waUrl = `https://wa.me/${data.whatsapp}?text=${encodeURIComponent(
    `Oi${data.ownerName ? `, ${data.ownerName.split(' ')[0]}` : ''}! Aqui é o Bruno, do Lume. ` +
      `Vi que você começou o teste do ${data.studioName} — quer que eu te ajude a deixar a agenda pronta?`
  )}`;

  const lines = [
    `Estúdio: ${data.studioName}`,
    data.ownerName ? `Dona: ${data.ownerName}` : null,
    `Plano: ${PLAN_LABELS[data.plan]} — teste de 7 dias`,
    data.segment ? `Área: ${SEGMENT_LABELS[data.segment]}` : null,
    `WhatsApp: +${data.whatsapp}`,
    'Toque para chamar no WhatsApp.',
  ].filter(Boolean);

  return {
    topic,
    title: `Novo cadastro no Lume: ${data.studioName}`,
    message: lines.join('\n'),
    priority: 5,
    tags: ['tada', 'nail_care'],
    click: waUrl,
    actions: [{ action: 'view', label: 'Chamar no WhatsApp', url: waUrl }],
  };
}

// Rate-limit básico em memória (por instância da função): no máximo
// 10 avisos por IP por hora — cadastro legítimo é raro, spam não.
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const hitsByIp = new Map();

export function isRateLimited(ip, now = Date.now()) {
  const hits = (hitsByIp.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    hitsByIp.set(ip, hits);
    return true;
  }
  hits.push(now);
  hitsByIp.set(ip, hits);
  return false;
}

function isAllowedOrigin(req) {
  const origin = req.headers?.origin;
  if (!origin) return true; // sem Origin (ex.: teste local) — validação de campos segura
  try {
    const host = new URL(origin).hostname;
    return (
      host === 'lume-nails-saas.vercel.app' ||
      host.endsWith('.vercel.app') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'método não permitido' });
    return;
  }
  if (!isAllowedOrigin(req)) {
    res.status(403).json({ ok: false, error: 'origem não permitida' });
    return;
  }

  const ip =
    String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'desconhecido';
  if (isRateLimited(ip)) {
    res.status(429).json({ ok: false, error: 'muitas notificações' });
    return;
  }

  const topic = process.env.NTFY_SIGNUP_TOPIC?.trim();
  if (!topic) {
    console.warn('[notify-signup] NTFY_SIGNUP_TOPIC não configurada; aviso não enviado.');
    res.status(503).json({ ok: false, error: 'notificação não configurada' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }

  const validation = validateSignupPayload(body);
  if (!validation.ok) {
    res.status(400).json({ ok: false, error: validation.error });
    return;
  }

  try {
    const response = await fetch('https://ntfy.sh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildNtfyNotification(validation.data, topic)),
    });
    if (!response.ok) {
      console.error(`[notify-signup] ntfy respondeu ${response.status}`);
      res.status(502).json({ ok: false, error: 'falha ao publicar notificação' });
      return;
    }
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[notify-signup] erro ao publicar no ntfy:', error);
    res.status(502).json({ ok: false, error: 'falha ao publicar notificação' });
  }
}
