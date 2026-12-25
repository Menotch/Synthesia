import type { RatingCategory, StudyChapter, TournamentMatch, TournamentPlayer, GameReplayFrame } from './game/rules_types';

export type BoardTheme = 'default' | 'classic' | 'ocean' | 'forest' | 'midnight';

export type AppPage = 'home' | 'online' | 'engine' | 'train' | 'studies' | 'tournaments' | 'ranking' | 'account';

export interface UnifiedProfile {
  id: number;
  uid: string;
  email: string;
  nick: string;
  country: string;
  bio: string;
  avatarUrl: string;
  ratings: Record<RatingCategory, { elo: number; peak: number; games: number }>;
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

export interface OnlineRoomState {
  code: string;
  whiteUid: string | null;
  blackUid: string | null;
  whiteNick: string;
  blackNick: string;
  whiteElo: number;
  blackElo: number;
  clockMode: string;
  category: RatingCategory;
  status: 'waiting' | 'active' | 'finished';
  board: number[];
  turn: 1 | 2;
  plyCount: number;
  usedShapes: string[];
  notes: string[];
  shapesCount: { '1': number; '2': number };
  lastMoveSquares: number[];
  pendingShapes: { key: string; label: string; targets: number[] }[];
  extraActionActive: boolean;
  whiteClockMs: number;
  blackClockMs: number;
  lastTickAt: number;
  drawOffer: number;
  winnerSide: 0 | 1 | 2;
  resultText: string;
  ratingApplied: boolean;
}

export interface SavedGameRecord {
  id: number;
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
  winnerSide?: 0 | 1 | 2;
  roomCode?: string;
  moves: string[];
  frames: GameReplayFrame[];
  dateLabel: string;
}

export interface DatabaseGameRecord {
  id: number;
  roomCode: string;
  title: string;
  whitePlayer: string;
  blackPlayer: string;
  winnerSide: 0 | 1 | 2; // 1 = White win, 2 = Black win (White loss), 0 = Draw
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
}

export interface StudyItem {
  id: number;
  authorUid: string;
  authorNick: string;
  title: string;
  likes: number;
  likedByMe?: boolean;
  isOwner?: boolean;
  chapters: StudyChapter[];
}

export interface TournamentItem {
  id: number;
  creatorUid: string;
  creatorNick: string;
  name: string;
  type: string;
  format: string;
  clockMode: string;
  players: TournamentPlayer[];
  matches: TournamentMatch[];
  started: boolean;
  closed: boolean;
}

export interface SocialData {
  friends: { id: number; uid: string; nick: string; country: string; blitzElo: number; titles: string[] }[];
  incomingRequests: { id: number; uid: string; nick: string; blitzElo: number }[];
  outgoingRequests: { id: number; uid: string; nick: string }[];
  incomingChallenges: {
    id: number;
    fromUid: string;
    fromNick: string;
    fromElo: number;
    clockMode: string;
    roomCode: string;
  }[];
  activeRooms: {
    code: string;
    whiteNick: string;
    blackNick: string;
    clockMode: string;
    status: string;
    plyCount: number;
  }[];
}

export interface RankingEntry {
  uid: string;
  nick: string;
  country: string;
  titles: string[];
  catElo: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface BoardArrow {
  from: number;
  to: number;
  color: 'green' | 'red';
}
