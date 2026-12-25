import { and, desc, eq, ilike, ne, or } from 'drizzle-orm';
import { db } from './index.ts';
import {
  challenges,
  friendships,
  games,
  onlineRooms,
  studies,
  studyLikes,
  tournaments,
  users,
  type GameReplayFrame,
  type StudyChapter,
  type TournamentMatch,
  type TournamentPlayer,
} from './schema.ts';
import {
  calcTagmataEloDelta,
  computeTitles,
  parseClockMode,
  categoryFromClockMode,
  type RatingCategory,
} from '../game/rules.ts';
import { computeGameAccuracy } from '../game/accuracy.ts';

export type UserRow = typeof users.$inferSelect;

export interface PlayerRatingsView {
  bullet: { elo: number; peak: number; games: number };
  blitz: { elo: number; peak: number; games: number };
  rapid: { elo: number; peak: number; games: number };
  classical: { elo: number; peak: number; games: number };
  correspondence: { elo: number; peak: number; games: number };
}

export interface UnifiedProfileDTO {
  id: number;
  uid: string;
  email: string;
  nick: string;
  country: string;
  bio: string;
  avatarUrl: string;
  ratings: PlayerRatingsView;
  stats: {
    wins: number;
    draws: number;
    losses: number;
    streak: number;
    peakElo: number;
  };
  titles: string[];
  weeklyTitles: number;
  weeklyPerfect: number;
  createdAt: string;
}

export function serializeProfile(u: UserRow): UnifiedProfileDTO {
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    nick: u.nick,
    country: u.country,
    bio: u.bio,
    avatarUrl: u.avatarUrl,
    ratings: {
      bullet: { elo: u.bulletElo, peak: u.bulletPeak, games: u.bulletGames },
      blitz: { elo: u.blitzElo, peak: u.blitzPeak, games: u.blitzGames },
      rapid: { elo: u.rapidElo, peak: u.rapidPeak, games: u.rapidGames },
      classical: { elo: u.classicalElo, peak: u.classicalPeak, games: u.classicalGames },
      correspondence: {
        elo: u.correspondenceElo,
        peak: u.correspondencePeak,
        games: u.correspondenceGames,
      },
    },
    stats: {
      wins: u.wins,
      draws: u.draws,
      losses: u.losses,
      streak: u.streak,
      peakElo: u.peakElo,
    },
    titles: Array.isArray(u.titles) ? u.titles : [],
    weeklyTitles: u.weeklyTitles,
    weeklyPerfect: u.weeklyPerfect,
    createdAt: u.createdAt ? new Date(u.createdAt).toLocaleDateString('pt-BR') : 'Hoje',
  };
}

export function getEloForCategory(u: UserRow, category: RatingCategory): number {
  switch (category) {
    case 'bullet':
      return u.bulletElo;
    case 'blitz':
      return u.blitzElo;
    case 'rapid':
      return u.rapidElo;
    case 'classical':
      return u.classicalElo;
    case 'correspondence':
      return u.correspondenceElo;
  }
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`DB error [${label}]:`, error);
  throw new Error('Falha ao acessar o banco de dados. Tente novamente.', { cause: error });
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string,
): Promise<UserRow> {
  try {
    const cleanNick = (displayName || email.split('@')[0] || 'Jogador').trim().slice(0, 24);
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const updated = await db
        .update(users)
        .set({
          email: email || existing[0].email,
          avatarUrl: avatarUrl || existing[0].avatarUrl,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, uid))
        .returning();
      return updated[0];
    }
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: email || '',
        nick: cleanNick || 'Jogador',
        avatarUrl: avatarUrl || '',
        titles: [],
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: email || '', updatedAt: new Date() },
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError('getOrCreateUser', error);
  }
}

export async function getUserByUid(uid: string): Promise<UserRow | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError('getUserByUid', error);
  }
}

