import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { db } from './src/db/index.ts';
import { onlineRooms } from './src/db/schema.ts';
import {
  applyRatingResult,
  createChallengeRecord,
  createFriendRequest,
  createRoomRecord,
  createStudy,
  createTournament,
  deleteGameForUser,
  deleteStudy,
  getAllDatabaseGames,
  getEloForCategory,
  getGamesForUser,
  getOrCreateUser,
  getRanking,
  getRecentActiveRoomsForUser,
  getRoomByCode,
  getSocialData,
  getTournamentById,
  getUserByUid,
  incrementWeeklyTitle,
  listStudies,
  listTournaments,
  respondChallengeRecord,
  respondFriendRequest,
  saveGameRecord,
  searchPlayers,
  serializeProfile,
  toggleStudyLike,
  updateStudy,
  updateTournamentState,
  updateUserProfile,
} from './src/db/repository.ts';
import {
  applyMoveBasic,
  categoryFromClockMode,
  checkEndCondition,
  countPieces,
  fastBoardHash,
  findClosedShapes,
  getLegalMovesForPiece,
  otherSide,
  parseClockMode,
  type RatingCategory,
  type Side,
  type TagmataMove,
} from './src/game/rules.ts';
import { computeGameAccuracy } from './src/game/accuracy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Unified Auth + Profile
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.user!;
    const row = await getOrCreateUser(u.uid, u.email || '', u.name || '', u.picture || '');
    res.json({ profile: serializeProfile(row) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar perfil.' });
  }
});

app.put('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { nick, country, bio } = req.body || {};
    await getOrCreateUser(req.user!.uid, req.user!.email || '', req.user!.name || '', req.user!.picture || '');
    const row = await updateUserProfile(req.user!.uid, { nick, country, bio });
    res.json({ profile: serializeProfile(row) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar perfil.' });
  }
});

// Engine match rating update
const BOT_ELOS: Record<string, number> = {
  beginner: 800,
  easy: 1050,
  intermediate: 1350,
  advanced: 1650,
  expert: 1950,
  master: 2250,
};

app.post('/api/ratings/engine-result', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { clockMode, botLevel, winnerSide, playerSide } = req.body || {};
    const category = categoryFromClockMode(String(clockMode || '300+0'));
    const oppElo = BOT_ELOS[String(botLevel || 'intermediate')] || 1350;
    const win = Number(winnerSide);
    const pSide = Number(playerSide) === 2 ? 2 : 1;
    const result: 0 | 0.5 | 1 = win === 0 ? 0.5 : win === pSide ? 1 : 0;

    await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const updated = await applyRatingResult(req.user!.uid, category, oppElo, result);
    res.json({
      profile: serializeProfile(updated.user),
      delta: updated.delta,
      newElo: updated.newElo,
      category,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar rating.' });
  }
});

// Ranking
app.get('/api/ranking', async (req, res) => {
  try {
    const rawCat = String(req.query.category || 'blitz');
    const valid: RatingCategory[] = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'];
    const category: RatingCategory = valid.includes(rawCat as RatingCategory)
      ? (rawCat as RatingCategory)
      : 'blitz';
    const rows = await getRanking(category);
    res.json({ category, ranking: rows });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar ranking.' });
  }
});

// Players & Social
app.get('/api/players/search', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 1) {
      res.json({ players: [] });
      return;
    }
    const players = await searchPlayers(q, req.user?.uid);
    res.json({ players });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao buscar jogadores.' });
  }
});

app.get('/api/social', requireAuth, async (req: AuthRequest, res) => {
  try {
    const data = await getSocialData(req.user!.uid);
    const activeRooms = await getRecentActiveRoomsForUser(req.user!.uid);
    res.json({ ...data, activeRooms });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar social.' });
  }
});

app.post('/api/friends/request', requireAuth, async (req: AuthRequest, res) => {
  try {
    const targetUid = String(req.body?.targetUid || '');
    if (!targetUid) {
      res.status(400).json({ error: 'Destinatário inválido.' });
      return;
    }
    const row = await createFriendRequest(req.user!.uid, targetUid);
    res.json({ friendship: row });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao enviar solicitação.' });
  }
});

app.post('/api/friends/respond', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.body?.id);
    const accept = Boolean(req.body?.accept);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Solicitação inválida.' });
      return;
    }
    const row = await respondFriendRequest(id, req.user!.uid, accept);
    res.json({ friendship: row });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao responder solicitação.' });
  }
});

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'TG';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

