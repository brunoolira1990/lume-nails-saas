// Supabase Edge Function — "Criar conta" do Painel Admin (superadmin).
//
// O plano Personalizado não tem checkout nem teste direto pelo site: quem
// cria a conta é o superadmin. Esta função:
//   1. Valida o chamador (JWT + role superadmin, mesma regra do app).
//   2. Recusa e-mail já cadastrado (Auth ou salão existente).
//   3. Cria o usuário no Supabase Auth por convite (generateLink type
//      'invite') — o link cai na tela "Definir sua senha" do app
//      (ver docs/auth-links.md). O convite NÃO vai por e-mail: o link é
//      devolvido para o admin enviar pelo WhatsApp, que é o canal da
//      venda sob consulta.
//   4. Cria o salão em teste (status 'trial', plano escolhido, fim do
//      teste no fim do dia de hoje + N dias em America/Sao_Paulo — mesma
//      regra do RPC start_trial) e o perfil da dona (role 'owner').
//      A unidade principal e a profissional padrão nascem pelo trigger
//      `trg_salons_default_team` (migração 20261218) — nada a duplicar.
//   5. Devolve os dados criados + a mensagem de WhatsApp pronta (com o
//      link de acesso) para o admin copiar/enviar.
//
// Body JSON: { studioName, ownerName, email, whatsapp, plan, trialDays }
//   plan: 'basico' | 'pro' | 'premium' | 'personalizado' (padrão personalizado)
//   trialDays: inteiro 1..90 (padrão 7)
//
// Secrets: SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (injetados pelo
// Supabase); APP_URL opcional (destino do link de convite — padrão é a
// URL de produção do app).

import {
  createClient,
  type SupabaseClient,
} from 'npm:@supabase/supabase-js@2';

const DEFAULT_APP_URL = 'https://lume-nails-saas.vercel.app';
const TRIAL_TIME_ZONE = 'America/Sao_Paulo';

const PLANS = ['basico', 'pro', 'premium', 'personalizado'] as const;
type PlanId = (typeof PLANS)[number];

const PLAN_LABELS: Record<PlanId, string> = {
  basico: 'Básico',
  pro: 'Pro',
  premium: 'Premium',
  personalizado: 'Personalizado',
};

const DEFAULT_PLAN: PlanId = 'personalizado';
const DEFAULT_TRIAL_DAYS = 7;
const MIN_TRIAL_DAYS = 1;
const MAX_TRIAL_DAYS = 90;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS_HEADERS },
  });
}

/**
 * Valida o chamador: JWT emitido pelo Supabase + perfil superadmin.
 * Mesma regra de `assertSuperadmin` da função asaas-payment-links.
 */
async function assertSuperadmin(
  admin: SupabaseClient,
  authorization: string | null
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const token = authorization?.replace(/^Bearer\s+/i, '').trim() ?? '';
  if (!token) {
    return { ok: false, status: 401, error: 'missing_authorization' };
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return { ok: false, status: 401, error: 'invalid_session' };
  }

  const metadataRole = (data.user.app_metadata as Record<string, unknown> | undefined)?.role;
  if (metadataRole === 'superadmin') {
    return { ok: true };
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profileError) {
    console.warn(`Aviso: não foi possível ler profiles (${profileError.message}).`);
  }

  if (profile?.role === 'superadmin') {
    return { ok: true };
  }

  return { ok: false, status: 403, error: 'forbidden' };
}

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

interface CreateSalonInput {
  studioName: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  plan: PlanId;
  trialDays: number;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseInput(body: Record<string, unknown>): CreateSalonInput | { error: string } {
  const studioName = asText(body.studioName);
  const ownerName = asText(body.ownerName);
  const email = asText(body.email).toLowerCase();
  const whatsapp = asText(body.whatsapp);

  if (studioName.length < 2) return { error: 'Informe o nome do estúdio.' };
  if (ownerName.length < 2) return { error: 'Informe o nome da responsável pelo estúdio.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { error: 'Informe um e-mail válido — é com ele que a responsável define a senha e entra no painel.' };
  }
  const digits = whatsapp.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) {
    return { error: 'Informe o WhatsApp da responsável com DDD.' };
  }

