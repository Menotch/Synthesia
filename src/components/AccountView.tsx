import React, { useEffect, useState } from 'react';
import { LogOut, Moon, Search, Sun, UserPlus, Volume2, VolumeX } from 'lucide-react';
import { authFetch, logOut, signInWithGoogle } from '../lib/firebase';
import { RATING_LABELS, highestTitle } from '../game/rules';
import type { RatingCategory } from '../game/rules_types';
import type { BoardTheme, SocialData, UnifiedProfile } from '../types';

interface AccountViewProps {
  profile: UnifiedProfile | null;
  authLoading: boolean;
  darkMode: boolean;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  defaultDepth: number;
  defaultThinkMs: number;
  onToggleDarkMode: () => void;
  onChangeBoardTheme: (t: BoardTheme) => void;
  onToggleSound: () => void;
  onChangeDefaultDepth: (d: number) => void;
  onChangeDefaultThinkMs: (ms: number) => void;
  onProfileUpdated: (p: UnifiedProfile) => void;
  onSignedOut: () => void;
  onEnterRoom: (roomCode: string) => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: RatingCategory[] = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'];

export const AccountView: React.FC<AccountViewProps> = ({
  profile,
  authLoading,
  darkMode,
  boardTheme,
  soundEnabled,
  defaultDepth,
  defaultThinkMs,
  onToggleDarkMode,
  onChangeBoardTheme,
  onToggleSound,
  onChangeDefaultDepth,
  onChangeDefaultThinkMs,
  onProfileUpdated,
  onSignedOut,
  onEnterRoom,
  onNotify,
}) => {
  const [nick, setNick] = useState(profile?.nick || '');
  const [country, setCountry] = useState(profile?.country || 'BR');
  const [bio, setBio] = useState(profile?.bio || '');
  const [saving, setSaving] = useState(false);

  // Social
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    { uid: string; nick: string; country: string; blitzElo: number; titles: string[] }[]
  >([]);
  const [social, setSocial] = useState<SocialData | null>(null);
  const [challengeClock, setChallengeClock] = useState('300+0');

  useEffect(() => {
    if (profile) {
      setNick(profile.nick);
      setCountry(profile.country);
      setBio(profile.bio);
      loadSocial();
    } else {
      setSocial(null);
    }
  }, [profile?.uid]);

  const loadSocial = async () => {
    try {
      const res = await authFetch('/api/social');
      if (res.ok) {
        setSocial(await res.json());
      }
    } catch {
      // ignore
    }
  };

  const handleLogin = async () => {
    try {
      await signInWithGoogle();
      onNotify('Sessão iniciada com sucesso!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    }
  };

  const handleLogout = async () => {
    await logOut();
    onSignedOut();
    onNotify('Você saiu da sua conta.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nick.trim()) {
      onNotify('Digite um nickname válido.');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/me', {
        method: 'PUT',
        body: JSON.stringify({ nick: nick.trim(), country, bio: bio.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao salvar perfil.');
        return;
      }
      onProfileUpdated(data.profile);
      onNotify('Perfil e conta atualizados!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao salvar perfil.');
    } finally {
      setSaving(false);
    }
  };

  const handleSearchPlayers = async () => {
    if (!searchQuery.trim()) return;
    try {
      const res = await fetch(`/api/players/search?q=${encodeURIComponent(searchQuery.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.players || []);
      }
    } catch {
      onNotify('Erro ao buscar jogadores.');
    }
  };

  const handleSendFriendRequest = async (targetUid: string) => {
    if (!profile) {
      onNotify('Faça login para adicionar amigos.');
      return;
    }
    try {
      const res = await authFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ targetUid }),
      });
      if (res.ok) {
        onNotify('Solicitação de amizade enviada!');
        loadSocial();
      }
    } catch {
      onNotify('Erro ao enviar solicitação.');
    }
  };

  const handleRespondFriend = async (id: number, accept: boolean) => {
    try {
      await authFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ id, accept }),
      });
      loadSocial();
      onNotify(accept ? 'Amizade aceita!' : 'Solicitação recusada.');
    } catch {
      onNotify('Erro ao responder solicitação.');
    }
  };

  const handleChallengeFriend = async (toUid: string) => {
    try {
      const res = await authFetch('/api/challenges', {
        method: 'POST',
        body: JSON.stringify({ toUid, clockMode: challengeClock }),
      });
      const data = await res.json();
      if (res.ok && data.roomCode) {
        onNotify('Desafio enviado! Abrindo arena online...');
        onEnterRoom(data.roomCode);
      } else {
        onNotify(data.error || 'Erro ao criar desafio.');
      }
    } catch {
      onNotify('Erro ao enviar desafio.');
    }
  };

  const totalGames = profile ? profile.stats.wins + profile.stats.draws + profile.stats.losses : 0;

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Conta & Perfil
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Login unificado ao seu perfil, ratings por ritmo, amigos e preferências.
        </p>
      </div>

      {/* Unified Auth + Profile Card */}
      <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        {authLoading ? (
          <p className="text-sm text-slate-500">Verificando sessão...</p>
        ) : !profile ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Entrar na sua conta Tagmatá
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg">
                Seu login é o seu perfil: ao entrar, seu nickname, ratings (Bullet, Blitz, Rápido, Clássico, Corresp.), amigos, estudos e histórico de partidas são sincronizados automaticamente no PostgreSQL.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogin}
              className="px-6 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              Entrar com Google
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3.5 min-w-0">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.nick}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full object-cover border border-slate-300 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-sky-600/20 text-sky-600 dark:text-sky-400 flex items-center justify-center font-bold text-lg">
                    {profile.nick.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-lg font-bold text-slate-900 dark:text-white truncate">
                    {highestTitle(profile.titles) !== '—' ? `[${highestTitle(profile.titles)}] ` : ''}
                    {profile.nick}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {profile.email} · Membro desde {profile.createdAt}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>

            {/* Edit profile fields directly inside unified account */}
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="accNick" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Nickname
                  </label>
                  <input
                    id="accNick"
                    type="text"
                    maxLength={24}
                    value={nick}
                    onChange={(e) => setNick(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="accCountry" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    País
                  </label>
                  <select
                    id="accCountry"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="BR">Brasil (BR)</option>
                    <option value="PT">Portugal (PT)</option>
                    <option value="US">EUA (US)</option>
                    <option value="JP">Japão (JP)</option>
                    <option value="ES">Espanha (ES)</option>
                    <option value="AR">Argentina (AR)</option>
                    <option value="INT">Internacional</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="accBio" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Bio / Estilo de jogo
                </label>
                <input
                  id="accBio"
                  type="text"
                  maxLength={120}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Ex: Foco em fechamento de retângulos no centro"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar perfil'}
              </button>
            </form>

            {/* Summary KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800 text-center">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Partidas</div>
                <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {totalGames}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">V / E / D</div>
                <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {profile.stats.wins}/{profile.stats.draws}/{profile.stats.losses}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Pico Elo</div>
                <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {Math.round(profile.stats.peakElo)}
                </div>
              </div>
            </div>

            {/* Ratings by Category */}
            <div>
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2.5">
                Ratings por categoria
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {CATEGORIES.map((cat) => {
                  const r = profile.ratings[cat];
                  return (
                    <div
                      key={cat}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-100 dark:border-slate-800/80 text-center"
                    >
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                        {RATING_LABELS[cat]}
                      </div>
                      <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {Math.round(r.elo)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {r.games} jg · máx {Math.round(r.peak)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Friends & Player Search */}
      {profile && (
        <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Jogadores & Amigos
            </h2>
            <select
              value={challengeClock}
              onChange={(e) => setChallengeClock(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            >
              <option value="60+0">Desafio: 1+0</option>
              <option value="180+2">Desafio: 3+2</option>
              <option value="300+0">Desafio: 5+0</option>
              <option value="600+0">Desafio: 10+0</option>
              <option value="0+0">Desafio: Sem relógio</option>
            </select>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchPlayers()}
              placeholder="Buscar jogador por nickname"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={handleSearchPlayers}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              Buscar
            </button>
          </div>

          {searchResults.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
              {searchResults.map((p) => (
                <div key={p.uid} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="text-sm text-slate-900 dark:text-white">
                    <span className="font-semibold">{p.nick}</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 ml-2 font-mono tabular-nums">
                      {p.country} · {p.blitzElo} Blitz
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSendFriendRequest(p.uid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Adicionar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChallengeFriend(p.uid)}
                      className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      Desafiar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {social && social.incomingRequests.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-500">Solicitações recebidas</div>
              {social.incomingRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-900 dark:text-white">
                    {req.nick} · <span className="font-mono text-xs text-slate-500">{req.blitzElo}</span>
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleRespondFriend(req.id, true)}
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondFriend(req.id, false)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      Recusar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-semibold text-slate-500 mb-2">
              Lista de amigos ({social?.friends.length || 0})
            </div>
            {!social?.friends.length ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Você ainda não adicionou amigos.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {social.friends.map((fr) => (
                  <div key={fr.id} className="py-2 flex items-center justify-between gap-3">
                    <span className="text-sm text-slate-900 dark:text-white">
                      {fr.nick}
                      <span className="text-xs text-slate-500 ml-2 font-mono tabular-nums">
                        {fr.country} · {fr.blitzElo} Blitz
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleChallengeFriend(fr.uid)}
                      className="px-3 py-1.5 rounded-md bg-sky-600 dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-semibold whitespace-nowrap"
                    >
                      Desafiar online
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Appearance & Engine Preferences */}
      <section className="bg-white dark:bg-[#131c27] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Aparência & Preferências
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d]">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Tema</div>
              <div className="text-xs text-slate-500">{darkMode ? 'Escuro' : 'Claro'}</div>
            </div>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Claro' : 'Escuro'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-[#0d141d]">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">Efeitos sonoros</div>
              <div className="text-xs text-slate-500">{soundEnabled ? 'Ativados' : 'Silencioso'}</div>
            </div>
            <button
              type="button"
              onClick={onToggleSound}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {soundEnabled ? 'Silenciar' : 'Ativar'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label htmlFor="prefBoardTheme" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Cores do tabuleiro
            </label>
            <select
              id="prefBoardTheme"
              value={boardTheme}
              onChange={(e) => onChangeBoardTheme(e.target.value as BoardTheme)}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="default">Ardósia (Padrão)</option>
              <option value="classic">Madeira (Clássico)</option>
              <option value="ocean">Oceano</option>
              <option value="forest">Floresta</option>
              <option value="midnight">Noturno</option>
            </select>
          </div>

          <div>
            <label htmlFor="prefDepth" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Profundidade padrão (Synthesia 3.0)
            </label>
            <select
              id="prefDepth"
              value={defaultDepth}
              onChange={(e) => onChangeDefaultDepth(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value={3}>3 ply — rápida</option>
              <option value={4}>4 ply — equilibrada</option>
              <option value={5}>5 ply — forte</option>
              <option value={6}>6 ply — profunda</option>
              <option value={7}>7 ply — máxima</option>
            </select>
          </div>

          <div>
            <label htmlFor="prefThinkMs" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Tempo máximo de análise
            </label>
            <select
              id="prefThinkMs"
              value={defaultThinkMs}
              onChange={(e) => onChangeDefaultThinkMs(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0d141d] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value={500}>500 ms</option>
              <option value={1200}>1,2 segundos</option>
              <option value={2500}>2,5 segundos</option>
              <option value={4500}>4,5 segundos</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};
