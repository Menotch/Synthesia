import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  GraduationCap,
  Lightbulb,
  Puzzle,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Shuffle,
  SkipBack,
  Trash2,
} from 'lucide-react';
import { TagmataBoard } from './TagmataBoard';
import { authFetch } from '../lib/firebase';
import { computeGameAccuracy } from '../game/accuracy';
import {
  applyMoveBasic,
  countPieces,
  fastBoardHash,
  findClosedShapes,
  getLegalMovesForPiece,
  idx,
  otherSide,
  type Side,
  type TagmataMove,
} from '../game/rules';
import { playGameSound } from '../lib/sound';
import type { BoardTheme, DatabaseGameRecord, SavedGameRecord, UnifiedProfile } from '../types';
import type { GameReplayFrame } from '../game/rules_types';

interface TrainViewProps {
  profile: UnifiedProfile | null;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  onLoadToEngine: (board: number[], turn: 1 | 2) => void;
  onOpenTutorial?: () => void;
  onNotify: (msg: string) => void;
}

type TrainSubTab = 'database' | 'puzzles';

const LOCAL_GAMES_KEY = 'tagmata_local_games_v30';

interface PuzzleDef {
  id: string;
  name: string;
  level: string;
  hint: string;
  board: number[];
  turn: Side;
  sol: TagmataMove;
}

const PUZZLE_PRESETS: PuzzleDef[] = [
  {
    id: 'jump-1',
    name: 'Captura por salto em 1 lance',
    level: 'Básico',
    hint: 'Salte com a peça branca de d5 sobre e5 para cair em f5 e capturar.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(3, 3)] = 1;
      b[idx(3, 4)] = 2;
      return b;
    })(),
    turn: 1,
    sol: { type: 'jump', from: idx(3, 3), to: idx(3, 5), cap: idx(3, 4) },
  },
  {
    id: 'rect-1',
    name: 'Fechar retângulo tático',
    level: 'Básico',
    hint: 'Coloque uma peça branca em d5 para completar o retângulo e capturar a peça preta no interior.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(5, 1)] = 1;
      b[idx(5, 3)] = 1;
      b[idx(3, 1)] = 1;
      b[idx(4, 2)] = 2;
      return b;
    })(),
    turn: 1,
    sol: { type: 'place', to: idx(3, 3) },
  },
  {
    id: 'edge-1',
    name: 'Captura pelo limite do tabuleiro',
    level: 'Intermediário',
    hint: 'Empurre a peça preta da borda com a peça branca em b6 capturando em a6.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(2, 1)] = 1;
      b[idx(2, 0)] = 2;
      return b;
    })(),
    turn: 1,
    sol: { type: 'edge', from: idx(2, 1), to: idx(2, 0), cap: idx(2, 0) },
  },
  {
    id: 'block-1',
    name: 'Pressão central e bloqueio',
    level: 'Intermediário',
    hint: 'Coloque uma peça branca em e4 para impedir o avanço/salto e dominar o centro.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(4, 2)] = 1;
      b[idx(4, 3)] = 2;
      return b;
    })(),
    turn: 1,
    sol: { type: 'place', to: idx(4, 4) },
  },
  {
    id: 'rect-2',
    name: 'Retângulo duplo no centro',
    level: 'Avançado',
    hint: 'Feche o retângulo colocando uma peça em f6 para prender duas peças pretas de uma vez.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(2, 2)] = 1;
      b[idx(5, 2)] = 1;
      b[idx(5, 5)] = 1;
      b[idx(3, 3)] = 2;
      b[idx(4, 4)] = 2;
      return b;
    })(),
    turn: 1,
    sol: { type: 'place', to: idx(2, 5) },
  },
  {
    id: 'corner-1',
    name: 'Estabilizar canto a8',
    level: 'Básico',
    hint: 'Ocupe o canto a8 para estabilizar a diagonal e impedir contra-ataque.',
    board: (() => {
      const b = Array(64).fill(0);
      b[idx(1, 1)] = 2;
      b[idx(2, 2)] = 1;
      return b;
    })(),
    turn: 1,
    sol: { type: 'place', to: 0 },
  },
];

interface ContinuationStat {
  moveLabel: string;
  count: number;
  whiteWins: number;
  draws: number;
  blackWins: number;
  avgAccuracy: number;
  nextBoard: number[];
  nextTurn: Side;
}

function emptyBoard(): number[] {
  return Array(64).fill(0);
}

function getGameMoveAtStep(game: DatabaseGameRecord, stepIdx: number): string {
  const raw = game.moves?.[stepIdx];
  if (!raw) return '—';
  return raw.trim();
}

function formatAccuracy(val: number): string {
  if (!val || val <= 0) return '—';
  return `${val.toFixed(1)}%`;
}

