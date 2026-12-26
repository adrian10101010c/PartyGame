// ============================================================
// Fiesta Isla — Tipos Core y Contratos (GDD Sección 6)
// ============================================================

export type BoardNodeType =
  | 'blue'
  | 'red'
  | 'minigame_fast'
  | 'minigame_special'
  | 'event'
  | 'shop'
  | 'cannon'
  | 'portal'
  | 'shrine';

export type BoardZoneId = 'bahia' | 'jungla' | 'cumbre' | 'volcan' | 'galeon';

/** Estructura de datos del nodo de tablero (Gran Archipiélago). */
export interface BoardNode {
  id: number;
  type: BoardNodeType;
  /** Porcentaje relativo 0.0 - 1.0 respecto al ancho del mundo del tablero. */
  x: number;
  /** Porcentaje relativo 0.0 - 1.0 respecto al alto del mundo del tablero. */
  y: number;
  /** Permite bifurcaciones directas si next.length > 1. */
  next: number[];
  /** Bioma / isla del archipiélago al que pertenece la casilla. */
  zone?: BoardZoneId;
  /** Nombre especial opcional para hitos del mapa. */
  label?: string;
}

export interface PlayerContext {
  id: string;
  index: number;
  name: string;
  color: string;
  accentColor: string;
  avatar: string;
  isBot?: boolean;
}

export type UnifiedInputType =
  | 'pointer_down'
  | 'pointer_move'
  | 'pointer_up'
  | 'key_down'
  | 'key_up';

export type InputSource = 'touch' | 'mouse' | 'keyboard';

export interface InputEventContext {
  type: UnifiedInputType;
  pointerId: number;
  /** Coordenada horizontal normalizada [0..1] relativa al área de juego. */
  x: number;
  /** Coordenada vertical normalizada [0..1] relativa al área de juego. */
  y: number;
  /** Mitad horizontal (0 = izquierda, 1 = derecha). */
  halfX: 0 | 1;
  /** Mitad vertical (0 = arriba, 1 = abajo). */
  halfY: 0 | 1;
  key?: string;
  timestamp: number;
  source: InputSource;
}

export interface MinigameResult {
  playerId: string;
  playerName: string;
  score: number;
  rank: number;
  metricLabel: string;
  isBot?: boolean;
  /** True cuando el jugador actuó como Árbitro (no compite ni sufre penalización). */
  isReferee?: boolean;
}

export type MinigameCategory = 'gogogo' | 'mario_party';

export interface MinigameMetadata {
  id: string;
  name: string;
  category: MinigameCategory;
  tag: string;
  playersLabel: string;
  minPlayers: number;
  maxPlayers: number;
  description: string;
  controlsTouch: string;
  controlsKeyboard: string;
  icon: string;
  accentColor: string;
}

export interface MinigameHudScore {
  playerId: string;
  name: string;
  color: string;
  value: string;
}

export interface MinigameHudState {
  timeRemaining: number;
  totalDuration: number;
  statusText?: string;
  scores?: MinigameHudScore[];
}

export interface MinigameCallbacks {
  onComplete?: (results: MinigameResult[]) => void;
  onHudUpdate?: (hud: MinigameHudState) => void;
}

/** Contrato estricto de integración de minijuegos (Plugin Pattern, GDD §6.2). */
export interface MinigamePlugin {
  readonly id: string;
  readonly name: string;
  readonly duration: number; // Duración máxima en segundos
  readonly metadata: MinigameMetadata;
  start(
    players: PlayerContext[],
    container: HTMLElement | HTMLCanvasElement,
    callbacks?: MinigameCallbacks
  ): void;
  handleInput(event: InputEventContext): void;
  tick(deltaTime: number): void;
  finish(): MinigameResult[];
  destroy?(): void;
}

export interface RankableEntry {
  playerId: string;
  playerName: string;
  score: number;
  metricLabel: string;
  isBot?: boolean;
  /** Desempate opcional (mayor gana). */
  tieBreaker?: number;
}

/**
 * Ordena de mayor a menor puntuación y asigna puestos (1º, 2º, 3º...),
 * respetando empates exactos. Si hay ≥2 humanos y aparece un bot de relleno,
 * los bots se ubican al final sin robar el podio a jugadores reales.
 */
export function rankResults(
  entries: RankableEntry[],
  options?: { excludeBotsWhenMultiHuman?: boolean }
): MinigameResult[] {
  const humanCount = entries.filter((e) => !e.isBot).length;
  const filtered =
    options?.excludeBotsWhenMultiHuman && humanCount >= 2
      ? entries.filter((e) => !e.isBot)
      : entries;

  const sorted = [...filtered].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.tieBreaker ?? 0) - (a.tieBreaker ?? 0);
  });

  const results: MinigameResult[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    let rank = i + 1;
    if (i > 0) {
      const prev = sorted[i - 1];
      if (
        prev.score === entry.score &&
        (prev.tieBreaker ?? 0) === (entry.tieBreaker ?? 0)
      ) {
        rank = results[i - 1].rank;
      }
    }
    results.push({
      playerId: entry.playerId,
      playerName: entry.playerName,
      score: entry.score,
      rank,
      metricLabel: entry.metricLabel,
      isBot: entry.isBot,
    });
  }
  return results;
}

export const BOT_PLAYER: PlayerContext = {
  id: 'bot-isla',
  index: 99,
  name: 'Bot Isla',
  color: '#64748b',
  accentColor: '#94a3b8',
  avatar: '🤖',
  isBot: true,
};
