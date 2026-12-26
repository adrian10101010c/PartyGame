import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchRect,
  drawTextCentered,
  ensureCanvas,
  sketchFont,
  syncCanvasSize,
} from '../core/canvasUtils';
import { buildDuelHeats } from '../core/heats';
import { DualJoystickController, getSafeArenaRect } from '../core/virtualJoystick';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const PINTA_ISLA_METADATA: MinigameMetadata = {
  id: 'pinta-la-isla',
  name: 'Pinta la Isla',
  category: 'mario_party',
  tag: 'Territorio',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Recorre el tablero pintando casillas con tu acuarela y robando las del rival. ¡Gana quien domine más mapa!',
  controlsTouch: 'Joystick de tu lado para pintar casillas',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🖌️',
  accentColor: '#f43f5e',
};

const DURATION = 30;
const COLS = 10;
const ROWS = 7;

interface Painter {
  player: PlayerContext;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  pointerId: number | null;
}

export function createPintaLaIsla(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let painters: [Painter, Painter] = [] as unknown as [Painter, Painter];
  let grid: number[] = []; // -1 libre, 0 p0, 1 p1
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let board = { x: 24, y: 50, w: 752, h: 420 };
  let lastW = 800;
  let lastH = 500;
  let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    painters = [
      { player: p[0], x: 0.15, y: 0.5, targetX: null, targetY: null, pointerId: null },
      { player: p[1], x: 0.85, y: 0.5, targetX: null, targetY: null, pointerId: null },
    ];
    grid = Array(COLS * ROWS).fill(-1);
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function countTiles(side: 0 | 1): number {
    return grid.filter((v) => v === side).length;
  }

  function saveHeatScores(): void {
    scoreMap.set(painters[0].player.id, countTiles(0));
    scoreMap.set(painters[1].player.id, countTiles(1));
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Pinta más casillas!',
      scores: [
        { playerId: painters[0].player.id, name: painters[0].player.name, color: painters[0].player.color, value: `${countTiles(0)}` },
        { playerId: painters[1].player.id, name: painters[1].player.name, color: painters[1].player.color, value: `${countTiles(1)}` },
      ],
    });
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = scoreMap.get(p.id) ?? 0;
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} casillas`, isBot: p.isBot };
    });
    return rankResults(entries, { excludeBotsWhenMultiHuman: true });
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    phase = 'done';
    saveHeatScores();
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🖌️', '#f43f5e', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    const maxW = Math.min(safe.w - 16, 660);
    const maxH = safe.h - 46;
    const cw = Math.min(maxW / COLS, maxH / ROWS);
    const bw = cw * COLS;
    const bh = cw * ROWS;
    board = { x: safe.x + (safe.w - bw) / 2, y: safe.y + 36 + (safe.h - 38 - bh) / 2, w: bw, h: bh };
    drawSketchRect(ctx, board.x - 8, board.y - 8, board.w + 16, board.h + 16, 20, { fill: SKETCH_PALETTE.paperCard, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5 });

    const ch = cw;
    for (let i = 0; i < grid.length; i++) {
      const cx = board.x + (i % COLS) * cw;
      const cy = board.y + Math.floor(i / COLS) * ch;
      const owner = grid[i];
      ctx.fillStyle = owner === 0 ? painters[0].player.color : owner === 1 ? painters[1].player.color : '#fdf6e3';
      ctx.globalAlpha = owner === -1 ? 1 : 0.72;
      ctx.fillRect(cx + 1.5, cy + 1.5, cw - 3, ch - 3);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(30,41,59,0.22)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx + 1.5, cy + 1.5, cw - 3, ch - 3);
    }

    painters.forEach((pt) => {
      const px = board.x + pt.x * board.w;
      const py = board.y + pt.y * board.h;
      drawSketchCircle(ctx, px, py, 20, { fill: pt.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, pt.player.avatar, px, py + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${painters[0].player.avatar} ${countTiles(0)}  vs  ${countTiles(1)} ${painters[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.goldWash, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [painters[0].player, painters[1].player]);
  }

  return {
    id: PINTA_ISLA_METADATA.id,
    name: PINTA_ISLA_METADATA.name,
    duration: DURATION,
    metadata: PINTA_ISLA_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      finished = false;
      hudAccum = 0;
      particles.clear();
      setupHeat(0, false);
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
      if (event.type === 'key_down') keys.add(event.key ?? '');
      else if (event.type === 'key_up') keys.delete(event.key ?? '');
      else joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        const speed = 0.56;
        painters.forEach((pt, idx) => {
          if (pt.player.isBot) {
            // Buscar casilla no propia
            let tx = pt.x;
            let ty = pt.y;
            let bestD = Infinity;
            for (let i = 0; i < grid.length; i++) {
              if (grid[i] === idx) continue;
              const cx = (i % COLS + 0.5) / COLS;
              const cy = (Math.floor(i / COLS) + 0.5) / ROWS;
              const d = Math.hypot(cx - pt.x, cy - pt.y);
              if (d < bestD) { bestD = d; tx = cx; ty = cy; }
            }
            const d = Math.hypot(tx - pt.x, ty - pt.y);
            if (d > 0.01) {
              pt.x += ((tx - pt.x) / d) * speed * 0.65 * dt;
              pt.y += ((ty - pt.y) / d) * speed * 0.65 * dt;
            }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            if (Math.hypot(v.vx, v.vy) > 0.01) {
              pt.x += v.vx * speed * dt;
              pt.y += v.vy * speed * dt;
            }
          }
          pt.x = Math.min(0.97, Math.max(0.03, pt.x));
          pt.y = Math.min(0.97, Math.max(0.03, pt.y));
          const col = Math.min(COLS - 1, Math.floor(pt.x * COLS));
          const row = Math.min(ROWS - 1, Math.floor(pt.y * ROWS));
          const cellIdx = row * COLS + col;
          if (grid[cellIdx] !== idx) {
            grid[cellIdx] = idx;
            saveHeatScores();
            if (!pt.player.isBot) soundEngine.playTap(idx === 0 ? 1 : 3);
          }
        });

        if (timer <= 0) {
          timer = 0;
          saveHeatScores();
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          setupHeat(heatIndex + 1, true);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.12) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      saveHeatScores();
      return computeResults();
    },

    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