  const planRaw = asText(body.plan).toLowerCase();
  const plan = (PLANS as readonly string[]).includes(planRaw)
    ? (planRaw as PlanId)
    : DEFAULT_PLAN;

  let trialDays = DEFAULT_TRIAL_DAYS;
  if (body.trialDays !== undefined && body.trialDays !== null && body.trialDays !== '') {
    const parsed = Number(body.trialDays);
    if (!Number.isInteger(parsed) || parsed < MIN_TRIAL_DAYS || parsed > MAX_TRIAL_DAYS) {
      return {
        error: `Os dias de teste precisam ser um número inteiro entre ${MIN_TRIAL_DAYS} e ${MAX_TRIAL_DAYS}.`,
      };
    }
    trialDays = parsed;
  }

  return { studioName, ownerName, email, whatsapp, plan, trialDays };
}

// ---------------------------------------------------------------------------
// Fim do teste — mesma regra do RPC start_trial e de src/lib/trial.ts:
// 23:59:59 (America/Sao_Paulo) do dia de hoje em São Paulo + N dias.
// ---------------------------------------------------------------------------

function saoPauloDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TRIAL_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function saoPauloOffsetMs(date: Date): number {
  const inSaoPaulo = new Date(date.toLocaleString('en-US', { timeZone: TRIAL_TIME_ZONE }));
  const inUtc = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
  return inSaoPaulo.getTime() - inUtc.getTime();
}

