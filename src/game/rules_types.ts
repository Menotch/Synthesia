export type RatingCategory = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence';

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
