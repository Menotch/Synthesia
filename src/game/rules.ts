export type Side = 1 | 2;
export type CellValue = 0 | 1 | 2;
export type RatingCategory = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence';

export type MoveType = 'place' | 'move' | 'jump' | 'edge';

export interface TagmataMove {
  type: MoveType;
  to: number;
  from?: number;
  cap?: number;
}

export interface ClosedShape {
  key: string;
  label: string;
  r1: number;
  r2: number;
  c1: number;
  c2: number;
  targets: number[];
}

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;

export const RATING_LABELS: Record<RatingCategory, string> = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rápido',
  classical: 'Clássico',
  correspondence: 'Corresp.',
};

export const CLOCK_OPTIONS = [
  { value: '0+0', label: 'Sem relógio (Corresp.)', base: 0, inc: 0, category: 'correspondence' as RatingCategory },
  { value: '60+0', label: '1+0 (Bullet)', base: 60, inc: 0, category: 'bullet' as RatingCategory },
  { value: '180+2', label: '3+2 (Blitz)', base: 180, inc: 2, category: 'blitz' as RatingCategory },
  { value: '300+0', label: '5+0 (Blitz)', base: 300, inc: 0, category: 'blitz' as RatingCategory },
  { value: '600+0', label: '10+0 (Rápido)', base: 600, inc: 0, category: 'rapid' as RatingCategory },
  { value: '900+5', label: '15+5 (Clássico)', base: 900, inc: 5, category: 'classical' as RatingCategory },
] as const;

export function idx(r: number, c: number): number {
  return (r << 3) | c;
}

export function rowOf(i: number): number {
  return i >> 3;
}

export function colOf(i: number): number {
  return i & 7;
}

export function sqName(i: number): string {
  return FILES[i & 7] + String(8 - (i >> 3));
}

export function otherSide(side: Side): Side {
  return side === 1 ? 2 : 1;
}

export function getRequiredPieceDiff(currentPly: number): number {
  return Math.max(1, 3 - Math.floor(currentPly / 100));
}

export function categoryFromClockMode(clockMode: string): RatingCategory {
  const [baseStr, incStr] = (clockMode || '0+0').split('+');
  const base = Number(baseStr) || 0;
  const inc = Number(incStr) || 0;
  const totalEst = base + inc * 40;
  if (!base) return 'correspondence';
  if (totalEst <= 120) return 'bullet';
  if (totalEst <= 420) return 'blitz';
  if (totalEst <= 900) return 'rapid';
  return 'classical';
}

export function parseClockMode(clockMode: string): { base: number; inc: number } {
  const [baseStr, incStr] = (clockMode || '0+0').split('+');
  return {
    base: Math.max(0, Number(baseStr) || 0),
    inc: Math.max(0, Number(incStr) || 0),
  };
}

export function formatClockMs(ms: number, hasClock: boolean): string {
  if (!hasClock) return 'Sem relógio';
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function countPieces(board: ArrayLike<number>): { w: number; bl: number; emp: number } {
  let w = 0;
  let bl = 0;
  let emp = 0;
  for (let i = 0; i < 64; i++) {
    const v = board[i];
    if (v === 1) w++;
    else if (v === 2) bl++;
    else emp++;
  }
  return { w, bl, emp };
}

export function moveKey(m: TagmataMove): string {
  return `${m.type}:${m.from ?? '-'}:${m.to}:${m.cap ?? '-'}`;
}

export function formatMoveShort(m: TagmataMove | null): string {
  if (!m) return '—';
  if (m.type === 'place') return `+${sqName(m.to)}`;
  if (m.type === 'move') return `${sqName(m.from!)}-${sqName(m.to)}`;
  return `${sqName(m.from!)}×${sqName(m.cap!)}`;
}

export function formatMoveVerbose(m: TagmataMove | null): string {
  if (!m) return '—';
  if (m.type === 'place') return `Colocar em ${sqName(m.to)}`;
  if (m.type === 'jump') return `Saltar ${sqName(m.from!)}×${sqName(m.cap!)}`;
  if (m.type === 'edge') return `Limite ${sqName(m.from!)}×${sqName(m.cap!)}`;
  return `Mover ${sqName(m.from!)}→${sqName(m.to)}`;
}

export function getLegalMovesForPiece(
  board: ArrayLike<number>,
  from: number,
  side: Side,
): TagmataMove[] {
  const r = from >> 3;
  const c = from & 7;
  const enemy = side === 1 ? 2 : 1;
  const moves: TagmataMove[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
      const ni = (nr << 3) | nc;
      const targetVal = board[ni];
      if (targetVal === 0) {
        moves.push({ type: 'move', from, to: ni });
      } else if (targetVal === enemy) {
        const jr = nr + dr;
        const jc = nc + dc;
        if (jr >= 0 && jr <= 7 && jc >= 0 && jc <= 7) {
          const ji = (jr << 3) | jc;
          if (board[ji] === 0) {
            moves.push({ type: 'jump', from, to: ji, cap: ni });
          }
        } else {
          moves.push({ type: 'edge', from, to: ni, cap: ni });
        }
      }
    }
  }
  return moves;
}