function resultLabel(winnerSide: 0 | 1 | 2): string {
  if (winnerSide === 1) return '1-0';
  if (winnerSide === 2) return '0-1';
  return '½-½';
}

function normalizeLocalGames(rawList: SavedGameRecord[], existingIds: Set<number>): DatabaseGameRecord[] {
  const out: DatabaseGameRecord[] = [];
  for (const g of rawList) {
    if (!g || existingIds.has(g.id)) continue;
    const acc =
      g.avgAccuracy && g.avgAccuracy > 0
        ? {
            whiteAccuracy: g.whiteAccuracy || g.avgAccuracy,
            blackAccuracy: g.blackAccuracy || g.avgAccuracy,
            avgAccuracy: g.avgAccuracy,
          }
        : computeGameAccuracy(g.frames);

    const pFallback = g.title?.split(' vs ')[0]?.trim() || 'Local';
    const whitePlayer =
      g.whitePlayer || (g.playerSide === 1 ? pFallback : g.opponentName || 'Brancas');
    const blackPlayer =
      g.blackPlayer || (g.playerSide === 2 ? pFallback : g.opponentName || 'Pretas');

    let winnerSide: 0 | 1 | 2 = g.winnerSide ?? 0;
    if (g.winnerSide === undefined) {
      if (g.outcome === 'win') winnerSide = g.playerSide === 2 ? 2 : 1;
      else if (g.outcome === 'loss') winnerSide = g.playerSide === 2 ? 1 : 2;
      else winnerSide = 0;
    }

    out.push({
      id: g.id,
      roomCode: g.roomCode || '',
      title: g.title,
      whitePlayer,
      blackPlayer,
      winnerSide,
      whiteAccuracy: Number(acc.whiteAccuracy.toFixed(1)),
      blackAccuracy: Number(acc.blackAccuracy.toFixed(1)),
      avgAccuracy: Number(acc.avgAccuracy.toFixed(1)),
      category: g.category || 'blitz',
      source: g.source || 'local',
      plyCount: g.plyCount || g.moves?.length || 0,
      whitePieces: g.whitePieces || 0,
      blackPieces: g.blackPieces || 0,
      moves: Array.isArray(g.moves) ? g.moves : [],
      frames: Array.isArray(g.frames) ? g.frames : [],
      dateLabel: g.dateLabel || '',
    });
  }
  return out;
}

