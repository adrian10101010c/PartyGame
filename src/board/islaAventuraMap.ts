// ============================================================
// Gran Archipiélago "Isla de Aventura" (64 casillas, 5 biomas,
// 4 bifurcaciones estratégicas, portales tiki, cañones y altares)
// ============================================================

import type { BoardNode, BoardNodeType, BoardZoneId } from '../core/types';

export const BOARD_WORLD_WIDTH = 2200;
export const BOARD_WORLD_HEIGHT = 1480;

export interface ZoneTheme {
  id: BoardZoneId;
  name: string;
  icon: string;
  x: number;
  y: number;
  sandColor: string;
  innerColor: string;
  accentColor: string;
}

export const BOARD_ZONES: ZoneTheme[] = [
  {
    id: 'bahia',
    name: 'Bahía Coral',
    icon: '🏖️',
    x: 0.16,
    y: 0.72,
    sandColor: '#fde68a',
    innerColor: '#bbf7d0',
    accentColor: '#0284c7',
  },
  {
    id: 'jungla',
    name: 'Jungla de las Ruinas',
    icon: '🌿',
    x: 0.27,
    y: 0.34,
    sandColor: '#fcd34d',
    innerColor: '#86efac',
    accentColor: '#15803d',
  },
  {
    id: 'cumbre',
    name: 'Cumbre Celeste',
    icon: '🏛️',
    x: 0.59,
    y: 0.30,
    sandColor: '#fef08a',
    innerColor: '#bae6fd',
    accentColor: '#0369a1',
  },
  {
    id: 'volcan',
    name: 'Caldera del Volcán',
    icon: '🌋',
    x: 0.85,
    y: 0.49,
    sandColor: '#d6d3d1',
    innerColor: '#fca5a5',
    accentColor: '#b91c1c',
  },
  {
    id: 'galeon',
    name: 'Cala de los Galeones',
    icon: '🏴‍☠️',
    x: 0.61,
    y: 0.64,
    sandColor: '#fed7aa',
    innerColor: '#fde047',
    accentColor: '#7c2d12',
  },
];

/** Nodos candidatos donde puede aparecer el Cofre de la Corona Errante. */
export const WANDERING_CROWN_SPOTS: number[] = [21, 30, 35, 44, 54, 57, 11];

/**
 * Grafo dirigido cerrado de 64 nodos repartidos en 5 islas conectadas:
 * - 4 bifurcaciones estratégicas: nodos 4, 18, 39 y 51
 * - 3 Tiendas de la Corona: nodos 9, 24 y 46
 * - 2 Cañones Pirata: nodos 10 y 32
 * - 2 Portales Tiki conectados entre sí: nodos 16 y 47
 * - 4 Altares del Tótem: nodos 13, 23, 34 y 59
 */