export function generateAllMoves(
  board: ArrayLike<number>,
  side: Side,
  extraActionOnly = false,
): TagmataMove[] {
  const list: TagmataMove[] = [];
  for (let i = 0; i < 64; i++) {
    const v = board[i];
    if (v === side) {
      const pieceMoves = getLegalMovesForPiece(board, i, side);
      for (let k = 0; k < pieceMoves.length; k++) {
        list.push(pieceMoves[k]);
      }
    } else if (v === 0 && !extraActionOnly) {
      list.push({ type: 'place', to: i });
    }
  }
  return list;
}

export function buildRowMasks(board: ArrayLike<number>, side: Side): Uint8Array {
  const masks = new Uint8Array(8);
  for (let r = 0; r < 8; r++) {
    let m = 0;
    const base = r << 3;
    for (let c = 0; c < 8; c++) {
      if (board[base + c] === side) m |= 1 << c;
    }
    masks[r] = m;
  }
  return masks;
}

export function popcount8(x: number): number {
  let v = x & 0xff;
  v -= (v >> 1) & 0x55;
  v = (v & 0x33) + ((v >> 2) & 0x33);
  return ((v + (v >> 4)) & 0x0f);
}

// Bitmask for columns c1..c2 inclusive
export const COL_RANGE_MASK: Uint8Array[] = Array.from({ length: 8 }, (_, c1) => {
  const row = new Uint8Array(8);
  for (let c2 = c1; c2 < 8; c2++) {
    let m = 0;
    for (let c = c1; c <= c2; c++) m |= 1 << c;
    row[c2] = m;
  }
  return row;
});

export function findClosedShapes(
  board: ArrayLike<number>,
  side: Side,
  usedSet: Set<string> | null,
): ClosedShape[] {
  const enemy: Side = side === 1 ? 2 : 1;
  const sideMasks = buildRowMasks(board, side);
  const enemyMasks = buildRowMasks(board, enemy);
  const found: ClosedShape[] = [];

  for (let r1 = 0; r1 < 7; r1++) {
    const m1 = sideMasks[r1];
    if (popcount8(m1) < 2) continue;
    for (let r2 = r1 + 1; r2 < 8; r2++) {
      const common = m1 & sideMasks[r2];
      if (popcount8(common) < 2) continue;
      for (let c1 = 0; c1 < 7; c1++) {
        if ((common & (1 << c1)) === 0) continue;
        for (let c2 = c1 + 1; c2 < 8; c2++) {
          if ((common & (1 << c2)) === 0) continue;
          const cA = (r1 << 3) | c1;
          const cD = (r2 << 3) | c2;
          const key = `${side}:${cA}-${cD}`;
          if (usedSet && usedSet.has(key)) continue;

          const colMask = COL_RANGE_MASK[c1][c2];
          let hasEnemy = false;
          for (let rr = r1; rr <= r2; rr++) {
            if ((enemyMasks[rr] & colMask) !== 0) {
              hasEnemy = true;
              break;
            }
          }
          if (!hasEnemy) continue;

          const targets: number[] = [];
          for (let rr = r1; rr <= r2; rr++) {
            let em = enemyMasks[rr] & colMask;
            while (em) {
              const lsb = em & -em;
              const cc = 31 - Math.clz32(lsb);
              targets.push((rr << 3) | cc);
              em ^= lsb;
            }
          }
          if (targets.length > 0) {
            found.push({
              key,
              label: `×${sqName(cA)}-${sqName(cD)}`,
              r1,
              r2,
              c1,
              c2,
              targets,
            });
          }
        }
      }
    }
  }
  return found;
}

