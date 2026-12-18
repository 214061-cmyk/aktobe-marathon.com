import React, { useState, useEffect } from 'react';
import { Lock, ArrowLeft, ShieldCheck, KeyRound, AlertCircle, Mail, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { ADMIN_RECOVERY_EMAIL } from '../../services/marathonStorage';

interface AdminLoginProps {
  onLoginSuccess: () => void;
  onBackToSite: () => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({
  onLoginSuccess,
  onBackToSite
}) => {
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Forgot password state
  const [recoveryEmail, setRecoveryEmail] = useState('');

  // Reset password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    if (!supabase) return;

    const hash = window.location.hash || '';
    if (hash.includes('type=recovery')) {
      setMode('reset');
    }

    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setMode('reset');
      }
    });

    return () => {
      authSub.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!supabase) {
      setError('Серверная авторизация Supabase не настроена.');
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Пожалуйста, введите email и пароль администратора.');
      return;
    }

    setIsLoading(true);
    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password
      });

      if (signInError || !data.session || !data.user) {
        setError('Неверный email или пароль администратора.');
        return;
      }

      if (data.user.app_metadata?.role !== 'admin') {
        await supabase.auth.signOut();
        setError('Доступ запрещён: у этой учётной записи нет прав администратора.');
        return;
      }

      // Verify token on server endpoint
      const verifyRes = await fetch('/api/admin?resource=verify', {
        headers: {
          Authorization: `Bearer ${data.session.access_token}`
        }
      });
      if (!verifyRes.ok) {
        await supabase.auth.signOut();
        setError('Сервер отклонил авторизацию администратора.');
        return;
      }

      onLoginSuccess();
    } catch (err: any) {
      setError(`Ошибка авторизации: ${err?.message || 'попробуйте ещё раз'}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!supabase) {
      setError('Серверная авторизация Supabase не настроена.');
      return;
    }

    const cleanEmail = recoveryEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Введите корректный email адрес.');
      return;
    }

    // Strict check: ONLY 214061@gmail.com is allowed
    if (cleanEmail !== ADMIN_RECOVERY_EMAIL) {
      setError('Доступ запрещён: указанная почта не является доверенным адресом администратора.');
      return;
    }

    setIsLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${window.location.origin}/#admin`
      });

      if (resetErr) {
        setError(`Не удалось отправить письмо: ${resetErr.message}`);
      } else {
        setSuccessMsg('Одноразовая ссылка для сброса пароля отправлена на доверенную почту администратора. Проверьте входящие и папку «Спам».');
      }
    } catch (err: any) {
      setError(`Ошибка соединения: ${err?.message || 'попробуйте ещё раз'}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!supabase) {
      setError('Серверная авторизация Supabase не настроена.');
      return;
    }

    if (newPassword.length < 8) {
      setError('Новый пароль должен содержать минимум 8 символов.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Пароли не совпадают.');
      return;
    }

    setIsLoading(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) {
        setError(updateErr.message || 'Не удалось обновить пароль.');
        return;
      }

      setSuccessMsg('Пароль администратора успешно обновлён! Теперь войдите с новым паролем.');
      setNewPassword('');
      setConfirmNewPassword('');
      setMode('login');
      window.history.replaceState(null, '', '#admin');
    } catch (err: any) {
      setError(`Ошибка обновления пароля: ${err?.message || 'попробуйте ещё раз'}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md mb-6 flex items-center justify-between">
        <button
          onClick={onBackToSite}
          className="flex items-center gap-2 text-slate-600 hover:text-red-600 text-sm font-bold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Вернуться на сайт
        </button>

        <span className="text-xs font-mono text-slate-400">AQTOBE MARATHON CORE</span>
      </div>

      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200 p-8 sm:p-10 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-red-600 via-rose-500 to-amber-500" />

        <div className="text-center mb-8">
          <div className="w-24 h-16 bg-white rounded-2xl shadow-md border border-slate-100 flex items-center justify-center mx-auto mb-4 p-2">
            <img
              src="/logo.png"
              alt="Aqtobe Marathon"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-50 text-red-600 text-[11px] font-bold uppercase tracking-wider mb-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            Серверная авторизация оргкомитета
          </div>
          <h1 className="text-2xl font-black font-athletic text-slate-900 tracking-tight">
            {mode === 'login' && 'АВТОРИЗАЦИЯ ОРГАНИЗАТОРА'}
            {mode === 'forgot' && 'ВОССТАНОВЛЕНИЕ ПАРОЛЯ'}
            {mode === 'reset' && 'НОВЫЙ ПАРОЛЬ'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'login' && 'Вход через Supabase Auth (только для роли admin)'}
            {mode === 'forgot' && 'Отправка одноразовой ссылки сброса на доверенную почту'}
            {mode === 'reset' && 'Задайте новый пароль для панели управления'}
          </p>
        </div>

        {error && (
          <div className="mb-6 p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-6 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Email администратора
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  name="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@aktobe-marathon.kz"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900 placeholder:text-slate-400"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Пароль
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setSuccessMsg('');
                    setMode('forgot');
                  }}
                  className="text-xs font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer"
                >
                  Забыли пароль?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black text-sm uppercase tracking-wider transition-all duration-200 shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? (
                <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  Войти в панель управления
                </>
              )}
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleRequestRecovery} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
              Ссылка для сброса пароля может быть отправлена <strong>только на единственную доверенную почту</strong> администратора. Введите её для подтверждения:
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Email администратора
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="Введите доверенный email"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900 placeholder:text-slate-400"
                  autoFocus
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black text-sm uppercase tracking-wider transition-all duration-200 shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? (
                <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <Mail className="w-4 h-4" />
                  Отправить ссылку на почту
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setSuccessMsg('');
                setMode('login');
              }}
              className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-red-600 transition-colors cursor-pointer"
            >
              ← Вернуться к форме входа
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleCompleteReset} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Новый пароль (минимум 8 символов)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900 placeholder:text-slate-400"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Подтвердите новый пароль
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black text-sm uppercase tracking-wider transition-all duration-200 shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              Сохранить новый пароль
            </button>
          </form>
        )}

        <div className="mt-8 pt-6 border-t border-slate-100 text-center">
          <p className="text-[11px] text-slate-400">
            Защищенная зона управления соревнованием. Проверка прав выполняется на сервере.
          </p>
        </div>
      </div>
    </div>
  );
};
