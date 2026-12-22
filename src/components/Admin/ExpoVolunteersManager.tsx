import React, { useState, useMemo } from 'react';
import {
  Users, UserPlus, Copy, Check, ExternalLink, Trash2, KeyRound,
  Clock, ShieldCheck, RefreshCw, Search, Power, AlertCircle
} from 'lucide-react';
import { marathonStorage } from '../../services/marathonStorage';
import type { ExpoVolunteer, ExpoCheckinLog } from '../../types/marathon';

interface ExpoVolunteersManagerProps {
  volunteers: ExpoVolunteer[];
  logs: ExpoCheckinLog[];
  onRefresh: () => void;
}

export const ExpoVolunteersManager: React.FC<ExpoVolunteersManagerProps> = ({
  volunteers,
  logs,
  onRefresh
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [formMsg, setFormMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [selectedVolunteerFilter, setSelectedVolunteerFilter] = useState<string>('all');
  const [logSearch, setLogSearch] = useState('');

  const expoUrl = typeof window !== 'undefined' ? `${window.location.origin}/#expo` : '/#expo';

  const handleCopyUrl = () => {
    navigator.clipboard?.writeText(expoUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCreateVolunteer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    setIsSubmitting(true);
    const res = await marathonStorage.createExpoVolunteer({
      username: newUsername.trim().toLowerCase(),
      displayName: newDisplayName.trim() || newUsername.trim().toLowerCase(),
      password: newPassword
    });
    setIsSubmitting(false);

    if (!res.success) {
      setFormMsg({ type: 'error', text: res.error || 'Ошибка создания волонтёра' });
      return;
    }

    setFormMsg({ type: 'success', text: `Волонтёр "${newUsername.trim().toLowerCase()}" создан и может входить по ссылке /#expo.` });
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    onRefresh();
  };

  const handleToggleActive = async (vol: ExpoVolunteer) => {
    await marathonStorage.updateExpoVolunteer(vol.id, { active: !vol.active });
    onRefresh();
  };

  const handleChangePassword = async (vol: ExpoVolunteer) => {
    const pwd = prompt(`Введите новый пароль для ${vol.username} (минимум 4 символа):`);
    if (!pwd) return;
    if (pwd.length < 4) {
      alert('Пароль должен быть не короче 4 символов.');
      return;
    }
    const res = await marathonStorage.updateExpoVolunteer(vol.id, { password: pwd });
    if (res.success) {
      alert(`Пароль для ${vol.username} обновлён.`);
    } else {
      alert(res.error || 'Не удалось обновить пароль.');
    }
  };

  const handleDelete = async (vol: ExpoVolunteer) => {
    if (!confirm(`Удалить учётную запись волонтёра "${vol.username}"? (Логи выдачи сохранятся в журнале.)`)) return;
    await marathonStorage.deleteExpoVolunteer(vol.id);
    onRefresh();
  };

  // Summary of bibs issued per volunteer
  const issuedByVolunteer = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const l of logs) {
      if (l.action === 'checked_in') {
        if (!map[l.volunteerUsername]) map[l.volunteerUsername] = [];
        map[l.volunteerUsername].push(l.bibNumber);
      }
    }
    return map;
  }, [logs]);

  const volunteerNamesInLogs = useMemo(() => {
    const set = new Set<string>(volunteers.map(v => v.username));
    for (const l of logs) {
      if (l.volunteerUsername) set.add(l.volunteerUsername);
    }
    return Array.from(set);
  }, [volunteers, logs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter(l => {
      if (selectedVolunteerFilter !== 'all' && l.volunteerUsername !== selectedVolunteerFilter) return false;
      if (!q) return true;
      return (
        l.bibNumber.toLowerCase().includes(q) ||
        l.participantName.toLowerCase().includes(q) ||
        l.volunteerUsername.toLowerCase().includes(q)
      );
    });
  }, [logs, selectedVolunteerFilter, logSearch]);

  return (
    <div className="space-y-6">
      {/* Separate Volunteer Portal URL */}
      <div className="bg-cyan-950/20 border border-cyan-500/30 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-cyan-400 text-xs font-black uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            Отдельный портал выдачи для волонтёров (без доступа в админку)
          </div>
          <p className="text-xs text-zinc-400">
            Отправьте эту ссылку волонтёрам на Expo — они смогут только искать участников и отмечать выдачу пакетов под своим логином.
          </p>
          <div className="font-mono text-xs text-cyan-300 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3 py-2 inline-block mt-1">
            {expoUrl}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyUrl}
            className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-cyan-300 flex items-center gap-1.5 cursor-pointer"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copiedLink ? 'Скопировано' : 'Копировать ссылку'}
          </button>
          <a
            href="/#expo"
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Открыть
          </a>
        </div>
      </div>

      {/* Create Volunteer + List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleCreateVolunteer} className="lg:col-span-5 bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <UserPlus className="w-4 h-4 text-lime-400" />
            Создать пользователя для выдачи
          </div>

          {formMsg && (
            <div className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
              formMsg.type === 'error'
                ? 'bg-red-950/60 border border-red-700/50 text-red-200'
                : 'bg-emerald-950/60 border border-emerald-700/50 text-emerald-200'
            }`}>
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formMsg.text}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-zinc-400 uppercase mb-1">
              Логин (латиницей) *
            </label>
            <input
              type="text"
              required
              placeholder="volonter1"
              value={newUsername}
              onChange={e => setNewUsername(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-zinc-400 uppercase mb-1">
              Имя / Стойка выдачи
            </label>
            <input
              type="text"
              placeholder="Стойка 1 (Айгуль)"
              value={newDisplayName}
              onChange={e => setNewDisplayName(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-zinc-400 uppercase mb-1">
              Пароль *
            </label>
            <input
              type="text"
              required
              placeholder="Минимум 4 символа"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 rounded-xl bg-lime-400 hover:bg-lime-300 text-black text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? 'Создание...' : 'Создать волонтёра'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Users className="w-4 h-4 text-cyan-400" />
              Волонтёры на выдаче ({volunteers.length})
            </div>
            <button
              type="button"
              onClick={() => marathonStorage.refreshAdminDashboard()}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Обновить
            </button>
          </div>

          {volunteers.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500">
              Пользователи для выдачи пока не созданы. Создайте первого слева (например: <code className="text-cyan-400">volonter1</code>).
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {volunteers.map(vol => {
                const bibs = issuedByVolunteer[vol.username] || [];
                return (
                  <div
                    key={vol.id}
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      vol.active ? 'bg-zinc-950/70 border-zinc-800' : 'bg-zinc-950/30 border-zinc-800/50 opacity-60'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-cyan-400">{vol.username}</span>
                        <span className="text-xs text-zinc-300">{vol.displayName}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                          vol.active ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'
                        }`}>
                          {vol.active ? 'Активен' : 'Отключён'}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-1">
                        Выдано пакетов: <b className="text-lime-400">{bibs.length}</b>
                        {bibs.length > 0 && (
                          <span className="text-zinc-500 ml-1.5">
                            (номера: {bibs.slice(0, 6).join(', ')}{bibs.length > 6 ? ` и ещё ${bibs.length - 6}` : ''})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleChangePassword(vol)}
                        title="Сменить пароль"
                        className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(vol)}
                        title={vol.active ? 'Отключить доступ' : 'Включить доступ'}
                        className={`p-2 rounded-lg cursor-pointer ${
                          vol.active
                            ? 'bg-zinc-800 hover:bg-amber-900/50 text-amber-300'
                            : 'bg-emerald-900/40 hover:bg-emerald-800/50 text-emerald-300'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(vol)}
                        title="Удалить волонтёра"
                        className="p-2 rounded-lg bg-zinc-800 hover:bg-red-900/50 text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Audit Log of Issued Kits */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Clock className="w-4 h-4 text-lime-400" />
            Журнал выдачи стартовых пакетов ({filteredLogs.length})
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedVolunteerFilter}
              onChange={e => setSelectedVolunteerFilter(e.target.value)}
              className="bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
            >
              <option value="all">Все волонтёры</option>
              {volunteerNamesInLogs.map(name => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Фильтр по Bib или ФИО..."
                value={logSearch}
                onChange={e => setLogSearch(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            Записей о выдаче стартовых пакетов пока нет.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-xl border border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-950 text-zinc-400 uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Время</th>
                  <th className="py-2.5 px-3">Волонтёр</th>
                  <th className="py-2.5 px-3">Действие</th>
                  <th className="py-2.5 px-3">Номер (Bib)</th>
                  <th className="py-2.5 px-3">Участник</th>
                  <th className="py-2.5 px-3">Дистанция</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredLogs.map(log => (
                  <tr key={log.id} className="hover:bg-zinc-900/60">
                    <td className="py-2 px-3 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('ru-RU')}
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-cyan-400">
                      {log.volunteerUsername}
                    </td>
                    <td className="py-2 px-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        log.action === 'checked_in'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}>
                        {log.action === 'checked_in' ? 'Выдал пакет' : 'Отменил выдачу'}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono font-black text-lime-400">{log.bibNumber}</td>
                    <td className="py-2 px-3 text-zinc-200">{log.participantName}</td>
                    <td className="py-2 px-3 text-zinc-400">{log.distanceName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
