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

export const CARRERA_ARENA_METADATA: MinigameMetadata = {
  id: 'carrera-en-la-arena',
  name: 'Carrera en la Arena',
  category: 'mario_party',
  tag: 'Habilidad',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Esquiva los muros de coral para alcanzar la bandera dorada antes que tu rival. ¡Cada bandera suma +1!',
  controlsTouch: 'Joystick de tu lado hacia la bandera',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🚩',
  accentColor: '#f59e0b',
};

const DURATION = 35;
const WALLS = [
  { x: 0.3, y: 0.2, w: 0.04, h: 0.42 },
  { x: 0.66, y: 0.38, w: 0.04, h: 0.42 },
  { x: 0.46, y: 0.42, w: 0.08, h: 0.16 },
];

interface Racer {
  player: PlayerContext;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  pointerId: number | null;
  score: number;
}

export function createCarreraEnLaArena(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let racers: [Racer, Racer] = [] as unknown as [Racer, Racer];
  let flag = { x: 0.5, y: 0.15 };
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 40, w: 752, h: 420 };
  let lastW = 800;
  let lastH = 500;
  let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function moveFlag(): void {
    const spots = [
      { x: 0.14, y: 0.16 },
      { x: 0.86, y: 0.16 },
      { x: 0.14, y: 0.84 },
      { x: 0.86, y: 0.84 },
      { x: 0.5, y: 0.14 },
      { x: 0.5, y: 0.86 },
    ];
    flag = spots[Math.floor(Math.random() * spots.length)];
  }

  function hitsWall(nx: number, ny: number): boolean {
    const r = 0.032;
    for (const w of WALLS) {
      if (nx + r > w.x && nx - r < w.x + w.w && ny + r > w.y && ny - r < w.y + w.h) {
        return true;
      }
    }
    return false;
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    racers = [
      { player: p[0], x: 0.15, y: 0.5, targetX: null, targetY: null, pointerId: null, score: 0 },
      { player: p[1], x: 0.85, y: 0.5, targetX: null, targetY: null, pointerId: null, score: 0 },
    ];
    moveFlag();
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Alcanza la bandera!',
      scores: racers.map((r) => ({ playerId: r.player.id, name: r.player.name, color: r.player.color, value: `${r.score} 🚩` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} banderas`, isBot: p.isBot };
    });
    return rankResults(entries, { excludeBotsWhenMultiHuman: true });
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
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🚩', '#f59e0b', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: 'rgba(255,253,247,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    for (const w of WALLS) {
      drawSketchRect(ctx, arena.x + w.x * arena.w, arena.y + w.y * arena.h, w.w * arena.w, w.h * arena.h, 10, { fill: '#fb7185', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
    }

    drawTextCentered(ctx, '🚩', arena.x + flag.x * arena.w, arena.y + flag.y * arena.h, '38px system-ui, sans-serif', '#000');

    racers.forEach((rc) => {
      const rx = arena.x + rc.x * arena.w;
      const ry = arena.y + rc.y * arena.h;
      drawSketchCircle(ctx, rx, ry, 20, { fill: rc.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, rc.player.avatar, rx, ry + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${racers[0].player.avatar} ${racers[0].score}  vs  ${racers[1].score} ${racers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.goldWash, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [racers[0].player, racers[1].player]);
  }

  return {
    id: CARRERA_ARENA_METADATA.id,
    name: CARRERA_ARENA_METADATA.name,
    duration: DURATION,
    metadata: CARRERA_ARENA_METADATA,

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
        const speed = 0.5;
        racers.forEach((r, idx) => {
          let dx = 0; let dy = 0;
          if (r.player.isBot) {
            dx = flag.x - r.x;
            dy = flag.y - r.y;
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            const mult = r.player.isBot ? 0.55 : 1;
            const nx = Math.min(0.95, Math.max(0.05, r.x + (dx / len) * speed * mult * dt));
            const ny = Math.min(0.95, Math.max(0.05, r.y + (dy / len) * speed * mult * dt));
            if (!hitsWall(nx, r.y)) r.x = nx;
            if (!hitsWall(r.x, ny)) r.y = ny;
          }
          if (Math.hypot(r.x - flag.x, r.y - flag.y) < 0.075) {
            r.score += 1;
            scoreMap.set(r.player.id, r.score);
            soundEngine.playCoin(true);
            particles.burst(arena.x + flag.x * arena.w, arena.y + flag.y * arena.h, '#fbbf24', 18, 210);
            moveFlag();
            emitHud();
          }
        });
        if (timer <= 0) {
          timer = 0;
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
      return computeResults();
    },

    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
