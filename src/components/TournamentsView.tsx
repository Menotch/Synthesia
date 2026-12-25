import React, { useEffect, useState } from 'react';
import { authFetch } from '../lib/firebase';
import type { TournamentItem, UnifiedProfile } from '../types';

interface TournamentsViewProps {
  profile: UnifiedProfile | null;
  onGoToLogin: () => void;
  onNotify: (msg: string) => void;
}

export const TournamentsView: React.FC<TournamentsViewProps> = ({
  profile,
  onGoToLogin,
  onNotify,
}) => {
  const [list, setList] = useState<TournamentItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'weekly' | 'candidates'>('weekly');
  const [format, setFormat] = useState<'single' | 'double'>('single');
  const [clockMode, setClockMode] = useState('300+0');
  const [playerNick, setPlayerNick] = useState('');
  const [loading, setLoading] = useState(true);

  const loadTournaments = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/tournaments');
      if (res.ok) {
        const data = await res.json();
        const rows: TournamentItem[] = data.tournaments || [];
        setList(rows);
        if (rows.length > 0 && !selectedId) setSelectedId(rows[0].id);
      }
    } catch {
      onNotify('Erro ao carregar torneios.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTournaments();
  }, []);

  const active = list.find((t) => t.id === selectedId) || list[0] || null;
  const isCreator = Boolean(profile && active && active.creatorUid === profile.uid);

  const replaceTournament = (updated: TournamentItem) => {
    setList((prev) => {
      const exists = prev.some((t) => t.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((t) => (t.id === updated.id ? updated : t));
    });
    setSelectedId(updated.id);
  };

  const handleCreate = async () => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    try {
      const res = await authFetch('/api/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || (type === 'weekly' ? 'Torneio Semanal' : 'Torneio de Candidatos'),
          type,
          format,
          clockMode,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        replaceTournament(data.tournament);
        setName('');
        onNotify('Torneio criado!');
      } else {
        onNotify(data.error || 'Erro ao criar torneio.');
      }
    } catch {
      onNotify('Erro ao criar torneio.');
    }
  };

  const handleAddPlayer = async () => {
    if (!active) return;
    if (!profile) {
      onGoToLogin();
      return;
    }
    try {
      const res = await authFetch(`/api/tournaments/${active.id}/players`, {
        method: 'POST',
        body: JSON.stringify({ nick: playerNick.trim() || profile.nick }),
      });
      const data = await res.json();
      if (res.ok) {
        replaceTournament(data.tournament);
        setPlayerNick('');
      } else {
        onNotify(data.error || 'Erro ao adicionar jogador.');
      }
    } catch {
      onNotify('Erro ao adicionar jogador.');
    }
  };

  const handleStart = async () => {
    if (!active) return;
    try {
      const res = await authFetch(`/api/tournaments/${active.id}/start`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        replaceTournament(data.tournament);
        onNotify('Torneio iniciado!');
      } else {
        onNotify(data.error || 'Erro ao iniciar torneio.');
      }
    } catch {
      onNotify('Erro ao iniciar torneio.');
    }
  };

  const handleResult = async (matchIndex: number, result: '1-0' | '0.5' | '0-1') => {
    if (!active) return;
    try {
      const res = await authFetch(`/api/tournaments/${active.id}/result`, {
        method: 'POST',
        body: JSON.stringify({ matchIndex, result }),
      });
      const data = await res.json();
      if (res.ok) {
        replaceTournament(data.tournament);
      } else {
        onNotify(data.error || 'Erro ao registrar resultado.');
      }
    } catch {
      onNotify('Erro ao registrar resultado.');
    }
  };

  const handleFinish = async () => {
    if (!active) return;
    try {
      const res = await authFetch(`/api/tournaments/${active.id}/finish`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        replaceTournament(data.tournament);
        onNotify('Torneio encerrado e premiado!');
      } else {
        onNotify(data.error || 'Erro ao encerrar torneio.');
      }
    } catch {
      onNotify('Erro ao encerrar torneio.');
    }
  };

  const sortedStandings = active
    ? [...active.players].sort((a, b) => b.pts - a.pts || b.w - a.w)
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Torneios Oficiais
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Crie competições de turno único ou returno e acompanhe a classificação.
        </p>
      </div>

      {/* Create tournament */}
      <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Novo torneio</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do torneio"
            className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as 'weekly' | 'candidates')}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
          >
            <option value="weekly">Semanal</option>
            <option value="candidates">Candidatos</option>
          </select>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as 'single' | 'double')}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
          >
            <option value="single">Turno único</option>
            <option value="double">Turno e returno</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={clockMode}
            onChange={(e) => setClockMode(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
          >
            <option value="0+0">Corresp.</option>
            <option value="180+2">Blitz 3+2</option>
            <option value="300+0">Blitz 5+0</option>
            <option value="600+0">Rápido 10+0</option>
          </select>
          <button
            type="button"
            onClick={handleCreate}
            className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold whitespace-nowrap"
          >
            Criar torneio
          </button>
        </div>
      </section>

      {loading ? (
        <p className="text-sm text-slate-500">Carregando torneios...</p>
      ) : list.length === 0 ? (
        <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
          Nenhum torneio cadastrado ainda.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {list.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                  active?.id === t.id
                    ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                    : 'bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>

          {active && (
            <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{active.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Organizador: {active.creatorNick} · {active.clockMode} ·{' '}
                    {active.closed ? 'Encerrado' : active.started ? 'Em andamento' : 'Inscrições abertas'}
                  </p>
                </div>

                {!active.started && !active.closed && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={playerNick}
                      onChange={(e) => setPlayerNick(e.target.value)}
                      placeholder="Nickname (ou vazio p/ você)"
                      className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddPlayer}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
                    >
                      Inscrever
                    </button>
                    {isCreator && (
                      <button
                        type="button"
                        onClick={handleStart}
                        className="px-3 py-1.5 rounded-lg bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold"
                      >
                        Iniciar
                      </button>
                    )}
                  </div>
                )}

                {active.started && !active.closed && isCreator && (
                  <button
                    type="button"
                    onClick={handleFinish}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    Encerrar e premiar
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3">#</th>
                      <th className="py-2 pr-3">Jogador</th>
                      <th className="py-2 pr-3 text-right">Pts</th>
                      <th className="py-2 text-right">V-E-D</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedStandings.map((p, idx) => (
                      <tr key={p.nick}>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{p.nick}</td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                          {p.pts}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {p.w}-{p.d}-{p.l}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {active.started && active.matches.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-xs font-semibold text-slate-500">Confrontos</h4>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {active.matches.map((m, idx) => (
                      <div key={idx} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="text-slate-900 dark:text-white">
                          {m.a} <span className="text-slate-400 mx-1">vs</span> {m.b}
                        </span>
                        {m.res ? (
                          <span className="font-mono font-bold text-xs text-slate-700 dark:text-slate-300">
                            {m.res}
                          </span>
                        ) : isCreator && !active.closed ? (
                          <div className="flex gap-1.5">
                            {(['1-0', '0.5', '0-1'] as const).map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => handleResult(idx, r)}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-mono text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                {r === '0.5' ? '½' : r}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Pendente</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