export async function updateUserProfile(
  uid: string,
  patch: { nick?: string; country?: string; bio?: string },
): Promise<UserRow> {
  try {
    const cleanNick = patch.nick?.trim().slice(0, 24);
    const allowedCountries = new Set(['BR', 'PT', 'US', 'JP', 'ES', 'AR', 'INT']);
    const cleanCountry = patch.country && allowedCountries.has(patch.country) ? patch.country : undefined;
    const cleanBio = patch.bio !== undefined ? patch.bio.trim().slice(0, 120) : undefined;

    const setValues: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (cleanNick) setValues.nick = cleanNick;
    if (cleanCountry) setValues.country = cleanCountry;
    if (cleanBio !== undefined) setValues.bio = cleanBio;

    const [updated] = await db.update(users).set(setValues).where(eq(users.uid, uid)).returning();
    if (!updated) throw new Error('Usuário não encontrado.');
    return updated;
  } catch (error) {
    wrapDbError('updateUserProfile', error);
  }
}

export async function applyRatingResult(
  uid: string,
  category: RatingCategory,
  oppElo: number,
  result: 0 | 0.5 | 1,
): Promise<{ user: UserRow; delta: number; newElo: number }> {
  try {
    const u = await getUserByUid(uid);
    if (!u) throw new Error('Usuário não encontrado.');

    const currentElo = getEloForCategory(u, category);
    const delta = Number(calcTagmataEloDelta(currentElo, oppElo, result).toFixed(1));
    const newElo = Math.max(100, Number((currentElo + delta).toFixed(1)));

    const newWins = u.wins + (result === 1 ? 1 : 0);
    const newDraws = u.draws + (result === 0.5 ? 1 : 0);
    const newLosses = u.losses + (result === 0 ? 1 : 0);
    const newStreak =
      result === 1
        ? Math.max(1, u.streak + 1)
        : result === 0
          ? Math.min(-1, u.streak - 1)
          : 0;
    const newPeakElo = Math.max(u.peakElo, newElo);

    const patch: Partial<typeof users.$inferInsert> = {
      wins: newWins,
      draws: newDraws,
      losses: newLosses,
      streak: newStreak,
      peakElo: newPeakElo,
      updatedAt: new Date(),
    };

    if (category === 'bullet') {
      patch.bulletElo = newElo;
      patch.bulletPeak = Math.max(u.bulletPeak, newElo);
      patch.bulletGames = u.bulletGames + 1;
    } else if (category === 'blitz') {
      patch.blitzElo = newElo;
      patch.blitzPeak = Math.max(u.blitzPeak, newElo);
      patch.blitzGames = u.blitzGames + 1;
    } else if (category === 'rapid') {
      patch.rapidElo = newElo;
      patch.rapidPeak = Math.max(u.rapidPeak, newElo);
      patch.rapidGames = u.rapidGames + 1;
    } else if (category === 'classical') {
      patch.classicalElo = newElo;
      patch.classicalPeak = Math.max(u.classicalPeak, newElo);
      patch.classicalGames = u.classicalGames + 1;
    } else {
      patch.correspondenceElo = newElo;
      patch.correspondencePeak = Math.max(u.correspondencePeak, newElo);
      patch.correspondenceGames = u.correspondenceGames + 1;
    }

    const maxAll = Math.max(
      newPeakElo,
      u.bulletElo,
      u.blitzElo,
      u.rapidElo,
      u.classicalElo,
      u.correspondenceElo,
    );
    patch.titles = computeTitles(maxAll, u.weeklyTitles, u.weeklyPerfect, u.titles || []);

    const [updated] = await db.update(users).set(patch).where(eq(users.uid, uid)).returning();
    return { user: updated, delta, newElo };
  } catch (error) {
    wrapDbError('applyRatingResult', error);
  }
}

export async function getRanking(category: RatingCategory) {
  try {
    const orderCol =
      category === 'bullet'
        ? users.bulletElo
        : category === 'rapid'
          ? users.rapidElo
          : category === 'classical'
            ? users.classicalElo
            : category === 'correspondence'
              ? users.correspondenceElo
              : users.blitzElo;

    const rows = await db.select().from(users).orderBy(desc(orderCol)).limit(50);
    return rows.map((u) => {
      const catElo = getEloForCategory(u, category);
      const gamesCount =
        category === 'bullet'
          ? u.bulletGames
          : category === 'rapid'
            ? u.rapidGames
            : category === 'classical'
              ? u.classicalGames
              : category === 'correspondence'
                ? u.correspondenceGames
                : u.blitzGames;
      return {
        uid: u.uid,
        nick: u.nick,
        country: u.country,
        titles: u.titles || [],
        catElo: Math.round(catElo),
        games: gamesCount,
        wins: u.wins,
        draws: u.draws,
        losses: u.losses,
      };
    });
  } catch (error) {
    wrapDbError('getRanking', error);
  }
}