app.post('/api/challenges', requireAuth, async (req: AuthRequest, res) => {
  try {
    const toUid = String(req.body?.toUid || '');
    const clockMode = String(req.body?.clockMode || '300+0');
    if (!toUid) {
      res.status(400).json({ error: 'Jogador alvo obrigatório.' });
      return;
    }
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const cat = categoryFromClockMode(clockMode);
    const myElo = getEloForCategory(me, cat);
    const code = generateRoomCode();
    await createRoomRecord({
      code,
      whiteUid: me.uid,
      whiteNick: me.nick,
      whiteElo: myElo,
      clockMode,
      status: 'waiting',
    });
    const challenge = await createChallengeRecord({
      fromUid: me.uid,
      fromNick: me.nick,
      fromElo: myElo,
      toUid,
      clockMode,
      roomCode: code,
    });
    res.json({ challenge, roomCode: code });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao enviar desafio.' });
  }
});

app.post('/api/challenges/respond', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.body?.id);
    const accept = Boolean(req.body?.accept);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Desafio inválido.' });
      return;
    }
    const updated = await respondChallengeRecord(id, req.user!.uid, accept);
    res.json({ challenge: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao responder desafio.' });
  }
});

// Online Rooms REST
app.post('/api/rooms', requireAuth, async (req: AuthRequest, res) => {
  try {
    const clockMode = String(req.body?.clockMode || '300+0');
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const cat = categoryFromClockMode(clockMode);
    const code = generateRoomCode();
    const room = await createRoomRecord({
      code,
      whiteUid: me.uid,
      whiteNick: me.nick,
      whiteElo: getEloForCategory(me, cat),
      clockMode,
      status: 'waiting',
    });
    res.json({ room: formatRoomPayload(room) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar sala.' });
  }
});

app.get('/api/rooms/:code', requireAuth, async (req: AuthRequest, res) => {
  try {
    const room = await getRoomByCode(req.params.code);
    if (!room) {
      res.status(404).json({ error: 'Sala não encontrada.' });
      return;
    }
    res.json({ room: formatRoomPayload(room) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao buscar sala.' });
  }
});

// Global Games Database (all played games sorted by best accuracy to lowest)
app.get('/api/games/database', optionalAuth, async (_req, res) => {
  try {
    const data = await getAllDatabaseGames();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar banco de partidas.' });
  }
});

// Games Database (user's own games)
app.get('/api/games', requireAuth, async (req: AuthRequest, res) => {
  try {
    const list = await getGamesForUser(req.user!.uid);
    res.json({ games: list });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar partidas.' });
  }
});

app.post('/api/games', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const pSide = Number(body.playerSide) === 2 ? 2 : 1;
    const oppName = String(body.opponentName || 'Oponente');
    const row = await saveGameRecord({
      userUid: req.user!.uid,
      roomCode: String(body.roomCode || ''),
      title: String(body.title || 'Partida Tagmatá'),
      opponentName: oppName,
      opponentElo: Number(body.opponentElo) || 1000,
      playerSide: pSide,
      outcome: body.outcome === 'win' || body.outcome === 'loss' ? body.outcome : 'draw',
      category: String(body.category || 'blitz'),
      source: body.source === 'online' || body.source === 'engine' ? body.source : 'local',
      plyCount: Number(body.plyCount) || 0,
      whitePieces: Number(body.whitePieces) || 0,
      blackPieces: Number(body.blackPieces) || 0,
      whitePlayer: body.whitePlayer ? String(body.whitePlayer) : pSide === 1 ? me.nick : oppName,
      blackPlayer: body.blackPlayer ? String(body.blackPlayer) : pSide === 2 ? me.nick : oppName,
      moves: Array.isArray(body.moves) ? body.moves.map(String) : [],
      frames: Array.isArray(body.frames) ? body.frames : [],
    });
    res.json({ game: row });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar partida.' });
  }
});

app.delete('/api/games/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const deleted = await deleteGameForUser(id, req.user!.uid);
    if (!deleted) {
      res.status(404).json({ error: 'Partida não encontrada.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao excluir partida.' });
  }
});

// Studies
app.get('/api/studies', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await listStudies(req.user?.uid);
    res.json({ studies: rows });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar estudos.' });
  }
});