export const ISLA_AVENTURA_NODES: BoardNode[] = [
  // ── ISLA 1: BAHÍA CORAL (0..13) ─────────────────────────────
  { id: 0, type: 'blue', x: 0.23, y: 0.88, next: [1], zone: 'bahia', label: 'Muelle Tiki' },
  { id: 1, type: 'blue', x: 0.17, y: 0.87, next: [2], zone: 'bahia' },
  { id: 2, type: 'minigame_fast', x: 0.11, y: 0.83, next: [3], zone: 'bahia' },
  { id: 3, type: 'blue', x: 0.08, y: 0.76, next: [4], zone: 'bahia' },
  // Bifurcación 1: [5] Puente de Bambú (Seguridad) vs [8] Arrecife de las Perlas (Aventura)
  { id: 4, type: 'event', x: 0.10, y: 0.68, next: [5, 8], zone: 'bahia', label: 'Cruce del Coral' },

  // Seguridad 1 (5..7)
  { id: 5, type: 'blue', x: 0.18, y: 0.66, next: [6], zone: 'bahia' },
  { id: 6, type: 'minigame_fast', x: 0.24, y: 0.61, next: [7], zone: 'bahia' },
  { id: 7, type: 'blue', x: 0.25, y: 0.53, next: [13], zone: 'bahia' },

  // Aventura 1 (8..12)
  { id: 8, type: 'red', x: 0.06, y: 0.61, next: [9], zone: 'bahia' },
  { id: 9, type: 'shop', x: 0.06, y: 0.53, next: [10], zone: 'bahia', label: 'Bazar de Perlas' },
  { id: 10, type: 'cannon', x: 0.08, y: 0.45, next: [11], zone: 'bahia', label: 'Cañón del Faro' },
  { id: 11, type: 'minigame_special', x: 0.14, y: 0.43, next: [12], zone: 'bahia' },
  { id: 12, type: 'blue', x: 0.19, y: 0.46, next: [13], zone: 'bahia' },

  { id: 13, type: 'shrine', x: 0.24, y: 0.45, next: [14], zone: 'bahia', label: 'Tótem de la Brisa' },

  // ── ISLA 2: JUNGLA DE LAS RUINAS TIKI (14..27) ──────────────
  { id: 14, type: 'blue', x: 0.19, y: 0.37, next: [15], zone: 'jungla' },
  { id: 15, type: 'minigame_fast', x: 0.13, y: 0.33, next: [16], zone: 'jungla' },
  { id: 16, type: 'portal', x: 0.09, y: 0.26, next: [17], zone: 'jungla', label: 'Portal Oeste' },
  { id: 17, type: 'blue', x: 0.11, y: 0.18, next: [18], zone: 'jungla' },
  // Bifurcación 2: [19] Sendero de la Cascada (Seguridad) vs [22] Templo Esmeralda (Aventura)
  { id: 18, type: 'blue', x: 0.17, y: 0.14, next: [19, 22], zone: 'jungla', label: 'Arco Maya' },

  // Seguridad 2 (19..21)
  { id: 19, type: 'blue', x: 0.23, y: 0.21, next: [20], zone: 'jungla' },
  { id: 20, type: 'minigame_fast', x: 0.29, y: 0.25, next: [21], zone: 'jungla' },
  { id: 21, type: 'blue', x: 0.35, y: 0.24, next: [27], zone: 'jungla' },

  // Aventura 2 (22..26)
  { id: 22, type: 'red', x: 0.24, y: 0.10, next: [23], zone: 'jungla' },
  { id: 23, type: 'shrine', x: 0.31, y: 0.09, next: [24], zone: 'jungla', label: 'Altar del Jaguar' },
  { id: 24, type: 'shop', x: 0.38, y: 0.11, next: [25], zone: 'jungla', label: 'Tienda Esmeralda' },
  { id: 25, type: 'red', x: 0.42, y: 0.16, next: [26], zone: 'jungla' },
  { id: 26, type: 'minigame_special', x: 0.41, y: 0.22, next: [27], zone: 'jungla' },

  { id: 27, type: 'blue', x: 0.42, y: 0.29, next: [28], zone: 'jungla' },

  // ── ISLA 3: CUMBRE CELESTE & SANTUARIO (28..38) ─────────────
  { id: 28, type: 'minigame_fast', x: 0.48, y: 0.24, next: [29], zone: 'cumbre' },
  { id: 29, type: 'blue', x: 0.53, y: 0.16, next: [30], zone: 'cumbre' },
  { id: 30, type: 'event', x: 0.60, y: 0.13, next: [31], zone: 'cumbre', label: 'Mirador Celeste' },
  { id: 31, type: 'blue', x: 0.67, y: 0.16, next: [32], zone: 'cumbre' },
  { id: 32, type: 'cannon', x: 0.69, y: 0.24, next: [33], zone: 'cumbre', label: 'Cañón de las Nubes' },
  { id: 33, type: 'blue', x: 0.64, y: 0.32, next: [34], zone: 'cumbre' },
  { id: 34, type: 'shrine', x: 0.56, y: 0.36, next: [35], zone: 'cumbre', label: 'Santuario Solar' },
  { id: 35, type: 'minigame_special', x: 0.52, y: 0.44, next: [36], zone: 'cumbre' },
  { id: 36, type: 'blue', x: 0.58, y: 0.50, next: [37], zone: 'cumbre' },
  { id: 37, type: 'red', x: 0.65, y: 0.47, next: [38], zone: 'cumbre' },
  { id: 38, type: 'minigame_fast', x: 0.71, y: 0.40, next: [39], zone: 'cumbre' },

  // ── ISLA 4: CALDERA DEL VOLCÁN RUGIENTE (39..50) ────────────
  // Bifurcación 3: [40] Ladera de Ceniza (Seguridad) vs [43] Borde del Cráter (Aventura)
  { id: 39, type: 'event', x: 0.77, y: 0.32, next: [40, 43], zone: 'volcan', label: 'Puente de Lava' },

  // Seguridad 3 (40..42)
  { id: 40, type: 'blue', x: 0.76, y: 0.42, next: [41], zone: 'volcan' },
  { id: 41, type: 'minigame_fast', x: 0.78, y: 0.50, next: [42], zone: 'volcan' },
  { id: 42, type: 'blue', x: 0.81, y: 0.58, next: [49], zone: 'volcan' },

  // Aventura 3 (43..48)
  { id: 43, type: 'red', x: 0.83, y: 0.22, next: [44], zone: 'volcan' },
  { id: 44, type: 'minigame_special', x: 0.89, y: 0.18, next: [45], zone: 'volcan' },
  { id: 45, type: 'red', x: 0.93, y: 0.26, next: [46], zone: 'volcan' },
  { id: 46, type: 'shop', x: 0.93, y: 0.36, next: [47], zone: 'volcan', label: 'Forja Real' },
  { id: 47, type: 'portal', x: 0.91, y: 0.46, next: [48], zone: 'volcan', label: 'Portal Este' },
  { id: 48, type: 'red', x: 0.88, y: 0.55, next: [49], zone: 'volcan' },

  { id: 49, type: 'blue', x: 0.84, y: 0.64, next: [50], zone: 'volcan' },
  { id: 50, type: 'minigame_fast', x: 0.79, y: 0.71, next: [51], zone: 'volcan' },

  // ── ISLA 5: CALA DE LOS GALEONES HUNDIDOS (51..63) ──────────
  // Bifurcación 4: [52] Muelle Contrabandista (Seguridad) vs [55] Galeón Fantasma (Aventura)
  { id: 51, type: 'blue', x: 0.73, y: 0.77, next: [52, 55], zone: 'galeon', label: 'Paso del Kraken' },

  // Seguridad 4 (52..54)
  { id: 52, type: 'blue', x: 0.66, y: 0.72, next: [53], zone: 'galeon' },
  { id: 53, type: 'minigame_fast', x: 0.59, y: 0.70, next: [54], zone: 'galeon' },
  { id: 54, type: 'blue', x: 0.52, y: 0.73, next: [60], zone: 'galeon' },

  // Aventura 4 (55..59)
  { id: 55, type: 'red', x: 0.75, y: 0.86, next: [56], zone: 'galeon' },
  { id: 56, type: 'event', x: 0.68, y: 0.90, next: [57], zone: 'galeon' },
  { id: 57, type: 'minigame_special', x: 0.60, y: 0.91, next: [58], zone: 'galeon' },
  { id: 58, type: 'red', x: 0.53, y: 0.89, next: [59], zone: 'galeon' },
  { id: 59, type: 'shrine', x: 0.48, y: 0.83, next: [60], zone: 'galeon', label: 'Cofre del Capitán' },

  // Regreso costero al Muelle Tiki
  { id: 60, type: 'blue', x: 0.45, y: 0.77, next: [61], zone: 'galeon' },
  { id: 61, type: 'minigame_fast', x: 0.39, y: 0.83, next: [62], zone: 'galeon' },
  { id: 62, type: 'red', x: 0.34, y: 0.87, next: [63], zone: 'galeon' },
  { id: 63, type: 'blue', x: 0.29, y: 0.89, next: [0], zone: 'bahia' },
];

