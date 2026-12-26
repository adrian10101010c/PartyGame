import type { PlayerContext } from './types';

const PLAYERS_KEY = 'fiesta_isla_players_v1';
const STATS_KEY = 'fiesta_isla_stats_v1';

export interface MinigameStats {
  plays: number;
  bestScore: number;
  bestMetric: string;
}

export const DEFAULT_PLAYERS: PlayerContext[] = [
  { id: 'p1', index: 0, name: 'Tiki', color: '#ff6b4a', accentColor: '#ff947a', avatar: '🌺' },
  { id: 'p2', index: 1, name: 'Marea', color: '#0ea5e9', accentColor: '#38bdf8', avatar: '🐬' },
  { id: 'p3', index: 2, name: 'Sol', color: '#f59e0b', accentColor: '#fbbf24', avatar: '☀️' },
  { id: 'p4', index: 3, name: 'Palma', color: '#10b981', accentColor: '#34d399', avatar: '🌴' },
];

export interface SavedPlayersConfig {
  count: 1 | 2 | 3 | 4;
  names: [string, string, string, string];
}

export function loadPlayersConfig(): SavedPlayersConfig {
  try {
    const raw = localStorage.getItem(PLAYERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPlayersConfig>;
      const count = [1, 2, 3, 4].includes(parsed.count ?? 0)
        ? (parsed.count as 1 | 2 | 3 | 4)
        : 2;
      const names: [string, string, string, string] = [
        sanitizeName(parsed.names?.[0], DEFAULT_PLAYERS[0].name),
        sanitizeName(parsed.names?.[1], DEFAULT_PLAYERS[1].name),
        sanitizeName(parsed.names?.[2], DEFAULT_PLAYERS[2].name),
        sanitizeName(parsed.names?.[3], DEFAULT_PLAYERS[3].name),
      ];
      return { count, names };
    }
  } catch {
    // Usar defaults
  }
  return {
    count: 2,
    names: [
      DEFAULT_PLAYERS[0].name,
      DEFAULT_PLAYERS[1].name,
      DEFAULT_PLAYERS[2].name,
      DEFAULT_PLAYERS[3].name,
    ],
  };
}

export function savePlayersConfig(config: SavedPlayersConfig): void {
  try {
    localStorage.setItem(PLAYERS_KEY, JSON.stringify(config));
  } catch {
    // Ignorar errores de cuota/modo privado
  }
}

export function getActivePlayers(config: SavedPlayersConfig): PlayerContext[] {
  return DEFAULT_PLAYERS.slice(0, config.count).map((base, idx) => ({
    ...base,
    name: sanitizeName(config.names[idx], base.name),
  }));
}

function sanitizeName(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? '').trim().slice(0, 14);
  return trimmed.length > 0 ? trimmed : fallback;
}

export function loadAllStats(): Record<string, MinigameStats> {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, MinigameStats>;
    }
  } catch {
    // Ignorar
  }
  return {};
}

export function recordMinigameResult(
  minigameId: string,
  bestScore: number,
  bestMetric: string
): MinigameStats {
  const all = loadAllStats();
  const prev = all[minigameId] ?? { plays: 0, bestScore: -Infinity, bestMetric: '' };
  const isNewBest = bestScore > prev.bestScore || prev.plays === 0;
  const updated: MinigameStats = {
    plays: prev.plays + 1,
    bestScore: isNewBest ? bestScore : prev.bestScore,
    bestMetric: isNewBest ? bestMetric : prev.bestMetric,
  };
  all[minigameId] = updated;
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(all));
  } catch {
    // Ignorar
  }
  return updated;
}
