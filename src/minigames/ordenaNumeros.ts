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

export const ORDENA_NUMEROS_METADATA: MinigameMetadata = {
  id: 'ordena-numeros',
  name: 'Ordena del 1 al 9',
  category: 'mario_party',
  tag: 'Agilidad visual',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Toca las fichas numeradas en orden ascendente (1 → 9) lo más rápido posible.',
  controlsTouch: 'Toca los números en orden 1, 2, 3...',
  controlsKeyboard: 'Teclas 1 a 9 en orden',
  icon: '🔢',
  accentColor: '#6366f1',
};

const DURATION = 15;
interface Cell { num: number; done: boolean; x: number; y: number; w: number; h: number }

export function createOrdenaNumeros(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let cells: Cell[] = [];
  let nextNum = 1;
  let timer = DURATION;
  let results = new Map<string, { score: number; label: string }>();
  let phase: 'handoff' | 'playing' | 'done' = 'playing';
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9].sort(() => Math.random() - 0.5);
    cells = nums.map((num) => ({ num, done: false, x: 0, y: 0, w: 0, h: 0 }));
    nextNum = 1;
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function pressNumber(n: number): void {
    if (phase !== 'playing' || finished) return;
    if (n !== nextNum) {
      soundEngine.playError();
      return;
    }
    const c = cells.find((x) => x.num === n);
    if (c) {
      c.done = true;
      particles.burst(c.x + c.w / 2, c.y + c.h / 2, '#fbbf24', 10, 140);
    }
    soundEngine.playTap(n);
    nextNum += 1;
    if (nextNum > 9) {
      const p = players[turnIndex];
      const pts = 90 + Math.round(timer * 10);
      results.set(p.id, { score: pts, label: `¡Completado! ${(DURATION - timer).toFixed(2)}s` });
      soundEngine.playSuccess();
      advanceTurn();
    }
    emitHud();
  }

  function advanceTurn(): void {
    const p = players[turnIndex];
    if (!results.has(p.id)) {
      const found = nextNum - 1;
      results.set(p.id, { score: found * 10, label: `${found}/9 números` });
    }
    if (turnIndex + 1 >= players.length) {
      completeGame();
      return;
    }
    startTurn(turnIndex + 1, players.length > 1);
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: `Siguiente: ${Math.min(nextNum, 9)}`,
      scores: players.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: pl.id === p?.id ? `${nextNum - 1}/9` : results.has(pl.id) ? `${results.get(pl.id)?.score}` : '—',
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    return rankResults(
      players.map((p) => {
        const r = results.get(p.id);
        return { playerId: p.id, playerName: p.name, score: r?.score ?? 0, metricLabel: r?.label ?? '0/9 números', isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, 'Toca del 1 al 9 lo más rápido que puedas');
      return;
    }

    const p = players[turnIndex];
    drawBadge(ctx, `${p.avatar} ${p.name} · Busca el #${Math.min(nextNum, 9)}`, width / 2, 42, p.color, '#fffdf7', sketchFont(16, 700));

    const side = Math.min(width - 48, height - 110, 380);
    const gap = 14;
    const cell = (side - gap * 2) / 3;
    const sx = (width - side) / 2;
    const sy = 76 + (height - 96 - side) / 2;

    cells.forEach((c, i) => {
      c.x = sx + (i % 3) * (cell + gap);
      c.y = sy + Math.floor(i / 3) * (cell + gap);
      c.w = cell;
      c.h = cell;
      drawSketchRect(ctx, c.x, c.y, c.w, c.h, 18, {
        fill: c.done ? '#bbf7d0' : SKETCH_PALETTE.paperCard,
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 3,
        shadowOffset: c.done ? 1 : 4,
      });
      drawTextCentered(ctx, String(c.num), c.x + cell / 2, c.y + cell / 2, sketchFont(Math.round(cell * 0.44), 700), c.done ? '#15803d' : SKETCH_PALETTE.ink);
    });
    particles.draw(ctx);
  }

  return {
    id: ORDENA_NUMEROS_METADATA.id,
    name: ORDENA_NUMEROS_METADATA.name,
    duration: DURATION,
    metadata: ORDENA_NUMEROS_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      results = new Map();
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
      if (event.type === 'pointer_down') {
        const px = event.x * lastW;
        const py = event.y * lastH;
        for (const c of cells) {
          if (!c.done && px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h) {
            pressNumber(c.num);
            return;
          }
        }
      } else if (event.type === 'key_down' && /^[1-9]$/.test(event.key ?? '')) {
        pressNumber(parseInt(event.key!, 10));
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (timer <= 0) {
          timer = 0;
          advanceTurn();
          return;
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      return computeResults();
    },

    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