app.post('/api/studies', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const { title, chapters } = req.body || {};
    if (!Array.isArray(chapters) || !chapters.length) {
      res.status(400).json({ error: 'Inclua ao menos 1 capítulo.' });
      return;
    }
    const created = await createStudy(me.uid, me.nick, String(title || 'Novo Estudo'), chapters);
    res.json({ study: { ...created, likedByMe: false, isOwner: true } });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar estudo.' });
  }
});

app.put('/api/studies/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const { title, chapters } = req.body || {};
    if (!Number.isFinite(id) || !Array.isArray(chapters)) {
      res.status(400).json({ error: 'Dados inválidos.' });
      return;
    }
    const updated = await updateStudy(id, req.user!.uid, String(title || 'Estudo'), chapters);
    if (!updated) {
      res.status(404).json({ error: 'Estudo não encontrado ou sem permissão.' });
      return;
    }
    res.json({ study: { ...updated, isOwner: true } });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar estudo.' });
  }
});

app.delete('/api/studies/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const deleted = await deleteStudy(id, req.user!.uid);
    if (!deleted) {
      res.status(404).json({ error: 'Estudo não encontrado ou sem permissão.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao excluir estudo.' });
  }
});

app.post('/api/studies/:id/like', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const result = await toggleStudyLike(id, req.user!.uid);
    if (!result) {
      res.status(404).json({ error: 'Estudo não encontrado.' });
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao curtir estudo.' });
  }
});

// Tournaments
app.get('/api/tournaments', async (_req, res) => {
  try {
    const rows = await listTournaments();
    res.json({ tournaments: rows });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao carregar torneios.' });
  }
});

app.post('/api/tournaments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const { name, type, format, clockMode } = req.body || {};
    const cat = categoryFromClockMode(String(clockMode || '300+0'));
    const created = await createTournament({
      creatorUid: me.uid,
      creatorNick: me.nick,
      creatorElo: getEloForCategory(me, cat),
      name: String(name || 'Torneio Tagmatá'),
      type: String(type || 'weekly'),
      format: String(format || 'single'),
      clockMode: String(clockMode || '300+0'),
    });
    res.json({ tournament: created });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao criar torneio.' });
  }
});

app.post('/api/tournaments/:id/players', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const t = await getTournamentById(id);
    if (!t || t.started || t.closed) {
      res.status(400).json({ error: 'Torneio indisponível para inscrições.' });
      return;
    }
    const me = await getOrCreateUser(req.user!.uid, req.user!.email || '');
    const nick = String(req.body?.nick || me.nick).trim().slice(0, 24);
    if (!nick) {
      res.status(400).json({ error: 'Nickname inválido.' });
      return;
    }
    const players = [...(t.players || [])];
    if (players.some((p) => p.nick.toLowerCase() === nick.toLowerCase())) {
      res.json({ tournament: t });
      return;
    }
    const cat = categoryFromClockMode(t.clockMode);
    players.push({
      nick,
      uid: nick === me.nick ? me.uid : undefined,
      elo: Math.round(nick === me.nick ? getEloForCategory(me, cat) : 1000),
      pts: 0,
      w: 0,
      d: 0,
      l: 0,
    });
    const updated = await updateTournamentState(id, { players });
    res.json({ tournament: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao adicionar jogador.' });
  }
});

app.post('/api/tournaments/:id/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const t = await getTournamentById(id);
    if (!t || t.closed) {
      res.status(404).json({ error: 'Torneio não encontrado.' });
      return;
    }
    if (t.creatorUid !== req.user!.uid) {
      res.status(403).json({ error: 'Apenas o criador pode iniciar o torneio.' });
      return;
    }
    if ((t.players || []).length < 2) {
      res.status(400).json({ error: 'Adicione pelo menos 2 jogadores.' });
      return;
    }
    const p = t.players;
    const matches: { a: string; b: string; res: '1-0' | '0-1' | '0.5' | null }[] = [];
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        matches.push({ a: p[i].nick, b: p[j].nick, res: null });
        if (t.format === 'double') {
          matches.push({ a: p[j].nick, b: p[i].nick, res: null });
        }
      }
    }
    const updated = await updateTournamentState(id, { started: true, matches });
    res.json({ tournament: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao iniciar torneio.' });
  }
});