export const TrainView: React.FC<TrainViewProps> = ({
  profile,
  boardTheme,
  soundEnabled,
  onLoadToEngine,
  onOpenTutorial,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<TrainSubTab>('database');

  // ==================== DATABASE EXPLORER STATE ====================
  const [dbGames, setDbGames] = useState<DatabaseGameRecord[]>([]);
  const [loadingDb, setLoadingDb] = useState(true);
  const [playerFilter, setPlayerFilter] = useState('');
  const [showAllIgnoringPos, setShowAllIgnoringPos] = useState(false);

  // Interactive explorer board
  const [explorerHistory, setExplorerHistory] = useState<
    { board: number[]; turn: Side; lastMoveSquares: number[]; moveLabel: string }[]
  >([{ board: emptyBoard(), turn: 1, lastMoveSquares: [], moveLabel: 'Início' }]);
  const [explorerSelectedSq, setExplorerSelectedSq] = useState(-1);
  const [explorerFlipped, setExplorerFlipped] = useState(false);

  // Active replay overlay inside the explorer board
  const [replayGame, setReplayGame] = useState<DatabaseGameRecord | null>(null);
  const [replayStep, setReplayStep] = useState(0);

  // ==================== PUZZLES STATE ====================
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const [puzzleBoard, setPuzzleBoard] = useState<number[]>(() => [...PUZZLE_PRESETS[0].board]);
  const [puzzleTurn, setPuzzleTurn] = useState<Side>(PUZZLE_PRESETS[0].turn);
  const [puzzleSelectedSq, setPuzzleSelectedSq] = useState(-1);
  const [puzzleLastSquares, setPuzzleLastSquares] = useState<number[]>([]);
  const [puzzleHintSquares, setPuzzleHintSquares] = useState<number[]>([]);
  const [puzzleStatus, setPuzzleStatus] = useState<'idle' | 'solved' | 'wrong' | 'custom'>('idle');
  const [showHint, setShowHint] = useState(false);
  const [puzzleMessage, setPuzzleMessage] = useState('Encontre o melhor lance para as Brancas.');

  const loadDatabase = async () => {
    setLoadingDb(true);
    let serverGames: DatabaseGameRecord[] = [];
    try {
      const res = await fetch('/api/games/database');
      if (res.ok) {
        const data = await res.json();
        serverGames = Array.isArray(data.games) ? data.games : [];
      }
    } catch {
      // ignore network failure, fallback to localStorage
    }

    let localGames: SavedGameRecord[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_GAMES_KEY) || '[]');
      if (Array.isArray(raw)) localGames = raw;
    } catch {
      localGames = [];
    }

    const existingIds = new Set(serverGames.map((g) => g.id));
    const merged = [...serverGames, ...normalizeLocalGames(localGames, existingIds)];
    merged.sort((a, b) => {
      if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
      return b.plyCount - a.plyCount;
    });

    setDbGames(merged);
    setLoadingDb(false);
  };

  useEffect(() => {
    loadDatabase();
  }, [profile?.uid]);

  // Current explorer position
  const currentExplorerState = explorerHistory[explorerHistory.length - 1];
  const displayBoard = replayGame
    ? replayGame.frames?.[replayStep]?.board || emptyBoard()
    : currentExplorerState.board;
  const displayTurn: Side = replayGame
    ? replayGame.frames?.[replayStep]?.turn === 2
      ? 2
      : 1
    : currentExplorerState.turn;
  const displayPly = replayGame
    ? replayGame.frames?.[replayStep]?.plyCount ?? replayStep
    : explorerHistory.length - 1;
  const currentPosHash = useMemo(
    () => fastBoardHash(currentExplorerState.board, currentExplorerState.turn),
    [currentExplorerState.board, currentExplorerState.turn],
  );

  // Filter games reaching the current explorer position + build opening continuation stats
  const { positionGames, positionSummary, continuations } = useMemo(() => {
    const q = playerFilter.trim().toLowerCase();
    const baseFiltered = q
      ? dbGames.filter(
          (g) =>
            g.whitePlayer.toLowerCase().includes(q) ||
            g.blackPlayer.toLowerCase().includes(q) ||
            g.title.toLowerCase().includes(q),
        )
      : dbGames;

    const matched: DatabaseGameRecord[] = [];
    const contMap = new Map<
      string,
      {
        moveLabel: string;
        count: number;
        whiteWins: number;
        draws: number;
        blackWins: number;
        accSum: number;
        nextBoard: number[];
        nextTurn: Side;
      }
    >();

    for (const g of baseFiltered) {
      const frames = g.frames || [];
      let matchIdx = -1;
      for (let i = 0; i < frames.length; i++) {
        const fr = frames[i];
        if (!fr?.board || fr.board.length !== 64) continue;
        const frTurn: Side = fr.turn === 2 ? 2 : 1;
        if (fastBoardHash(fr.board, frTurn) === currentPosHash) {
          matchIdx = i;
          break;
        }
      }

      if (matchIdx >= 0) {
        matched.push(g);
        const nextFrame: GameReplayFrame | undefined = frames[matchIdx + 1];
        if (nextFrame?.board && nextFrame.board.length === 64) {
          const mvLabel = getGameMoveAtStep(g, matchIdx);
          const nextTurn: Side = nextFrame.turn === 2 ? 2 : 1;
          const prev = contMap.get(mvLabel);
          if (prev) {
            prev.count++;
            if (g.winnerSide === 1) prev.whiteWins++;
            else if (g.winnerSide === 2) prev.blackWins++;
            else prev.draws++;
            prev.accSum += g.avgAccuracy || 0;
          } else {
            contMap.set(mvLabel, {
              moveLabel: mvLabel,
              count: 1,
              whiteWins: g.winnerSide === 1 ? 1 : 0,
              draws: g.winnerSide === 0 ? 1 : 0,
              blackWins: g.winnerSide === 2 ? 1 : 0,
              accSum: g.avgAccuracy || 0,
              nextBoard: [...nextFrame.board],
              nextTurn,
            });
          }
        }
      }
    }

    // Ensure strict best-accuracy -> lowest-accuracy sort
    const listToShow = showAllIgnoringPos ? [...baseFiltered] : matched;
    listToShow.sort((a, b) => {
      if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
      return b.plyCount - a.plyCount;
    });

    const summaryTarget = showAllIgnoringPos ? baseFiltered : matched;
    const summary = {
      total: summaryTarget.length,
      whiteWins: summaryTarget.filter((g) => g.winnerSide === 1).length,
      draws: summaryTarget.filter((g) => g.winnerSide === 0).length,
      blackWins: summaryTarget.filter((g) => g.winnerSide === 2).length,
      avgAccuracy:
        summaryTarget.length > 0
          ? Number(
              (
                summaryTarget.reduce((s, g) => s + (g.avgAccuracy || 0), 0) / summaryTarget.length
              ).toFixed(1),
            )
          : 0,
    };

    const contList: ContinuationStat[] = Array.from(contMap.values())
      .map((c) => ({
        moveLabel: c.moveLabel,
        count: c.count,
        whiteWins: c.whiteWins,
        draws: c.draws,
        blackWins: c.blackWins,
        avgAccuracy: c.count > 0 ? Number((c.accSum / c.count).toFixed(1)) : 0,
        nextBoard: c.nextBoard,
        nextTurn: c.nextTurn,
      }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.avgAccuracy - a.avgAccuracy;
      });

    return { positionGames: listToShow, positionSummary: summary, continuations: contList };
  }, [dbGames, playerFilter, currentPosHash, showAllIgnoringPos]);

  const globalSummary = useMemo(() => {
    const total = dbGames.length;
    const whiteWins = dbGames.filter((g) => g.winnerSide === 1).length;
    const draws = dbGames.filter((g) => g.winnerSide === 0).length;
    const blackWins = dbGames.filter((g) => g.winnerSide === 2).length;
    const avgAccuracy =
      total > 0
        ? Number((dbGames.reduce((s, g) => s + (g.avgAccuracy || 0), 0) / total).toFixed(1))
        : 0;
    return { total, whiteWins, draws, blackWins, avgAccuracy };
  }, [dbGames]);

  const handleExplorerSquareClick = (sqIdx: number) => {
    if (replayGame) {
      // Exit replay mode and keep exploring from the displayed position
      const fr = replayGame.frames?.[replayStep];
      if (fr) {
        setExplorerHistory([
          {
            board: [...fr.board],
            turn: fr.turn === 2 ? 2 : 1,
            lastMoveSquares: [],
            moveLabel: 'Posição livre',
          },
        ]);
      }
      setReplayGame(null);
      setReplayStep(0);
    }

    const cur = explorerHistory[explorerHistory.length - 1];
    if (explorerSelectedSq !== -1) {
      const legal = getLegalMovesForPiece(cur.board, explorerSelectedSq, cur.turn);
      const chosen = legal.find((m) => m.to === sqIdx);
      if (chosen) {
        const { nextBoard, note, lastMoveSquares } = applyMoveBasic(cur.board, chosen, cur.turn);
        const shapes = findClosedShapes(nextBoard, cur.turn, null);
        if (shapes.length > 0) {
          shapes[0].targets.forEach((t) => {
            nextBoard[t] = 0;
          });
        }
        playGameSound(shapes.length ? 'shape' : chosen.type === 'jump' || chosen.type === 'edge' ? 'capture' : 'move', soundEnabled);
        setExplorerHistory((h) => [
          ...h,
          {
            board: Array.from(nextBoard),
            turn: otherSide(cur.turn),
            lastMoveSquares,
            moveLabel: shapes.length ? `${note} (${shapes[0].label})` : note,
          },
        ]);
        setExplorerSelectedSq(-1);
        return;
      }
    }

    if (cur.board[sqIdx] === cur.turn) {
      setExplorerSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
      return;
    }

    if (cur.board[sqIdx] === 0) {
      const { nextBoard, note, lastMoveSquares } = applyMoveBasic(
        cur.board,
        { type: 'place', to: sqIdx },
        cur.turn,
      );
      const shapes = findClosedShapes(nextBoard, cur.turn, null);
      if (shapes.length > 0) {
        shapes[0].targets.forEach((t) => {
          nextBoard[t] = 0;
        });
      }
      playGameSound(shapes.length ? 'shape' : 'place', soundEnabled);
      setExplorerHistory((h) => [
        ...h,
        {
          board: Array.from(nextBoard),
          turn: otherSide(cur.turn),
          lastMoveSquares,
          moveLabel: shapes.length ? `${note} (${shapes[0].label})` : note,
        },
      ]);
      setExplorerSelectedSq(-1);
    }
  };

  const explorerLegalTargets = useMemo(() => {
    const map = new Map<number, 'move' | 'jump' | 'edge'>();
    if (replayGame || explorerSelectedSq === -1) return map;
    getLegalMovesForPiece(
      currentExplorerState.board,
      explorerSelectedSq,
      currentExplorerState.turn,
    ).forEach((m) => {
      if (m.type !== 'place') map.set(m.to, m.type);
    });
    return map;
  }, [replayGame, explorerSelectedSq, currentExplorerState]);

  const handleDeleteGame = async (g: DatabaseGameRecord) => {
    if (profile) {
      try {
        const res = await authFetch(`/api/games/${g.id}`, { method: 'DELETE' });
        if (res.ok) {
          if (replayGame?.id === g.id) {
            setReplayGame(null);
            setReplayStep(0);
          }
          onNotify('Partida removida do banco.');
          loadDatabase();
          return;
        }
      } catch {
        // try local delete below
      }
    }
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_GAMES_KEY) || '[]');
      if (Array.isArray(raw)) {
        const filtered = raw.filter((item: SavedGameRecord) => item.id !== g.id);
        localStorage.setItem(LOCAL_GAMES_KEY, JSON.stringify(filtered));
      }
      if (replayGame?.id === g.id) {
        setReplayGame(null);
        setReplayStep(0);
      }
      loadDatabase();
      onNotify('Partida local removida.');
    } catch {
      onNotify('Não foi possível excluir esta partida.');
    }
  };

  // ==================== PUZZLE HANDLERS ====================
  const loadPuzzleByIndex = (nextIdx: number) => {
    const p = PUZZLE_PRESETS[nextIdx] || PUZZLE_PRESETS[0];
    setPuzzleIdx(nextIdx);
    setPuzzleBoard([...p.board]);
    setPuzzleTurn(p.turn);
    setPuzzleSelectedSq(-1);
    setPuzzleLastSquares([]);
    setPuzzleHintSquares([]);
    setPuzzleStatus('idle');
    setShowHint(false);
    setPuzzleMessage(`Encontre o melhor lance para as ${p.turn === 1 ? 'Brancas' : 'Pretas'}.`);
  };

  const applyPuzzleMove = (mv: TagmataMove) => {
    const activePuzzle = PUZZLE_PRESETS[puzzleIdx];
    const { nextBoard, lastMoveSquares } = applyMoveBasic(puzzleBoard, mv, puzzleTurn);
    const shapes = findClosedShapes(nextBoard, puzzleTurn, null);
    if (shapes.length > 0) {
      shapes[0].targets.forEach((t) => {
        nextBoard[t] = 0;
      });
    }

    if (puzzleStatus === 'custom') {
      playGameSound(shapes.length ? 'shape' : 'move', soundEnabled);
      setPuzzleBoard(Array.from(nextBoard));
      setPuzzleTurn(otherSide(puzzleTurn));
      setPuzzleLastSquares(lastMoveSquares);
      setPuzzleSelectedSq(-1);
      return;
    }

    const isMatch =
      mv.type === activePuzzle.sol.type &&
      mv.to === activePuzzle.sol.to &&
      (activePuzzle.sol.from === undefined || mv.from === activePuzzle.sol.from);

    if (isMatch) {
      playGameSound('win', soundEnabled);
      setPuzzleBoard(Array.from(nextBoard));
      setPuzzleTurn(otherSide(puzzleTurn));
      setPuzzleLastSquares(lastMoveSquares);
      setPuzzleHintSquares([]);
      setPuzzleSelectedSq(-1);
      setPuzzleStatus('solved');
      setPuzzleMessage('Correto! Excelente visão tática.');
    } else {
      playGameSound('capture', soundEnabled);
      setPuzzleStatus('wrong');
      setPuzzleSelectedSq(-1);
      setPuzzleMessage('Esse não é o lance mais forte. Tente novamente ou peça uma dica!');
    }
  };

  const handlePuzzleSquareClick = (sqIdx: number) => {
    if (puzzleStatus === 'solved') return;
    if (puzzleSelectedSq !== -1) {
      const legal = getLegalMovesForPiece(puzzleBoard, puzzleSelectedSq, puzzleTurn);
      const chosen = legal.find((m) => m.to === sqIdx);
      if (chosen) {
        applyPuzzleMove(chosen);
        return;
      }
    }
    if (puzzleBoard[sqIdx] === puzzleTurn) {
      setPuzzleSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
      return;
    }
    if (puzzleBoard[sqIdx] === 0) {
      applyPuzzleMove({ type: 'place', to: sqIdx });
    }
  };

  const generateRandomTactical = () => {
    const b = Array(64).fill(0);
    const pool = [18, 19, 20, 21, 26, 27, 28, 29, 34, 35, 36, 37, 42, 43, 44, 45].sort(
      () => Math.random() - 0.5,
    );
    pool.slice(0, 5).forEach((sq) => (b[sq] = 1));
    pool.slice(5, 10).forEach((sq) => (b[sq] = 2));
    setPuzzleBoard(b);
    setPuzzleTurn(1);
    setPuzzleSelectedSq(-1);
    setPuzzleLastSquares([]);
    setPuzzleHintSquares([]);
    setPuzzleStatus('custom');
    setShowHint(false);
    setPuzzleMessage('Posição tática aleatória pronta para praticar ou abrir no estúdio.');
  };

  const puzzleLegalTargets = useMemo(() => {
    const map = new Map<number, 'move' | 'jump' | 'edge'>();
    if (puzzleSelectedSq === -1 || puzzleStatus === 'solved') return map;
    getLegalMovesForPiece(puzzleBoard, puzzleSelectedSq, puzzleTurn).forEach((m) => {
      if (m.type !== 'place') map.set(m.to, m.type);
    });
    return map;
  }, [puzzleBoard, puzzleSelectedSq, puzzleTurn, puzzleStatus]);

  const activePuzzle = PUZZLE_PRESETS[puzzleIdx];
  const { w: dispW, bl: dispB } = countPieces(displayBoard);

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Treinar
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Explore o banco de partidas ordenado por precisão e resolva problemas táticos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c27] p-1 gap-1">
            <button
              type="button"
              onClick={() => setSubTab('database')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'database'
                  ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Banco de partidas
            </button>
            <button
              type="button"
              onClick={() => setSubTab('puzzles')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'puzzles'
                  ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5" />
              Problemas
            </button>
          </div>

          {onOpenTutorial && (
            <button
              type="button"
              onClick={onOpenTutorial}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131c27] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <GraduationCap className="w-3.5 h-3.5 text-sky-500" />
              Tutorial
            </button>
          )}
        </div>
      </div>

      {/* ==================== SUB-TAB: BANCO DE PARTIDAS ==================== */}
      {subTab === 'database' && (
        <div className="space-y-6">
          {/* Global Summary KPIs */}
          <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Partidas</div>
              <div className="text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {globalSummary.total}
              </div>
            </div>
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Vitórias (B)</div>
              <div className="text-xl font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                {globalSummary.whiteWins}
              </div>
            </div>
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Empates</div>
              <div className="text-xl font-mono font-bold tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                {globalSummary.draws}
              </div>
            </div>
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Derrotas (P)</div>
              <div className="text-xl font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                {globalSummary.blackWins}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Precisão média</div>
              <div className="text-xl font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400 mt-0.5">
                {formatAccuracy(globalSummary.avgAccuracy)}
              </div>
            </div>
          </section>

          {/* Explorer Board + Popular Continuations */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,480px)_1fr] gap-6 items-start">
            {/* Left: Interactive Board */}
            <div className="w-full max-w-[480px] mx-auto flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {replayGame
                    ? `Replay: ${replayGame.whitePlayer} vs ${replayGame.blackPlayer}`
                    : 'Explorador de posições'}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {dispW}B × {dispB}P · Lance {displayPly}
                </span>
              </div>

              <TagmataBoard
                board={displayBoard}
                theme={boardTheme}
                flipped={explorerFlipped}
                selectedSq={replayGame ? -1 : explorerSelectedSq}
                legalTargets={explorerLegalTargets}
                lastMoveSquares={replayGame ? [] : currentExplorerState.lastMoveSquares}
                interactive
                onSquareClick={handleExplorerSquareClick}
              />

              {/* Board / Replay Controls */}
              {replayGame ? (
                <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-lg p-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setReplayStep(0)}
                      className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Início"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplayStep((s) => Math.max(0, s - 1))}
                      className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Lance anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-2 font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                      {replayStep + 1}/{replayGame.frames?.length || 1}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setReplayStep((s) =>
                          Math.min((replayGame.frames?.length || 1) - 1, s + 1),
                        )
                      }
                      className="p-2 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 hover:opacity-90"
                      title="Próximo lance"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadToEngine([...displayBoard], displayTurn)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Analisar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReplayGame(null);
                        setReplayStep(0);
                      }}
                      className="px-2.5 py-1.5 rounded-md border border-rose-500/40 text-xs font-semibold text-rose-600 dark:text-rose-400"
                    >
                      Sair
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (explorerHistory.length > 1) {
                          setExplorerHistory((h) => h.slice(0, -1));
                          setExplorerSelectedSq(-1);
                        }
                      }}
                      disabled={explorerHistory.length <= 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131c27] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExplorerHistory([
                          { board: emptyBoard(), turn: 1, lastMoveSquares: [], moveLabel: 'Início' },
                        ]);
                        setExplorerSelectedSq(-1);
                      }}
                      disabled={explorerHistory.length <= 1}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131c27] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Início
                    </button>
                    <button
                      type="button"
                      onClick={() => setExplorerFlipped((f) => !f)}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131c27] text-slate-700 dark:text-slate-200"
                      title="Inverter tabuleiro"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadToEngine([...currentExplorerState.board], currentExplorerState.turn)
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-500/40 text-sky-600 dark:text-sky-400 text-xs font-semibold hover:bg-sky-500/10"
                  >
                    <Cpu className="w-3.5 h-3.5" />
                    Abrir na Engine
                  </button>
                </div>
              )}

              {/* Explorer Move Sequence Breadcrumb */}
              {!replayGame && explorerHistory.length > 1 && (
                <div className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#0d141d] text-xs font-mono text-slate-700 dark:text-slate-300 tabular-nums">
                  {explorerHistory
                    .slice(1)
                    .map((h, i) => `${i + 1}. ${h.moveLabel}`)
                    .join('  ')}
                </div>
              )}
            </div>

            {/* Right: Most Popular Continuations */}
            <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Continuações mais populares
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    {positionSummary.total} partida(s) nesta posição ·{' '}
                    {positionSummary.whiteWins}V / {positionSummary.draws}E / {positionSummary.blackWins}D
                    {positionSummary.avgAccuracy > 0 && ` · Precisão ${formatAccuracy(positionSummary.avgAccuracy)}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadDatabase}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Atualizar banco"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDb ? 'animate-spin' : ''}`} />
                  Atualizar
                </button>
              </div>

              {continuations.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0d141d] rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                  {dbGames.length === 0
                    ? 'Nenhuma partida registrada ainda. Jogue online ou contra a engine para alimentar as estatísticas.'
                    : 'Nenhuma continuação cadastrada para esta posição exata. Volte um lance ou veja todas as partidas abaixo.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="pb-2 grid grid-cols-[minmax(72px,1.2fr)_56px_1fr_64px] gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>Lance</span>
                    <span className="text-right">Jogos</span>
                    <span>Resultado (B / E / P)</span>
                    <span className="text-right">Precisão</span>
                  </div>
                  {continuations.slice(0, 14).map((c) => {
                    const total = c.count || 1;
                    const wp = (c.whiteWins / total) * 100;
                    const dp = (c.draws / total) * 100;
                    const bp = (c.blackWins / total) * 100;
                    return (
                      <button
                        key={c.moveLabel}
                        type="button"
                        onClick={() => {
                          setReplayGame(null);
                          setExplorerHistory((h) => [
                            ...h,
                            {
                              board: [...c.nextBoard],
                              turn: c.nextTurn,
                              lastMoveSquares: [],
                              moveLabel: c.moveLabel,
                            },
                          ]);
                          setExplorerSelectedSq(-1);
                        }}
                        className="w-full py-2.5 grid grid-cols-[minmax(72px,1.2fr)_56px_1fr_64px] gap-2 items-center text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md px-1 transition-colors cursor-pointer"
                      >
                        <span className="font-mono text-sm font-bold text-sky-600 dark:text-sky-400 truncate">
                          {c.moveLabel}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-right text-slate-700 dark:text-slate-300">
                          {c.count}
                        </span>
                        <div className="flex flex-col gap-1">
                          <div className="h-3 rounded overflow-hidden flex bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                            {wp > 0 && (
                              <div
                                className="bg-slate-100 h-full"
                                style={{ width: `${wp}%` }}
                                title={`Brancas: ${c.whiteWins}`}
                              />
                            )}
                            {dp > 0 && (
                              <div
                                className="bg-slate-400 h-full"
                                style={{ width: `${dp}%` }}
                                title={`Empates: ${c.draws}`}
                              />
                            )}
                            {bp > 0 && (
                              <div
                                className="bg-slate-900 h-full"
                                style={{ width: `${bp}%` }}
                                title={`Pretas: ${c.blackWins}`}
                              />
                            )}
                          </div>
                          <div className="flex justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>{Math.round(wp)}%</span>
                            <span>{Math.round(dp)}%</span>
                            <span>{Math.round(bp)}%</span>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-right text-slate-900 dark:text-white">
                          {formatAccuracy(c.avgAccuracy)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Clique em qualquer casa no tabuleiro ao lado ou em uma continuação acima para filtrar as partidas abaixo.
              </p>
            </section>
          </div>

          {/* Bottom Table: All Games Sorted from Best Accuracy to Lowest */}
          <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Partidas jogadas (melhor → menor precisão)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Exibindo {positionGames.length} de {dbGames.length} partida(s) · ordenadas por precisão média decrescente.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={playerFilter}
                    onChange={(e) => setPlayerFilter(e.target.value)}
                    placeholder="Filtrar jogador..."
                    className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllIgnoringPos((v) => !v)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                    showAllIgnoringPos
                      ? 'bg-sky-600 dark:bg-sky-500 border-sky-500 text-white dark:text-slate-950'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {showAllIgnoringPos ? 'Mostrando todas' : 'Filtrar pela posição'}
                </button>
              </div>
            </div>

            {loadingDb ? (
              <p className="text-sm text-slate-500 py-6 text-center">Carregando banco de partidas...</p>
            ) : positionGames.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
                Nenhuma partida encontrada para este filtro.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pr-3 font-semibold">#</th>
                      <th className="py-2.5 pr-3 font-semibold">Brancas vs Pretas</th>
                      <th className="py-2.5 pr-3 font-semibold text-center">Resultado</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">Precisão (Média)</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">Brancas / Pretas</th>
                      <th className="py-2.5 pr-3 font-semibold text-right">Lances</th>
                      <th className="py-2.5 pr-3 font-semibold">Modo</th>
                      <th className="py-2.5 font-semibold text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {positionGames.map((g, idxNum) => (
                      <tr
                        key={`${g.source}-${g.id}`}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          replayGame?.id === g.id ? 'bg-sky-500/10' : ''
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono tabular-nums text-slate-400">
                          {idxNum + 1}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {g.whitePlayer} <span className="text-slate-400 font-normal">vs</span>{' '}
                            {g.blackPlayer}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {g.dateLabel}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-center">
                          <span
                            className={`font-mono font-bold tabular-nums px-2 py-0.5 rounded ${
                              g.winnerSide === 1
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : g.winnerSide === 2
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {resultLabel(g.winnerSide)}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold tabular-nums text-sky-600 dark:text-sky-400">
                          {formatAccuracy(g.avgAccuracy)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatAccuracy(g.whiteAccuracy)} / {formatAccuracy(g.blackAccuracy)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {g.plyCount}
                        </td>
                        <td className="py-3 pr-3 text-slate-500 dark:text-slate-400 capitalize">
                          {g.source === 'online' ? 'Online' : g.source === 'engine' ? 'Engine' : 'Local'}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReplayGame(g);
                                setReplayStep(0);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-2.5 py-1 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 font-semibold hover:opacity-90"
                            >
                              Ver
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const fr = g.frames?.[g.frames.length - 1] || g.frames?.[0];
                                if (fr?.board) {
                                  onLoadToEngine([...fr.board], fr.turn === 2 ? 2 : 1);
                                }
                              }}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Analisar na Synthesia 3.0"
                            >
                              Estúdio
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGame(g)}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-500"
                              title="Excluir (se for sua partida)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== SUB-TAB: PROBLEMAS TÁTICOS ==================== */}
      {subTab === 'puzzles' && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,520px)_1fr] gap-6 items-start">
          {/* Board */}
          <div className="w-full max-w-[520px] mx-auto flex flex-col gap-3">
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">
                {puzzleStatus === 'custom' ? 'Posição aleatória' : activePuzzle.name}
              </span>
              <span className="font-mono text-sky-600 dark:text-sky-400 font-semibold">
                {puzzleTurn === 1 ? 'Brancas jogam' : 'Pretas jogam'}
              </span>
            </div>

            <TagmataBoard
              board={puzzleBoard}
              theme={boardTheme}
              selectedSq={puzzleSelectedSq}
              legalTargets={puzzleLegalTargets}
              lastMoveSquares={puzzleLastSquares}
              hintSquares={puzzleHintSquares}
              interactive={puzzleStatus !== 'solved'}
              onSquareClick={handlePuzzleSquareClick}
            />
          </div>

          {/* Puzzle Controls & List */}
          <div className="space-y-4">
            <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <div className="text-xs font-medium text-sky-600 dark:text-sky-400">
                  {puzzleStatus === 'custom' ? 'Treino livre' : `Nível: ${activePuzzle.level}`}
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {puzzleStatus === 'custom' ? 'Posição tática gerada' : activePuzzle.name}
                </h2>
                <p
                  className={`text-sm mt-2 font-medium ${
                    puzzleStatus === 'solved'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : puzzleStatus === 'wrong'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {puzzleMessage}
                </p>
                {showHint && puzzleStatus !== 'custom' && (
                  <p className="mt-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                    Dica: {activePuzzle.hint}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {puzzleStatus !== 'custom' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowHint(true);
                        const sol = activePuzzle.sol;
                        setPuzzleHintSquares(
                          sol.from !== undefined ? [sol.from, sol.to] : [sol.to],
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/10"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      Ver dica
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        loadPuzzleByIndex(puzzleIdx);
                        window.setTimeout(() => applyPuzzleMove(activePuzzle.sol), 120);
                      }}
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      Mostrar solução
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => loadPuzzleByIndex((puzzleIdx + 1) % PUZZLE_PRESETS.length)}
                  className="px-3.5 py-2 rounded-lg bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold"
                >
                  Próximo problema
                </button>
                <button
                  type="button"
                  onClick={generateRandomTactical}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Gerar posição
                </button>
                <button
                  type="button"
                  onClick={() => onLoadToEngine([...puzzleBoard], puzzleTurn)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Analisar na Engine
                </button>
              </div>
            </section>

            {/* Puzzle Picker List */}
            <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2.5">
                Lista de problemas ({PUZZLE_PRESETS.length})
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {PUZZLE_PRESETS.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => loadPuzzleByIndex(i)}
                    className={`w-full py-2.5 px-2 rounded-md flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                      puzzleStatus !== 'custom' && puzzleIdx === i
                        ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span>
                      {i + 1}. {p.name}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {p.level}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
