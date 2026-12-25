import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { BarChart3, BookOpen, Cpu, Home, Swords, Target, Trophy } from 'lucide-react';
import { auth, authFetch } from './lib/firebase';
import { HomeView } from './components/HomeView';
import { OnlineArenaView } from './components/OnlineArenaView';
import { EngineArenaView } from './components/EngineArenaView';
import { TrainView } from './components/TrainView';
import { StudiesView } from './components/StudiesView';
import { TournamentsView } from './components/TournamentsView';
import { RankingView } from './components/RankingView';
import { AccountView } from './components/AccountView';
import { TutorialModal } from './components/TutorialModal';
import type { AppPage, BoardTheme, UnifiedProfile } from './types';

const PREF_THEME = 'tagmata_ui_theme_v30';
const PREF_BOARD = 'tagmata_board_theme_v30';
const PREF_SOUND = 'tagmata_sound_v30';
const PREF_DEPTH = 'tagmata_default_depth_v30';
const PREF_THINK = 'tagmata_default_think_v30';
const PREF_TUTORIAL = 'tagmata_tutorial_done_v1';

export default function App() {
  const [page, setPage] = useState<AppPage>('home');
  const [profile, setProfile] = useState<UnifiedProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(null);
  const [loadedStudyBoard, setLoadedStudyBoard] = useState<{ board: number[]; turn: 1 | 2 } | null>(
    null,
  );
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PREF_TUTORIAL) !== '1';
    } catch {
      return false;
    }
  });

  const handleCloseTutorial = useCallback((completed: boolean) => {
    setTutorialOpen(false);
    try {
      localStorage.setItem(PREF_TUTORIAL, '1');
    } catch {
      // ignore storage errors
    }
    if (completed) {
      setToast('Tutorial concluído! Bom jogo no Tagmatá.');
      window.setTimeout(() => setToast(null), 2800);
    }
  }, []);

  // User UI preferences
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem(PREF_THEME);
    return saved ? saved === 'dark' : true;
  });
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(() => {
    const saved = localStorage.getItem(PREF_BOARD) as BoardTheme | null;
    if (saved && ['default', 'classic', 'ocean', 'forest', 'midnight'].includes(saved)) return saved;
    return 'default';
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(PREF_SOUND);
    return saved ? saved === '1' : true;
  });
  const [defaultDepth, setDefaultDepth] = useState<number>(() => {
    return Number(localStorage.getItem(PREF_DEPTH)) || 5;
  });
  const [defaultThinkMs, setDefaultThinkMs] = useState<number>(() => {
    return Number(localStorage.getItem(PREF_THINK)) || 2500;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem(PREF_THEME, darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem(PREF_BOARD, boardTheme);
  }, [boardTheme]);

  useEffect(() => {
    localStorage.setItem(PREF_SOUND, soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  useEffect(() => {
    localStorage.setItem(PREF_DEPTH, String(defaultDepth));
  }, [defaultDepth]);

  useEffect(() => {
    localStorage.setItem(PREF_THINK, String(defaultThinkMs));
  }, [defaultThinkMs]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) {
      setProfile(null);
      return;
    }
    try {
      const res = await authFetch('/api/me');
      if (res.ok) {
        const data = await res.json();
        setProfile(data.profile);
      }
    } catch {
      // keep existing profile on transient failure
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setProfile(null);
        setAuthLoading(false);
        return;
      }
      try {
        const res = await authFetch('/api/me');
        if (res.ok) {
          const data = await res.json();
          setProfile(data.profile);
        }
      } catch {
        setProfile(null);
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const navItems: { key: AppPage; label: string }[] = [
    { key: 'online', label: 'Online' },
    { key: 'engine', label: 'Engine' },
    { key: 'train', label: 'Treinar' },
    { key: 'studies', label: 'Estudos' },
    { key: 'tournaments', label: 'Torneios' },
    { key: 'ranking', label: 'Ranking' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0b1118] text-slate-900 dark:text-slate-100 pb-20 md:pb-8">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0b1118]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setPage('home')}
            className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tagmatá
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const active = page === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setPage(item.key)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-sky-500 text-slate-900 dark:text-white font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action (Unified Account / Login) */}
          <button
            type="button"
            onClick={() => setPage('account')}
            className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 max-w-[160px] truncate cursor-pointer"
          >
            {profile ? profile.nick : 'Entrar'}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">
        {page === 'home' && (
          <HomeView
            profile={profile}
            onNavigate={setPage}
            onOpenTutorial={() => setTutorialOpen(true)}
          />
        )}

        {page === 'online' && (
          <OnlineArenaView
            profile={profile}
            boardTheme={boardTheme}
            soundEnabled={soundEnabled}
            initialRoomCode={initialRoomCode}
            onClearInitialRoom={() => setInitialRoomCode(null)}
            onGoToLogin={() => setPage('account')}
            onProfileChanged={refreshProfile}
            onNotify={showToast}
          />
        )}

        {page === 'engine' && (
          <EngineArenaView
            profile={profile}
            boardTheme={boardTheme}
            soundEnabled={soundEnabled}
            defaultDepth={defaultDepth}
            defaultThinkMs={defaultThinkMs}
            loadedStudyBoard={loadedStudyBoard}
            onClearLoadedBoard={() => setLoadedStudyBoard(null)}
            onGoToTrain={() => setPage('train')}
            onProfileChanged={refreshProfile}
            onNotify={showToast}
          />
        )}

        {page === 'train' && (
          <TrainView
            profile={profile}
            boardTheme={boardTheme}
            soundEnabled={soundEnabled}
            onLoadToEngine={(b, t) => {
              setLoadedStudyBoard({ board: b, turn: t });
              setPage('engine');
            }}
            onOpenTutorial={() => setTutorialOpen(true)}
            onNotify={showToast}
          />
        )}

        {page === 'studies' && (
          <StudiesView
            profile={profile}
            boardTheme={boardTheme}
            onLoadToEngine={(b, t) => {
              setLoadedStudyBoard({ board: b, turn: t });
              setPage('engine');
            }}
            onGoToLogin={() => setPage('account')}
            onNotify={showToast}
          />
        )}

        {page === 'tournaments' && (
          <TournamentsView
            profile={profile}
            onGoToLogin={() => setPage('account')}
            onNotify={showToast}
          />
        )}

        {page === 'ranking' && <RankingView />}

        {page === 'account' && (
          <AccountView
            profile={profile}
            authLoading={authLoading}
            darkMode={darkMode}
            boardTheme={boardTheme}
            soundEnabled={soundEnabled}
            defaultDepth={defaultDepth}
            defaultThinkMs={defaultThinkMs}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onChangeBoardTheme={setBoardTheme}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            onChangeDefaultDepth={setDefaultDepth}
            onChangeDefaultThinkMs={setDefaultThinkMs}
            onProfileUpdated={setProfile}
            onSignedOut={() => setProfile(null)}
            onEnterRoom={(code) => {
              setInitialRoomCode(code);
              setPage('online');
            }}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 grid grid-cols-7 gap-0.5 px-1 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#0b1118]/95 border-t border-slate-200 dark:border-slate-800 backdrop-blur-md"
      >
        {(
          [
            ['home', 'Início', Home],
            ['online', 'Online', Swords],
            ['engine', 'Engine', Cpu],
            ['train', 'Treinar', Target],
            ['studies', 'Estudos', BookOpen],
            ['tournaments', 'Torneios', Trophy],
            ['ranking', 'Ranking', BarChart3],
          ] as [AppPage, string, React.FC<{ className?: string }>][]
        ).map(([key, label, Icon]) => {
          const active = page === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPage(key)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[10px] font-semibold whitespace-nowrap ${
                active
                  ? 'text-sky-600 dark:text-sky-400 bg-sky-500/10'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Interactive Skippable Tutorial Modal */}
      <TutorialModal
        open={tutorialOpen}
        boardTheme={boardTheme}
        soundEnabled={soundEnabled}
        onClose={handleCloseTutorial}
        onGoToOnline={() => setPage('online')}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-semibold shadow-xl border border-slate-700 dark:border-slate-300 max-w-[90vw] text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
