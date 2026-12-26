import { soundEngine } from '../../core/audio';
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
} from '../../core/canvasUtils';
import { buildDuelHeats } from '../../core/heats';
import { DualJoystickController, getSafeArenaRect } from '../../core/virtualJoystick';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const BOLA_ARENA_METADATA: MinigameMetadata = {
  id: 'bola-de-arena',
  name: 'Bola de Arena Gigante',
  category: 'mario_party',
  tag: 'Física / Combate',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Mientras te mueves, haces crecer una bola gigante de arena frente a ti. ¡Lánzala para arrollar al rival (+3)!',
  controlsTouch: 'Joystick para rodar · Botón 🏐 = Lanzar',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '🏐',
  accentColor: '#d97706',
};

const DURATION = 35;

interface Thrower {
  player: PlayerContext;
  x: number; y: number;
  dirX: number; dirY: number;
  charge: number; // 0..1
  score: number;
  targetX: number | null; targetY: number | null;
  pointerId: number | null;
}

interface Ball { owner: 0 | 1; x: number; y: number; vx: number; vy: number; r: number }

export function createBolaDeArena(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let throwers: [Thrower, Thrower] = [] as unknown as [Thrower, Thrower];
  let balls: Ball[] = [];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '🏐', actionLabel: 'LANZAR' });

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    throwers = [
      { player: p[0], x: 0.2, y: 0.5, dirX: 1, dirY: 0, charge: 0.2, score: 0, targetX: null, targetY: null, pointerId: null },
      { player: p[1], x: 0.8, y: 0.5, dirX: -1, dirY: 0, charge: 0.2, score: 0, targetX: null, targetY: null, pointerId: null },
    ];
    balls = [];
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function launch(si: 0 | 1): void {
    const t = throwers[si];
    if (t.charge < 0.25) return;
    const spd = 0.72 + t.charge * 0.35;
    balls.push({ owner: si, x: t.x + t.dirX * 0.06, y: t.y + t.dirY * 0.06, vx: t.dirX * spd, vy: t.dirY * spd, r: 0.02 + t.charge * 0.045 });
    t.charge = 0;
    if (!t.player.isBot) soundEngine.playTap(3);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Haz crecer tu bola y lánzala!',
      scores: throwers.map((t) => ({ playerId: t.player.id, name: t.player.name, color: t.player.color, value: `${t.score} pts` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts`, isBot: p.isBot };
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
    lastW = width; lastH = height; lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🏐', '#d97706', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 24, { fill: 'rgba(254,243,199,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    const minD = Math.min(arena.w, arena.h);
    balls.forEach((b) => {
      drawSketchCircle(ctx, arena.x + b.x * arena.w, arena.y + b.y * arena.h, b.r * minD, { fill: '#f59e0b', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
    });

    throwers.forEach((t) => {
      const tx = arena.x + t.x * arena.w;
      const ty = arena.y + t.y * arena.h;
      if (t.charge > 0.15) {
        drawSketchCircle(ctx, tx + t.dirX * 32, ty + t.dirY * 32, (0.015 + t.charge * 0.04) * minD, { fill: '#fde68a', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 1 });
      }
      drawSketchCircle(ctx, tx, ty, 20, { fill: t.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, t.player.avatar, tx, ty + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${throwers[0].player.avatar} ${throwers[0].score}  ·  ${throwers[1].score} ${throwers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [throwers[0].player, throwers[1].player]);
  }

  return {
    id: BOLA_ARENA_METADATA.id,
    name: BOLA_ARENA_METADATA.name,
    duration: DURATION,
    metadata: BOLA_ARENA_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(pList);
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
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) { phase = 'playing'; emitHud(); }
        return;
      }
      if (event.type === 'key_down') {
        const raw = event.key ?? '';
        const k = raw.toLowerCase();
        keys.add(raw);
        if (k === ' ') launch(0);
        if (k === 'enter') launch(1);
      } else if (event.type === 'key_up') {
        keys.delete(event.key ?? '');
      } else {
        joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        throwers.forEach((t, idx) => {
          let dx = 0; let dy = 0;
          if (t.player.isBot) {
            const enemy = throwers[idx === 0 ? 1 : 0];
            if (t.charge > 0.72) {
              const ex = enemy.x - t.x; const ey = enemy.y - t.y;
              const ed = Math.hypot(ex, ey) || 1;
              t.dirX = ex / ed; t.dirY = ey / ed;
              launch(idx as 0 | 1);
            } else { dx = Math.sin(timer * 1.4); dy = Math.cos(timer * 1.1); }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) launch(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.015) {
            t.dirX = dx / len; t.dirY = dy / len;
            t.x = Math.min(0.95, Math.max(0.05, t.x + t.dirX * 0.36 * dt));
            t.y = Math.min(0.95, Math.max(0.05, t.y + t.dirY * 0.36 * dt));
            t.charge = Math.min(1, t.charge + dt * 0.42);
          }
        });

        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.x < -0.1 || b.x > 1.1 || b.y < -0.1 || b.y > 1.1) { balls.splice(i, 1); continue; }
          const enemyIdx: 0 | 1 = b.owner === 0 ? 1 : 0;
          const enemy = throwers[enemyIdx];
          if (Math.hypot(b.x - enemy.x, b.y - enemy.y) < b.r + 0.045) {
            const pts = b.r > 0.05 ? 3 : 1;
            throwers[b.owner].score += pts;
            scoreMap.set(throwers[b.owner].player.id, throwers[b.owner].score);
            soundEngine.playExplosion();
            particles.burst(arena.x + enemy.x * arena.w, arena.y + enemy.y * arena.h, '#f59e0b', 18, 220);
            balls.splice(i, 1);
            emitHud();
          }
        }

        if (timer <= 0) {
          if (heatIndex + 1 >= heats.length) { completeGame(); return; }
          setupHeat(heatIndex + 1, true);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] { finished = true; phase = 'done'; return computeResults(); },
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