export const NODE_BY_ID: ReadonlyMap<number, BoardNode> = new Map(
  ISLA_AVENTURA_NODES.map((n) => [n.id, n])
);

export function getBoardNode(id: number): BoardNode {
  return NODE_BY_ID.get(id) ?? ISLA_AVENTURA_NODES[0];
}

export function getPairedPortalId(nodeId: number): number {
  const portals = ISLA_AVENTURA_NODES.filter((n) => n.type === 'portal').map((n) => n.id);
  if (portals.length < 2) return nodeId;
  const idx = portals.indexOf(nodeId);
  if (idx === -1) return portals[0];
  return portals[(idx + 1) % portals.length];
}

export interface TileMeta {
  label: string;
  icon: string;
  color: string;
  textColor: string;
  shortDesc: string;
}

export const BOARD_TILE_META: Record<BoardNodeType, TileMeta> = {
  blue: {
    label: 'Tesoro Azul',
    icon: '🪙',
    color: '#38bdf8',
    textColor: '#0c4a6e',
    shortDesc: '+3 a +6 monedas',
  },
  red: {
    label: 'Trampa Roja',
    icon: '🌋',
    color: '#fb7185',
    textColor: '#881337',
    shortDesc: '−3 monedas o −2 casillas',
  },
  minigame_fast: {
    label: 'Duelo Rápido',
    icon: '🎮',
    color: '#22c55e',
    textColor: '#14532d',
    shortDesc: 'Minijuego (+10/+5)',
  },
  minigame_special: {
    label: 'Duelo Especial',
    icon: '⭐',
    color: '#a78bfa',
    textColor: '#4c1d95',
    shortDesc: 'Robo + Dado Bonus',
  },
  event: {
    label: 'Evento Isla',
    icon: '❓',
    color: '#fbbf24',
    textColor: '#78350f',
    shortDesc: 'Sorpresa tropical',
  },
  shop: {
    label: 'Tienda Corona',
    icon: '👑',
    color: '#f59e0b',
    textColor: '#78350f',
    shortDesc: 'Coronas y reliquias',
  },
  cannon: {
    label: 'Cañón Pirata',
    icon: '🚀',
    color: '#f97316',
    textColor: '#7c2d12',
    shortDesc: 'Vuela +6 casillas',
  },
  portal: {
    label: 'Portal Tiki',
    icon: '🌀',
    color: '#06b6d4',
    textColor: '#164e63',
    shortDesc: 'Cruza el archipiélago',
  },
  shrine: {
    label: 'Altar Tótem',
    icon: '🗿',
    color: '#10b981',
    textColor: '#064e3b',
    shortDesc: 'Milagro global Tiki',
  },
};

