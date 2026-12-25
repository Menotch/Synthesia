import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Eraser,
  Lightbulb,
  Play,
  RotateCcw,
  Save,
  Square,
  Undo2,
} from 'lucide-react';
import { TagmataBoard } from './TagmataBoard';
import { SynthesiaEngineClient } from '../game/engineClient';
import { evaluateBoard30, type SearchResult } from '../game/engineCore';
import { computeGameAccuracy } from '../game/accuracy';
import {
  CLOCK_OPTIONS,
  RATING_LABELS,
  applyMoveBasic,
  categoryFromClockMode,
  checkEndCondition,
  countPieces,
  fastBoardHash,
  findClosedShapes,
  formatClockMs,
  formatMoveVerbose,
  getLegalMovesForPiece,
  getRequiredPieceDiff,
  otherSide,
  parseClockMode,
  sqName,
  type ClosedShape,
  type Side,
  type TagmataMove,
} from '../game/rules';
import { authFetch } from '../lib/firebase';
import { playGameSound } from '../lib/sound';
import type { BoardArrow, BoardTheme, SavedGameRecord, UnifiedProfile } from '../types';
import type { GameReplayFrame } from '../game/rules_types';

interface EngineArenaViewProps {
  profile: UnifiedProfile | null;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  defaultDepth: number;
  defaultThinkMs: number;
  loadedStudyBoard?: { board: number[]; turn: 1 | 2 } | null;
  onClearLoadedBoard?: () => void;
  onGoToTrain?: () => void;
  onProfileChanged: () => void;
  onNotify: (msg: string) => void;
}

type EngineMode = 'aiB' | 'aiW' | 'free';
type BotLevel = 'beginner' | 'easy' | 'intermediate' | 'advanced' | 'expert' | 'master';
type DrawTool = 'play' | 'mark' | 'arrow-green' | 'arrow-red';

const BOT_CONFIG: Record<BotLevel, { label: string; elo: number; depth: number; ms: number; noise: number }> = {
  beginner: { label: 'Iniciante (800)', elo: 800, depth: 1, ms: 160, noise: 0.4 },
  easy: { label: 'Fácil (1050)', elo: 1050, depth: 2, ms: 300, noise: 0.2 },
  intermediate: { label: 'Intermediário (1350)', elo: 1350, depth: 3, ms: 550, noise: 0.05 },
  advanced: { label: 'Avançado (1650)', elo: 1650, depth: 4, ms: 1000, noise: 0 },
  expert: { label: 'Expert (1950)', elo: 1950, depth: 5, ms: 1800, noise: 0 },
  master: { label: 'Mestre Synthesia 3.0 (Máx)', elo: 2250, depth: 6, ms: 3200, noise: 0 },
};

interface Snapshot {
  board: number[];
  turn: Side;
  plyCount: number;
  usedShapes: string[];
  notes: string[];
  lastMoveSquares: number[];
  shapesCount: { 1: number; 2: number };
  prevEval: number;
  positionCounts: Record<string, number>;
}

const LOCAL_GAMES_KEY = 'tagmata_local_games_v30';