app.post('/api/tournaments/:id/result', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const matchIndex = Number(req.body?.matchIndex);
    const result = req.body?.result as '1-0' | '0-1' | '0.5';
    if (!['1-0', '0-1', '0.5'].includes(result)) {
      res.status(400).json({ error: 'Resultado inválido.' });
      return;
    }
    const t = await getTournamentById(id);
    if (!t || !t.started || t.closed) {
      res.status(400).json({ error: 'Torneio não está em andamento.' });
      return;
    }
    if (t.creatorUid !== req.user!.uid) {
      res.status(403).json({ error: 'Apenas o organizador registra resultados.' });
      return;
    }
    const matches = [...(t.matches || [])];
    const players = t.players.map((p) => ({ ...p }));
    const m = matches[matchIndex];
    if (!m || m.res !== null) {
      res.status(400).json({ error: 'Partida já registrada.' });
      return;
    }
    m.res = result;
    const pa = players.find((p) => p.nick === m.a);
    const pb = players.find((p) => p.nick === m.b);
    if (pa && pb) {
      if (result === '1-0') {
        pa.pts += 1;
        pa.w += 1;
        pb.l += 1;
      } else if (result === '0-1') {
        pb.pts += 1;
        pb.w += 1;
        pa.l += 1;
      } else {
        pa.pts += 0.5;
        pb.pts += 0.5;
        pa.d += 1;
        pb.d += 1;
      }
    }
    const updated = await updateTournamentState(id, { players, matches });
    res.json({ tournament: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao salvar resultado.' });
  }
});

app.post('/api/tournaments/:id/finish', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const t = await getTournamentById(id);
    if (!t || !t.started || t.closed) {
      res.status(400).json({ error: 'Torneio não pode ser encerrado.' });
      return;
    }
    if (t.creatorUid !== req.user!.uid) {
      res.status(403).json({ error: 'Apenas o criador pode encerrar o torneio.' });
      return;
    }
    const sorted = [...t.players].sort((a, b) => b.pts - a.pts || b.w - a.w);
    if (sorted[0]?.uid && t.type === 'weekly') {
      await incrementWeeklyTitle(sorted[0].uid);
    }
    const updated = await updateTournamentState(id, { closed: true });
    res.json({ tournament: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erro ao encerrar torneio.' });
  }
});

// ==================== WEBSOCKET SERVER-AUTHORITATIVE ONLINE ARENA ====================

type RoomRow = typeof onlineRooms.$inferSelect;

interface ClientSocket extends WebSocket {
  uid?: string;
  nick?: string;
  roomCode?: string;
  queueClock?: string;
}

function formatRoomPayload(r: RoomRow) {
  return {
    code: r.code,
    whiteUid: r.whiteUid,
    blackUid: r.blackUid,
    whiteNick: r.whiteNick,
    blackNick: r.blackNick,
    whiteElo: Math.round(r.whiteElo),
    blackElo: Math.round(r.blackElo),
    clockMode: r.clockMode,
    category: r.category,
    status: r.status,
    board: r.board,
    turn: r.turn,
    plyCount: r.plyCount,
    usedShapes: r.usedShapes,
    notes: r.notes,
    shapesCount: r.shapesCount,
    lastMoveSquares: r.lastMoveSquares,
    pendingShapes: r.pendingShapes,
    extraActionActive: r.extraActionActive,
    whiteClockMs: r.whiteClockMs,
    blackClockMs: r.blackClockMs,
    lastTickAt: r.lastTickAt,
    drawOffer: r.drawOffer,
    winnerSide: r.winnerSide,
    resultText: r.resultText,
    ratingApplied: r.ratingApplied,
  };
}

const roomSockets = new Map<string, Set<ClientSocket>>();
const matchmakingQueues = new Map<string, ClientSocket[]>();

function broadcastRoom(code: string, payload: unknown) {
  const set = roomSockets.get(code);
  if (!set) return;
  const msg = JSON.stringify(payload);
  for (const sock of set) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(msg);
    }
  }
}

function broadcastPresence(code: string) {
  const set = roomSockets.get(code);
  const onlineUids = set ? Array.from(set).map((s) => s.uid).filter(Boolean) : [];
  broadcastRoom(code, { type: 'presence', onlineUids });
}

function leaveCurrentRoom(sock: ClientSocket) {
  if (!sock.roomCode) return;
  const code = sock.roomCode;
  sock.roomCode = undefined;
  const set = roomSockets.get(code);
  if (set) {
    set.delete(sock);
    if (set.size === 0) roomSockets.delete(code);
    else broadcastPresence(code);
  }
}