export interface ForkOptionInfo {
  nextNodeId: number;
  title: string;
  subtitle: string;
  kind: 'safety' | 'adventure';
}

export function getForkOptionLabel(fromNodeId: number, nextNodeId: number): ForkOptionInfo {
  if (fromNodeId === 4 && nextNodeId === 5) {
    return {
      nextNodeId,
      title: 'Puente de Bambú',
      subtitle: 'Ruta Segura · 3 casillas tranquilas',
      kind: 'safety',
    };
  }
  if (fromNodeId === 4 && nextNodeId === 8) {
    return {
      nextNodeId,
      title: 'Arrecife de las Perlas',
      subtitle: 'Aventura · Tienda 👑 + Cañón del Faro 🚀',
      kind: 'adventure',
    };
  }
  if (fromNodeId === 18 && nextNodeId === 19) {
    return {
      nextNodeId,
      title: 'Sendero de la Cascada',
      subtitle: 'Ruta Segura · 3 casillas junto al río',
      kind: 'safety',
    };
  }
  if (fromNodeId === 18 && nextNodeId === 22) {
    return {
      nextNodeId,
      title: 'Templo Esmeralda',
      subtitle: 'Aventura · Altar Jaguar 🗿 + Tienda 👑',
      kind: 'adventure',
    };
  }
  if (fromNodeId === 39 && nextNodeId === 40) {
    return {
      nextNodeId,
      title: 'Ladera de Ceniza',
      subtitle: 'Ruta Segura · Evita el cráter en 3 pasos',
      kind: 'safety',
    };
  }
  if (fromNodeId === 39 && nextNodeId === 43) {
    return {
      nextNodeId,
      title: 'Borde del Cráter',
      subtitle: 'Aventura · Forja Real 👑 + Portal Tiki 🌀',
      kind: 'adventure',
    };
  }
  if (fromNodeId === 51 && nextNodeId === 52) {
    return {
      nextNodeId,
      title: 'Muelle Contrabandista',
      subtitle: 'Ruta Segura · Atajo interior de 3 casillas',
      kind: 'safety',
    };
  }
  if (fromNodeId === 51 && nextNodeId === 55) {
    return {
      nextNodeId,
      title: 'Galeón Fantasma',
      subtitle: 'Aventura · Duelo Especial ⭐ + Cofre Capitán 🗿',
      kind: 'adventure',
    };
  }
  return {
    nextNodeId,
    title: `Camino #${nextNodeId + 1}`,
    subtitle: 'Sigue avanzando',
    kind: 'safety',
  };
}