export async function searchPlayers(query: string, excludeUid?: string) {
  try {
    const pattern = `%${query.trim()}%`;
    const rows = await db
      .select()
      .from(users)
      .where(
        excludeUid
          ? and(ilike(users.nick, pattern), ne(users.uid, excludeUid))
          : ilike(users.nick, pattern),
      )
      .orderBy(desc(users.blitzElo))
      .limit(20);
    return rows.map((u) => ({
      uid: u.uid,
      nick: u.nick,
      country: u.country,
      blitzElo: Math.round(u.blitzElo),
      rapidElo: Math.round(u.rapidElo),
      titles: u.titles || [],
    }));
  } catch (error) {
    wrapDbError('searchPlayers', error);
  }
}

export async function getSocialData(uid: string) {
  try {
    const allFriendships = await db
      .select()
      .from(friendships)
      .where(or(eq(friendships.requesterUid, uid), eq(friendships.addresseeUid, uid)));

    const otherUids = Array.from(
      new Set(
        allFriendships.map((f) => (f.requesterUid === uid ? f.addresseeUid : f.requesterUid)),
      ),
    );

    const userMap = new Map<string, UserRow>();
    for (const oUid of otherUids) {
      const found = await getUserByUid(oUid);
      if (found) userMap.set(oUid, found);
    }

    const friends = allFriendships
      .filter((f) => f.status === 'accepted')
      .map((f) => {
        const oUid = f.requesterUid === uid ? f.addresseeUid : f.requesterUid;
        const u = userMap.get(oUid);
        return {
          id: f.id,
          uid: oUid,
          nick: u?.nick || 'Jogador',
          country: u?.country || 'BR',
          blitzElo: Math.round(u?.blitzElo || 1000),
          titles: u?.titles || [],
        };
      });

    const incomingRequests = allFriendships
      .filter((f) => f.status === 'pending' && f.addresseeUid === uid)
      .map((f) => {
        const u = userMap.get(f.requesterUid);
        return {
          id: f.id,
          uid: f.requesterUid,
          nick: u?.nick || 'Jogador',
          blitzElo: Math.round(u?.blitzElo || 1000),
        };
      });

    const outgoingRequests = allFriendships
      .filter((f) => f.status === 'pending' && f.requesterUid === uid)
      .map((f) => {
        const u = userMap.get(f.addresseeUid);
        return {
          id: f.id,
          uid: f.addresseeUid,
          nick: u?.nick || 'Jogador',
        };
      });

    const incomingChallenges = await db
      .select()
      .from(challenges)
      .where(and(eq(challenges.toUid, uid), eq(challenges.status, 'pending')))
      .orderBy(desc(challenges.createdAt))
      .limit(20);

    return { friends, incomingRequests, outgoingRequests, incomingChallenges };
  } catch (error) {
    wrapDbError('getSocialData', error);
  }
}