export const EngineArenaView: React.FC<EngineArenaViewProps> = ({
  profile,
  boardTheme,
  soundEnabled,
  defaultDepth,
  defaultThinkMs,
  loadedStudyBoard,
  onClearLoadedBoard,
  onGoToTrain,
  onProfileChanged,
  onNotify,
}) => {
  const [board, setBoard] = useState<number[]>(() => Array(64).fill(0));
  const [turn, setTurn] = useState<Side>(1);
  const [plyCount, setPlyCount] = useState(0);
  const [gameOver, setGameOver] = useState(false);
  const [resultText, setResultText] = useState('');
  const [selectedSq, setSelectedSq] = useState(-1);
  const [pendingShapes, setPendingShapes] = useState<ClosedShape[]>([]);
  const [usedShapes, setUsedShapes] = useState<string[]>([]);
  const [extraActionActive, setExtraActionActive] = useState(false);
  const [lastMoveSquares, setLastMoveSquares] = useState<number[]>([]);
  const [hintSquares, setHintSquares] = useState<number[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [frames, setFrames] = useState<GameReplayFrame[]>([{ board: Array(64).fill(0), turn: 1, plyCount: 0 }]);
  const [shapesCount, setShapesCount] = useState<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [positionCounts, setPositionCounts] = useState<Record<string, number>>({});

  // Controls
  const [mode, setMode] = useState<EngineMode>('aiB');
  const [botLevel, setBotLevel] = useState<BotLevel>('advanced');
  const [clockMode, setClockMode] = useState('0+0');
  const [analysisDepth, setAnalysisDepth] = useState(defaultDepth);
  const [analysisMs, setAnalysisMs] = useState(defaultThinkMs);
  const [whiteMs, setWhiteMs] = useState(0);
  const [blackMs, setBlackMs] = useState(0);
  const [clockRunning, setClockRunning] = useState(false);
  const [halved400, setHalved400] = useState(false);

  // Engine telemetry
  const [thinking, setThinking] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [evalScore, setEvalScore] = useState(0);
  const [lastGrade, setLastGrade] = useState<{ title: string; desc: string; note: string; color: string }>({
    title: 'Synthesia 3.0 pronta',
    desc: 'Clique em uma casa vazia para colocar peça ou selecione uma peça para mover.',
    note: '—',
    color: '#38bdf8',
  });
  const [analysisResult, setAnalysisResult] = useState<SearchResult | null>(null);

  // Drawing tools (only in Engine/Analysis view!)
  const [drawTool, setDrawTool] = useState<DrawTool>('play');
  const [marks, setMarks] = useState<Map<number, string>>(() => new Map());
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [arrowStart, setArrowStart] = useState(-1);

  // Pre-move state while engine is thinking
  const [premove, setPremove] = useState<{ mode: 'place' | 'piece'; from?: number; to: number } | null>(null);

  const engineRef = useRef<SynthesiaEngineClient | null>(null);
  const clockTickRef = useRef(Date.now());
  const stateRef = useRef({
    board,
    turn,
    plyCount,
    gameOver,
    usedShapes,
    notes,
    shapesCount,
    positionCounts,
    evalScore,
    mode,
    botLevel,
    clockMode,
    extraActionActive,
    pendingShapes,
    whiteMs,
    blackMs,
    halved400,
    frames,
  });
  stateRef.current = {
    board,
    turn,
    plyCount,
    gameOver,
    usedShapes,
    notes,
    shapesCount,
    positionCounts,
    evalScore,
    mode,
    botLevel,
    clockMode,
    extraActionActive,
    pendingShapes,
    whiteMs,
    blackMs,
    halved400,
    frames,
  };

  useEffect(() => {
    engineRef.current = new SynthesiaEngineClient();
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  // (Games DB & Puzzles live in the dedicated Treinar tab)

  // Load study board when routed from StudiesView
  useEffect(() => {
    if (loadedStudyBoard) {
      engineRef.current?.cancelAll();
      setAutoPlay(false);
      setBoard([...loadedStudyBoard.board]);
      setTurn(loadedStudyBoard.turn);
      setPlyCount(0);
      setGameOver(false);
      setResultText('');
      setMode('free');
      setSelectedSq(-1);
      setPendingShapes([]);
      setUsedShapes([]);
      setExtraActionActive(false);
      setNotes([]);
      setFrames([{ board: [...loadedStudyBoard.board], turn: loadedStudyBoard.turn, plyCount: 0 }]);
      setHistory([]);
      setHintSquares([]);
      setAnalysisResult(null);
      setEvalScore(evaluateBoard30(new Uint8Array(loadedStudyBoard.board), loadedStudyBoard.turn, 0, null));
      onClearLoadedBoard?.();
      onNotify('Posição do estudo carregada no estúdio de análise!');
    }
  }, [loadedStudyBoard]);

  // Clock loop
  useEffect(() => {
    const { base } = parseClockMode(clockMode);
    if (!base || !clockRunning || gameOver) return;
    clockTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = now - clockTickRef.current;
      clockTickRef.current = now;
      if (stateRef.current.turn === 1) {
        setWhiteMs((prev) => {
          const next = Math.max(0, prev - dt);
          if (next <= 0) {
            setGameOver(true);
            setClockRunning(false);
            setResultText('0-1 Tempo das Brancas esgotado');
            playGameSound('win', soundEnabled);
          }
          return next;
        });
      } else {
        setBlackMs((prev) => {
          const next = Math.max(0, prev - dt);
          if (next <= 0) {
            setGameOver(true);
            setClockRunning(false);
            setResultText('1-0 Tempo das Pretas esgotado');
            playGameSound('win', soundEnabled);
          }
          return next;
        });
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [clockMode, clockRunning, gameOver, soundEnabled]);

  const resetGame = (newClockMode?: string) => {
    engineRef.current?.cancelAll();
    setThinking(false);
    setAutoPlay(false);
    const cm = newClockMode ?? clockMode;
    const { base } = parseClockMode(cm);
    setBoard(Array(64).fill(0));
    setTurn(1);
    setPlyCount(0);
    setGameOver(false);
    setResultText('');
    setSelectedSq(-1);
    setPendingShapes([]);
    setUsedShapes([]);
    setExtraActionActive(false);
    setLastMoveSquares([]);
    setHintSquares([]);
    setNotes([]);
    setFrames([{ board: Array(64).fill(0), turn: 1, plyCount: 0 }]);
    setShapesCount({ 1: 0, 2: 0 });
    setHistory([]);
    setPositionCounts({});
    setHalved400(false);
    setWhiteMs(base * 1000);
    setBlackMs(base * 1000);
    setClockRunning(false);
    setEvalScore(0);
    setAnalysisResult(null);
    setPremove(null);
    setLastGrade({
      title: 'Synthesia 3.0 pronta',
      desc: 'Clique em uma casa vazia para colocar peça ou selecione uma peça para mover.',
      note: '—',
      color: '#38bdf8',
    });
  };

  const persistGameRecord = async (
    outcome: 'win' | 'loss' | 'draw',
    finalBoard: number[],
    finalNotes: string[],
    finalFrames: GameReplayFrame[],
    finalPly: number,
  ) => {
    if (!finalNotes.length) return;
    const { w, bl } = countPieces(finalBoard);
    const cat = categoryFromClockMode(stateRef.current.clockMode);
    const botInfo = BOT_CONFIG[stateRef.current.botLevel];
    const oppName = stateRef.current.mode === 'free' ? '2º Jogador (Local)' : `Synthesia ${botInfo.label}`;
    const pSide = stateRef.current.mode === 'aiW' ? 2 : 1;
    const humanName = profile?.nick || 'Local';
    const whitePlayer = pSide === 1 ? humanName : oppName;
    const blackPlayer = pSide === 2 ? humanName : oppName;
    const acc = computeGameAccuracy(finalFrames);
    const winnerSide: 0 | 1 | 2 =
      outcome === 'draw' ? 0 : outcome === 'win' ? pSide : pSide === 1 ? 2 : 1;

    if (profile) {
      try {
        await authFetch('/api/games', {
          method: 'POST',
          body: JSON.stringify({
            title: `${whitePlayer} vs ${blackPlayer} · ${finalPly} lances`,
            opponentName: oppName,
            opponentElo: stateRef.current.mode === 'free' ? 1000 : botInfo.elo,
            playerSide: pSide,
            outcome,
            category: cat,
            source: stateRef.current.mode === 'free' ? 'local' : 'engine',
            plyCount: finalPly,
            whitePieces: w,
            blackPieces: bl,
            whitePlayer,
            blackPlayer,
            moves: finalNotes,
            frames: finalFrames,
          }),
        });
        return;
      } catch {
        // fall through to local save
      }
    }

    const entry: SavedGameRecord = {
      id: Date.now(),
      title: `${whitePlayer} vs ${blackPlayer} · ${finalPly} lances`,
      opponentName: oppName,
      opponentElo: stateRef.current.mode === 'free' ? 1000 : botInfo.elo,
      playerSide: pSide,
      outcome,
      category: cat,
      source: stateRef.current.mode === 'free' ? 'local' : 'engine',
      plyCount: finalPly,
      whitePieces: w,
      blackPieces: bl,
      whitePlayer,
      blackPlayer,
      whiteAccuracy: acc.whiteAccuracy,
      blackAccuracy: acc.blackAccuracy,
      avgAccuracy: acc.avgAccuracy,
      winnerSide,
      moves: finalNotes,
      frames: finalFrames,
      dateLabel: new Date().toLocaleString('pt-BR'),
    };
    try {
      const existing = JSON.parse(localStorage.getItem(LOCAL_GAMES_KEY) || '[]');
      const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 60);
      localStorage.setItem(LOCAL_GAMES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  };

  const classifyMove = (oldEv: number, newEv: number, mover: Side, captured: number, note: string) => {
    const diff = mover === 1 ? newEv - oldEv : oldEv - newEv;
    let title = '• Bom';
    let desc = 'Mantém o equilíbrio da posição';
    let color = '#94a3b8';
    if (captured >= 2 || diff >= 220) {
      title = '!! Brilhante';
      desc = 'Lance tático decisivo com ganho material';
      color = '#22d3ee';
    } else if (diff >= 110) {
      title = '! Excelente';
      desc = 'Ganha vantagem clara ou recupera o jogo';
      color = '#38bdf8';
    } else if (diff >= 30) {
      title = '✓ Melhor';
      desc = 'Escolha precisa para a posição';
      color = '#22c55e';
    } else if (diff >= -40) {
      title = '• Bom';
      desc = 'Lance sólido e consistente';
      color = '#cbd5e1';
    } else if (diff >= -95) {
      title = '?! Imprecisão';
      desc = 'Permite contra-jogo ao oponente';
      color = '#f59e0b';
    } else if (diff >= -185) {
      title = '? Erro';
      desc = 'Perde vantagem posicional ou material';
      color = '#f97316';
    } else {
      title = '?? Erro grave';
      desc = 'Permite fechamento de forma ou captura imediata';
      color = '#ef4444';
    }
    setLastGrade({ title, desc, note, color });
  };

  const finalizeTurn = async (
    nextBoard: number[],
    note: string,
    mover: Side,
    captured: number,
    nextUsed: string[],
    nextShapesCount: { 1: number; 2: number },
    nextLastMove: number[],
    overrideNotes?: string[],
  ) => {
    const s = stateRef.current;
    const baseNotes = overrideNotes ?? s.notes;
    const finalNote = s.extraActionActive ? `${baseNotes[baseNotes.length - 1] || ''} → ${note}` : note;
    const nextNotes = s.extraActionActive ? [...baseNotes.slice(0, -1), finalNote] : [...baseNotes, finalNote];
    const nextPly = s.plyCount + 1;
    let nextTurn: Side = otherSide(mover);

    const { base, inc } = parseClockMode(s.clockMode);
    if (base > 0) {
      if (mover === 1) setWhiteMs((v) => v + inc * 1000);
      else setBlackMs((v) => v + inc * 1000);
      if (nextPly === 400 && !s.halved400) {
        setHalved400(true);
        setWhiteMs((v) => Math.max(1000, Math.floor(v * 0.5)));
        setBlackMs((v) => Math.max(1000, Math.floor(v * 0.5)));
        onNotify('Lance 400: tempo de ambos os relógios reduzido pela metade!');
      }
      setClockRunning(true);
    }

    const posKey = fastBoardHash(nextBoard, nextTurn);
    const nextCounts = { ...s.positionCounts, [posKey]: (s.positionCounts[posKey] || 0) + 1 };
    const endCheck = checkEndCondition(nextBoard, nextTurn, nextPly, nextCounts);
    if (endCheck.passTurn) {
      nextTurn = mover;
      nextNotes.push('Passe (bloqueio)');
    }

    const newEval = evaluateBoard30(new Uint8Array(nextBoard), nextTurn, nextPly, new Set(nextUsed));
    classifyMove(s.evalScore, newEval, mover, captured, finalNote);

    const nextFrames = [...s.frames, { board: [...nextBoard], turn: nextTurn, plyCount: nextPly }];

    setBoard(nextBoard);
    setTurn(nextTurn);
    setPlyCount(nextPly);
    setUsedShapes(nextUsed);
    setShapesCount(nextShapesCount);
    setLastMoveSquares(nextLastMove);
    setNotes(nextNotes);
    setFrames(nextFrames);
    setPositionCounts(nextCounts);
    setEvalScore(newEval);
    setSelectedSq(-1);
    setPendingShapes([]);
    setExtraActionActive(false);
    setHintSquares([]);

    if (endCheck.over) {
      setGameOver(true);
      setClockRunning(false);
      setAutoPlay(false);
      setResultText(endCheck.resultText);
      playGameSound('win', soundEnabled);

      const playerSide: Side = s.mode === 'aiW' ? 2 : 1;
      const outcomeTag: 'win' | 'loss' | 'draw' =
        endCheck.winnerSide === 0 ? 'draw' : endCheck.winnerSide === playerSide ? 'win' : 'loss';

      await persistGameRecord(outcomeTag, nextBoard, nextNotes, nextFrames, nextPly);

      if (profile && (s.mode === 'aiB' || s.mode === 'aiW')) {
        try {
          const res = await authFetch('/api/ratings/engine-result', {
            method: 'POST',
            body: JSON.stringify({
              clockMode: s.clockMode,
              botLevel: s.botLevel,
              winnerSide: endCheck.winnerSide,
              playerSide,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const catLabel = RATING_LABELS[data.category as keyof typeof RATING_LABELS] || data.category;
            onNotify(`${endCheck.resultText} (${catLabel}: ${data.delta >= 0 ? '+' : ''}${data.delta})`);
            onProfileChanged();
            return;
          }
        } catch {
          // ignore
        }
      }
      onNotify(endCheck.resultText);
    }
  };

  const executeMove = async (mv: TagmataMove, isAI: boolean) => {
    const s = stateRef.current;
    if (s.gameOver) return;

    if (!isAI && !s.extraActionActive) {
      setHistory((h) => [
        ...h,
        {
          board: [...s.board],
          turn: s.turn,
          plyCount: s.plyCount,
          usedShapes: [...s.usedShapes],
          notes: [...s.notes],
          lastMoveSquares: [...lastMoveSquares],
          shapesCount: { ...s.shapesCount },
          prevEval: s.evalScore,
          positionCounts: { ...s.positionCounts },
        },
      ]);
    }

    const { nextBoard, note, captured, lastMoveSquares: lm } = applyMoveBasic(s.board, mv, s.turn);
    const usedSet = new Set(s.usedShapes);
    const shapes = findClosedShapes(nextBoard, s.turn, usedSet);

    playGameSound(
      shapes.length ? 'shape' : captured > 0 ? 'capture' : mv.type === 'place' ? 'place' : 'move',
      soundEnabled,
    );

    if (shapes.length > 0 && !s.extraActionActive) {
      if (isAI) {
        const best = [...shapes].sort((a, b) => b.targets.length - a.targets.length)[0];
        best.targets.forEach((t) => {
          nextBoard[t] = 0;
        });
        const nextUsed = [...s.usedShapes, best.key];
        const nextShapesCount = { ...s.shapesCount, [s.turn]: s.shapesCount[s.turn] + 1 };
        await finalizeTurn(
          Array.from(nextBoard),
          `${note} (${best.label})`,
          s.turn,
          captured + best.targets.length,
          nextUsed,
          nextShapesCount,
          lm,
        );
        return;
      } else {
        setBoard(Array.from(nextBoard));
        setLastMoveSquares(lm);
        setSelectedSq(-1);
        setPendingShapes(shapes);
        setNotes((prev) => [...prev, note]);
        return;
      }
    }

    await finalizeTurn(
      Array.from(nextBoard),
      note,
      s.turn,
      captured,
      s.usedShapes,
      s.shapesCount,
      lm,
    );
  };

  const resolvePendingShape = async (shapeIndex: number) => {
    const sh = pendingShapes[shapeIndex];
    if (!sh) return;
    const nextBoard = [...board];
    sh.targets.forEach((t) => {
      nextBoard[t] = 0;
    });
    const nextUsed = [...usedShapes, sh.key];
    const nextShapesCount = { ...shapesCount, [turn]: shapesCount[turn] + 1 };
    const baseNote = notes[notes.length - 1] || '';
    const trimmedNotes = notes.slice(0, -1);
    playGameSound('capture', soundEnabled);
    await finalizeTurn(
      nextBoard,
      `${baseNote} (${sh.label})`,
      turn,
      sh.targets.length,
      nextUsed,
      nextShapesCount,
      lastMoveSquares,
      trimmedNotes,
    );
  };

  const skipPendingShape = () => {
    if (!pendingShapes.length) return;
    setPendingShapes([]);
    setExtraActionActive(true);
  };

  const endExtraAction = async () => {
    if (!extraActionActive) return;
    const lastNote = notes[notes.length - 1] || '';
    const trimmed = notes.slice(0, -1);
    await finalizeTurn([...board], lastNote, turn, 0, usedShapes, shapesCount, lastMoveSquares, trimmed);
  };

  // Trigger AI turn in Web Worker
  useEffect(() => {
    if (gameOver || pendingShapes.length > 0 || extraActionActive || thinking) return;
    const aiTurn = (mode === 'aiB' && turn === 2) || (mode === 'aiW' && turn === 1);
    if (!aiTurn) return;

    let cancelled = false;
    const cfg = BOT_CONFIG[botLevel];
    setThinking(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await engineRef.current!.search(stateRef.current.board, stateRef.current.turn, {
          maxDepth: cfg.depth,
          maxMs: cfg.ms,
          multiPv: 1,
          plyCount: stateRef.current.plyCount,
          usedShapes: stateRef.current.usedShapes,
          noise: cfg.noise,
        });
        if (!cancelled && res.best && !stateRef.current.gameOver) {
          setAnalysisResult(res);
          setEvalScore(res.score);
          await executeMove(res.best, true);
        }
      } catch {
        // worker cancelled or reset
      } finally {
        if (!cancelled) setThinking(false);
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [turn, mode, gameOver, pendingShapes.length, extraActionActive, botLevel]);

  // Engine vs Engine loop
  useEffect(() => {
    if (!autoPlay || gameOver || pendingShapes.length > 0) return;
    let cancelled = false;
    const runStep = async () => {
      setThinking(true);
      try {
        const res = await engineRef.current!.search(stateRef.current.board, stateRef.current.turn, {
          maxDepth: analysisDepth,
          maxMs: Math.min(analysisMs, 1400),
          multiPv: 1,
          plyCount: stateRef.current.plyCount,
          usedShapes: stateRef.current.usedShapes,
        });
        if (!cancelled && res.best && !stateRef.current.gameOver) {
          setAnalysisResult(res);
          setEvalScore(res.score);
          await executeMove(res.best, true);
        }
      } catch {
        // cancelled
      } finally {
        if (!cancelled) setThinking(false);
      }
    };
    const timer = window.setTimeout(runStep, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoPlay, plyCount, gameOver, pendingShapes.length]);

  const runAnalysis = async (playBest: boolean, multiPvCount = 3) => {
    if (gameOver || thinking) return;
    setThinking(true);
    try {
      const res = await engineRef.current!.search(board, turn, {
        maxDepth: analysisDepth,
        maxMs: analysisMs,
        multiPv: multiPvCount,
        plyCount,
        usedShapes,
      });
      setAnalysisResult(res);
      setEvalScore(res.score);
      if (res.best) {
        setHintSquares(res.best.from !== undefined ? [res.best.from, res.best.to] : [res.best.to]);
        if (playBest) {
          await executeMove(res.best, true);
        }
      }
    } catch {
      onNotify('Análise interrompida.');
    } finally {
      setThinking(false);
    }
  };

  const handleSquareClick = (sqIdx: number) => {
    if (drawTool === 'mark') {
      setMarks((prev) => {
        const next = new Map(prev);
        const cur = next.get(sqIdx);
        if (!cur) next.set(sqIdx, 'mark-red');
        else if (cur === 'mark-red') next.set(sqIdx, 'mark-green');
        else if (cur === 'mark-green') next.set(sqIdx, 'mark-blue');
        else next.delete(sqIdx);
        return next;
      });
      return;
    }
    if (drawTool === 'arrow-green' || drawTool === 'arrow-red') {
      const color = drawTool === 'arrow-green' ? 'green' : 'red';
      if (arrowStart === -1) {
        setArrowStart(sqIdx);
      } else {
        if (arrowStart !== sqIdx) {
          setArrows((prev) => {
            const exists = prev.findIndex((a) => a.from === arrowStart && a.to === sqIdx);
            if (exists >= 0) return prev.filter((_, i) => i !== exists);
            return [...prev, { from: arrowStart, to: sqIdx, color }];
          });
        }
        setArrowStart(-1);
      }
      return;
    }

    // Pre-move queueing when engine is playing
    const isAiTurnNow = (mode === 'aiB' && turn === 2) || (mode === 'aiW' && turn === 1);
    const humanSide: Side = mode === 'aiW' ? 2 : 1;
    if (gameOver) return;
    if (isAiTurnNow || thinking) {
      if (mode === 'free') return;
      if (selectedSq !== -1 && selectedSq !== sqIdx) {
        const r1 = selectedSq >> 3;
        const c1 = selectedSq & 7;
        const r2 = sqIdx >> 3;
        const c2 = sqIdx & 7;
        const dr = Math.abs(r2 - r1);
        const dc = Math.abs(c2 - c1);
        if ((dr <= 1 && dc <= 1) || (dr === 2 && dc === 0) || (dr === 0 && dc === 2) || (dr === 2 && dc === 2)) {
          setPremove({ mode: 'piece', from: selectedSq, to: sqIdx });
          setSelectedSq(-1);
          return;
        }
      }
      if (board[sqIdx] === humanSide) {
        setSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
        return;
      }
      if (premove && premove.mode === 'place' && premove.to === sqIdx) {
        setPremove(null);
        return;
      }
      if (board[sqIdx] === 0) {
        setPremove({ mode: 'place', to: sqIdx });
        setSelectedSq(-1);
      }
      return;
    }

    if (pendingShapes.length > 0) {
      onNotify('Escolha capturar a forma ou clicar em Não capturar.');
      return;
    }

    if (selectedSq !== -1) {
      const legal = getLegalMovesForPiece(board, selectedSq, turn);
      const chosen = legal.find((m) => m.to === sqIdx);
      if (chosen) {
        executeMove(chosen, false);
        return;
      }
    }

    if (board[sqIdx] === turn) {
      setSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
      return;
    }

    if (board[sqIdx] === 0 && !extraActionActive) {
      executeMove({ type: 'place', to: sqIdx }, false);
    } else if (board[sqIdx] === 0 && extraActionActive) {
      onNotify('Na ação extra você só pode mover ou capturar peça!');
    }
  };

  // Cancel engine pre-move on Escape
  useEffect(() => {
    if (!premove) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPremove(null);
        setSelectedSq(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [premove]);

  // Auto-execute queued pre-move when turn returns to the player
  useEffect(() => {
    if (!premove || gameOver || thinking || pendingShapes.length > 0 || mode === 'free') return;
    const humanSide: Side = mode === 'aiW' ? 2 : 1;
    if (turn !== humanSide) return;

    const queued = premove;
    setPremove(null);

    if (queued.mode === 'place') {
      if (!extraActionActive && board[queued.to] === 0) {
        executeMove({ type: 'place', to: queued.to }, false);
      } else {
        onNotify('Pré-lance cancelado: casa ocupada.');
      }
      return;
    }

    if (queued.from !== undefined && board[queued.from] === humanSide) {
      const legal = getLegalMovesForPiece(board, queued.from, humanSide);
      const match = legal.find((m) => m.to === queued.to);
      if (match) {
        executeMove(match, false);
        return;
      }
    }
    onNotify('Pré-lance cancelado: movimento não é mais legal.');
  }, [turn, thinking, gameOver, mode, pendingShapes.length, extraActionActive]);

  const handleUndo = () => {
    if (!history.length) return;
    engineRef.current?.cancelAll();
    setThinking(false);
    setAutoPlay(false);
    const stepsBack = mode !== 'free' && history.length >= 2 && ((mode === 'aiB' && turn === 1) || (mode === 'aiW' && turn === 2)) ? 2 : 1;
    const snap = history[history.length - stepsBack];
    if (!snap) return;
    setHistory((h) => h.slice(0, -stepsBack));
    setBoard(snap.board);
    setTurn(snap.turn);
    setPlyCount(snap.plyCount);
    setGameOver(false);
    setResultText('');
    setUsedShapes(snap.usedShapes);
    setNotes(snap.notes);
    setLastMoveSquares(snap.lastMoveSquares);
    setShapesCount(snap.shapesCount);
    setEvalScore(snap.prevEval);
    setPositionCounts(snap.positionCounts);
    setPendingShapes([]);
    setExtraActionActive(false);
    setSelectedSq(-1);
    setHintSquares([]);
  };

  const legalTargets = useMemo(() => {
    const map = new Map<number, 'move' | 'jump' | 'edge'>();
    if (selectedSq === -1 || gameOver) return map;
    getLegalMovesForPiece(board, selectedSq, turn).forEach((m) => {
      if (m.type !== 'place') map.set(m.to, m.type);
    });
    return map;
  }, [board, selectedSq, turn, gameOver]);

  const shapeTargetSet = useMemo(() => {
    const s = new Set<number>();
    if (pendingShapes.length) pendingShapes[0].targets.forEach((t) => s.add(t));
    return s;
  }, [pendingShapes]);

  const premoveSquares = useMemo(() => {
    if (!premove) return [];
    return premove.from !== undefined ? [premove.from, premove.to] : [premove.to];
  }, [premove]);

  const premoveArrow = useMemo(() => {
    if (!premove || premove.from === undefined) return null;
    return { from: premove.from, to: premove.to };
  }, [premove]);

  const { w, bl } = countPieces(board);
  const reqDiff = getRequiredPieceDiff(plyCount);
  const evalPercent = Math.max(4, Math.min(96, 50 + evalScore / 14));
  const { base: clockBase } = parseClockMode(clockMode);
  const hasClock = clockBase > 0;

  return (
    <div className="max-w-6xl mx-auto px-4 py-5 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,580px)_minmax(320px,1fr)] gap-6 items-start justify-center">
        {/* Left: Board + Eval Bar + Draw Tools */}
        <div className="w-full max-w-[580px] mx-auto flex flex-col gap-3">
          {/* Header stats strip */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <Cpu className="w-4 h-4 text-sky-500" />
              <span>Synthesia 3.0</span>
              <span className="text-slate-400 font-normal">·</span>
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {w}B × {bl}P
              </span>
            </div>
            <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {turn === 1 ? 'Brancas' : 'Pretas'} · Lance {plyCount} · Dif. ≥{reqDiff}
            </div>
          </div>

          {/* Eval Bar */}
          <div className="flex items-center gap-3">
            <div className="flex-1 h-2.5 rounded-full overflow-hidden bg-slate-900 border border-slate-300 dark:border-slate-700">
              <div
                className="h-full bg-gradient-to-r from-slate-100 to-sky-400 transition-[width] duration-200"
                style={{ width: `${evalPercent}%` }}
              />
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-sky-600 dark:text-sky-400 w-16 text-right">
              {evalScore > 0 ? '+' : ''}
              {(evalScore / 100).toFixed(2)}
            </span>
          </div>

          <TagmataBoard
            board={board}
            theme={boardTheme}
            flipped={mode === 'aiW'}
            selectedSq={selectedSq}
            legalTargets={legalTargets}
            lastMoveSquares={lastMoveSquares}
            hintSquares={hintSquares}
            premoveSquares={premoveSquares}
            premoveArrow={premoveArrow}
            shapeTargets={shapeTargetSet}
            marks={marks}
            arrows={arrows}
            arrowStart={arrowStart}
            interactive={!gameOver}
            onSquareClick={handleSquareClick}
            onRightClick={() => {
              setPremove(null);
              setSelectedSq(-1);
            }}
          />

          {premove && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-md bg-violet-500/15 border border-violet-500/40 text-xs text-violet-700 dark:text-violet-300 font-medium">
              <span className="font-mono">
                Pré-lance:{' '}
                {premove.from !== undefined
                  ? `${sqName(premove.from)}→${sqName(premove.to)}`
                  : `+${sqName(premove.to)}`}
              </span>
              <button type="button" onClick={() => setPremove(null)} className="font-semibold hover:underline">
                Cancelar
              </button>
            </div>
          )}

          {/* Drawing Tools */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {([
              ['play', 'Jogar'],
              ['mark', 'Marcar casa'],
              ['arrow-green', 'Seta verde'],
              ['arrow-red', 'Seta vermelha'],
            ] as [DrawTool, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setDrawTool(key);
                  setArrowStart(-1);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  drawTool === key
                    ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                    : 'bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setMarks(new Map());
                setArrows([]);
                setArrowStart(-1);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-semibold bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Eraser className="w-3.5 h-3.5" />
              Limpar
            </button>
          </div>
        </div>

        {/* Right: Controls, Engine Analysis, Move Log, Puzzles */}
        <div className="flex flex-col gap-4">
          {/* Closed shape / extra action / end banners */}
          {pendingShapes.length > 0 && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
              <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {pendingShapes.length} forma(s) fechada(s): escolha qual ativar
              </div>
              <div className="flex flex-wrap gap-2">
                {pendingShapes.map((sh, i) => (
                  <button
                    key={sh.key}
                    type="button"
                    onClick={() => resolvePendingShape(i)}
                    className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                  >
                    {sh.label} ({sh.targets.length})
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={skipPendingShape}
                className="w-full px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
              >
                Não capturar (+1 ação extra)
              </button>
            </div>
          )}

          {extraActionActive && (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                Ação extra opcional: mova ou capture com uma peça, ou passe a vez.
              </div>
              <button
                type="button"
                onClick={endExtraAction}
                className="w-full px-3 py-1.5 rounded-md border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-semibold"
              >
                Passar a vez agora
              </button>
            </div>
          )}

          {gameOver && resultText && (
            <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-sky-700 dark:text-sky-300">{resultText}</span>
              <button
                type="button"
                onClick={() => resetGame()}
                className="px-3 py-1.5 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
              >
                Nova partida
              </button>
            </div>
          )}

          {/* Mode & Strength Panel */}
          <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={mode}
                onChange={(e) => {
                  const m = e.target.value as EngineMode;
                  setMode(m);
                  setAutoPlay(false);
                }}
                className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white"
              >
                <option value="aiB">Brancas vs Synthesia 3.0</option>
                <option value="aiW">Pretas vs Synthesia 3.0</option>
                <option value="free">Análise Livre (2P Local)</option>
              </select>

              <select
                value={botLevel}
                onChange={(e) => setBotLevel(e.target.value as BotLevel)}
                className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white"
              >
                {Object.entries(BOT_CONFIG).map(([k, v]) => (
                  <option key={k} value={k}>
                    Bot: {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                value={clockMode}
                onChange={(e) => {
                  setClockMode(e.target.value);
                  const { base } = parseClockMode(e.target.value);
                  setWhiteMs(base * 1000);
                  setBlackMs(base * 1000);
                  setClockRunning(false);
                }}
                className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                {CLOCK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={analysisDepth}
                onChange={(e) => setAnalysisDepth(Number(e.target.value))}
                className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value={3}>Prof.: 3 ply</option>
                <option value={4}>Prof.: 4 ply</option>
                <option value={5}>Prof.: 5 ply</option>
                <option value={6}>Prof.: 6 ply</option>
                <option value={7}>Prof.: 7 ply</option>
              </select>

              <select
                value={analysisMs}
                onChange={(e) => setAnalysisMs(Number(e.target.value))}
                className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
              >
                <option value={500}>0,5s</option>
                <option value={1200}>1,2s</option>
                <option value={2500}>2,5s</option>
                <option value={4500}>4,5s</option>
              </select>
            </div>

            {hasClock && (
              <div className="grid grid-cols-2 gap-2 font-mono text-sm tabular-nums">
                <div className="px-3 py-1.5 rounded-md bg-slate-50 dark:bg-[#0d141d] flex justify-between">
                  <span className="text-slate-500">Brancas</span>
                  <span className="font-bold text-slate-900 dark:text-white">{formatClockMs(whiteMs, true)}</span>
                </div>
                <div className="px-3 py-1.5 rounded-md bg-slate-50 dark:bg-[#0d141d] flex justify-between">
                  <span className="text-slate-500">Pretas</span>
                  <span className="font-bold text-slate-900 dark:text-white">{formatClockMs(blackMs, true)}</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => runAnalysis(false, 3)}
                disabled={thinking || gameOver}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                Analisar
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={!history.length}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Desfazer
              </button>
              <button
                type="button"
                onClick={() => resetGame()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reiniciar
              </button>
            </div>
          </section>

          {/* Engine Telemetry & Multi-PV */}
          <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold" style={{ color: lastGrade.color }}>
                  {thinking ? 'Calculando variante...' : lastGrade.title}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{lastGrade.desc}</div>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lastGrade.note}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => runAnalysis(true, 1)}
                disabled={thinking || gameOver}
                className="flex-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
              >
                Jogar melhor lance
              </button>
              {!autoPlay ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('free');
                    setAutoPlay(true);
                  }}
                  disabled={gameOver}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Engine × Engine
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlay(false);
                    engineRef.current?.cancelAll();
                    setThinking(false);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-rose-600 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5" />
                  Parar
                </button>
              )}
            </div>

            {analysisResult && (
              <div className="bg-slate-50 dark:bg-[#0d141d] rounded-lg p-3 space-y-2 border border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>Prof. {analysisResult.depthReached} ply</span>
                  <span>{analysisResult.nodes.toLocaleString('pt-BR')} nós</span>
                  <span>{(analysisResult.nps / 1000).toFixed(1)}k n/s</span>
                  <span>{analysisResult.elapsedMs} ms</span>
                </div>
                <div className="divide-y divide-slate-200/60 dark:divide-slate-800/80">
                  {analysisResult.topLines.map((line, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setHintSquares(
                          line.move.from !== undefined ? [line.move.from, line.move.to] : [line.move.to],
                        );
                      }}
                      className="w-full py-1.5 flex items-start justify-between gap-2 text-left hover:opacity-80 transition-opacity"
                    >
                      <span className="text-xs text-slate-800 dark:text-slate-200">
                        <span className="font-mono font-semibold text-sky-600 dark:text-sky-400 mr-1.5">
                          #{i + 1}
                        </span>
                        {formatMoveVerbose(line.move)}
                        <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {line.pv.join(' ')}
                        </span>
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                        {line.score > 0 ? '+' : ''}
                        {(line.score / 100).toFixed(2)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Save & Train Shortcut */}
          <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={async () => {
                if (!notes.length) {
                  onNotify('Faça ao menos um lance para salvar.');
                  return;
                }
                const outcome = w === bl ? 'draw' : w > bl ? 'win' : 'loss';
                await persistGameRecord(outcome, board, notes, frames, plyCount);
                onNotify('Partida salva com precisão no Banco de Partidas!');
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar no banco
            </button>
            {onGoToTrain && (
              <button
                type="button"
                onClick={onGoToTrain}
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Abrir Treinar
              </button>
            )}
          </section>

          {/* Move Log */}
          <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Histórico de lances
              </h3>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(notes.map((n, i) => `${i + 1}. ${n}`).join('  '));
                  onNotify('Lances copiados.');
                }}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Copiar
              </button>
            </div>
            <div className="max-h-28 overflow-y-auto font-mono text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-[#0d141d] rounded-lg p-2.5 tabular-nums">
              {notes.length ? notes.map((n, i) => `${i + 1}. ${n}`).join('  ') : 'Sem lances registrados.'}
            </div>
          </section>
        </div>
      </div>

    </div>
  );
};