function computeTrialEndsAt(trialDays: number, now: Date): Date {
  const todayKey = saoPauloDateKey(now);
  const endDate = new Date(`${todayKey}T00:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() + trialDays);
  const endKey = endDate.toISOString().slice(0, 10);
  const wallClockAsUtc = new Date(`${endKey}T23:59:59Z`);
  const firstPass = new Date(wallClockAsUtc.getTime() - saoPauloOffsetMs(wallClockAsUtc));
  return new Date(wallClockAsUtc.getTime() - saoPauloOffsetMs(firstPass));
}

function formatTrialEndDate(endsAt: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TRIAL_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(endsAt);
}

// ---------------------------------------------------------------------------
// Slug — espelha public.lume_slugify (minúsculo, sem acento, hífens).
// ---------------------------------------------------------------------------

function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // (faixa U+0300–U+036F: marcas diacríticas removidas após o NFD)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'estudio';
}

function whatsAppWaNumber(value: string): string {
  const digits = value.replace(/\D/g, '');
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

function buildWhatsAppMessage(input: {
  ownerName: string;
  studioName: string;
  plan: PlanId;
  trialDays: number;
  trialEndsAt: Date;
  accessLink: string;
}): string {
  const firstName = input.ownerName.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName ? `Olá, ${firstName}!` : 'Olá!';
  const daysLabel =
    input.trialDays === 1 ? '1 dia de teste' : `${input.trialDays} dias de teste`;
  return [
    `${greeting} 💜 Aqui é do Lume Nails.`,
    '',
    `Criei a conta do ${input.studioName} no plano ${PLAN_LABELS[input.plan]} e liberei ${daysLabel} para você conhecer o sistema — seu teste vai até ${formatTrialEndDate(input.trialEndsAt)}.`,
    '',
    'Para entrar e definir sua senha, é só abrir este link:',
    input.accessLink,
    '',
    'Depois de definir a senha, você entra com o seu e-mail e já pode cadastrar seus serviços, suas unidades e sua equipe. Qualquer dúvida, me chama por aqui!',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Duplicidade de e-mail
// ---------------------------------------------------------------------------

async function emailAlreadyRegistered(
  admin: SupabaseClient,
  email: string
): Promise<boolean> {
  const target = email.toLowerCase();

  // Conta de acesso (Supabase Auth) com este e-mail?
  const perPage = 200;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`Falha ao consultar usuários: ${error.message}`);
    const users = data?.users ?? [];
    if (users.some((user) => (user.email ?? '').toLowerCase() === target)) {
      return true;
    }
    if (users.length < perPage) break;
  }

  // Salão com este e-mail de contato (conta recriada, convite antigo...)?
  // select('*') porque a grafia das colunas varia (email_contato/email) —
  // a comparação é feita aqui, nas duas grafias.
  const { data: salons, error: salonsError } = await admin.from('salons').select('*');
  if (salonsError) throw new Error(`Falha ao consultar salões: ${salonsError.message}`);
  return (salons ?? []).some((row) => {
    const record = row as Record<string, unknown>;
    const contact = typeof record.email_contato === 'string' ? record.email_contato : '';
    const plain = typeof record.email === 'string' ? record.email : '';
    return contact.toLowerCase() === target || plain.toLowerCase() === target;
  });
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY ausentes.');
    return json({ error: 'server_misconfigured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const auth = await assertSuperadmin(admin, req.headers.get('authorization'));
  if (!auth.ok) {
    return json({ error: auth.error }, auth.status);
  }

  let rawBody: Record<string, unknown>;
  try {
    rawBody = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid_json', message: 'Corpo da requisição inválido.' }, 400);
  }

  const parsed = parseInput(rawBody ?? {});
  if ('error' in parsed) {
    return json({ error: 'invalid_input', message: parsed.error }, 400);
  }
  const input = parsed;

  const duplicateMessage =
    'Este e-mail já está cadastrado no Lume Nails. Confira se a conta já não foi criada — se a responsável esqueceu a senha, use "Redefinir senha" na lista de salões.';
  try {
    if (await emailAlreadyRegistered(admin, input.email)) {
      return json({ error: 'email_already_registered', message: duplicateMessage }, 409);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erro desconhecido';
    console.error(`admin-create-salon: ${message}`);
    return json({ error: 'duplicate_check_failed', message }, 500);
  }

  // 1) Usuário por convite: generateLink cria a conta e devolve o link de
  //    acesso (o e-mail de convite não é enviado — o link vai no WhatsApp).
  const appUrl = (Deno.env.get('APP_URL') ?? DEFAULT_APP_URL).replace(/\/+$/, '');
  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'invite',
    email: input.email,
    options: {
      data: { nome: input.ownerName, nomeEstudio: input.studioName },
      redirectTo: `${appUrl}/`,
    },
  });

  if (linkError || !linkData?.user) {
    const message = linkError?.message ?? 'O Supabase não criou o convite.';
    if (/already|registered|exists/i.test(message)) {
      return json({ error: 'email_already_registered', message: duplicateMessage }, 409);
    }
    console.error(`admin-create-salon: generateLink falhou: ${message}`);
    return json(
      { error: 'invite_failed', message: 'Não foi possível criar o convite de acesso. Tente novamente.' },
      500
    );
  }

  const user = linkData.user;
  const accessLink = linkData.properties?.action_link ?? '';
  if (!accessLink) {
    await admin.auth.admin.deleteUser(user.id).catch(() => undefined);
    return json(
      { error: 'invite_link_missing', message: 'O convite foi criado sem link de acesso. Tente novamente.' },
      500
    );
  }

  // 2) Salão em teste. O payload traz as duas grafias das colunas (pt/en),
  //    filtradas pelas colunas reais da tabela — mesmo truque do RPC
  //    start_trial com lume_filter_payload.
  const now = new Date();
  const trialEndsAt = computeTrialEndsAt(input.trialDays, now);
  const salonId = crypto.randomUUID();

  const { data: sampleRows } = await admin.from('salons').select('*').limit(1);
  const knownColumns =
    sampleRows && sampleRows.length > 0
      ? new Set(Object.keys(sampleRows[0] as Record<string, unknown>))
      : null;

  const fullPayload: Record<string, unknown> = {
    id: salonId,
    slug: slugify(input.studioName),
    nome: input.studioName,
    name: input.studioName,
    owner_id: user.id,
    proprietario_id: user.id,
    email_contato: input.email,
    email: input.email,
    telefone: input.whatsapp,
    whatsapp: input.whatsapp,
    celular: input.whatsapp,
    phone: input.whatsapp,
    plano: input.plan,
    plano_assinatura: input.plan,
    plan: input.plan,
    status_assinatura: 'trial',
    status: 'trial',
    trial_started_at: now.toISOString(),
    trial_ends_at: trialEndsAt.toISOString(),
    segmento: null,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
    criado_em: now.toISOString(),
  };

  const payload = knownColumns
    ? Object.fromEntries(
        Object.entries(fullPayload).filter(([key]) => knownColumns.has(key))
      )
    : Object.fromEntries(
        Object.entries(fullPayload).filter(([key]) =>
          [
            'id', 'slug', 'nome', 'email_contato', 'telefone', 'plano',
            'status_assinatura', 'owner_id', 'trial_started_at',
            'trial_ends_at', 'created_at', 'updated_at',
          ].includes(key)
        )
      );

  const slugBase = slugify(input.studioName);
  let createdSlug = '';
  let lastInsertError = '';
  for (let attempt = 1; attempt <= 20 && !createdSlug; attempt++) {
    const slug = attempt === 1 ? slugBase : `${slugBase}-${attempt}`;
    const { error: insertError } = await admin
      .from('salons')
      .insert({ ...payload, slug });

    if (!insertError) {
      createdSlug = slug;
      break;
    }
    if (insertError.code === '23505') {
      lastInsertError = insertError.message;
      continue; // slug em uso: tenta o próximo sufixo
    }
    lastInsertError = insertError.message;
    break;
  }

  if (!createdSlug) {
    await admin.auth.admin.deleteUser(user.id).catch(() => undefined);
    console.error(`admin-create-salon: insert em salons falhou: ${lastInsertError}`);
    return json(
      { error: 'salon_create_failed', message: 'Não foi possível criar o salão. Tente novamente.' },
      500
    );
  }

  // 3) Perfil da dona ligado ao salão (a unidade principal e a
  //    profissional padrão já nasceram pelo trigger do insert acima).
  const { error: profileError } = await admin
    .from('profiles')
    .upsert(
      { id: user.id, salon_id: salonId, role: 'owner' },
      { onConflict: 'id' }
    );

  if (profileError) {
    await admin.from('salons').delete().eq('id', salonId);
    await admin.auth.admin.deleteUser(user.id).catch(() => undefined);
    console.error(`admin-create-salon: insert em profiles falhou: ${profileError.message}`);
    return json(
      { error: 'profile_create_failed', message: 'Não foi possível concluir a criação da conta. Tente novamente.' },
      500
    );
  }

  const whatsappMessage = buildWhatsAppMessage({
    ownerName: input.ownerName,
    studioName: input.studioName,
    plan: input.plan,
    trialDays: input.trialDays,
    trialEndsAt,
    accessLink,
  });

  return json({
    ok: true,
    salon: {
      id: salonId,
      slug: createdSlug,
      nome: input.studioName,
      plano: input.plan,
      status: 'trial',
      trialEndsAt: trialEndsAt.toISOString(),
    },
    owner: {
      id: user.id,
      nome: input.ownerName,
      email: input.email,
      whatsapp: input.whatsapp,
    },
    accessLink,
    whatsappMessage,
    whatsappUrl: `https://wa.me/${whatsAppWaNumber(input.whatsapp)}?text=${encodeURIComponent(whatsappMessage)}`,
  });
});