function removeFromQueue(sock: ClientSocket) {
  if (!sock.queueClock) return;
  const q = matchmakingQueues.get(sock.queueClock);
  if (q) {
    const idx = q.indexOf(sock);
    if (idx >= 0) q.splice(idx, 1);
  }
  sock.queueClock = undefined;
}

function applyClockElapsed(room: RoomRow): { whiteMs: number; blackMs: number; flagged: 0 | 1 | 2 } {
  const { base } = parseClockMode(room.clockMode);
  if (!base || room.status !== 'active' || room.plyCount === 0) {
    return { whiteMs: room.whiteClockMs, blackMs: room.blackClockMs, flagged: 0 };
  }
  const now = Date.now();
  const dt = Math.max(0, now - (room.lastTickAt || now));
  let whiteMs = room.whiteClockMs;
  let blackMs = room.blackClockMs;
  if (room.turn === 1) whiteMs = Math.max(0, whiteMs - dt);
  else blackMs = Math.max(0, blackMs - dt);

  let flagged: 0 | 1 | 2 = 0;
  if (whiteMs <= 0) flagged = 2; // Black wins
  else if (blackMs <= 0) flagged = 1; // White wins
  return { whiteMs, blackMs, flagged };
}

async function finalizeOnlineRoom(room: RoomRow, winnerSide: 0 | 1 | 2, resultText: string): Promise<RoomRow> {
  if (room.status === 'finished') return room;
  let ratingApplied = room.ratingApplied;

  const { w, bl } = countPieces(room.board);
  const cat = room.category as RatingCategory;

  if (!ratingApplied && room.whiteUid && room.blackUid) {
    ratingApplied = true;
    const whiteRes: 0 | 0.5 | 1 = winnerSide === 0 ? 0.5 : winnerSide === 1 ? 1 : 0;
    const blackRes: 0 | 0.5 | 1 = winnerSide === 0 ? 0.5 : winnerSide === 2 ? 1 : 0;

    await applyRatingResult(room.whiteUid, cat, room.blackElo, whiteRes);
    await applyRatingResult(room.blackUid, cat, room.whiteElo, blackRes);

    const acc = computeGameAccuracy(room.frames);
    await saveGameRecord({
      userUid: room.whiteUid,
      roomCode: room.code,
      title: `${room.whiteNick} vs ${room.blackNick} · ${room.plyCount} lances`,
      opponentName: room.blackNick,
      opponentElo: room.blackElo,
      playerSide: 1,
      outcome: whiteRes === 1 ? 'win' : whiteRes === 0 ? 'loss' : 'draw',
      category: cat,
      source: 'online',
      plyCount: room.plyCount,
      whitePieces: w,
      blackPieces: bl,
      whitePlayer: room.whiteNick,
      blackPlayer: room.blackNick,
      whiteAccuracy: acc.whiteAccuracy,
      blackAccuracy: acc.blackAccuracy,
      avgAccuracy: acc.avgAccuracy,
      moves: room.notes,
      frames: room.frames,
    });
    await saveGameRecord({
      userUid: room.blackUid,
      roomCode: room.code,
      title: `${room.blackNick} vs ${room.whiteNick} · ${room.plyCount} lances`,
      opponentName: room.whiteNick,
      opponentElo: room.whiteElo,
      playerSide: 2,
      outcome: blackRes === 1 ? 'win' : blackRes === 0 ? 'loss' : 'draw',
      category: cat,
      source: 'online',
      plyCount: room.plyCount,
      whitePieces: w,
      blackPieces: bl,
      whitePlayer: room.whiteNick,
      blackPlayer: room.blackNick,
      whiteAccuracy: acc.whiteAccuracy,
      blackAccuracy: acc.blackAccuracy,
      avgAccuracy: acc.avgAccuracy,
      moves: room.notes,
      frames: room.frames,
    });
  }

  const [updated] = await db
    .update(onlineRooms)
    .set({
      status: 'finished',
      winnerSide,
      resultText,
      ratingApplied,
      pendingShapes: [],
      extraActionActive: false,
      drawOffer: 0,
      updatedAt: new Date(),
    })
    .where(eq(onlineRooms.code, room.code))
    .returning();

  return updated;
}

