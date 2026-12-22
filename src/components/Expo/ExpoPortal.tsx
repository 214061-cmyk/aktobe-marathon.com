import React, { useState, useEffect, useMemo } from 'react';
import {
  QrCode, Search, CheckCircle2, Clock, LogOut, ArrowLeft,
  Shirt, Award, Utensils, RefreshCw, ShieldCheck, AlertCircle, UserCheck, Lock, User
} from 'lucide-react';
import type { ExpoCheckinLog } from '../../types/marathon';

interface ExpoPortalProps {
  onBackToSite: () => void;
}

interface ExpoRunner {
  id: string;
  eventId: string;
  distanceId: string;
  distanceName: string;
  bibNumber: string;
  firstName: string;
  lastName: string;
  gender: 'male' | 'female';
  ageCategory: string;
  city: string;
  club: string;
  wantsTShirt: boolean;
  tShirtSize: string;
  medalEngraving: boolean;
  pastaParty: boolean;
  paymentStatus: string;
  checkedInExpo: boolean;
  checkedInTime: string | null;
  checkedInBy: string | null;
}

interface ExpoEventSummary {
  id: string;
  title: string;
  display_date?: string;
  status: string;
}

const EXPO_TOKEN_KEY = 'expo_volunteer_token_v1';

export const ExpoPortal: React.FC<ExpoPortalProps> = ({ onBackToSite }) => {
  const [token, setToken] = useState<string>(() => sessionStorage.getItem(EXPO_TOKEN_KEY) || '');
  const [volunteer, setVolunteer] = useState<{ id: string; username: string; displayName: string } | null>(null);

  // Login form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Workspace state
  const [events, setEvents] = useState<ExpoEventSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [participants, setParticipants] = useState<ExpoRunner[]>([]);
  const [myLogs, setMyLogs] = useState<ExpoCheckinLog[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'done'>('all');

  const loadExpoData = async (authToken: string, eventId?: string) => {
    setIsLoadingData(true);
    try {
      const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
      const resp = await fetch(`/api/expo${qs}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (resp.status === 401) {
        sessionStorage.removeItem(EXPO_TOKEN_KEY);
        setToken('');
        setVolunteer(null);
        return;
      }
      const data = await resp.json();
      if (data?.success) {
        setVolunteer(data.volunteer);
        const evList: ExpoEventSummary[] = data.events || [];
        setEvents(evList);
        if (!eventId && evList.length > 0 && !selectedEventId) {
          const activeEv = evList.find(e => e.status === 'registration_open') || evList[0];
          setSelectedEventId(activeEv.id);
        }
        setParticipants(data.participants || []);
        setMyLogs(data.myLogs || []);
      }
    } catch {
      // Ignore transient load error
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    if (token) {
      loadExpoData(token, selectedEventId || undefined);
    }
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!username.trim() || !password) {
      setLoginError('Введите логин и пароль волонтёра.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const resp = await fetch('/api/expo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          username: username.trim(),
          password
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data?.success || !data?.token) {
        setLoginError(data?.error || 'Неверный логин или пароль.');
        return;
      }
      sessionStorage.setItem(EXPO_TOKEN_KEY, data.token);
      setToken(data.token);
      setVolunteer(data.volunteer);
      setPassword('');
    } catch (err: any) {
      setLoginError(`Ошибка соединения: ${err?.message || 'попробуйте ещё раз'}`);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(EXPO_TOKEN_KEY);
    setToken('');
    setVolunteer(null);
    setParticipants([]);
    setMyLogs([]);
  };

  const handleToggleCheckin = async (runner: ExpoRunner) => {
    if (!token) return;
    const nextState = !runner.checkedInExpo;
    setTogglingId(runner.id);
    try {
      const resp = await fetch('/api/expo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          action: 'toggle_checkin',
          participantId: runner.id,
          checkedInExpo: nextState
        })
      });
      if (resp.status === 401) {
        handleLogout();
        return;
      }
      const data = await resp.json();
      if (data?.success) {
        setParticipants(prev =>
          prev.map(p =>
            p.id === runner.id
              ? {
                  ...p,
                  checkedInExpo: data.checkedInExpo,
                  checkedInTime: data.checkedInTime,
                  checkedInBy: data.checkedInBy
                }
              : p
          )
        );
        if (data.log) {
          setMyLogs(prev => [data.log, ...prev]);
        }
      } else {
        alert(data?.error || 'Не удалось обновить статус выдачи.');
      }
    } catch {
      alert('Ошибка сети при отметке выдачи.');
    } finally {
      setTogglingId(null);
    }
  };

  const eventParticipants = useMemo(() => {
    if (!selectedEventId) return participants;
    return participants.filter(p => p.eventId === selectedEventId);
  }, [participants, selectedEventId]);

  const filteredRunners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eventParticipants.filter(r => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'done' && r.checkedInExpo) ||
        (statusFilter === 'pending' && !r.checkedInExpo);
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        r.bibNumber.toLowerCase().includes(q) ||
        r.lastName.toLowerCase().includes(q) ||
        r.firstName.toLowerCase().includes(q) ||
        `${r.lastName} ${r.firstName}`.toLowerCase().includes(q)
      );
    });
  }, [eventParticipants, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const total = eventParticipants.length;
    const done = eventParticipants.filter(p => p.checkedInExpo).length;
    const myDone = volunteer
      ? eventParticipants.filter(p => p.checkedInExpo && p.checkedInBy === volunteer.username).length
      : 0;
    return { total, done, pending: total - done, myDone };
  }, [eventParticipants, volunteer]);

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-center items-center p-4">
        <div className="w-full max-w-md mb-5 flex items-center justify-between">
          <button
            onClick={onBackToSite}
            className="flex items-center gap-2 text-zinc-400 hover:text-cyan-400 text-xs font-bold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            На главную сайта
          </button>
          <span className="text-[11px] font-mono text-zinc-500">EXPO CHECK-IN PORTAL</span>
        </div>

        <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-cyan-500 via-emerald-500 to-lime-400" />

          <div className="text-center mb-7">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 flex items-center justify-center mx-auto mb-4">
              <QrCode className="w-7 h-7" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-300 text-[11px] font-bold uppercase tracking-wider mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Выдача стартовых пакетов
            </div>
            <h1 className="text-2xl font-black font-athletic tracking-tight text-white">
              ВХОД ДЛЯ ВОЛОНТЁРОВ
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              Используйте логин, выданный оргкомитетом (например, volonter1)
            </p>
          </div>

          {loginError && (
            <div className="mb-5 p-3.5 rounded-2xl bg-red-950/60 border border-red-700/50 flex items-start gap-2.5 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                Логин волонтёра
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder="volonter1"
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-cyan-400 outline-none text-sm font-medium text-white placeholder:text-zinc-600"
                  autoFocus
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1.5">
                Пароль
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-cyan-400 outline-none text-sm font-medium text-white placeholder:text-zinc-600"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full py-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-black text-sm uppercase tracking-wider transition-all shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoggingIn ? 'Проверка...' : 'Открыть терминал выдачи'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#07080c] text-zinc-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-zinc-950/95 backdrop-blur-md border-b border-zinc-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 flex items-center justify-center">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-black tracking-wide text-white">EXPO CHECK-IN</div>
            <div className="text-[11px] text-zinc-400">
              Волонтёр: <b className="text-cyan-400">{volunteer?.username}</b>
              {volunteer?.displayName && volunteer.displayName !== volunteer.username && ` (${volunteer.displayName})`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {events.length > 0 && (
            <select
              value={selectedEventId}
              onChange={e => setSelectedEventId(e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              {events.map(ev => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          )}

          <button
            onClick={() => loadExpoData(token)}
            disabled={isLoadingData}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
            Обновить
          </button>

          <button
            onClick={handleLogout}
            className="px-3 py-1.5 rounded-xl bg-red-950/50 hover:bg-red-900/50 border border-red-800/50 text-xs font-bold text-red-300 flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Выйти
          </button>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 flex-1">
        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-zinc-400 uppercase">Всего участников</div>
            <div className="text-2xl font-black font-bebas text-white mt-1">{stats.total}</div>
          </div>
          <div className="bg-zinc-900/70 border border-emerald-800/40 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-emerald-400 uppercase">Выдано всего</div>
            <div className="text-2xl font-black font-bebas text-emerald-400 mt-1">{stats.done}</div>
          </div>
          <div className="bg-zinc-900/70 border border-amber-800/40 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-amber-400 uppercase">Ожидают выдачи</div>
            <div className="text-2xl font-black font-bebas text-amber-300 mt-1">{stats.pending}</div>
          </div>
          <div className="bg-cyan-950/30 border border-cyan-700/40 rounded-2xl p-4">
            <div className="text-[11px] font-bold text-cyan-300 uppercase">Выдано вами ({volunteer?.username})</div>
            <div className="text-2xl font-black font-bebas text-cyan-400 mt-1">{stats.myDone}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Search & Participant Cards */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Поиск по номеру Bib (например: 27-101) или фамилии..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl pl-11 pr-4 py-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="flex bg-zinc-900 border border-zinc-800 rounded-2xl p-1 shrink-0">
                {[
                  { id: 'all', label: 'Все' },
                  { id: 'pending', label: 'Ожидают' },
                  { id: 'done', label: 'Выданы' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setStatusFilter(tab.id as any)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                      statusFilter === tab.id ? 'bg-cyan-500 text-black' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRunners.length === 0 ? (
              <div className="bg-zinc-900/40 border border-zinc-800 rounded-2xl p-10 text-center text-sm text-zinc-400">
                {isLoadingData ? 'Загрузка списка участников...' : 'Участники не найдены.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredRunners.slice(0, 60).map(runner => (
                  <div
                    key={runner.id}
                    className={`p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                      runner.checkedInExpo
                        ? 'bg-emerald-950/20 border-emerald-700/40'
                        : 'bg-zinc-900/60 border-zinc-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-2xl font-black font-bebas text-lime-400 tracking-wide">
                          {runner.bibNumber}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          runner.checkedInExpo ? 'bg-emerald-500 text-black' : 'bg-zinc-800 text-zinc-300'
                        }`}>
                          {runner.checkedInExpo ? 'ПАКЕТ ВЫДАН' : 'ОЖИДАЕТ'}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-white">
                        {runner.lastName} {runner.firstName}
                      </h4>
                      <div className="text-xs text-zinc-400 mt-0.5">
                        {runner.distanceName} • <span className="text-lime-400 font-semibold">{runner.ageCategory}</span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {runner.wantsTShirt && runner.tShirtSize !== 'NONE' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-200 text-[11px] font-bold">
                            <Shirt className="w-3 h-3 text-cyan-400" />
                            Футболка: {runner.tShirtSize}
                          </span>
                        )}
                        {runner.medalEngraving && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-300 text-[11px] font-bold">
                            <Award className="w-3 h-3" /> Гравировка
                          </span>
                        )}
                        {runner.pastaParty && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-bold">
                            <Utensils className="w-3 h-3" /> Паста-пати
                          </span>
                        )}
                      </div>

                      {runner.checkedInExpo && runner.checkedInBy && (
                        <div className="mt-2.5 text-[11px] text-emerald-300 flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Выдал: <b>{runner.checkedInBy}</b>
                            {runner.checkedInTime && ` • ${new Date(runner.checkedInTime).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => handleToggleCheckin(runner)}
                      disabled={togglingId === runner.id}
                      className={`w-full mt-3.5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50 ${
                        runner.checkedInExpo
                          ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                          : 'bg-cyan-500 text-black hover:bg-cyan-400 shadow-md shadow-cyan-500/15'
                      }`}
                    >
                      {togglingId === runner.id
                        ? 'Сохранение...'
                        : runner.checkedInExpo
                        ? 'Отменить выдачу'
                        : 'Выдать стартовый пакет'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Volunteer's Own Check-In Log */}
          <div className="lg:col-span-4">
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 sticky top-20 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    Журнал выдачи ({volunteer?.username})
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-zinc-400">{myLogs.length}</span>
              </div>

              {myLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  Вы ещё не отметили ни одной выдачи в этой смене.
                </div>
              ) : (
                <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                  {myLogs.map(log => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-lime-400">{log.bibNumber}</span>
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                            log.action === 'checked_in'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}>
                            {log.action === 'checked_in' ? 'выдал' : 'отменил'}
                          </span>
                        </div>
                        <div className="text-zinc-300 truncate mt-0.5">{log.participantName}</div>
                      </div>
                      <div className="text-[10px] font-mono text-zinc-500 shrink-0 text-right">
                        {new Date(log.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
