import React, { useState, useEffect } from 'react';
import { Lock, User, ArrowLeft, ShieldCheck, KeyRound, AlertCircle, Mail, CheckCircle2 } from 'lucide-react';
import { marathonStorage, ADMIN_RECOVERY_EMAIL } from '../../services/marathonStorage';

interface AdminLoginProps {
  onLoginSuccess: () => void;
  onBackToSite: () => void;
}

const extractResetToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get('reset_token')) {
    return searchParams.get('reset_token');
  }
  const hashQuery = window.location.hash.split('?')[1];
  if (hashQuery) {
    const hashParams = new URLSearchParams(hashQuery);
    return hashParams.get('reset_token');
  }
  return null;
};

export const AdminLogin: React.FC<AdminLoginProps> = ({
  onLoginSuccess,
  onBackToSite
}) => {
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>(() => (extractResetToken() ? 'reset' : 'login'));
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Forgot password state
  const [recoveryEmail, setRecoveryEmail] = useState('');

  // Reset password state
  const [resetToken, setResetToken] = useState<string | null>(() => extractResetToken());
  const [isTokenValid, setIsTokenValid] = useState<boolean>(() => {
    const t = extractResetToken();
    return t ? marathonStorage.validateAdminRecoveryToken(t) : false;
  });
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  useEffect(() => {
    const syncToken = () => {
      const t = extractResetToken();
      setResetToken(t);
      if (t) {
        setMode('reset');
        setIsTokenValid(marathonStorage.validateAdminRecoveryToken(t));
      }
    };
    syncToken();
    window.addEventListener('hashchange', syncToken);
    window.addEventListener('marathon-storage-update', syncToken);
    return () => {
      window.removeEventListener('hashchange', syncToken);
      window.removeEventListener('marathon-storage-update', syncToken);
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!username.trim() || !password.trim()) {
      setError('Пожалуйста, введите логин и пароль администратора');
      return;
    }

    setIsLoading(true);

    setTimeout(() => {
      if (marathonStorage.verifyAdminCredentials(username, password)) {
        sessionStorage.setItem('marathon_admin_authenticated', 'true');
        onLoginSuccess();
      } else {
        const cleanedUser = username.trim().toLowerCase().replace(/^#+/, '');
        const currentHash = marathonStorage.getAdminAuth().secretHash.trim().toLowerCase();
        if (cleanedUser === currentHash || cleanedUser === 'aqtobe-org-panel-7492') {
          setError('Вы ввели секретный хеш URL вместо логина. По умолчанию логин администратора: admin');
        } else {
          setError('Неверный логин или пароль администратора');
        }
        setIsLoading(false);
      }
    }, 400);
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    const cleanEmail = recoveryEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Введите корректный email адрес');
      return;
    }

    // Strict check: ONLY 214061@gmail.com is allowed
    if (cleanEmail !== ADMIN_RECOVERY_EMAIL) {
      setError('Доступ запрещён: указанная почта не является доверенным адресом администратора.');
      return;
    }

    setIsLoading(true);
    try {
      const { token, secretHash, username: adminLogin } = marathonStorage.createAdminRecoveryToken();
      const resetUrl = `${window.location.origin}/#${secretHash}?reset_token=${token}`;

      const response = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'admin_recovery',
          requestedEmail: cleanEmail,
          resetUrl,
          username: adminLogin,
          config: marathonStorage.getEmailServerConfig()
        })
      });

      const data = await response.json();
      if (data.success) {
        setSuccessMsg('Ссылка для сброса пароля отправлена на привязанную почту администратора (действует 30 минут). Проверьте входящие и папку «Спам».');
      } else {
        setError(data.error || 'Не удалось отправить письмо восстановления.');
      }
    } catch (err: any) {
      setError(`Ошибка соединения: ${err?.message || 'попробуйте ещё раз'}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCompleteReset = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (!resetToken) {
      setError('Отсутствует токен восстановления.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Новый пароль должен содержать минимум 6 символов.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Пароли не совпадают.');
      return;
    }

    const res = marathonStorage.completeAdminPasswordReset(resetToken, newPassword);
    if (!res.success) {
      setError(res.error || 'Не удалось обновить пароль.');
      setIsTokenValid(false);
      return;
    }

    const baseHash = window.location.hash.split('?')[0] || `#${marathonStorage.getAdminAuth().secretHash}`;
    window.history.replaceState(null, '', `${window.location.pathname}${baseHash}`);
    sessionStorage.setItem('marathon_admin_authenticated', 'true');
    onLoginSuccess();
  };

  const currentAuth = marathonStorage.getAdminAuth();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-slate-50 to-red-50/40 text-slate-900 flex flex-col justify-center items-center p-4">
      
      {/* Top back link */}
      <div className="w-full max-w-md mb-6 flex items-center justify-between">
        <button
          onClick={onBackToSite}
          className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-red-600 transition-colors cursor-pointer group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          Вернуться на сайт
        </button>
        <span className="text-xs font-semibold text-slate-400">AQTOBE MARATHON CORE</span>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl shadow-slate-200/60 border border-slate-200 p-8 sm:p-10 relative overflow-hidden">
        
        {/* Decorative Top Accent Line */}
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-red-600 via-rose-500 to-red-500" />

        {/* Logo and Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center p-2 mb-4 bg-red-50 rounded-2xl border border-red-100">
            <img
              src="/logo.png"
              alt="Aqtobe Marathon"
              className="h-14 sm:h-16 w-auto object-contain"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100/80 text-red-700 text-[11px] font-black uppercase tracking-wider mb-2">
            <ShieldCheck className="w-3.5 h-3.5 text-red-600" />
            Служебный доступ оргкомитета
          </div>
          <h1 className="text-2xl font-black font-bebas tracking-wide text-slate-900">
            {mode === 'forgot'
              ? 'ВОССТАНОВЛЕНИЕ ПАРОЛЯ'
              : mode === 'reset'
              ? 'НОВЫЙ ПАРОЛЬ АДМИНИСТРАТОРА'
              : 'АВТОРИЗАЦИЯ ОРГАНИЗАТОРА'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {mode === 'forgot'
              ? 'Отправка одноразовой ссылки сброса на доверенную почту'
              : mode === 'reset'
              ? 'Задайте новый пароль для входа в панель управления'
              : 'Управление марафонами, дистанциями, участниками и расписанием'}
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-6 p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Success Alert */}
        {successMsg && (
          <div className="mb-6 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* MODE 1: LOGIN */}
        {mode === 'login' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Логин администратора
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Например: admin"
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

        {/* MODE 2: FORGOT PASSWORD */}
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
                  required
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="Введите привязанную почту"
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
              className="w-full py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              ← Вернуться к форме входа
            </button>
          </form>
        )}

        {/* MODE 3: RESET PASSWORD WITH TOKEN */}
        {mode === 'reset' && (
          isTokenValid ? (
            <form onSubmit={handleCompleteReset} className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center justify-between">
                <span>Ваш логин для входа:</span>
                <strong className="font-mono text-red-600">{currentAuth.username}</strong>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Новый пароль *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Минимум 6 символов"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Повторите новый пароль *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Повторите пароль"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 focus:border-red-600 focus:ring-2 focus:ring-red-100 outline-none text-sm font-medium transition-all text-slate-900"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-black text-sm uppercase tracking-wider transition-all duration-200 shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                Сохранить новый пароль и войти
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-center">
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
                Ссылка восстановления недействительна или срок её действия (30 минут) истёк. Запросите новую ссылку на доверенную почту.
              </div>
              <button
                type="button"
                onClick={() => {
                  const baseHash = window.location.hash.split('?')[0] || `#${currentAuth.secretHash}`;
                  window.history.replaceState(null, '', `${window.location.pathname}${baseHash}`);
                  setError('');
                  setMode('forgot');
                }}
                className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                Запросить новую ссылку
              </button>
            </div>
          )
        )}

        {/* Security Notice */}
        <div className="mt-6 pt-6 border-t border-slate-100 text-center text-[11px] text-slate-400">
          Защищенная зона управления соревнованием. Все действия фиксируются в журнале событий.
        </div>

      </div>
    </div>
  );
};
