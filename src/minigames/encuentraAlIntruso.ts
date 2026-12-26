import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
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

export const ENCUENTRA_INTRUSO_METADATA: MinigameMetadata = {
  id: 'encuentra-al-intruso',
  name: 'Encuentra al Intruso',
  category: 'mario_party',
  tag: 'Percepción',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Entre todos los emojis casi iguales se esconde un intruso. ¡Encuéntralo rápido para sumar puntos!',
  controlsTouch: 'Toca el emoji diferente',
  controlsKeyboard: 'Ratón / Táctil directo',
  icon: '🔍',
  accentColor: '#14b8a6',
};

const DURATION = 15;
const PAIRS: Array<[string, string]> = [
  ['🌴', '🌵'],
  ['🐙', '🦑'],
  ['🍋', '🍐'],
  ['🐚', '🐌'],
  ['🌞', '🌝'],
  ['🍉', '🍓'],
  ['🐳', '🐬'],
];

export function createEncuentraAlIntruso(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let size = 4;
  let oddIdx = 0;
  let baseIcon = '🌴';
  let oddIcon = '🌵';
  let score = 0;
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let gridRect = { x: 0, y: 0, w: 300, h: 300 };
  let phase: 'handoff' | 'playing' | 'done' = 'playing';
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function newPuzzle(): void {
    const pair = PAIRS[Math.floor(Math.random() * PAIRS.length)];
    baseIcon = pair[0];
    oddIcon = pair[1];
    size = score >= 4 ? 5 : 4;
    oddIdx = Math.floor(Math.random() * size * size);
  }

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    score = 0;
    timer = DURATION;
    newPuzzle();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: p ? `${p.avatar} ${p.name} · ${score}` : 'Intruso',
      scores: players.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: `${pl.id === p?.id ? score : scoreMap.get(pl.id) ?? '—'}`,
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    return rankResults(
      players.map((p) => {
        const s = scoreMap.get(p.id) ?? 0;
        return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} intrusos`, isBot: p.isBot };
      })
    );
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    phase = 'done';
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, 'Encuentra el emoji diferente');
      return;
    }

    const p = players[turnIndex];
    drawBadge(ctx, `${p.avatar} ${p.name} · ${score} encontrados`, width / 2, 40, p.color, '#fffdf7', sketchFont(15, 700));

    const side = Math.min(width - 48, height - 108, 400);
    const sx = (width - side) / 2;
    const sy = 72 + (height - 92 - side) / 2;
    gridRect = { x: sx, y: sy, w: side, h: side };
    drawSketchRect(ctx, sx - 10, sy - 10, side + 20, side + 20, 22, { fill: SKETCH_PALETTE.paperCard, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5 });

    const gap = 8;
    const cell = (side - gap * (size - 1)) / size;
    for (let i = 0; i < size * size; i++) {
      const cx = sx + (i % size) * (cell + gap);
      const cy = sy + Math.floor(i / size) * (cell + gap);
      drawSketchRect(ctx, cx, cy, cell, cell, 10, { fill: '#f6ebd1', stroke: SKETCH_PALETTE.ink, lineWidth: 1.8, shadowOffset: 0 });
      drawTextCentered(ctx, i === oddIdx ? oddIcon : baseIcon, cx + cell / 2, cy + cell / 2 + 1, `${Math.round(cell * 0.6)}px system-ui, sans-serif`, '#000');
    }
    particles.draw(ctx);
  }

  return {
    id: ENCUENTRA_INTRUSO_METADATA.id,
    name: ENCUENTRA_INTRUSO_METADATA.name,
    duration: DURATION,
    metadata: ENCUENTRA_INTRUSO_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      scoreMap = new Map();
      finished = false;
      hudAccum = 0;
      particles.clear();
      startTurn(0, players.length > 1);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing';
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down' && phase === 'playing') {
        const px = event.x * lastW;
        const py = event.y * lastH;
        const r = gridRect;
        if (px < r.x || px > r.x + r.w || py < r.y || py > r.y + r.h) return;
        const gap = 8;
        const cell = (r.w - gap * (size - 1)) / size;
        const col = Math.floor((px - r.x) / (cell + gap));
        const row = Math.floor((py - r.y) / (cell + gap));
        if (row * size + col === oddIdx) {
          score += 1;
          scoreMap.set(players[turnIndex].id, score);
          soundEngine.playCoin(true);
          particles.burst(px, py, '#14b8a6', 14, 170);
          newPuzzle();
        } else {
          soundEngine.playError();
        }
        emitHud();
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (timer <= 0) {
          timer = 0;
          scoreMap.set(players[turnIndex].id, score);
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      if (players[turnIndex]) scoreMap.set(players[turnIndex].id, score);
      return computeResults();
    },

    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