async function advanceTurnAndPersist(
  room: RoomRow,
  nextBoard: number[],
  note: string,
  mover: Side,
  usedShapes: string[],
  shapesCount: { '1': number; '2': number },
  lastMoveSquares: number[],
  whiteMs: number,
  blackMs: number,
): Promise<RoomRow> {
  const { base, inc } = parseClockMode(room.clockMode);
  let newPly = room.plyCount + 1;
  let newNotes = [...room.notes, note];
  let newWhiteMs = whiteMs;
  let newBlackMs = blackMs;
  let halved = room.clockHalvedAt400;

  if (base > 0) {
    if (mover === 1) newWhiteMs += inc * 1000;
    else newBlackMs += inc * 1000;
    if (newPly === 400 && !halved) {
      halved = true;
      newWhiteMs = Math.max(1000, Math.floor(newWhiteMs * 0.5));
      newBlackMs = Math.max(1000, Math.floor(newBlackMs * 0.5));
    }
  }

  let nextTurn: Side = otherSide(mover);
  const posCounts = { ...(room.positionCounts || {}) };
  const posKey = fastBoardHash(nextBoard, nextTurn);
  posCounts[posKey] = (posCounts[posKey] || 0) + 1;

  const endCheck = checkEndCondition(nextBoard, nextTurn, newPly, posCounts);
  if (endCheck.passTurn) {
    nextTurn = mover;
    newNotes.push('Passe (bloqueio)');
  }

  const nextFrames = [...(room.frames || []), { board: nextBoard, turn: nextTurn, plyCount: newPly }].slice(-450);

  const [updated] = await db
    .update(onlineRooms)
    .set({
      board: nextBoard,
      turn: nextTurn,
      plyCount: newPly,
      usedShapes,
      notes: newNotes,
      frames: nextFrames,
      shapesCount,
      lastMoveSquares,
      pendingShapes: [],
      extraActionActive: false,
      positionCounts: posCounts,
      clockHalvedAt400: halved,
      whiteClockMs: newWhiteMs,
      blackClockMs: newBlackMs,
      lastTickAt: Date.now(),
      drawOffer: 0,
      updatedAt: new Date(),
    })
    .where(eq(onlineRooms.code, room.code))
    .returning();

  if (endCheck.over) {
    return finalizeOnlineRoom(updated, endCheck.winnerSide, endCheck.resultText);
  }
  return updated;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (sock: ClientSocket) => {
  sock.on('message', async (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const type = String(msg.type || '');
    const sendErr = (error: string) => {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(JSON.stringify({ type: 'error', error }));
      }
    };

    try {
      if (type === 'auth') {
        const token = String(msg.token || '');
        if (!token) {
          sendErr('Token de login ausente.');
          return;
        }
        const decoded = await adminAuth.verifyIdToken(token);
        const userRow = await getOrCreateUser(
          decoded.uid,
          decoded.email || '',
          decoded.name || '',
          decoded.picture || '',
        );
        sock.uid = userRow.uid;
        sock.nick = userRow.nick;
        sock.send(JSON.stringify({ type: 'auth_ok', uid: userRow.uid, nick: userRow.nick }));
        return;
      }

      if (!sock.uid) {
        sendErr('Faça login antes de conectar à arena online.');
        return;
      }

      if (type === 'queue_join') {
        removeFromQueue(sock);
        const clockMode = String(msg.clockMode || '300+0');
        const q = matchmakingQueues.get(clockMode) || [];
        // Remove stale or duplicate sockets for the same user
        const filtered = q.filter((s) => s.readyState === WebSocket.OPEN && s.uid !== sock.uid);
        if (filtered.length > 0) {
          const opponent = filtered.shift()!;
          opponent.queueClock = undefined;
          matchmakingQueues.set(clockMode, filtered);

          const meRow = await getUserByUid(sock.uid);
          const oppRow = opponent.uid ? await getUserByUid(opponent.uid) : null;
          if (!meRow || !oppRow) {
            sendErr('Falha ao iniciar pareamento.');
            return;
          }

          const cat = categoryFromClockMode(clockMode);
          const code = generateRoomCode();
          const room = await createRoomRecord({
            code,
            whiteUid: oppRow.uid,
            whiteNick: oppRow.nick,
            whiteElo: getEloForCategory(oppRow, cat),
            blackUid: meRow.uid,
            blackNick: meRow.nick,
            blackElo: getEloForCategory(meRow, cat),
            clockMode,
            status: 'active',
          });

          const payload = JSON.stringify({ type: 'match_found', room: formatRoomPayload(room) });
          opponent.send(payload);
          sock.send(payload);
        } else {
          filtered.push(sock);
          sock.queueClock = clockMode;
          matchmakingQueues.set(clockMode, filtered);
          sock.send(JSON.stringify({ type: 'queue_status', waiting: true, clockMode, count: filtered.length }));
        }
        return;
      }

      if (type === 'queue_leave') {
        removeFromQueue(sock);
        sock.send(JSON.stringify({ type: 'queue_status', waiting: false }));
        return;
      }

      if (type === 'join_room') {
        const code = String(msg.code || '').trim().toUpperCase();
        if (!code) {
          sendErr('Código da sala inválido.');
          return;
        }
        let room = await getRoomByCode(code);
        if (!room) {
          sendErr('Sala não encontrada.');
          return;
        }
        const meRow = await getUserByUid(sock.uid);
        if (!meRow) {
          sendErr('Perfil não encontrado.');
          return;
        }

        // Assign player if open slot
        if (room.whiteUid !== sock.uid && room.blackUid !== sock.uid && !room.blackUid && room.status === 'waiting') {
          const cat = room.category as RatingCategory;
          const [updated] = await db
            .update(onlineRooms)
            .set({
              blackUid: meRow.uid,
              blackNick: meRow.nick,
              blackElo: getEloForCategory(meRow, cat),
              status: 'active',
              lastTickAt: Date.now(),
              updatedAt: new Date(),
            })
            .where(eq(onlineRooms.code, code))
            .returning();
          room = updated;
        }

        leaveCurrentRoom(sock);
        sock.roomCode = code;
        const set = roomSockets.get(code) || new Set<ClientSocket>();
        set.add(sock);
        roomSockets.set(code, set);

        const role = room.whiteUid === sock.uid ? 1 : room.blackUid === sock.uid ? 2 : 0;
        sock.send(JSON.stringify({ type: 'room_joined', role, room: formatRoomPayload(room) }));
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(room) });
        broadcastPresence(code);
        return;
      }

      if (type === 'leave_room') {
        leaveCurrentRoom(sock);
        return;
      }

      const code = sock.roomCode || String(msg.code || '').trim().toUpperCase();
      if (!code) return;
      let room = await getRoomByCode(code);
      if (!room) {
        sendErr('Sala não encontrada.');
        return;
      }

      const role: 0 | 1 | 2 = room.whiteUid === sock.uid ? 1 : room.blackUid === sock.uid ? 2 : 0;
      if (role === 0) {
        sendErr('Você está assistindo como espectador.');
        return;
      }

      // Check clock timeout first
      const { whiteMs, blackMs, flagged } = applyClockElapsed(room);
      if (flagged > 0 && room.status === 'active') {
        room = await finalizeOnlineRoom(
          room,
          flagged,
          flagged === 1 ? '1-0 Tempo das Pretas esgotado' : '0-1 Tempo das Brancas esgotado',
        );
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(room) });
        return;
      }

      if (type === 'resign') {
        if (room.status !== 'active') return;
        const winner: Side = role === 1 ? 2 : 1;
        room = await finalizeOnlineRoom(
          room,
          winner,
          winner === 1 ? '1-0 Pretas abandonaram' : '0-1 Brancas abandonaram',
        );
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(room) });
        return;
      }

      if (type === 'draw_offer') {
        if (room.status !== 'active') return;
        const [updated] = await db
          .update(onlineRooms)
          .set({ drawOffer: role, updatedAt: new Date() })
          .where(eq(onlineRooms.code, code))
          .returning();
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updated) });
        return;
      }

      if (type === 'draw_respond') {
        if (room.status !== 'active') return;
        const accept = Boolean(msg.accept);
        if (accept && room.drawOffer !== 0 && room.drawOffer !== role) {
          room = await finalizeOnlineRoom(room, 0, '½-½ Empate por acordo mútuo');
          broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(room) });
        } else {
          const [updated] = await db
            .update(onlineRooms)
            .set({ drawOffer: 0, updatedAt: new Date() })
            .where(eq(onlineRooms.code, code))
            .returning();
          broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updated) });
        }
        return;
      }

      if (room.status !== 'active') {
        sendErr('Aguardando oponente entrar na partida.');
        return;
      }
      if (room.turn !== role) {
        sendErr('Não é sua vez.');
        return;
      }

      if (type === 'resolve_shape') {
        const shapeIndex = Number(msg.shapeIndex);
        const pending = room.pendingShapes || [];
        const chosen = pending[shapeIndex];
        if (!chosen) {
          sendErr('Forma inválida.');
          return;
        }
        const nextBoard = [...room.board];
        chosen.targets.forEach((t) => {
          nextBoard[t] = 0;
        });
        const usedShapes = [...(room.usedShapes || []), chosen.key];
        const shapesCount = { ...room.shapesCount };
        shapesCount[role === 1 ? '1' : '2'] = (shapesCount[role === 1 ? '1' : '2'] || 0) + 1;
        const notes = [...room.notes];
        const baseNote = notes.pop() || '';
        const updatedRoom = await advanceTurnAndPersist(
          { ...room, notes },
          nextBoard,
          `${baseNote} (${chosen.label})`,
          role,
          usedShapes,
          shapesCount,
          room.lastMoveSquares,
          whiteMs,
          blackMs,
        );
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updatedRoom) });
        return;
      }

      if (type === 'skip_shape') {
        if (!(room.pendingShapes || []).length) return;
        const [updated] = await db
          .update(onlineRooms)
          .set({
            pendingShapes: [],
            extraActionActive: true,
            whiteClockMs: whiteMs,
            blackClockMs: blackMs,
            lastTickAt: Date.now(),
            updatedAt: new Date(),
          })
          .where(eq(onlineRooms.code, code))
          .returning();
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updated) });
        return;
      }

      if (type === 'end_extra') {
        if (!room.extraActionActive) return;
        const notes = [...room.notes];
        const lastNote = notes.pop() || '';
        const updatedRoom = await advanceTurnAndPersist(
          { ...room, notes },
          [...room.board],
          lastNote,
          role,
          room.usedShapes || [],
          room.shapesCount,
          room.lastMoveSquares,
          whiteMs,
          blackMs,
        );
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updatedRoom) });
        return;
      }

      if (type === 'move') {
        if ((room.pendingShapes || []).length > 0) {
          sendErr('Resolva a forma fechada antes de jogar.');
          return;
        }
        const mv = msg.move as TagmataMove;
        if (!mv || typeof mv.to !== 'number' || mv.to < 0 || mv.to > 63) {
          sendErr('Lance inválido.');
          return;
        }

        // Validate move legality server-side
        if (mv.type === 'place') {
          if (room.extraActionActive || room.board[mv.to] !== 0) {
            sendErr('Casa ocupada ou colocação não permitida na ação extra.');
            return;
          }
        } else {
          if (typeof mv.from !== 'number' || room.board[mv.from] !== role) {
            sendErr('Peça de origem inválida.');
            return;
          }
          const legal = getLegalMovesForPiece(room.board, mv.from, role);
          const match = legal.find((l) => l.type === mv.type && l.to === mv.to);
          if (!match) {
            sendErr('Movimento ilegal.');
            return;
          }
          mv.cap = match.cap;
        }

        const { nextBoard, note, lastMoveSquares } = applyMoveBasic(room.board, mv, role);
        const usedSet = new Set(room.usedShapes || []);
        const shapes = findClosedShapes(nextBoard, role, usedSet);

        if (shapes.length > 0 && !room.extraActionActive) {
          const [updated] = await db
            .update(onlineRooms)
            .set({
              board: Array.from(nextBoard),
              notes: [...room.notes, note],
              lastMoveSquares,
              pendingShapes: shapes.map((s) => ({ key: s.key, label: s.label, targets: s.targets })),
              whiteClockMs: whiteMs,
              blackClockMs: blackMs,
              lastTickAt: Date.now(),
              updatedAt: new Date(),
            })
            .where(eq(onlineRooms.code, code))
            .returning();
          broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updated) });
          return;
        }

        let finalNote = note;
        let baseNotes = room.notes;
        if (room.extraActionActive) {
          baseNotes = [...room.notes];
          const prevNote = baseNotes.pop() || '';
          finalNote = `${prevNote} → ${note}`;
        }

        const updatedRoom = await advanceTurnAndPersist(
          { ...room, notes: baseNotes },
          Array.from(nextBoard),
          finalNote,
          role,
          room.usedShapes || [],
          room.shapesCount,
          lastMoveSquares,
          whiteMs,
          blackMs,
        );
        broadcastRoom(code, { type: 'room_state', room: formatRoomPayload(updatedRoom) });
      }
    } catch (error) {
      console.error('WS error:', error);
      sendErr('Erro interno na partida online.');
    }
  });

  sock.on('close', () => {
    removeFromQueue(sock);
    leaveCurrentRoom(sock);
  });
});

// Mount Vite in dev, serve dist in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Tagmatá server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
