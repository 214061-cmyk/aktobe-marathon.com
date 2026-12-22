import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

export function hashVolunteerPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyVolunteerPassword(password, storedHash) {
  if (!storedHash || !String(storedHash).startsWith('scrypt$')) return false;
  const parts = String(storedHash).split('$');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function getExpoTokenSecret() {
  return (
    process.env.EXPO_TOKEN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'aktobe-expo-local-dev-secret'
  );
}

export function signVolunteerToken(volunteer) {
  const payload = {
    id: volunteer.id,
    username: volunteer.username,
    displayName: volunteer.display_name || volunteer.username,
    exp: Date.now() + 24 * 60 * 60 * 1000
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getExpoTokenSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyVolunteerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  const token = String(authHeader).startsWith('Bearer ')
    ? String(authHeader).slice(7).trim()
    : '';
  if (!token || !token.includes('.')) {
    return { status: 401, error: 'Требуется авторизация волонтёра.' };
  }
  const [payloadB64, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getExpoTokenSecret())
    .update(payloadB64)
    .digest('base64url');
  if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return { status: 401, error: 'Недействительный токен волонтёра.' };
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload?.username || !payload?.exp || payload.exp < Date.now()) {
      return { status: 401, error: 'Сессия волонтёра истекла. Войдите снова.' };
    }
    return { status: 200, volunteer: payload };
  } catch {
    return { status: 401, error: 'Некорректный токен сессии.' };
  }
}

export function getSupabaseEnv() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

export function getServerSupabaseClient() {
  const { url, anonKey, serviceRoleKey } = getSupabaseEnv();
  if (!url || (!serviceRoleKey && !anonKey)) {
    throw new Error('Supabase environment variables are not configured on the server.');
  }
  if (!serviceRoleKey) {
    console.warn('[security] SUPABASE_SERVICE_ROLE_KEY is not set; falling back to anon key until configured.');
  }
  return createClient(url, serviceRoleKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export async function verifyAdminRequest(req) {
  const { url, anonKey, serviceRoleKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    return { status: 500, error: 'Supabase auth is not configured on the server.' };
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  const token = String(authHeader).startsWith('Bearer ')
    ? String(authHeader).slice(7).trim()
    : '';

  if (!token) {
    return { status: 401, error: 'Требуется авторизация администратора (отсутствует токен).' };
  }

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data?.user) {
    return { status: 401, error: 'Недействительная или истёкшая сессия администратора.' };
  }

  if (data.user.app_metadata?.role !== 'admin') {
    return { status: 403, error: 'Доступ запрещён: недостаточно прав (требуется роль admin).' };
  }

  const adminClient = createClient(url, serviceRoleKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  return { status: 200, user: data.user, adminClient };
}
