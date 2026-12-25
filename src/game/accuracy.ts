import { evaluateBoard30 } from './engineCore.ts';
import type { GameReplayFrame } from './rules_types.ts';

export interface AccuracyBreakdown {
  whiteAccuracy: number;
  blackAccuracy: number;
  avgAccuracy: number;
}

/**
 * Converts a centipawn-like evaluation drop into a 0..100 move accuracy score
 * using a smooth exponential curve (similar to CAPS / Lichess accuracy).
 */
function moveAccuracyFromDrop(evalDrop: number): number {
  const clampedDrop = Math.max(0, Math.min(2000, evalDrop));
  // Small normal fluctuations cost very little; big drops (hanging shapes/captures) penalize strongly.
  const acc = 100 * Math.exp(-clampedDrop / 320);
  return Math.max(10, Math.min(100, acc));
}

/**
 * Computes White, Black, and average game accuracy from replay frames using
 * Synthesia 3.0's static geometric evaluator (fast, deterministic, works on server & client).
 */
export function computeGameAccuracy(frames: GameReplayFrame[] | null | undefined): AccuracyBreakdown {
  if (!frames || frames.length < 2) {
    return { whiteAccuracy: 0, blackAccuracy: 0, avgAccuracy: 0 };
  }

  let wSum = 0;
  let wCount = 0;
  let bSum = 0;
  let bCount = 0;

  let prevEval = evaluateBoard30(
    new Uint8Array(frames[0].board),
    frames[0].turn === 2 ? 2 : 1,
    frames[0].plyCount || 0,
    null,
  );

  for (let i = 1; i < frames.length; i++) {
    const prevFrame = frames[i - 1];
    const curFrame = frames[i];
    if (!curFrame?.board || curFrame.board.length !== 64) continue;

    const mover = prevFrame.turn === 2 ? 2 : 1;
    const curEval = evaluateBoard30(
      new Uint8Array(curFrame.board),
      curFrame.turn === 2 ? 2 : 1,
      curFrame.plyCount || i,
      null,
    );

    // Clamp extreme terminal scores so winning/losing mate jumps don't distort accuracy to 10%
    const safePrev = Math.max(-2500, Math.min(2500, prevEval));
    const safeCur = Math.max(-2500, Math.min(2500, curEval));

    const gain = mover === 1 ? safeCur - safePrev : safePrev - safeCur;
    const drop = Math.max(0, -gain);
    const acc = moveAccuracyFromDrop(drop);

    if (mover === 1) {
      wSum += acc;
      wCount++;
    } else {
      bSum += acc;
      bCount++;
    }

    prevEval = curEval;
  }

  const whiteAccuracy = wCount > 0 ? Number((wSum / wCount).toFixed(1)) : 0;
  const blackAccuracy = bCount > 0 ? Number((bSum / bCount).toFixed(1)) : 0;
  const totalCount = wCount + bCount;
  const avgAccuracy = totalCount > 0 ? Number(((wSum + bSum) / totalCount).toFixed(1)) : 0;

  return { whiteAccuracy, blackAccuracy, avgAccuracy };
}
