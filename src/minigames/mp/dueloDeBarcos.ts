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

export const DUELO_BARCOS_METADATA: MinigameMetadata = {
  id: 'duelo-de-barcos',
  name: 'Duelo de Barcos Cañoneros',
  category: 'mario_party',
  tag: 'Acción / Física',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Dispara balas de cañón que rebotan hasta 2 veces en los bordes. ¡Esquiva tras las rocas y hunde al rival!',
  controlsTouch: 'Joystick de tu lado · Botón 💥 = Disparar',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '⛵',
  accentColor: '#0284c7',
};

const DURATION = 40;

interface Ship {
  player: PlayerContext;
  x: number; y: number;
  dirX: number; dirY: number;
  cd: number;
  score: number;
  shield: number;
  triple: number;
  targetX: number | null; targetY: number | null;
  pointerId: number | null;
}

interface Bullet { owner: 0 | 1; x: number; y: number; vx: number; vy: number; bounces: number }

export function createDueloDeBarcos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let ships: [Ship, Ship] = [] as unknown as [Ship, Ship];
  let bullets: Bullet[] = [];
  let powerUp: { x: number; y: number; kind: 'shield' | 'triple' } | null = null;
  let puTimer = 4;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '💥', actionLabel: 'FUEGO' });

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    ships = [
      { player: p[0], x: 0.16, y: 0.5, dirX: 1, dirY: 0, cd: 0, score: 0, shield: 0, triple: 0, targetX: null, targetY: null, pointerId: null },
      { player: p[1], x: 0.84, y: 0.5, dirX: -1, dirY: 0, cd: 0, score: 0, shield: 0, triple: 0, targetX: null, targetY: null, pointerId: null },
    ];
    bullets = [];
    powerUp = null;
    puTimer = 4;
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function fire(si: 0 | 1): void {
    const s = ships[si];
    if (s.cd > 0) return;
    s.cd = 0.55;
    const baseAngle = Math.atan2(s.dirY, s.dirX);
    const angles = s.triple > 0 ? [baseAngle - 0.22, baseAngle, baseAngle + 0.22] : [baseAngle];
    angles.forEach((a) => {
      bullets.push({ owner: si, x: s.x + Math.cos(a) * 0.05, y: s.y + Math.sin(a) * 0.05, vx: Math.cos(a) * 0.65, vy: Math.sin(a) * 0.65, bounces: 2 });
    });
    if (!s.player.isBot) soundEngine.playTap(2);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Rebota las balas!',
      scores: ships.map((s) => ({ playerId: s.player.id, name: s.player.name, color: s.player.color, value: `${s.score} 🎯` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} impactos`, isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '⛵', '#0284c7', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 20, { fill: '#e0f2fe', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    // Roca central protectora
    drawSketchCircle(ctx, arena.x + arena.w * 0.5, arena.y + arena.h * 0.5, 28, { fill: '#94a3b8', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });

    if (powerUp) {
      drawTextCentered(ctx, powerUp.kind === 'shield' ? '🛡️' : '⚡', arena.x + powerUp.x * arena.w, arena.y + powerUp.y * arena.h, '30px system-ui, sans-serif', '#000');
    }

    bullets.forEach((b) => {
      drawSketchCircle(ctx, arena.x + b.x * arena.w, arena.y + b.y * arena.h, 7, { fill: '#1e293b', stroke: '#fde047', lineWidth: 2, shadowOffset: 0 });
    });

    ships.forEach((s) => {
      const sx = arena.x + s.x * arena.w;
      const sy = arena.y + s.y * arena.h;
      if (s.shield > 0) {
        drawSketchCircle(ctx, sx, sy, 30, { fill: 'rgba(56,189,248,0.28)', stroke: '#0284c7', lineWidth: 3, shadowOffset: 0 });
      }
      drawSketchCircle(ctx, sx, sy, 21, { fill: s.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, s.player.avatar, sx, sy + 1, '21px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${ships[0].player.avatar} ${ships[0].score}  ·  ${ships[1].score} ${ships[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [ships[0].player, ships[1].player]);
  }

  return {
    id: DUELO_BARCOS_METADATA.id,
    name: DUELO_BARCOS_METADATA.name,
    duration: DURATION,
    metadata: DUELO_BARCOS_METADATA,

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
        if (k === ' ') fire(0);
        if (k === 'enter') fire(1);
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
        puTimer -= dt;
        if (!powerUp && puTimer <= 0) {
          powerUp = { x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6, kind: Math.random() < 0.5 ? 'shield' : 'triple' };
          puTimer = 8;
        }

        ships.forEach((s, idx) => {
          s.cd = Math.max(0, s.cd - dt);
          s.shield = Math.max(0, s.shield - dt);
          s.triple = Math.max(0, s.triple - dt);
          let dx = 0; let dy = 0;
          if (s.player.isBot) {
            const enemy = ships[idx === 0 ? 1 : 0];
            s.dirX = enemy.x - s.x; s.dirY = enemy.y - s.y;
            const d = Math.hypot(s.dirX, s.dirY) || 1;
            s.dirX /= d; s.dirY /= d;
            dy = Math.sin(timer * 1.6 + idx);
            if (s.cd <= 0 && Math.random() < 0.06) fire(idx as 0 | 1);
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) fire(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            if (!s.player.isBot) { s.dirX = dx / len; s.dirY = dy / len; }
            s.x = Math.min(0.95, Math.max(0.05, s.x + (dx / len) * 0.36 * dt));
            s.y = Math.min(0.95, Math.max(0.05, s.y + (dy / len) * 0.36 * dt));
          }
          if (powerUp && Math.hypot(s.x - powerUp.x, s.y - powerUp.y) < 0.07) {
            if (powerUp.kind === 'shield') s.shield = 5;
            else s.triple = 6;
            powerUp = null;
            if (!s.player.isBot) soundEngine.playCoin(true);
          }
        });

        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.x < 0.02 || b.x > 0.98) { b.vx = -b.vx; b.bounces -= 1; }
          if (b.y < 0.02 || b.y > 0.98) { b.vy = -b.vy; b.bounces -= 1; }
          if (b.bounces < 0) { bullets.splice(i, 1); continue; }
          // Roca central
          if (Math.hypot(b.x - 0.5, b.y - 0.5) < 0.07) { b.vx = -b.vx; b.vy = -b.vy; b.bounces -= 1; }

          const targetIdx: 0 | 1 = b.owner === 0 ? 1 : 0;
          const target = ships[targetIdx];
          if (Math.hypot(b.x - target.x, b.y - target.y) < 0.055) {
            if (target.shield > 0) {
              target.shield = 0;
            } else {
              ships[b.owner].score += 1;
              scoreMap.set(ships[b.owner].player.id, ships[b.owner].score);
              soundEngine.playExplosion();
              particles.burst(arena.x + target.x * arena.w, arena.y + target.y * arena.h, '#ef4444', 18, 220);
            }
            bullets.splice(i, 1);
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