export function fastBoardHash(board: ArrayLike<number>, side: Side): string {
  let h = side === 1 ? 2166136261 : 2166136260;
  let h2 = side === 1 ? 0x9e3779b9 : 0x85ebca6b;
  for (let i = 0; i < 64; i++) {
    const v = board[i];
    h ^= v + i * 7;
    h = Math.imul(h, 16777619);
    h2 ^= v * 31 + i * 13;
    h2 = Math.imul(h2, 0xc2b2ae35);
  }
  return `${(h >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

export function applyMoveBasic(
  board: ArrayLike<number>,
  move: TagmataMove,
  side: Side,
): { nextBoard: Uint8Array; note: string; captured: number; lastMoveSquares: number[] } {
  const nextBoard = new Uint8Array(board);
  let note = '';
  let captured = 0;
  let lastMoveSquares: number[] = [];

  if (move.type === 'place') {
    nextBoard[move.to] = side;
    note = `+${sqName(move.to)}`;
    lastMoveSquares = [move.to];
  } else if (move.type === 'move') {
    nextBoard[move.to] = side;
    nextBoard[move.from!] = 0;
    note = `${sqName(move.from!)}-${sqName(move.to)}`;
    lastMoveSquares = [move.from!, move.to];
  } else {
    nextBoard[move.to] = side;
    nextBoard[move.from!] = 0;
    if (move.cap !== undefined && move.cap !== move.to) {
      nextBoard[move.cap] = 0;
    }
    note = `${sqName(move.from!)}×${sqName(move.cap!)}`;
    captured = 1;
    lastMoveSquares = [move.from!, move.to];
  }

  return { nextBoard, note, captured, lastMoveSquares };
}

export function calcTagmataEloDelta(myElo: number, oppElo: number, result: number): number {
  const diff = Math.abs(myElo - oppElo);
  if (myElo === oppElo) return result === 1 ? 20 : result === 0.5 ? 0 : -20;
  if (myElo > oppElo) {
    if (result === 1) return Math.max(0.5, 20 - diff * 0.02);
    if (result === 0.5) return -diff * 0.02;
    return -20 - diff * 0.02;
  }
  return -calcTagmataEloDelta(oppElo, myElo, 1 - result);
}

export function computeTitles(maxElo: number, weeklyTitles: number, weeklyPerfect: number, existing: string[] = []): string[] {
  const set = new Set(existing);
  if (maxElo >= 1250) set.add('CM');
  if (maxElo >= 1500 || weeklyPerfect > 0) set.add('MF');
  if (maxElo >= 1750 || weeklyTitles >= 3) set.add('MI');
  if (maxElo >= 2000 || weeklyPerfect >= 3) set.add('GM');
  return Array.from(set);
}

export function highestTitle(titles: string[] = []): string {
  return ['GM', 'MI', 'MF', 'CM'].find((t) => titles.includes(t)) || '—';
}

export function checkEndCondition(
  board: ArrayLike<number>,
  nextTurn: Side,
  plyCount: number,
  positionCounts: Record<string, number>,
): { over: boolean; winnerSide: 0 | 1 | 2; resultText: string; passTurn?: boolean } {
  const { w, bl, emp } = countPieces(board);
  const posKey = fastBoardHash(board, nextTurn);
  const repCount = positionCounts[posKey] || 0;
  if (repCount >= 3) {
    return { over: true, winnerSide: 0, resultText: '½-½ Empate por tríplice repetição' };
  }

  if (nextTurn === 1 && plyCount > 0) {
    const reqDiff = getRequiredPieceDiff(plyCount);
    const diff = w - bl;
    if (Math.abs(diff) >= reqDiff) {
      if (diff > 0) {
        return {
          over: true,
          winnerSide: 1,
          resultText: `1-0 Vitória das Brancas (dif. +${diff} ≥ ${reqDiff})`,
        };
      }
      return {
        over: true,
        winnerSide: 2,
        resultText: `0-1 Vitória das Pretas (dif. +${Math.abs(diff)} ≥ ${reqDiff})`,
      };
    }
  }

  if (emp === 0) {
    if (w > bl) return { over: true, winnerSide: 1, resultText: '1-0 Vitória das Brancas (tabuleiro cheio)' };
    if (bl > w) return { over: true, winnerSide: 2, resultText: '0-1 Vitória das Pretas (tabuleiro cheio)' };
    return { over: true, winnerSide: 0, resultText: '½-½ Empate (tabuleiro cheio)' };
  }

  if (!generateAllMoves(board, nextTurn).length) {
    const opp = otherSide(nextTurn);
    if (!generateAllMoves(board, opp).length) {
      return { over: true, winnerSide: 0, resultText: '½-½ Empate por bloqueio mútuo' };
    }
    return { over: false, winnerSide: 0, resultText: '', passTurn: true };
  }

  return { over: false, winnerSide: 0, resultText: '' };
}
