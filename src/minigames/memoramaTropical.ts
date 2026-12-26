import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawIslandBackdrop,
  drawSketchRect,
  drawTextCentered,
  ensureCanvas,
  sketchFont,
  syncCanvasSize,
} from '../core/canvasUtils';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const MEMORAMA_METADATA: MinigameMetadata = {
  id: 'memorama-tropical',
  name: 'Memorama Tropical',
  category: 'mario_party',
  tag: 'Memoria',
  playersLabel: '1J / 2–4J Turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Tablero de 12 cartas ilustradas (6 pares). Acertar suma +2 y mantiene el turno; fallar pasa al siguiente.',
  controlsTouch: 'Toca dos cartas para voltearlas',
  controlsKeyboard: 'Ratón / Táctil directo en las cartas',
  icon: '🃏',
  accentColor: '#8b5cf6',
};

const DURATION = 35;
const PAIRS = ['🌺', '🐢', '🍍', '🐚', '🐬', '🥥'];

interface Card { sym: string; matched: boolean; open: boolean; x: number; y: number; w: number; h: number }

export function createMemoramaTropical(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIdx = 0;
  let cards: Card[] = [];
  let picked: number[] = [];
  let flipTimer = 0;
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function emitHud(): void {
    const p = players[turnIdx];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: p ? `Turno: ${p.avatar} ${p.name}` : 'Memorama',
      scores: players.map((pl) => ({ playerId: pl.id, name: pl.name, color: pl.color, value: `${scoreMap.get(pl.id) ?? 0}` })),
    });
  }

  function flipCard(idx: number): void {
    if (finished || flipTimer > 0) return;
    const c = cards[idx];
    if (!c || c.matched || c.open) return;
    c.open = true;
    picked.push(idx);
    soundEngine.playTap(idx % 5);

    if (picked.length === 2) {
      const [a, b] = [cards[picked[0]], cards[picked[1]]];
      if (a.sym === b.sym) {
        a.matched = true;
        b.matched = true;
        const p = players[turnIdx];
        scoreMap.set(p.id, (scoreMap.get(p.id) ?? 0) + 2);
        soundEngine.playSuccess();
        particles.burst(a.x + a.w / 2, a.y + a.h / 2, '#fbbf24', 12, 160);
        particles.burst(b.x + b.w / 2, b.y + b.h / 2, '#fbbf24', 12, 160);
        picked = [];
        if (cards.every((x) => x.matched)) {
          completeGame();
          return;
        }
      } else {
        soundEngine.playError();
        flipTimer = 0.75;
      }
      emitHud();
    }
  }

  function computeResults(): MinigameResult[] {
    return rankResults(
      players.map((p) => {
        const s = scoreMap.get(p.id) ?? 0;
        return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts (${s / 2} pares)`, isBot: p.isBot };
      })
    );
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    const p = players[turnIdx];
    if (p) {
      drawBadge(ctx, `Turno de ${p.avatar} ${p.name}`, width / 2, 38, p.color, '#fffdf7', sketchFont(16, 700));
    }

    const cols = 4;
    const rows = 3;
    const gap = 14;
    const boardW = Math.min(width - 48, 580);
    const boardH = Math.min(height - 110, 390);
    const cw = (boardW - gap * (cols - 1)) / cols;
    const ch = (boardH - gap * (rows - 1)) / rows;
    const sx = (width - boardW) / 2;
    const sy = 72 + (height - 96 - boardH) / 2;

    cards.forEach((c, i) => {
      c.x = sx + (i % cols) * (cw + gap);
      c.y = sy + Math.floor(i / cols) * (ch + gap);
      c.w = cw;
      c.h = ch;
      const fill = c.matched ? '#bbf7d0' : c.open ? SKETCH_PALETTE.paperCard : '#bae6fd';
      drawSketchRect(ctx, c.x, c.y, c.w, c.h, 16, { fill, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: c.matched ? 1 : 4 });
      drawTextCentered(
        ctx,
        c.open || c.matched ? c.sym : '?',
        c.x + c.w / 2,
        c.y + c.h / 2,
        c.open || c.matched ? `${Math.round(Math.min(cw, ch) * 0.48)}px system-ui, sans-serif` : sketchFont(36, 700),
        SKETCH_PALETTE.ink
      );
    });
    particles.draw(ctx);
  }

  return {
    id: MEMORAMA_METADATA.id,
    name: MEMORAMA_METADATA.name,
    duration: DURATION,
    metadata: MEMORAMA_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      turnIdx = 0;
      const deck = [...PAIRS, ...PAIRS].sort(() => Math.random() - 0.5);
      cards = deck.map((sym) => ({ sym, matched: false, open: false, x: 0, y: 0, w: 0, h: 0 }));
      picked = [];
      flipTimer = 0;
      scoreMap = new Map(players.map((p) => [p.id, 0]));
      timer = DURATION;
      finished = false;
      hudAccum = 0;
      particles.clear();
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished || event.type !== 'pointer_down') return;
      const px = event.x * lastW;
      const py = event.y * lastH;
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        if (px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
          flipCard(i);
          return;
        }
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      timer -= dt;
      if (flipTimer > 0) {
        flipTimer -= dt;
        if (flipTimer <= 0) {
          picked.forEach((idx) => { cards[idx].open = false; });
          picked = [];
          if (players.length > 1) turnIdx = (turnIdx + 1) % players.length;
          emitHud();
        }
      }
      if (timer <= 0) {
        timer = 0;
        completeGame();
        return;
      }
      hudAccum += dt;
      if (hudAccum >= 0.15) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      return computeResults();
    },

    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
