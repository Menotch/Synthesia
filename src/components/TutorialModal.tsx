import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { TagmataBoard } from './TagmataBoard';
import {
  applyMoveBasic,
  findClosedShapes,
  getLegalMovesForPiece,
  idx,
  type TagmataMove,
} from '../game/rules';
import { playGameSound } from '../lib/sound';
import type { BoardArrow, BoardTheme } from '../types';

const EBOOK_PDF_URL =
  '/assets/aistudio/Livro_de_regras_Tagmat__20261126_211010_0000.pdf_d874bbb6.pdf';

interface TutorialModalProps {
  open: boolean;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  onClose: (completed: boolean) => void;
  onGoToOnline?: () => void;
}

interface StepConfig {
  id: string;
  section: string;
  title: string;
  body: string[];
  task?: string;
  board: number[];
  hintSquares?: number[];
  arrows?: BoardArrow[];
  marks?: [number, string][];
  interactiveMode?: 'place' | 'move' | 'jump' | 'edge' | 'shape' | 'none';
  requiredMove?: { type: TagmataMove['type']; from?: number; to: number };
  successMsg?: string;
  noteExample?: { code: string; desc: string }[];
  bullets?: string[];
}

function emptyBoard(): number[] {
  return Array(64).fill(0);
}

const STEPS: StepConfig[] = [
  {
    id: 'welcome',
    section: 'Sobre o jogo',
    title: 'Bem-vindo ao Tagmatá',
    body: [
      'Criado por Daniel K. em novembro de 2026, o Tagmatá significa "regimentos de elite" ou "unidades em formação" no grego antigo — a guarda profissional do imperador bizantino.',
      'O tabuleiro 8×8 começa completamente vazio e existe apenas um tipo de peça para cada jogador.',
    ],
    bullets: [
      'Em cada turno você escolhe: colocar uma peça nova OU mover/capturar com uma já no tabuleiro.',
      'Este tutorial usa o livro oficial de regras como referência. Você pode pular a qualquer momento.',
    ],
    board: (() => {
      const b = emptyBoard();
      b[idx(2, 2)] = 1;
      b[idx(2, 5)] = 1;
      b[idx(5, 2)] = 1;
      b[idx(5, 5)] = 1;
      b[idx(3, 3)] = 2;
      b[idx(3, 4)] = 2;
      b[idx(4, 3)] = 2;
      return b;
    })(),
    marks: [
      [idx(2, 2), 'mark-blue'],
      [idx(2, 5), 'mark-blue'],
      [idx(5, 2), 'mark-blue'],
      [idx(5, 5), 'mark-blue'],
      [idx(3, 3), 'mark-red'],
      [idx(3, 4), 'mark-red'],
      [idx(4, 3), 'mark-red'],
    ],
    interactiveMode: 'none',
  },
  {
    id: 'place',
    section: '1. Informações prévias',
    title: 'Colocando uma peça (+g8)',
    body: [
      'O tabuleiro começa vazio. Colocar uma peça em qualquer casa vazia conta como um lance completo — não é possível mover outra peça no mesmo turno.',
      'A única exceção é quando a peça recém-colocada fecha um quadrado ou retângulo com peças inimigas dentro (captura por forma).',
    ],
    task: 'Clique na casa destacada (d4) para colocar sua primeira peça branca.',
    board: emptyBoard(),
    hintSquares: [idx(4, 3)],
    interactiveMode: 'place',
    requiredMove: { type: 'place', to: idx(4, 3) },
    successMsg: 'Excelente! Você colocou sua peça com a notação +d4.',
  },
  {
    id: 'move',
    section: '2. Movimentação das peças',
    title: 'Movimento em 8 direções',
    body: [
      'Todas as peças se movem exatamente 1 casa para qualquer direção — horizontal, vertical ou diagonal (igual ao rei no xadrez).',
      'Mover uma peça também gasta todo o turno. Como há apenas um tipo de peça, essa regra vale para o jogo inteiro.',
    ],
    task: 'Clique na peça branca em d4 e depois escolha uma das casas vizinhas para movê-la.',
    board: (() => {
      const b = emptyBoard();
      b[idx(4, 3)] = 1;
      return b;
    })(),
    hintSquares: [idx(4, 3)],
    arrows: [
      { from: idx(4, 3), to: idx(3, 3), color: 'green' },
      { from: idx(4, 3), to: idx(3, 4), color: 'green' },
      { from: idx(4, 3), to: idx(4, 4), color: 'green' },
      { from: idx(4, 3), to: idx(5, 4), color: 'green' },
      { from: idx(4, 3), to: idx(5, 3), color: 'green' },
      { from: idx(4, 3), to: idx(5, 2), color: 'green' },
      { from: idx(4, 3), to: idx(4, 2), color: 'green' },
      { from: idx(4, 3), to: idx(3, 2), color: 'green' },
    ],
    interactiveMode: 'move',
    successMsg: 'Muito bem! Sua peça avançou 1 casa em direção livre.',
  },
  {
    id: 'jump',
    section: '3.1. Captura por salto',
    title: 'Capturando por salto',
    body: [
      'Quando uma peça sua está ao lado de uma peça adversária e há uma casa vazia logo atrás dela, você pode saltar para capturá-la.',
      'Atenção (pág. 6 do livro): se houver qualquer outra peça ocupando a casa de destino ou a borda atrás, o salto não é permitido.',
    ],
    task: 'Selecione a peça branca em d5 e salte sobre a preta em e5 para cair em f5.',
    board: (() => {
      const b = emptyBoard();
      b[idx(3, 3)] = 1;
      b[idx(3, 4)] = 2;
      // Blocked example on top row just to illustrate
      b[idx(1, 3)] = 2;
      b[idx(1, 4)] = 1;
      b[idx(1, 5)] = 1;
      return b;
    })(),
    hintSquares: [idx(3, 3), idx(3, 5)],
    arrows: [
      { from: idx(3, 3), to: idx(3, 5), color: 'green' },
      { from: idx(1, 3), to: idx(1, 5), color: 'red' },
    ],
    interactiveMode: 'jump',
    requiredMove: { type: 'jump', from: idx(3, 3), to: idx(3, 5) },
    successMsg: 'Perfeito! Captura por salto executada (d5×e5). Note em vermelho o exemplo bloqueado.',
  },
  {
    id: 'edge',
    section: '3.2. Captura nos limites',
    title: 'Captura na borda do tabuleiro',
    body: [
      'Quando a peça do oponente está encostada na borda do tabuleiro, não existe casa atrás para saltar.',
      'Nesses casos, vale a captura nos limites: você captura ocupando diretamente o espaço da peça inimiga, igual no xadrez.',
    ],
    task: 'Selecione a peça branca em b5 e capture a preta encostada na borda em a5.',
    board: (() => {
      const b = emptyBoard();
      b[idx(3, 1)] = 1;
      b[idx(3, 0)] = 2;
      return b;
    })(),
    hintSquares: [idx(3, 1), idx(3, 0)],
    arrows: [{ from: idx(3, 1), to: idx(3, 0), color: 'green' }],
    interactiveMode: 'edge',
    requiredMove: { type: 'edge', from: idx(3, 1), to: idx(3, 0) },
    successMsg: 'Boa! Captura nos limites concluída (b5×a5).',
  },
  {
    id: 'shape',
    section: '3.3. Captura por forma',
    title: 'Fechando um quadrado ou retângulo',
    body: [
      'Esta é a mecânica assinatura do Tagmatá (págs. 7–8 do livro): forme um quadrado ou retângulo com 4 peças nos vértices para capturar TODAS as peças inimigas lá dentro de uma só vez.',
      'Cada forma só pode ser ativada uma vez — mas as peças usadas continuam livres para compor novas formas depois.',
    ],
    task: 'Coloque a 4ª peça branca na casa destacada (f6) para capturar as 3 peças pretas presas!',
    board: (() => {
      const b = emptyBoard();
      // Exact visual recreation of page 8 diagram
      b[idx(2, 1)] = 1; // b6
      b[idx(6, 1)] = 1; // b2
      b[idx(6, 5)] = 1; // f2
      b[idx(4, 2)] = 2; // c4
      b[idx(4, 3)] = 2; // d4
      b[idx(5, 3)] = 2; // d3
      return b;
    })(),
    hintSquares: [idx(2, 5)],
    marks: [
      [idx(3, 2), 'mark-red'],
      [idx(3, 3), 'mark-red'],
      [idx(3, 4), 'mark-red'],
      [idx(4, 2), 'mark-red'],
      [idx(4, 3), 'mark-red'],
      [idx(4, 4), 'mark-red'],
      [idx(5, 2), 'mark-red'],
      [idx(5, 3), 'mark-red'],
      [idx(5, 4), 'mark-red'],
    ],
    interactiveMode: 'shape',
    requiredMove: { type: 'place', to: idx(2, 5) },
    successMsg: 'Incrível! Quadrado b6–f2 fechado — 3 peças pretas capturadas de uma vez!',
  },
  {
    id: 'endgame',
    section: '4. Formas de final de jogo',
    title: 'Como a partida termina',
    body: [
      'No Tagmatá (pág. 9 do livro), uma partida pode encerrar de 4 maneiras:',
    ],
    bullets: [
      '1ª forma — Acordo mútuo: os dois jogadores concordam em empatar.',
      '2ª forma — Tabuleiro cheio: se todas as casas forem ocupadas (empate em igualdade ou vence quem tiver mais peças).',
      '3ª forma — Tempo esgotado: quem deixar o relógio zerar perde (no lance 400 o tempo é reduzido pela metade).',
      '4ª forma — Vantagem de peças: abrir vantagem de ≥3 peças (≥2 no lance 100, ≥1 no lance 200) vence — a contagem é verificada sempre após o lance das Pretas!',
    ],
    board: (() => {
      const b = emptyBoard();
      b[idx(2, 2)] = 1;
      b[idx(2, 4)] = 1;
      b[idx(3, 3)] = 1;
      b[idx(4, 2)] = 1;
      b[idx(4, 4)] = 1;
      b[idx(3, 5)] = 2;
      b[idx(5, 3)] = 2;
      return b;
    })(),
    interactiveMode: 'none',
  },
  {
    id: 'notation',
    section: '5. Notação oficial',
    title: 'Lendo e registrando lances',
    body: [
      'Baseado nas páginas 10 e 11 do livro: colunas A–H, fileiras 1–8. Quando duas ou mais peças disputam a mesma casa, adiciona-se a letra da coluna de origem (ou o número da fileira se estiverem na mesma coluna).',
    ],
    noteExample: [
      { code: '+g8', desc: 'Adicionar uma nova peça em g8' },
      { code: 'a2', desc: 'Movimento comum até a casa a2' },
      { code: 'xd5', desc: 'Captura por salto ou limite em d5' },
      { code: 'xc4-h6', desc: 'Captura por forma (cantos próximos de A1 e H8)' },
      { code: '1-0 / 0-1 / ½', desc: 'Vitória das Brancas, Pretas ou empate' },
    ],
    board: emptyBoard(),
    interactiveMode: 'none',
  },
];

