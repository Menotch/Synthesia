import React from 'react';
import { BookOpen, Cpu, GraduationCap, Swords, Trophy, BarChart3, UserCircle2 } from 'lucide-react';
import type { AppPage, UnifiedProfile } from '../types';

interface HomeViewProps {
  profile: UnifiedProfile | null;
  onNavigate: (page: AppPage) => void;
  onOpenTutorial: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ profile, onNavigate, onOpenTutorial }) => {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 space-y-10">
      {/* Hero section */}
      <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10">
        <p className="text-xs font-medium text-sky-600 dark:text-sky-400 tracking-wide mb-2">
          Estratégia geométrica em tempo real
        </p>
        <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight max-w-2xl [text-wrap:balance]">
          Tagmatá — Arena Online & Synthesia 3.0
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl mt-4">
          Jogue partidas humanas em uma arena online dedicada e sem engine, ou aprofunde seu jogo com a Synthesia 3.0 em Web Worker, múltiplos ratings, estudos comentados e torneios.
        </p>

        <div className="mt-7 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('online')}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Swords className="w-4 h-4" />
            Entrar na Arena Online
          </button>
          <button
            type="button"
            onClick={() => onNavigate('engine')}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Cpu className="w-4 h-4" />
            Estúdio Synthesia 3.0
          </button>
          <button
            type="button"
            onClick={onOpenTutorial}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <GraduationCap className="w-4 h-4 text-sky-500" />
            Tutorial
          </button>
        </div>
      </section>

      {/* Primary Play Pillars */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        <button
          type="button"
          onClick={() => onNavigate('online')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500/70 rounded-xl p-6 transition-colors flex flex-col gap-2"
        >
          <div className="text-xs font-medium text-sky-600 dark:text-sky-400">
            Sem engine · Tempo real
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Partidas Online
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Ambiente limpo exclusivo para jogadores reais: fila rápida por ritmo, salas privadas, desafios diretos e relógio sincronizado pelo servidor.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('engine')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500/70 rounded-xl p-6 transition-colors flex flex-col gap-2"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Web Worker · Multi-PV
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Synthesia 3.0 & Análise
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Engine reformulada com avaliação geométrica por bitmasks, Zobrist hashing, busca PVS/quiescence, pré-lances e setas de análise.
          </p>
        </button>
      </section>

      {/* Secondary Links */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('studies')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-5 transition-colors"
        >
          <BookOpen className="w-5 h-5 text-sky-500 mb-3" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">Estudos Públicos</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Capítulos comentados, setas e marcações salvos na nuvem.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tournaments')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-5 transition-colors"
        >
          <Trophy className="w-5 h-5 text-amber-500 mb-3" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">Torneios</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Organize torneios de turno único ou returno com tabela ao vivo.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('ranking')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-5 transition-colors"
        >
          <BarChart3 className="w-5 h-5 text-emerald-500 mb-3" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">Ranking Global</div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Classificação separada em Bullet, Blitz, Rápido, Clássico e Corresp.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('account')}
          className="text-left bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-5 transition-colors"
        >
          <UserCircle2 className="w-5 h-5 text-sky-500 mb-3" />
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {profile ? profile.nick : 'Conta & Perfil'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {profile
              ? `${Math.round(profile.ratings.blitz.elo)} Blitz · ${profile.stats.wins + profile.stats.draws + profile.stats.losses} partidas`
              : 'Login unificado com perfil, amigos, ratings e preferências.'}
          </p>
        </button>
      </section>

      {/* Compact rules reference */}
      <footer className="border-t border-slate-200 dark:border-slate-800 pt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
        <div>
          Regras essenciais: coloque ou mova 1 peça por turno · capture por salto, limite ou fechando retângulos · diferença ≥3 (≥2 no lance 100, ≥1 no lance 200) é contada apenas após o lance das Pretas.
        </div>
        <a
          href="/assets/aistudio/Livro_de_regras_Tagmat__20261126_211010_0000.pdf_d874bbb6.pdf"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
        >
          Livro de regras oficial (PDF)
        </a>
      </footer>
    </div>
  );
};
