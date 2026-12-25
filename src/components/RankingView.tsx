import React, { useEffect, useState } from 'react';
import { RATING_LABELS, highestTitle } from '../game/rules';
import type { RatingCategory } from '../game/rules_types';
import type { RankingEntry } from '../types';

const CATEGORIES: RatingCategory[] = ['blitz', 'rapid', 'bullet', 'classical', 'correspondence'];

export const RankingView: React.FC = () => {
  const [category, setCategory] = useState<RatingCategory>('blitz');
  const [rows, setRows] = useState<RankingEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/ranking?category=${category}`)
      .then((r) => r.json())
      .then((data) => {
        if (active) setRows(data.ranking || []);
      })
      .catch(() => {
        if (active) setRows([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category]);

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Ranking Global
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Jogadores ordenados por rating em {RATING_LABELS[category]}.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#131c27] border border-slate-200 dark:border-slate-800">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                category === cat
                  ? 'bg-white dark:bg-sky-500 text-slate-900 dark:text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {RATING_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando classificação...</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum jogador registrado ainda. Faça login para aparecer no ranking!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0d141d]">
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Jogador</th>
                  <th className="py-3 px-4">País</th>
                  <th className="py-3 px-4 text-right">Jogos</th>
                  <th className="py-3 px-4 text-right">Elo ({RATING_LABELS[category]})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((p, idx) => {
                  const title = highestTitle(p.titles);
                  return (
                    <tr key={p.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-500">{idx + 1}</td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                        {title !== '—' && (
                          <span className="font-mono text-xs text-sky-600 dark:text-sky-400 mr-1.5">
                            {title}
                          </span>
                        )}
                        {p.nick}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">
                        {p.country}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {p.games}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                        {p.catElo}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
