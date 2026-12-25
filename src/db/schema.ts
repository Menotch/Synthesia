import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface StudyArrow {
  from: number;
  to: number;
  color: 'green' | 'red';
}

export interface StudyChapter {
  title: string;
  notes: string;
  board: number[];
  turn: 1 | 2;
  marks: [number, string][];
  arrows: StudyArrow[];
}

export interface GameReplayFrame {
  board: number[];
  turn: 1 | 2;
  plyCount: number;
}

export interface TournamentPlayer {
  nick: string;
  uid?: string;
  elo: number;
  pts: number;
  w: number;
  d: number;
  l: number;
}

export interface TournamentMatch {
  a: string;
  b: string;
  res: '1-0' | '0-1' | '0.5' | null;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  nick: text('nick').notNull().default('Jogador'),
  country: text('country').notNull().default('BR'),
  bio: text('bio').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  bulletElo: doublePrecision('bullet_elo').notNull().default(1000),
  bulletPeak: doublePrecision('bullet_peak').notNull().default(1000),
  bulletGames: integer('bullet_games').notNull().default(0),
  blitzElo: doublePrecision('blitz_elo').notNull().default(1000),
  blitzPeak: doublePrecision('blitz_peak').notNull().default(1000),
  blitzGames: integer('blitz_games').notNull().default(0),
  rapidElo: doublePrecision('rapid_elo').notNull().default(1000),
  rapidPeak: doublePrecision('rapid_peak').notNull().default(1000),
  rapidGames: integer('rapid_games').notNull().default(0),
  classicalElo: doublePrecision('classical_elo').notNull().default(1000),
  classicalPeak: doublePrecision('classical_peak').notNull().default(1000),
  classicalGames: integer('classical_games').notNull().default(0),
  correspondenceElo: doublePrecision('correspondence_elo').notNull().default(1000),
  correspondencePeak: doublePrecision('correspondence_peak').notNull().default(1000),
  correspondenceGames: integer('correspondence_games').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  streak: integer('streak').notNull().default(0),
  peakElo: doublePrecision('peak_elo').notNull().default(1000),
  weeklyTitles: integer('weekly_titles').notNull().default(0),
  weeklyPerfect: integer('weekly_perfect').notNull().default(0),
  titles: jsonb('titles').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterUid: text('requester_uid').notNull(),
    addresseeUid: text('addressee_uid').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'declined'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    pairIdx: uniqueIndex('friendships_pair_idx').on(table.requesterUid, table.addresseeUid),
  }),
);

export const challenges = pgTable('challenges', {
  id: serial('id').primaryKey(),
  fromUid: text('from_uid').notNull(),
  fromNick: text('from_nick').notNull(),
  fromElo: doublePrecision('from_elo').notNull().default(1000),
  toUid: text('to_uid').notNull(),
  clockMode: text('clock_mode').notNull().default('300+0'),
  roomCode: text('room_code').notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'declined'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const onlineRooms = pgTable('online_rooms', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  whiteUid: text('white_uid'),
  blackUid: text('black_uid'),
  whiteNick: text('white_nick').notNull().default('Brancas'),
  blackNick: text('black_nick').notNull().default('Aguardando...'),
  whiteElo: doublePrecision('white_elo').notNull().default(1000),
  blackElo: doublePrecision('black_elo').notNull().default(1000),
  clockMode: text('clock_mode').notNull().default('300+0'),
  category: text('category').notNull().default('blitz'),
  status: text('status').notNull().default('waiting'), // 'waiting' | 'active' | 'finished'
  board: jsonb('board').$type<number[]>().notNull(),
  turn: integer('turn').notNull().default(1),
  plyCount: integer('ply_count').notNull().default(0),
  usedShapes: jsonb('used_shapes').$type<string[]>().notNull().default([]),
  notes: jsonb('notes').$type<string[]>().notNull().default([]),
  frames: jsonb('frames').$type<GameReplayFrame[]>().notNull().default([]),
  shapesCount: jsonb('shapes_count').$type<{ '1': number; '2': number }>().notNull().default({ '1': 0, '2': 0 }),
  lastMoveSquares: jsonb('last_move_squares').$type<number[]>().notNull().default([]),
  pendingShapes: jsonb('pending_shapes')
    .$type<{ key: string; label: string; targets: number[] }[]>()
    .notNull()
    .default([]),
  extraActionActive: boolean('extra_action_active').notNull().default(false),
  positionCounts: jsonb('position_counts').$type<Record<string, number>>().notNull().default({}),
  clockHalvedAt400: boolean('clock_halved_at_400').notNull().default(false),
  whiteClockMs: integer('white_clock_ms').notNull().default(300000),
  blackClockMs: integer('black_clock_ms').notNull().default(300000),
  lastTickAt: doublePrecision('last_tick_at').notNull().default(0),
  drawOffer: integer('draw_offer').notNull().default(0),
  winnerSide: integer('winner_side').notNull().default(0), // 0 = draw/none, 1 = white, 2 = black
  resultText: text('result_text').notNull().default(''),
  ratingApplied: boolean('rating_applied').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const games = pgTable('games', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  roomCode: text('room_code').notNull().default(''),
  title: text('title').notNull(),
  opponentName: text('opponent_name').notNull().default('Oponente'),
  opponentElo: doublePrecision('opponent_elo').notNull().default(1000),
  playerSide: integer('player_side').notNull().default(1),
  outcome: text('outcome').notNull().default('draw'), // 'win' | 'loss' | 'draw'
  category: text('category').notNull().default('blitz'),
  source: text('source').notNull().default('local'), // 'online' | 'engine' | 'local'
  plyCount: integer('ply_count').notNull().default(0),
  whitePieces: integer('white_pieces').notNull().default(0),
  blackPieces: integer('black_pieces').notNull().default(0),
  whitePlayer: text('white_player').notNull().default('Brancas'),
  blackPlayer: text('black_player').notNull().default('Pretas'),
  whiteAccuracy: doublePrecision('white_accuracy').notNull().default(0),
  blackAccuracy: doublePrecision('black_accuracy').notNull().default(0),
  avgAccuracy: doublePrecision('avg_accuracy').notNull().default(0),
  moves: jsonb('moves').$type<string[]>().notNull().default([]),
  frames: jsonb('frames').$type<GameReplayFrame[]>().notNull().default([]),
  dateLabel: text('date_label').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const studies = pgTable('studies', {
  id: serial('id').primaryKey(),
  authorUid: text('author_uid').notNull(),
  authorNick: text('author_nick').notNull(),
  title: text('title').notNull(),
  likes: integer('likes').notNull().default(0),
  chapters: jsonb('chapters').$type<StudyChapter[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const studyLikes = pgTable(
  'study_likes',
  {
    id: serial('id').primaryKey(),
    studyId: integer('study_id')
      .references(() => studies.id, { onDelete: 'cascade' })
      .notNull(),
    userUid: text('user_uid').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    uniqueLike: uniqueIndex('study_likes_unique_idx').on(table.studyId, table.userUid),
  }),
);

export const tournaments = pgTable('tournaments', {
  id: serial('id').primaryKey(),
  creatorUid: text('creator_uid').notNull(),
  creatorNick: text('creator_nick').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull().default('weekly'),
  format: text('format').notNull().default('single'),
  clockMode: text('clock_mode').notNull().default('300+0'),
  players: jsonb('players').$type<TournamentPlayer[]>().notNull().default([]),
  matches: jsonb('matches').$type<TournamentMatch[]>().notNull().default([]),
  started: boolean('started').notNull().default(false),
  closed: boolean('closed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
