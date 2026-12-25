import React, { useEffect, useState } from 'react';
import { ArrowLeft, Heart, Plus, Trash2 } from 'lucide-react';
import { TagmataBoard } from './TagmataBoard';
import { authFetch, getIdTokenOptional } from '../lib/firebase';
import type { BoardArrow, BoardTheme, StudyItem, UnifiedProfile } from '../types';
import type { StudyChapter } from '../game/rules_types';

interface StudiesViewProps {
  profile: UnifiedProfile | null;
  boardTheme: BoardTheme;
  onLoadToEngine: (board: number[], turn: 1 | 2) => void;
  onGoToLogin: () => void;
  onNotify: (msg: string) => void;
}

type StudyEditorTool = 'piece' | 'mark' | 'arrow-green' | 'arrow-red';

export const StudiesView: React.FC<StudiesViewProps> = ({
  profile,
  boardTheme,
  onLoadToEngine,
  onGoToLogin,
  onNotify,
}) => {
  const [studies, setStudies] = useState<StudyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'viewer' | 'creator'>('list');
  const [activeStudy, setActiveStudy] = useState<StudyItem | null>(null);
  const [viewerChapterIdx, setViewerChapterIdx] = useState(0);

  // Editor state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [mainTitle, setMainTitle] = useState('');
  const [chapters, setChapters] = useState<StudyChapter[]>([]);
  const [draftIdx, setDraftIdx] = useState(0);
  const [editorPiece, setEditorPiece] = useState<0 | 1 | 2>(1);
  const [editorTool, setEditorTool] = useState<StudyEditorTool>('piece');
  const [arrowStart, setArrowStart] = useState(-1);
  const [saving, setSaving] = useState(false);

  const loadStudies = async () => {
    setLoading(true);
    try {
      const token = await getIdTokenOptional();
      const res = await fetch('/api/studies', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setStudies(data.studies || []);
      }
    } catch {
      onNotify('Erro ao carregar estudos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudies();
  }, [profile?.uid]);

  const openCreator = (existing?: StudyItem) => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    if (existing) {
      setEditingId(existing.id);
      setMainTitle(existing.title);
      setChapters(
        existing.chapters.map((c) => ({
          ...c,
          board: [...c.board],
          marks: [...(c.marks || [])],
          arrows: [...(c.arrows || [])],
        })),
      );
    } else {
      setEditingId(null);
      setMainTitle('');
      setChapters([
        {
          title: 'Capítulo 1',
          notes: '',
          board: Array(64).fill(0),
          turn: 1,
          marks: [],
          arrows: [],
        },
      ]);
    }
    setDraftIdx(0);
    setEditorTool('piece');
    setArrowStart(-1);
    setViewMode('creator');
  };

  const updateCurrentChapter = (fn: (c: StudyChapter) => StudyChapter) => {
    setChapters((prev) => prev.map((ch, i) => (i === draftIdx ? fn(ch) : ch)));
  };

  const handleEditorSquareClick = (sqIdx: number) => {
    if (editorTool === 'mark') {
      updateCurrentChapter((ch) => {
        const map = new Map(ch.marks || []);
        const cur = map.get(sqIdx);
        if (!cur) map.set(sqIdx, 'mark-red');
        else if (cur === 'mark-red') map.set(sqIdx, 'mark-green');
        else if (cur === 'mark-green') map.set(sqIdx, 'mark-blue');
        else map.delete(sqIdx);
        return { ...ch, marks: Array.from(map.entries()) };
      });
      return;
    }

    if (editorTool === 'arrow-green' || editorTool === 'arrow-red') {
      const color = editorTool === 'arrow-green' ? 'green' : 'red';
      if (arrowStart === -1) {
        setArrowStart(sqIdx);
      } else {
        if (arrowStart !== sqIdx) {
          updateCurrentChapter((ch) => {
            const existing = (ch.arrows || []).findIndex(
              (a) => a.from === arrowStart && a.to === sqIdx,
            );
            const arrows: BoardArrow[] =
              existing >= 0
                ? ch.arrows.filter((_, i) => i !== existing)
                : [...(ch.arrows || []), { from: arrowStart, to: sqIdx, color }];
            return { ...ch, arrows };
          });
        }
        setArrowStart(-1);
      }
      return;
    }

    updateCurrentChapter((ch) => {
      const nextBoard = [...ch.board];
      nextBoard[sqIdx] = editorPiece;
      return { ...ch, board: nextBoard };
    });
  };

  const handleSaveStudy = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      const title = mainTitle.trim() || chapters[0]?.title || 'Novo Estudo';
      const url = editingId ? `/api/studies/${editingId}` : '/api/studies';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({ title, chapters }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao salvar estudo.');
        return;
      }
      onNotify(editingId ? 'Estudo atualizado!' : 'Estudo publicado!');
      await loadStudies();
      setActiveStudy(data.study);
      setViewerChapterIdx(0);
      setViewMode('viewer');
    } catch {
      onNotify('Erro ao salvar estudo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLike = async (st: StudyItem) => {
    if (!profile) {
      onGoToLogin();
      return;
    }
    try {
      const res = await authFetch(`/api/studies/${st.id}/like`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setStudies((prev) =>
          prev.map((x) => (x.id === st.id ? { ...x, likes: data.likes, likedByMe: data.likedByMe } : x)),
        );
        if (activeStudy?.id === st.id) {
          setActiveStudy({ ...activeStudy, likes: data.likes, likedByMe: data.likedByMe });
        }
      }
    } catch {
      onNotify('Erro ao curtir estudo.');
    }
  };

  const handleDeleteStudy = async (id: number) => {
    try {
      const res = await authFetch(`/api/studies/${id}`, { method: 'DELETE' });
      if (res.ok) {
        onNotify('Estudo excluído.');
        setActiveStudy(null);
        setViewMode('list');
        loadStudies();
      }
    } catch {
      onNotify('Erro ao excluir estudo.');
    }
  };

  if (viewMode === 'viewer' && activeStudy) {
    const ch = activeStudy.chapters[viewerChapterIdx] || activeStudy.chapters[0];
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleToggleLike(activeStudy)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                activeStudy.likedByMe
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Heart className="w-3.5 h-3.5" />
              {activeStudy.likes}
            </button>
            {ch && (
              <button
                type="button"
                onClick={() => onLoadToEngine(ch.board, ch.turn || 1)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap"
              >
                Analisar no estúdio
              </button>
            )}
            {activeStudy.isOwner && (
              <>
                <button
                  type="button"
                  onClick={() => openCreator(activeStudy)}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteStudy(activeStudy.id)}
                  className="p-1.5 rounded-lg border border-rose-500/40 text-rose-500 hover:bg-rose-500/10"
                  title="Excluir estudo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{activeStudy.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Autor: {activeStudy.authorNick} · {activeStudy.chapters.length} capítulo(s)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {activeStudy.chapters.map((c, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setViewerChapterIdx(idx)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                idx === viewerChapterIdx
                  ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                  : 'bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {c.title}
            </button>
          ))}
        </div>

        {ch && (
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,440px)_1fr] gap-6 items-start">
            <TagmataBoard
              board={ch.board}
              theme={boardTheme}
              marks={new Map(ch.marks || [])}
              arrows={ch.arrows || []}
              interactive={false}
            />
            <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h2 className="text-base font-bold text-sky-600 dark:text-sky-400">{ch.title}</h2>
              <p className="text-xs text-slate-500 mb-3">
                Vez das {ch.turn === 2 ? 'Pretas' : 'Brancas'}
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {ch.notes || 'Sem anotações neste capítulo.'}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (viewMode === 'creator') {
    const ch = chapters[draftIdx];
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setViewMode(activeStudy && editingId ? 'viewer' : 'list')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Cancelar
          </button>
          <span className="text-xs font-semibold text-slate-500">
            {editingId ? 'Editando estudo' : 'Novo estudo'}
          </span>
        </div>

        <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <input
            type="text"
            value={mainTitle}
            onChange={(e) => setMainTitle(e.target.value)}
            placeholder="Título principal do estudo"
            className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {chapters.map((c, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setDraftIdx(idx)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    idx === draftIdx
                      ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {c.title}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setChapters((prev) => [
                    ...prev,
                    {
                      title: `Capítulo ${prev.length + 1}`,
                      notes: '',
                      board: [...(ch?.board || Array(64).fill(0))],
                      turn: 1,
                      marks: [],
                      arrows: [],
                    },
                  ]);
                  setDraftIdx(chapters.length);
                }}
                className="px-2.5 py-1.5 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold"
              >
                + Capítulo
              </button>
              {chapters.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setChapters((prev) => prev.filter((_, i) => i !== draftIdx));
                    setDraftIdx(Math.max(0, draftIdx - 1));
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-rose-500/40 text-rose-500 text-xs font-semibold"
                >
                  Remover
                </button>
              )}
            </div>
          </div>

          {ch && (
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,400px)_1fr] gap-6 items-start">
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5 justify-center">
                  {([
                    [1, 'Branca'],
                    [2, 'Preta'],
                    [0, 'Apagar'],
                  ] as [0 | 1 | 2, string][]).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setEditorPiece(val);
                        setEditorTool('piece');
                      }}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                        editorTool === 'piece' && editorPiece === val
                          ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                          : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {([
                    ['mark', 'Marcar'],
                    ['arrow-green', 'Seta verde'],
                    ['arrow-red', 'Seta vermelha'],
                  ] as [StudyEditorTool, string][]).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setEditorTool(key);
                        setArrowStart(-1);
                      }}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-semibold ${
                        editorTool === key
                          ? 'bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950'
                          : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <TagmataBoard
                  board={ch.board}
                  theme={boardTheme}
                  marks={new Map(ch.marks || [])}
                  arrows={ch.arrows || []}
                  arrowStart={arrowStart}
                  onSquareClick={handleEditorSquareClick}
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => updateCurrentChapter((c) => ({ ...c, marks: [], arrows: [] }))}
                    className="flex-1 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    Limpar setas
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateCurrentChapter((c) => ({ ...c, board: Array(64).fill(0), marks: [], arrows: [] }))
                    }
                    className="flex-1 px-3 py-1.5 rounded-md border border-rose-500/40 text-rose-500 text-xs font-semibold"
                  >
                    Limpar tabuleiro
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Título do capítulo</label>
                  <input
                    type="text"
                    value={ch.title}
                    onChange={(e) => updateCurrentChapter((c) => ({ ...c, title: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Vez de jogar</label>
                  <select
                    value={ch.turn}
                    onChange={(e) =>
                      updateCurrentChapter((c) => ({ ...c, turn: Number(e.target.value) === 2 ? 2 : 1 }))
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  >
                    <option value={1}>Brancas</option>
                    <option value={2}>Pretas</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Anotações</label>
                  <textarea
                    rows={8}
                    value={ch.notes}
                    onChange={(e) => updateCurrentChapter((c) => ({ ...c, notes: e.target.value }))}
                    placeholder="Explique as ideias desta posição..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSaveStudy}
                  disabled={saving}
                  className="w-full px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar e publicar estudo'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Estudos Públicos
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Repertórios, aberturas e finais comentados salvos no banco de dados.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openCreator()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Criar estudo
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Carregando estudos...</p>
      ) : studies.length === 0 ? (
        <div className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Nenhum estudo publicado ainda. Clique em <strong>Criar estudo</strong> para compartilhar suas posições.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {studies.map((st) => (
            <div
              key={st.id}
              onClick={() => {
                setActiveStudy(st);
                setViewerChapterIdx(0);
                setViewMode('viewer');
              }}
              className="cursor-pointer bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 hover:border-sky-500 rounded-xl p-5 flex items-center justify-between gap-4 transition-colors"
            >
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  {st.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {st.authorNick} · {st.chapters.length} capítulo(s)
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleLike(st);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 border ${
                  st.likedByMe
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
                {st.likes}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
