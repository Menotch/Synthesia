import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Flag, Handshake, LogOut, RotateCw, Swords, Users } from 'lucide-react';
import { TagmataBoard } from './TagmataBoard';
import { authFetch, getIdTokenOptional } from '../lib/firebase';
import {
  CLOCK_OPTIONS,
  RATING_LABELS,
  countPieces,
  formatClockMs,
  getLegalMovesForPiece,
  getRequiredPieceDiff,
  parseClockMode,
  sqName,
} from '../game/rules';
import { playGameSound } from '../lib/sound';
import type { BoardTheme, OnlineRoomState, SocialData, UnifiedProfile } from '../types';

interface OnlineArenaViewProps {
  profile: UnifiedProfile | null;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  initialRoomCode?: string | null;
  onClearInitialRoom?: () => void;
  onGoToLogin: () => void;
  onProfileChanged: () => void;
  onNotify: (msg: string) => void;
}

export const OnlineArenaView: React.FC<OnlineArenaViewProps> = ({
  profile,
  boardTheme,
  soundEnabled,
  initialRoomCode,
  onClearInitialRoom,
  onGoToLogin,
  onProfileChanged,
  onNotify,
}) => {
  const [clockMode, setClockMode] = useState('300+0');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [wsAuthed, setWsAuthed] = useState(false);
  const [inQueue, setInQueue] = useState(false);
  const [activeRoom, setActiveRoom] = useState<OnlineRoomState | null>(null);
  const [myRole, setMyRole] = useState<0 | 1 | 2>(0);
  const [onlineUids, setOnlineUids] = useState<string[]>([]);
  const [selectedSq, setSelectedSq] = useState(-1);
  const [premove, setPremove] = useState<{ mode: 'place' | 'piece'; from?: number; to: number } | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [social, setSocial] = useState<SocialData | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const prevPlyRef = useRef(0);
  const prevStatusRef = useRef<string>('');
  const reconnectTimerRef = useRef<number | null>(null);
  const activeRoomRef = useRef<OnlineRoomState | null>(null);
  activeRoomRef.current = activeRoom;

  const loadSocial = async () => {
    if (!profile) {
      setSocial(null);
      return;
    }
    try {
      const res = await authFetch('/api/social');
      if (res.ok) {
        const data = await res.json();
        setSocial(data);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadSocial();
  }, [profile?.uid]);

  // Live clock tick (visual only; server is authoritative)
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'active') return;
    const t = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(t);
  }, [activeRoom?.code, activeRoom?.status]);

  // WebSocket connection lifecycle
  useEffect(() => {
    if (!profile) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      setWsAuthed(false);
      return;
    }

    let disposed = false;

    const connect = async () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsConnected(true);
        const token = await getIdTokenOptional();
        if (token && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'auth_ok') {
            setWsAuthed(true);
            // Re-sync room if reconnected
            const roomCodeToJoin = initialRoomCode || activeRoomRef.current?.code;
            if (roomCodeToJoin) {
              ws.send(JSON.stringify({ type: 'join_room', code: roomCodeToJoin }));
              if (initialRoomCode) onClearInitialRoom?.();
            }
          } else if (msg.type === 'queue_status') {
            setInQueue(Boolean(msg.waiting));
          } else if (msg.type === 'match_found') {
            setInQueue(false);
            const room = msg.room as OnlineRoomState;
            playGameSound('notify', soundEnabled);
            onNotify('Partida encontrada!');
            ws.send(JSON.stringify({ type: 'join_room', code: room.code }));
          } else if (msg.type === 'room_joined') {
            const room = msg.room as OnlineRoomState;
            setActiveRoom(room);
            setMyRole(msg.role as 0 | 1 | 2);
            setFlipped(msg.role === 2);
            setSelectedSq(-1);
            setPremove(null);
            setConfirmResign(false);
            prevPlyRef.current = room.plyCount;
            prevStatusRef.current = room.status;
          } else if (msg.type === 'room_state') {
            const room = msg.room as OnlineRoomState;
            if (room.plyCount > prevPlyRef.current) {
              playGameSound(room.pendingShapes?.length ? 'shape' : 'place', soundEnabled);
            }
            if (prevStatusRef.current !== 'finished' && room.status === 'finished') {
              playGameSound('win', soundEnabled);
              setPremove(null);
              onProfileChanged();
              loadSocial();
            }
            prevPlyRef.current = room.plyCount;
            prevStatusRef.current = room.status;
            setActiveRoom(room);
            setSelectedSq(-1);
            setConfirmResign(false);
          } else if (msg.type === 'presence') {
            setOnlineUids(Array.isArray(msg.onlineUids) ? msg.onlineUids : []);
          } else if (msg.type === 'error') {
            onNotify(String(msg.error || 'Erro na partida online.'));
          }
        } catch {
          // ignore malformed payload
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        setWsAuthed(false);
        if (!disposed) {
          reconnectTimerRef.current = window.setTimeout(connect, 2200);
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [profile?.uid]);

  // Handle deep-link room code from challenges or friends
  useEffect(() => {
    if (initialRoomCode && wsAuthed && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'join_room', code: initialRoomCode }));
      onClearInitialRoom?.();
    }
  }, [initialRoomCode, wsAuthed]);

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN && wsAuthed) {
      wsRef.current.send(JSON.stringify(payload));
    } else {
      onNotify('Aguardando conexão com a arena online...');
    }
  };

  const handleJoinQueue = () => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    sendWs({ type: 'queue_join', clockMode });
  };

  const handleCancelQueue = () => {
    sendWs({ type: 'queue_leave' });
    setInQueue(false);
  };

  const handleCreatePrivateRoom = async () => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    try {
      const res = await authFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ clockMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Não foi possível criar a sala.');
        return;
      }
      sendWs({ type: 'join_room', code: data.room.code });
      onNotify(`Sala criada: ${data.room.code}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar sala.');
    }
  };

  const handleJoinRoomByCode = (codeRaw?: string) => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    const code = (codeRaw ?? roomCodeInput).trim().toUpperCase();
    if (!code) {
      onNotify('Informe o código da sala.');
      return;
    }
    sendWs({ type: 'join_room', code });
  };

  const handleLeaveRoom = () => {
    sendWs({ type: 'leave_room' });
    setActiveRoom(null);
    setMyRole(0);
    setSelectedSq(-1);
    setPremove(null);
    setConfirmResign(false);
    loadSocial();
  };

  const handleRespondChallenge = async (id: number, roomCode: string, accept: boolean) => {
    try {
      await authFetch('/api/challenges/respond', {
        method: 'POST',
        body: JSON.stringify({ id, accept }),
      });
      if (accept) {
        sendWs({ type: 'join_room', code: roomCode });
      }
      loadSocial();
    } catch {
      onNotify('Erro ao responder desafio.');
    }
  };

  // Cancel pre-move with Escape key
  useEffect(() => {
    if (!premove) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPremove(null);
        setSelectedSq(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [premove]);

  // Auto-execute queued pre-move the instant our turn arrives
  useEffect(() => {
    if (!activeRoom || activeRoom.status !== 'active' || myRole === 0 || !premove) return;
    if (activeRoom.turn !== myRole) return;
    if (activeRoom.pendingShapes.length > 0) {
      setPremove(null);
      return;
    }

    const queued = premove;
    setPremove(null);

    if (queued.mode === 'place') {
      if (!activeRoom.extraActionActive && activeRoom.board[queued.to] === 0) {
        sendWs({ type: 'move', code: activeRoom.code, move: { type: 'place', to: queued.to } });
      } else {
        onNotify('Pré-lance cancelado: casa não está mais disponível.');
      }
      return;
    }

    if (queued.from !== undefined && activeRoom.board[queued.from] === myRole) {
      const legal = getLegalMovesForPiece(activeRoom.board, queued.from, myRole);
      const match = legal.find((m) => m.to === queued.to);
      if (match) {
        sendWs({ type: 'move', code: activeRoom.code, move: match });
        return;
      }
    }
    onNotify('Pré-lance cancelado: movimento não é mais legal.');
  }, [activeRoom?.turn, activeRoom?.plyCount, activeRoom?.status, myRole]);

  const isValidPremoveTarget = (from: number, to: number): boolean => {
    const r1 = from >> 3;
    const c1 = from & 7;
    const r2 = to >> 3;
    const c2 = to & 7;
    const dr = Math.abs(r2 - r1);
    const dc = Math.abs(c2 - c1);
    if (dr === 0 && dc === 0) return false;
    // Allow 1-step (move/edge) or 2-step straight/diagonal (jump)
    if (dr <= 1 && dc <= 1) return true;
    return (dr === 2 && dc === 0) || (dr === 0 && dc === 2) || (dr === 2 && dc === 2);
  };

  const handleSquareClick = (sqIdx: number) => {
    if (!activeRoom || activeRoom.status !== 'active' || myRole === 0) return;

    // Pre-move mode when it is the opponent's turn
    if (activeRoom.turn !== myRole) {
      if (selectedSq !== -1 && selectedSq !== sqIdx) {
        if (isValidPremoveTarget(selectedSq, sqIdx)) {
          setPremove({ mode: 'piece', from: selectedSq, to: sqIdx });
          setSelectedSq(-1);
          return;
        }
      }
      if (activeRoom.board[sqIdx] === myRole) {
        setSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
        return;
      }
      if (premove && premove.mode === 'place' && premove.to === sqIdx) {
        setPremove(null);
        return;
      }
      if (activeRoom.board[sqIdx] === 0) {
        setPremove({ mode: 'place', to: sqIdx });
        setSelectedSq(-1);
      }
      return;
    }

    if (activeRoom.pendingShapes.length > 0) {
      onNotify('Escolha capturar uma forma ou recusar para ganhar ação extra.');
      return;
    }

    if (selectedSq !== -1) {
      const legal = getLegalMovesForPiece(activeRoom.board, selectedSq, myRole);
      const chosen = legal.find((m) => m.to === sqIdx);
      if (chosen) {
        sendWs({ type: 'move', code: activeRoom.code, move: chosen });
        setSelectedSq(-1);
        return;
      }
    }

    if (activeRoom.board[sqIdx] === myRole) {
      setSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
      return;
    }

    if (activeRoom.board[sqIdx] === 0 && !activeRoom.extraActionActive) {
      sendWs({ type: 'move', code: activeRoom.code, move: { type: 'place', to: sqIdx } });
      setSelectedSq(-1);
    } else if (activeRoom.board[sqIdx] === 0 && activeRoom.extraActionActive) {
      onNotify('Na ação extra você só pode mover ou capturar com uma peça existente.');
    }
  };

  const legalTargets = useMemo(() => {
    const map = new Map<number, 'move' | 'jump' | 'edge'>();
    if (!activeRoom || selectedSq === -1 || myRole === 0 || activeRoom.turn !== myRole) return map;
    getLegalMovesForPiece(activeRoom.board, selectedSq, myRole).forEach((m) => {
      if (m.type !== 'place') map.set(m.to, m.type);
    });
    return map;
  }, [activeRoom, selectedSq, myRole]);

  const premoveSquares = useMemo(() => {
    if (!premove) return [];
    return premove.from !== undefined ? [premove.from, premove.to] : [premove.to];
  }, [premove]);

  const premoveArrow = useMemo(() => {
    if (!premove || premove.from === undefined) return null;
    return { from: premove.from, to: premove.to };
  }, [premove]);

  const shapeTargetSet = useMemo(() => {
    const s = new Set<number>();
    if (activeRoom?.pendingShapes.length) {
      activeRoom.pendingShapes[0].targets.forEach((t) => s.add(t));
    }
    return s;
  }, [activeRoom?.pendingShapes]);

  // If not signed in, show clean login gate for real-time online arena
  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12 text-center">
        <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-8">
          <Swords className="w-10 h-10 text-sky-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">
            Arena Online
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
            Espaço dedicado exclusivamente a partidas humanas em tempo real, sem engine, sem barra de avaliação e sem distrações. Entre com sua conta para jogar por fila aleatória, salas privadas ou desafios.
          </p>
          <button
            type="button"
            onClick={onGoToLogin}
            className="px-6 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE MATCH VIEW (NO ENGINE!) ====================
  if (activeRoom) {
    const { w, bl } = countPieces(activeRoom.board);
    const reqDiff = getRequiredPieceDiff(activeRoom.plyCount);
    const { base } = parseClockMode(activeRoom.clockMode);
    const hasClock = base > 0;
    const elapsed =
      hasClock && activeRoom.status === 'active' && activeRoom.plyCount > 0
        ? Math.max(0, nowMs - activeRoom.lastTickAt)
        : 0;
    const whiteMs = activeRoom.turn === 1 ? activeRoom.whiteClockMs - elapsed : activeRoom.whiteClockMs;
    const blackMs = activeRoom.turn === 2 ? activeRoom.blackClockMs - elapsed : activeRoom.blackClockMs;

    const myTurn = activeRoom.status === 'active' && myRole !== 0 && activeRoom.turn === myRole;
    const whiteOnline = Boolean(activeRoom.whiteUid && onlineUids.includes(activeRoom.whiteUid));
    const blackOnline = Boolean(activeRoom.blackUid && onlineUids.includes(activeRoom.blackUid));
    const drawOfferedByOpponent =
      activeRoom.status === 'active' &&
      activeRoom.drawOffer !== 0 &&
      activeRoom.drawOffer !== myRole &&
      myRole !== 0;

    const topIsWhite = flipped;
    const topName = topIsWhite ? activeRoom.whiteNick : activeRoom.blackNick;
    const topElo = topIsWhite ? activeRoom.whiteElo : activeRoom.blackElo;
    const topOnline = topIsWhite ? whiteOnline : blackOnline;
    const topMs = topIsWhite ? whiteMs : blackMs;
    const topActive = activeRoom.status === 'active' && activeRoom.turn === (topIsWhite ? 1 : 2);
    const topPieces = topIsWhite ? w : bl;

    const botIsWhite = !flipped;
    const botName = botIsWhite ? activeRoom.whiteNick : activeRoom.blackNick;
    const botElo = botIsWhite ? activeRoom.whiteElo : activeRoom.blackElo;
    const botOnline = botIsWhite ? whiteOnline : blackOnline;
    const botMs = botIsWhite ? whiteMs : blackMs;
    const botActive = activeRoom.status === 'active' && activeRoom.turn === (botIsWhite ? 1 : 2);
    const botPieces = botIsWhite ? w : bl;

    return (
      <div className="max-w-6xl mx-auto px-4 py-5">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,600px)_minmax(300px,1fr)] gap-6 items-start justify-center">
          {/* Board column */}
          <div className="w-full max-w-[600px] mx-auto flex flex-col gap-3">
            {/* Top player bar */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800">
              <div className="min-w-0 flex items-center gap-2.5">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 border ${
                    topIsWhite ? 'piece-white' : 'piece-black'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {topName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {topElo} Elo · {topPieces} peças · {topOnline ? 'Conectado' : 'Aguardando'}
                  </div>
                </div>
              </div>
              <div
                className={`font-mono text-lg font-bold tabular-nums px-3 py-1 rounded-md ${
                  topActive
                    ? hasClock && topMs < 25000
                      ? 'bg-rose-600 text-white'
                      : 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatClockMs(topMs, hasClock)}
              </div>
            </div>

            <TagmataBoard
              board={activeRoom.board}
              theme={boardTheme}
              flipped={flipped}
              selectedSq={selectedSq}
              legalTargets={legalTargets}
              lastMoveSquares={activeRoom.lastMoveSquares}
              premoveSquares={premoveSquares}
              premoveArrow={premoveArrow}
              shapeTargets={shapeTargetSet}
              interactive={activeRoom.status === 'active' && myRole !== 0}
              onSquareClick={handleSquareClick}
              onRightClick={() => {
                setPremove(null);
                setSelectedSq(-1);
              }}
            />

            {/* Bottom player bar */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800">
              <div className="min-w-0 flex items-center gap-2.5">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 border ${
                    botIsWhite ? 'piece-white' : 'piece-black'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {botName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {botElo} Elo · {botPieces} peças · {botOnline ? 'Conectado' : 'Aguardando'}
                  </div>
                </div>
              </div>
              <div
                className={`font-mono text-lg font-bold tabular-nums px-3 py-1 rounded-md ${
                  botActive
                    ? hasClock && botMs < 25000
                      ? 'bg-rose-600 text-white'
                      : 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatClockMs(botMs, hasClock)}
              </div>
            </div>
          </div>

          {/* Right clean match panel (NO ENGINE) */}
          <div className="flex flex-col gap-4">
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Partida Online
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    Sala {activeRoom.code} · {RATING_LABELS[activeRoom.category]} ({activeRoom.clockMode})
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeRoom.code);
                      onNotify(`Código copiado: ${activeRoom.code}`);
                    }}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title="Copiar código da sala"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title="Inverter tabuleiro"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 dark:border-slate-800 text-center">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Vez</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                    {activeRoom.turn === 1 ? 'Brancas' : 'Pretas'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Lance</div>
                  <div className="text-sm font-mono font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {activeRoom.plyCount}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Dif. vitória</div>
                  <div className="text-sm font-mono font-semibold text-sky-600 dark:text-sky-400 tabular-nums mt-0.5">
                    ≥{reqDiff}
                  </div>
                </div>
              </div>

              <div className="mt-3 text-sm">
                {activeRoom.status === 'waiting' && (
                  <p className="text-amber-600 dark:text-amber-400 font-medium">
                    Aguardando oponente entrar na sala {activeRoom.code}.
                  </p>
                )}
                {activeRoom.status === 'active' && (
                  <div className="space-y-2">
                    <p className={myTurn ? 'text-sky-600 dark:text-sky-400 font-semibold' : 'text-slate-600 dark:text-slate-400'}>
                      {myRole === 0
                        ? 'Assistindo como espectador.'
                        : myTurn
                          ? 'Sua vez de jogar.'
                          : 'Aguardando oponente · clique para pré-lance.'}
                    </p>
                    {premove && (
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-md bg-violet-500/15 border border-violet-500/40 text-xs text-violet-700 dark:text-violet-300 font-medium">
                        <span className="font-mono">
                          Pré-lance:{' '}
                          {premove.from !== undefined
                            ? `${sqName(premove.from)}→${sqName(premove.to)}`
                            : `+${sqName(premove.to)}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPremove(null)}
                          className="font-semibold hover:underline"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {activeRoom.status === 'finished' && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
                    {activeRoom.resultText || 'Partida encerrada.'}
                  </div>
                )}
              </div>

              {/* Closed shape prompt */}
              {activeRoom.pendingShapes.length > 0 && myTurn && (
                <div className="mt-4 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Forma fechada disponível. Escolha qual ativar:
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeRoom.pendingShapes.map((sh, idx) => (
                      <button
                        key={sh.key}
                        type="button"
                        onClick={() => sendWs({ type: 'resolve_shape', code: activeRoom.code, shapeIndex: idx })}
                        className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        {sh.label} ({sh.targets.length})
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'skip_shape', code: activeRoom.code })}
                    className="w-full px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold"
                  >
                    Não capturar (+1 ação extra)
                  </button>
                </div>
              )}

              {/* Extra action prompt */}
              {activeRoom.extraActionActive && myTurn && (
                <div className="mt-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Ação extra opcional: mova ou capture uma peça, ou passe a vez.
                  </div>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'end_extra', code: activeRoom.code })}
                    className="w-full px-3 py-1.5 rounded-md border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 text-xs font-semibold"
                  >
                    Passar a vez agora
                  </button>
                </div>
              )}

              {/* Draw offer banner */}
              {drawOfferedByOpponent && (
                <div className="mt-4 p-3 rounded-lg bg-sky-500/10 border border-sky-500/30 space-y-2">
                  <div className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                    Seu oponente propôs empate.
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'draw_respond', code: activeRoom.code, accept: true })}
                      className="flex-1 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'draw_respond', code: activeRoom.code, accept: false })}
                      className="flex-1 px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="mt-4 flex flex-wrap gap-2">
                {activeRoom.status === 'active' && myRole !== 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sendWs({ type: 'draw_offer', code: activeRoom.code });
                        onNotify('Proposta de empate enviada.');
                      }}
                      disabled={activeRoom.drawOffer === myRole}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
                    >
                      <Handshake className="w-3.5 h-3.5" />
                      {activeRoom.drawOffer === myRole ? 'Proposta enviada' : 'Empate'}
                    </button>
                    {!confirmResign ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResign(true)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold whitespace-nowrap"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Abandonar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => sendWs({ type: 'resign', code: activeRoom.code })}
                        className="flex-1 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Confirmar derrota
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={handleLeaveRoom}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Voltar ao lobby online
                </button>
              </div>
            </div>

            {/* Clean Move Log */}
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Notação da partida
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(
                      activeRoom.notes.map((n, i) => `${i + 1}. ${n}`).join('  '),
                    );
                    onNotify('Lances copiados.');
                  }}
                  className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                >
                  Copiar
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto font-mono text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-[#0d141d] rounded-lg p-3 tabular-nums">
                {activeRoom.notes.length
                  ? activeRoom.notes.map((n, i) => `${i + 1}. ${n}`).join('  ')
                  : 'Nenhum lance registrado ainda.'}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== ONLINE LOBBY (NO ENGINE) ====================
  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Arena Online
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Partidas humanas em tempo real, sem engine e sem barra de avaliação.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
          {wsConnected && wsAuthed ? 'Conectado ao servidor' : 'Reconectando...'}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
        {/* Matchmaking Queue */}
        <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Fila aleatória
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Escolha o controle de tempo e encontre um adversário conectado agora.
            </p>
            <div className="mt-4">
              <label htmlFor="onlineClockSelect" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Controle de tempo
              </label>
              <select
                id="onlineClockSelect"
                value={clockMode}
                onChange={(e) => setClockMode(e.target.value)}
                disabled={inQueue}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                {CLOCK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            {!inQueue ? (
              <button
                type="button"
                onClick={handleJoinQueue}
                disabled={!wsAuthed}
                className="w-full px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors disabled:opacity-50"
              >
                Procurar oponente
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelQueue}
                className="w-full px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors"
              >
                Cancelar busca ({clockMode})
              </button>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
              {inQueue ? 'Aguardando outro jogador no mesmo ritmo...' : 'Rating atualizado automaticamente ao final.'}
            </p>
          </div>
        </section>

        {/* Private Rooms */}
        <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Sala privada
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Crie um código e envie ao seu oponente, ou entre em uma sala existente.
            </p>

            <div className="mt-4 flex gap-2">
              <input
                type="text"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                placeholder="Ex: TG9K4P2M"
                className="flex-1 min-w-0 px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 font-mono text-sm uppercase text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => handleJoinRoomByCode()}
                disabled={!wsAuthed}
                className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                Entrar
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCreatePrivateRoom}
            disabled={!wsAuthed}
            className="w-full px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors disabled:opacity-50"
          >
            Criar nova sala privada
          </button>
        </section>
      </div>

      {/* Active rooms & challenges */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Desafios recebidos
            </h3>
          </div>
          {!social?.incomingChallenges?.length ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nenhum desafio pendente. Envie desafios pela aba Conta & Perfil.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {social.incomingChallenges.map((ch) => (
                <div key={ch.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {ch.fromNick}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {Math.round(ch.fromElo)} Elo · {ch.clockMode}
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRespondChallenge(ch.id, ch.roomCode, true)}
                      className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondChallenge(ch.id, ch.roomCode, false)}
                      className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            Suas salas em andamento
          </h3>
          {!social?.activeRooms?.length ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nenhuma sala ativa no momento.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {social.activeRooms.map((r) => (
                <div key={r.code} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {r.whiteNick} vs {r.blackNick}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {r.code} · {r.clockMode} · {r.plyCount} lances
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJoinRoomByCode(r.code)}
                    className="px-3 py-1.5 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold shrink-0 whitespace-nowrap"
                  >
                    Retomar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
