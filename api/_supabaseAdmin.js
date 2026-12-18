import { createClient } from '@supabase/supabase-js';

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