export async function createFriendRequest(requesterUid: string, targetUid: string) {
  try {
    if (requesterUid === targetUid) {
      throw new Error('Você não pode adicionar a si mesmo.');
    }
    const existing = await db
      .select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.requesterUid, requesterUid), eq(friendships.addresseeUid, targetUid)),
          and(eq(friendships.requesterUid, targetUid), eq(friendships.addresseeUid, requesterUid)),
        ),
      )
      .limit(1);

    if (existing[0]) {
      if (existing[0].status === 'accepted') return existing[0];
      const [updated] = await db
        .update(friendships)
        .set({ status: 'pending', requesterUid, addresseeUid: targetUid })
        .where(eq(friendships.id, existing[0].id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(friendships)
      .values({ requesterUid, addresseeUid: targetUid, status: 'pending' })
      .returning();
    return created;
  } catch (error) {
    wrapDbError('createFriendRequest', error);
  }
}

export async function respondFriendRequest(id: number, addresseeUid: string, accept: boolean) {
  try {
    const [updated] = await db
      .update(friendships)
      .set({ status: accept ? 'accepted' : 'declined' })
      .where(and(eq(friendships.id, id), eq(friendships.addresseeUid, addresseeUid)))
      .returning();
    return updated || null;
  } catch (error) {
    wrapDbError('respondFriendRequest', error);
  }
}

export async function createRoomRecord(params: {
  code: string;
  whiteUid: string | null;
  whiteNick: string;
  whiteElo: number;
  blackUid?: string | null;
  blackNick?: string;
  blackElo?: number;
  clockMode: string;
  status?: 'waiting' | 'active';
}) {
  try {
    const { base } = parseClockMode(params.clockMode);
    const category = categoryFromClockMode(params.clockMode);
    const clockMs = base * 1000;
    const [room] = await db
      .insert(onlineRooms)
      .values({
        code: params.code,
        whiteUid: params.whiteUid,
        whiteNick: params.whiteNick,
        whiteElo: params.whiteElo,
        blackUid: params.blackUid || null,
        blackNick: params.blackNick || 'Aguardando...',
        blackElo: params.blackElo || 1000,
        clockMode: params.clockMode,
        category,
        status: params.status || 'waiting',
        board: Array(64).fill(0),
        turn: 1,
        plyCount: 0,
        usedShapes: [],
        notes: [],
        frames: [{ board: Array(64).fill(0), turn: 1, plyCount: 0 }],
        shapesCount: { '1': 0, '2': 0 },
        lastMoveSquares: [],
        pendingShapes: [],
        extraActionActive: false,
        positionCounts: {},
        clockHalvedAt400: false,
        whiteClockMs: clockMs,
        blackClockMs: clockMs,
        lastTickAt: Date.now(),
        drawOffer: 0,
        winnerSide: 0,
        resultText: '',
        ratingApplied: false,
      })
      .returning();
    return room;
  } catch (error) {
    wrapDbError('createRoomRecord', error);
  }
}

export async function getRoomByCode(code: string) {
  try {
    const rows = await db
      .select()
      .from(onlineRooms)
      .where(eq(onlineRooms.code, code.toUpperCase()))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError('getRoomByCode', error);
  }
}

export async function getRecentActiveRoomsForUser(uid: string) {
  try {
    return await db
      .select({
        code: onlineRooms.code,
        whiteNick: onlineRooms.whiteNick,
        blackNick: onlineRooms.blackNick,
        clockMode: onlineRooms.clockMode,
        status: onlineRooms.status,
        plyCount: onlineRooms.plyCount,
        updatedAt: onlineRooms.updatedAt,
      })
      .from(onlineRooms)
      .where(
        and(
          or(eq(onlineRooms.whiteUid, uid), eq(onlineRooms.blackUid, uid)),
          ne(onlineRooms.status, 'finished'),
        ),
      )
      .orderBy(desc(onlineRooms.updatedAt))
      .limit(10);
  } catch (error) {
    wrapDbError('getRecentActiveRoomsForUser', error);
  }
}

export async function createChallengeRecord(params: {
  fromUid: string;
  fromNick: string;
  fromElo: number;
  toUid: string;
  clockMode: string;
  roomCode: string;
}) {
  try {
    const [ch] = await db.insert(challenges).values({ ...params, status: 'pending' }).returning();
    return ch;
  } catch (error) {
    wrapDbError('createChallengeRecord', error);
  }
}

export async function respondChallengeRecord(id: number, toUid: string, accept: boolean) {
  try {
    const [updated] = await db
      .update(challenges)
      .set({ status: accept ? 'accepted' : 'declined' })
      .where(and(eq(challenges.id, id), eq(challenges.toUid, toUid)))
      .returning();
    return updated || null;
  } catch (error) {
    wrapDbError('respondChallengeRecord', error);
  }
}

export async function saveGameRecord(params: {
  userUid: string;
  roomCode?: string;
  title: string;
  opponentName: string;
  opponentElo: number;
  playerSide: number;
  outcome: 'win' | 'loss' | 'draw';
  category: string;
  source: 'online' | 'engine' | 'local';
  plyCount: number;
  whitePieces: number;
  blackPieces: number;
  whitePlayer?: string;
  blackPlayer?: string;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  avgAccuracy?: number;
  moves: string[];
  frames: GameReplayFrame[];
}) {
  try {
    const trimmedFrames = params.frames.slice(0, 500);
    const needAcc =
      params.avgAccuracy === undefined ||
      (params.avgAccuracy === 0 && trimmedFrames.length >= 2);
    const acc = needAcc
      ? computeGameAccuracy(trimmedFrames)
      : {
          whiteAccuracy: params.whiteAccuracy ?? 0,
          blackAccuracy: params.blackAccuracy ?? 0,
          avgAccuracy: params.avgAccuracy ?? 0,
        };

    const pNameFallback = params.title.split(' vs ')[0]?.trim() || 'Jogador';
    const whitePlayer = (
      params.whitePlayer ||
      (params.playerSide === 1 ? pNameFallback : params.opponentName)
    )
      .trim()
      .slice(0, 60);
    const blackPlayer = (
      params.blackPlayer ||
      (params.playerSide === 2 ? pNameFallback : params.opponentName)
    )
      .trim()
      .slice(0, 60);

    const [row] = await db
      .insert(games)
      .values({
        userUid: params.userUid,
        roomCode: params.roomCode || '',
        title: params.title.slice(0, 140),
        opponentName: params.opponentName.slice(0, 60),
        opponentElo: params.opponentElo,
        playerSide: params.playerSide,
        outcome: params.outcome,
        category: params.category,
        source: params.source,
        plyCount: params.plyCount,
        whitePieces: params.whitePieces,
        blackPieces: params.blackPieces,
        whitePlayer: whitePlayer || 'Brancas',
        blackPlayer: blackPlayer || 'Pretas',
        whiteAccuracy: acc.whiteAccuracy,
        blackAccuracy: acc.blackAccuracy,
        avgAccuracy: acc.avgAccuracy,
        moves: params.moves,
        frames: trimmedFrames,
        dateLabel: new Date().toLocaleString('pt-BR'),
      })
      .returning();
    return row;
  } catch (error) {
    wrapDbError('saveGameRecord', error);
  }
}

export async function getGamesForUser(uid: string) {
  try {
    return await db
      .select()
      .from(games)
      .where(eq(games.userUid, uid))
      .orderBy(desc(games.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getGamesForUser', error);
  }
}

export async function getAllDatabaseGames() {
  try {
    const rows = await db
      .select()
      .from(games)
      .orderBy(desc(games.createdAt))
      .limit(250);

    // Deduplicate online games saved once per player (same roomCode)
    const seenRooms = new Set<string>();
    const deduped: Array<{
      id: number;
      roomCode: string;
      title: string;
      whitePlayer: string;
      blackPlayer: string;
      winnerSide: 0 | 1 | 2;
      whiteAccuracy: number;
      blackAccuracy: number;
      avgAccuracy: number;
      category: string;
      source: 'online' | 'engine' | 'local';
      plyCount: number;
      whitePieces: number;
      blackPieces: number;
      moves: string[];
      frames: GameReplayFrame[];
      dateLabel: string;
    }> = [];

    for (const r of rows) {
      if (r.roomCode) {
        if (seenRooms.has(r.roomCode)) continue;
        seenRooms.add(r.roomCode);
      }

      const acc =
        r.avgAccuracy && r.avgAccuracy > 0
          ? {
              whiteAccuracy: r.whiteAccuracy || r.avgAccuracy,
              blackAccuracy: r.blackAccuracy || r.avgAccuracy,
              avgAccuracy: r.avgAccuracy,
            }
          : computeGameAccuracy(r.frames);

      const pNameFallback = r.title.split(' vs ')[0]?.trim() || 'Jogador';
      const whitePlayer =
        r.whitePlayer && r.whitePlayer !== 'Brancas'
          ? r.whitePlayer
          : r.playerSide === 1
            ? pNameFallback
            : r.opponentName;
      const blackPlayer =
        r.blackPlayer && r.blackPlayer !== 'Pretas'
          ? r.blackPlayer
          : r.playerSide === 2
            ? pNameFallback
            : r.opponentName;

      let winnerSide: 0 | 1 | 2 = 0;
      if (r.outcome === 'win') winnerSide = r.playerSide === 2 ? 2 : 1;
      else if (r.outcome === 'loss') winnerSide = r.playerSide === 2 ? 1 : 2;
      else winnerSide = 0;

      deduped.push({
        id: r.id,
        roomCode: r.roomCode || '',
        title: r.title,
        whitePlayer: whitePlayer || 'Brancas',
        blackPlayer: blackPlayer || 'Pretas',
        winnerSide,
        whiteAccuracy: Number(acc.whiteAccuracy.toFixed(1)),
        blackAccuracy: Number(acc.blackAccuracy.toFixed(1)),
        avgAccuracy: Number(acc.avgAccuracy.toFixed(1)),
        category: r.category,
        source: (r.source === 'online' || r.source === 'engine' ? r.source : 'local') as
          | 'online'
          | 'engine'
          | 'local',
        plyCount: r.plyCount,
        whitePieces: r.whitePieces,
        blackPieces: r.blackPieces,
        moves: Array.isArray(r.moves) ? r.moves : [],
        frames: Array.isArray(r.frames) ? r.frames : [],
        dateLabel: r.dateLabel || '',
      });
    }

    // Sort from highest accuracy to lowest accuracy
    deduped.sort((a, b) => {
      if (b.avgAccuracy !== a.avgAccuracy) return b.avgAccuracy - a.avgAccuracy;
      return b.plyCount - a.plyCount;
    });

    const summary = {
      total: deduped.length,
      whiteWins: deduped.filter((g) => g.winnerSide === 1).length,
      blackWins: deduped.filter((g) => g.winnerSide === 2).length,
      draws: deduped.filter((g) => g.winnerSide === 0).length,
      avgAccuracy:
        deduped.length > 0
          ? Number(
              (deduped.reduce((sum, g) => sum + g.avgAccuracy, 0) / deduped.length).toFixed(1),
            )
          : 0,
    };

    return { games: deduped, summary };
  } catch (error) {
    wrapDbError('getAllDatabaseGames', error);
  }
}

export async function deleteGameForUser(id: number, uid: string) {
  try {
    const [deleted] = await db
      .delete(games)
      .where(and(eq(games.id, id), eq(games.userUid, uid)))
      .returning();
    return deleted || null;
  } catch (error) {
    wrapDbError('deleteGameForUser', error);
  }
}

export async function listStudies(viewerUid?: string) {
  try {
    const rows = await db.select().from(studies).orderBy(desc(studies.updatedAt)).limit(100);
    let likedSet = new Set<number>();
    if (viewerUid) {
      const likes = await db
        .select({ studyId: studyLikes.studyId })
        .from(studyLikes)
        .where(eq(studyLikes.userUid, viewerUid));
      likedSet = new Set(likes.map((l) => l.studyId));
    }
    return rows.map((s) => ({
      ...s,
      likedByMe: likedSet.has(s.id),
      isOwner: Boolean(viewerUid && s.authorUid === viewerUid),
    }));
  } catch (error) {
    wrapDbError('listStudies', error);
  }
}

export async function createStudy(
  authorUid: string,
  authorNick: string,
  title: string,
  chapters: StudyChapter[],
) {
  try {
    const [created] = await db
      .insert(studies)
      .values({
        authorUid,
        authorNick,
        title: title.trim().slice(0, 120) || 'Novo estudo',
        chapters,
        likes: 0,
      })
      .returning();
    return created;
  } catch (error) {
    wrapDbError('createStudy', error);
  }
}

export async function updateStudy(
  id: number,
  authorUid: string,
  title: string,
  chapters: StudyChapter[],
) {
  try {
    const [updated] = await db
      .update(studies)
      .set({
        title: title.trim().slice(0, 120) || 'Estudo',
        chapters,
        updatedAt: new Date(),
      })
      .where(and(eq(studies.id, id), eq(studies.authorUid, authorUid)))
      .returning();
    return updated || null;
  } catch (error) {
    wrapDbError('updateStudy', error);
  }
}

export async function deleteStudy(id: number, authorUid: string) {
  try {
    const [deleted] = await db
      .delete(studies)
      .where(and(eq(studies.id, id), eq(studies.authorUid, authorUid)))
      .returning();
    return deleted || null;
  } catch (error) {
    wrapDbError('deleteStudy', error);
  }
}

export async function toggleStudyLike(studyId: number, userUid: string) {
  try {
    const existing = await db
      .select()
      .from(studyLikes)
      .where(and(eq(studyLikes.studyId, studyId), eq(studyLikes.userUid, userUid)))
      .limit(1);

    const studyRows = await db.select().from(studies).where(eq(studies.id, studyId)).limit(1);
    const st = studyRows[0];
    if (!st) return null;

    if (existing[0]) {
      await db.delete(studyLikes).where(eq(studyLikes.id, existing[0].id));
      const newCount = Math.max(0, st.likes - 1);
      await db.update(studies).set({ likes: newCount }).where(eq(studies.id, studyId));
      return { likes: newCount, likedByMe: false };
    } else {
      await db.insert(studyLikes).values({ studyId, userUid });
      const newCount = st.likes + 1;
      await db.update(studies).set({ likes: newCount }).where(eq(studies.id, studyId));
      return { likes: newCount, likedByMe: true };
    }
  } catch (error) {
    wrapDbError('toggleStudyLike', error);
  }
}

export async function listTournaments() {
  try {
    return await db.select().from(tournaments).orderBy(desc(tournaments.createdAt)).limit(40);
  } catch (error) {
    wrapDbError('listTournaments', error);
  }
}

export async function createTournament(params: {
  creatorUid: string;
  creatorNick: string;
  creatorElo: number;
  name: string;
  type: string;
  format: string;
  clockMode: string;
}) {
  try {
    const [created] = await db
      .insert(tournaments)
      .values({
        creatorUid: params.creatorUid,
        creatorNick: params.creatorNick,
        name: params.name.trim().slice(0, 100) || 'Torneio Tagmatá',
        type: params.type === 'candidates' ? 'candidates' : 'weekly',
        format: params.format === 'double' ? 'double' : 'single',
        clockMode: params.clockMode || '300+0',
        players: [
          {
            nick: params.creatorNick,
            uid: params.creatorUid,
            elo: Math.round(params.creatorElo),
            pts: 0,
            w: 0,
            d: 0,
            l: 0,
          },
        ],
        matches: [],
        started: false,
        closed: false,
      })
      .returning();
    return created;
  } catch (error) {
    wrapDbError('createTournament', error);
  }
}

export async function getTournamentById(id: number) {
  try {
    const rows = await db.select().from(tournaments).where(eq(tournaments.id, id)).limit(1);
    return rows[0] || null;
  } catch (error) {
    wrapDbError('getTournamentById', error);
  }
}

export async function updateTournamentState(
  id: number,
  patch: {
    players?: TournamentPlayer[];
    matches?: TournamentMatch[];
    started?: boolean;
    closed?: boolean;
  },
) {
  try {
    const [updated] = await db
      .update(tournaments)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(tournaments.id, id))
      .returning();
    return updated || null;
  } catch (error) {
    wrapDbError('updateTournamentState', error);
  }
}

export async function incrementWeeklyTitle(uid: string) {
  try {
    const u = await getUserByUid(uid);
    if (!u) return;
    const weeklyTitles = u.weeklyTitles + 1;
    const titles = computeTitles(u.peakElo, weeklyTitles, u.weeklyPerfect, u.titles || []);
    await db
      .update(users)
      .set({ weeklyTitles, titles, updatedAt: new Date() })
      .where(eq(users.uid, uid));
  } catch (error) {
    wrapDbError('incrementWeeklyTitle', error);
  }
}
