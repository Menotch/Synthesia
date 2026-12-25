import React from 'react';
import { FILES } from '../game/rules';
import type { BoardArrow, BoardTheme } from '../types';

export interface LegalTarget {
  type: 'move' | 'jump' | 'edge';
}

interface TagmataBoardProps {
  board: ArrayLike<number>;
  theme: BoardTheme;
  flipped?: boolean;
  selectedSq?: number;
  legalTargets?: Map<number, 'move' | 'jump' | 'edge'>;
  lastMoveSquares?: number[];
  hintSquares?: number[];
  premoveSquares?: number[];
  premoveArrow?: { from: number; to: number } | null;
  shapeTargets?: Set<number>;
  marks?: Map<number, string>;
  arrows?: BoardArrow[];
  arrowStart?: number;
  interactive?: boolean;
  onSquareClick?: (squareIndex: number) => void;
  onRightClick?: () => void;
}

export const TagmataBoard: React.FC<TagmataBoardProps> = ({
  board,
  theme,
  flipped = false,
  selectedSq = -1,
  legalTargets,
  lastMoveSquares = [],
  hintSquares = [],
  premoveSquares = [],
  premoveArrow = null,
  shapeTargets,
  marks,
  arrows = [],
  arrowStart = -1,
  interactive = true,
  onSquareClick,
  onRightClick,
}) => {
  const displayIndices: number[] = [];
  for (let dr = 0; dr < 8; dr++) {
    for (let dc = 0; dc < 8; dc++) {
      const r = flipped ? 7 - dr : dr;
      const c = flipped ? 7 - dc : dc;
      displayIndices.push((r << 3) | c);
    }
  }

  const toVisualCoords = (sqIdx: number): [number, number] => {
    const r = sqIdx >> 3;
    const c = sqIdx & 7;
    const dr = flipped ? 7 - r : r;
    const dc = flipped ? 7 - c : c;
    return [dc * 100 + 50, dr * 100 + 50];
  };

  return (
    <div
      onContextMenu={(e) => {
        if (onRightClick) {
          e.preventDefault();
          onRightClick();
        }
      }}
      className={`board-theme-${theme} relative w-full aspect-square rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700/80 select-none shadow-lg`}
    >
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayIndices.map((sqIdx, pos) => {
          const dr = pos >> 3;
          const dc = pos & 7;
          const r = sqIdx >> 3;
          const c = sqIdx & 7;
          const isDark = (r + c) % 2 === 1;
          const val = board[sqIdx];
          const isSelected = sqIdx === selectedSq;
          const isLast = lastMoveSquares.includes(sqIdx);
          const isHint = hintSquares.includes(sqIdx);
          const isPremove = premoveSquares.includes(sqIdx);
          const legalType = legalTargets?.get(sqIdx);
          const isShapeTarget = shapeTargets?.has(sqIdx) ?? false;
          const markClass = marks?.get(sqIdx);
          const isArrowOrigin = sqIdx === arrowStart;

          let bgStyle: React.CSSProperties = {
            backgroundColor: isDark ? 'var(--sq-dark)' : 'var(--sq-light)',
          };

          if (markClass === 'mark-red') bgStyle = { backgroundColor: '#ef4444' };
          else if (markClass === 'mark-green') bgStyle = { backgroundColor: '#22c55e' };
          else if (markClass === 'mark-blue') bgStyle = { backgroundColor: '#3b82f6' };
          else if (legalType === 'jump') bgStyle = { backgroundColor: '#fecaca' };
          else if (legalType === 'edge') bgStyle = { backgroundColor: '#fde68a' };
          else if (legalType === 'move') bgStyle = { backgroundColor: '#bae6fd' };

          return (
            <button
              key={sqIdx}
              type="button"
              disabled={!interactive}
              onClick={() => onSquareClick?.(sqIdx)}
              aria-label={`Casa ${FILES[c]}${8 - r}`}
              style={bgStyle}
              className={`relative w-full h-full flex items-center justify-center p-0 m-0 border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:z-10 ${
                interactive ? 'cursor-pointer' : 'cursor-default'
              } ${isSelected || isArrowOrigin ? 'ring-3 ring-inset ring-sky-400 z-10' : ''} ${
                isPremove ? 'ring-3 ring-inset ring-violet-500 z-10' : ''
              } ${isHint && !isPremove ? 'ring-3 ring-inset ring-emerald-400 z-10' : ''} ${
                isLast && !isSelected && !isHint && !isPremove ? 'ring-2 ring-inset ring-amber-400' : ''
              }`}
            >
              {isPremove && (
                <span className="pointer-events-none absolute inset-0 bg-violet-500/25" />
              )}
              {dr === 7 && (
                <span
                  className="pointer-events-none absolute bottom-0.5 right-1 text-[10px] font-mono font-semibold leading-none opacity-80"
                  style={{ color: isDark ? 'var(--sq-coord-dark)' : 'var(--sq-coord-light)' }}
                >
                  {FILES[c]}
                </span>
              )}
              {dc === 0 && (
                <span
                  className="pointer-events-none absolute top-0.5 left-1 text-[10px] font-mono font-semibold leading-none opacity-80"
                  style={{ color: isDark ? 'var(--sq-coord-dark)' : 'var(--sq-coord-light)' }}
                >
                  {8 - r}
                </span>
              )}

              {legalType === 'move' && val === 0 && (
                <span className="w-3 h-3 rounded-full bg-sky-700/60 pointer-events-none" />
              )}

              {val !== 0 && (
                <span
                  className={`block w-[86%] h-[86%] rounded-full pointer-events-none transition-transform duration-150 ${
                    val === 1 ? 'piece-white' : 'piece-black'
                  } ${isShapeTarget ? 'piece-target-pulse' : ''} ${isSelected ? 'scale-105' : ''}`}
                />
              )}
            </button>
          );
        })}
      </div>

      {(arrows.length > 0 || premoveArrow) && (
        <svg className="pointer-events-none absolute inset-0 w-full h-full z-20" viewBox="0 0 800 800">
          <defs>
            <marker id="tb-ah-green" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="#22c55e" />
            </marker>
            <marker id="tb-ah-red" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="#ef4444" />
            </marker>
            <marker id="tb-ah-violet" markerWidth="4" markerHeight="4" refX="2.4" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="#8b5cf6" />
            </marker>
          </defs>
          {arrows.map((a, idx) => {
            const [x1, y1] = toVisualCoords(a.from);
            const [x2, y2] = toVisualCoords(a.to);
            const col = a.color === 'green' ? '#22c55e' : '#ef4444';
            return (
              <line
                key={`${a.from}-${a.to}-${idx}`}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={col}
                strokeWidth="14"
                strokeLinecap="round"
                opacity="0.86"
                markerEnd={`url(#tb-ah-${a.color})`}
              />
            );
          })}
          {premoveArrow && (() => {
            const [x1, y1] = toVisualCoords(premoveArrow.from);
            const [x2, y2] = toVisualCoords(premoveArrow.to);
            return (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#8b5cf6"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray="24 18"
                opacity="0.92"
                markerEnd="url(#tb-ah-violet)"
              />
            );
          })()}
        </svg>
      )}
    </div>
  );
};