export const TutorialModal: React.FC<TutorialModalProps> = ({
  open,
  boardTheme,
  soundEnabled,
  onClose,
  onGoToOnline,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [localBoard, setLocalBoard] = useState<number[]>(() => [...STEPS[0].board]);
  const [selectedSq, setSelectedSq] = useState(-1);
  const [lastSquares, setLastSquares] = useState<number[]>([]);
  const [stepDone, setStepDone] = useState(false);
  const [feedback, setFeedback] = useState<string>('');
  const [feedbackError, setFeedbackError] = useState(false);

  const step = STEPS[stepIdx];

  useEffect(() => {
    if (!open) return;
    setStepIdx(0);
    setLocalBoard([...STEPS[0].board]);
    setSelectedSq(-1);
    setLastSquares([]);
    setStepDone(false);
    setFeedback('');
    setFeedbackError(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const goToStep = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(STEPS.length - 1, nextIdx));
    setStepIdx(clamped);
    setLocalBoard([...STEPS[clamped].board]);
    setSelectedSq(-1);
    setLastSquares([]);
    setStepDone(false);
    setFeedback('');
    setFeedbackError(false);
  };

  const marksMap = useMemo(() => {
    const map = new Map<number, string>();
    if (step.marks && !stepDone) {
      step.marks.forEach(([sq, cls]) => map.set(sq, cls));
    }
    return map;
  }, [step, stepDone]);

  const legalTargets = useMemo(() => {
    const map = new Map<number, 'move' | 'jump' | 'edge'>();
    if (selectedSq === -1 || step.interactiveMode === 'none' || stepDone) return map;
    getLegalMovesForPiece(localBoard, selectedSq, 1).forEach((m) => {
      if (m.type !== 'place') map.set(m.to, m.type);
    });
    return map;
  }, [localBoard, selectedSq, step, stepDone]);

  const handleSquareClick = (sqIdx: number) => {
    if (step.interactiveMode === 'none' || stepDone) return;

    const req = step.requiredMove;

    if (step.interactiveMode === 'place' || step.interactiveMode === 'shape') {
      if (localBoard[sqIdx] !== 0) return;
      if (req && sqIdx !== req.to) {
        setFeedback('Quase! Clique na casa destacada em verde para concluir este passo.');
        setFeedbackError(true);
        return;
      }
      const { nextBoard, lastMoveSquares } = applyMoveBasic(
        localBoard,
        { type: 'place', to: sqIdx },
        1,
      );
      const shapes = findClosedShapes(nextBoard, 1, null);
      if (shapes.length > 0) {
        shapes[0].targets.forEach((t) => {
          nextBoard[t] = 0;
        });
        playGameSound('shape', soundEnabled);
      } else {
        playGameSound('place', soundEnabled);
      }
      setLocalBoard(Array.from(nextBoard));
      setLastSquares(lastMoveSquares);
      setStepDone(true);
      setFeedback(step.successMsg || 'Passo concluído!');
      setFeedbackError(false);
      return;
    }

    // move / jump / edge
    if (selectedSq !== -1) {
      const legal = getLegalMovesForPiece(localBoard, selectedSq, 1);
      const chosen = legal.find((m) => m.to === sqIdx);
      if (chosen) {
        if (step.interactiveMode === 'move' && chosen.type === 'move') {
          const { nextBoard, lastMoveSquares } = applyMoveBasic(localBoard, chosen, 1);
          playGameSound('move', soundEnabled);
          setLocalBoard(Array.from(nextBoard));
          setLastSquares(lastMoveSquares);
          setSelectedSq(-1);
          setStepDone(true);
          setFeedback(step.successMsg || 'Muito bem!');
          setFeedbackError(false);
          return;
        }
        if (req && chosen.type === req.type && chosen.to === req.to) {
          const { nextBoard, lastMoveSquares } = applyMoveBasic(localBoard, chosen, 1);
          playGameSound('capture', soundEnabled);
          setLocalBoard(Array.from(nextBoard));
          setLastSquares(lastMoveSquares);
          setSelectedSq(-1);
          setStepDone(true);
          setFeedback(step.successMsg || 'Perfeito!');
          setFeedbackError(false);
          return;
        }
        setFeedback('Tente o lance destacado pela seta verde!');
        setFeedbackError(true);
        setSelectedSq(-1);
        return;
      }
    }

    if (localBoard[sqIdx] === 1) {
      setSelectedSq((prev) => (prev === sqIdx ? -1 : sqIdx));
      setFeedback('');
    }
  };

  if (!open) return null;

  const isLast = stepIdx === STEPS.length - 1;
  const progressPct = ((stepIdx + 1) / STEPS.length) * 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tutorial Tagmatá"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-sm"
    >
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Header with Skip option */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 tracking-wide">
              Tutorial · {step.section} ({stepIdx + 1}/{STEPS.length})
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {step.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onClose(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              Pular tutorial
            </button>
            <button
              type="button"
              onClick={() => onClose(false)}
              aria-label="Fechar tutorial"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Thin progress bar */}
        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 shrink-0">
          <div
            className="h-full bg-sky-500 transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,320px)_1fr] gap-6 items-start">
            {/* Board preview / interactive practice */}
            {step.id !== 'notation' ? (
              <div className="w-full max-w-[320px] mx-auto space-y-2">
                <TagmataBoard
                  board={localBoard}
                  theme={boardTheme}
                  selectedSq={selectedSq}
                  legalTargets={legalTargets}
                  lastMoveSquares={lastSquares}
                  hintSquares={stepDone ? [] : step.hintSquares}
                  marks={marksMap}
                  arrows={stepDone ? [] : step.arrows}
                  interactive={step.interactiveMode !== 'none' && !stepDone}
                  onSquareClick={handleSquareClick}
                />
                {step.task && !stepDone && (
                  <p className="text-xs font-medium text-sky-600 dark:text-sky-400 text-center">
                    {step.task}
                  </p>
                )}
              </div>
            ) : (
              <div className="bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Resumo da notação (págs. 10–11)
                </div>
                {step.noteExample?.map((item) => (
                  <div
                    key={item.code}
                    className="flex items-start gap-3 py-1.5 border-b border-slate-200/70 dark:border-slate-800 last:border-0"
                  >
                    <code className="font-mono text-xs font-bold text-sky-600 dark:text-sky-400 min-w-[78px] shrink-0">
                      {item.code}
                    </code>
                    <span className="text-xs text-slate-700 dark:text-slate-300">{item.desc}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Explanation copy */}
            <div className="space-y-4">
              {step.body.map((para, i) => (
                <p
                  key={i}
                  className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                >
                  {para}
                </p>
              ))}

              {step.bullets && (
                <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                  {step.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 mt-2 shrink-0" />
                      <span className="leading-relaxed">{b}</span>
                    </li>
                  ))}
                </ul>
              )}

              {feedback && (
                <div
                  className={`flex items-start gap-2 p-3 rounded-lg text-xs font-semibold border ${
                    feedbackError
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {!feedbackError && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
                  <span>{feedback}</span>
                </div>
              )}

              {step.id === 'notation' && (
                <div className="pt-2 space-y-3">
                  <a
                    href={EBOOK_PDF_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <BookOpen className="w-4 h-4 text-sky-500" />
                    Abrir e-book completo (PDF — Daniel K.)
                  </a>
                </div>
              )}

              {/* Step dots */}
              <div className="flex items-center gap-1.5 pt-2">
                {STEPS.map((s, idxNum) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => goToStep(idxNum)}
                    aria-label={`Ir para passo ${idxNum + 1}: ${s.title}`}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idxNum === stepIdx
                        ? 'w-6 bg-sky-500'
                        : idxNum < stepIdx
                          ? 'w-2 bg-sky-500/50'
                          : 'w-2 bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer nav */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-slate-50/70 dark:bg-[#0d141d]">
          <button
            type="button"
            onClick={() => goToStep(stepIdx - 1)}
            disabled={stepIdx === 0}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Anterior
          </button>

          <div className="flex items-center gap-2">
            {!isLast ? (
              <button
                type="button"
                onClick={() => goToStep(stepIdx + 1)}
                className="inline-flex items-center gap-1 px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {stepDone ? 'Próximo passo' : 'Avançar'}
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                {onGoToOnline && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose(true);
                      onGoToOnline();
                    }}
                    className="px-4 py-2 rounded-lg border border-sky-500/50 text-sky-600 dark:text-sky-400 text-xs font-semibold hover:bg-sky-500/10 cursor-pointer"
                  >
                    Ir para Arena Online
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onClose(true)}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Concluir tutorial
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
