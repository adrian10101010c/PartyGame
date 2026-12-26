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

export const BATALLA_GLOBOS_METADATA: MinigameMetadata = {
  id: 'batalla-de-globos',
  name: 'Batalla de Globos',
  category: 'mario_party',
  tag: 'Combate / Dash',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Cada jugador arrastra una cola de 3 globos. ¡Usa el Turbo-Dash para reventar los globos del rival (+3)!',
  controlsTouch: 'Joystick de tu lado · Botón ⚡ = Dash',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '🎈',
  accentColor: '#ec4899',
};

const DURATION = 35;

interface Rider {
  player: PlayerContext;
  x: number; y: number;
  dirX: number; dirY: number;
  balloons: number;
  dashTimer: number;
  dashCd: number;
  score: number;
  invuln: number;
  tail: Array<{ x: number; y: number }>;
  pointerId: number | null;
  targetX: number | null; targetY: number | null;
}

export function createBatallaDeGlobos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let riders: [Rider, Rider] = [] as unknown as [Rider, Rider];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '⚡', actionLabel: 'DASH' });

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    riders = [
      { player: p[0], x: 0.25, y: 0.5, dirX: 1, dirY: 0, balloons: 3, dashTimer: 0, dashCd: 0, score: 0, invuln: 0, tail: [{ x: 0.2, y: 0.5 }, { x: 0.16, y: 0.5 }, { x: 0.12, y: 0.5 }], pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.75, y: 0.5, dirX: -1, dirY: 0, balloons: 3, dashTimer: 0, dashCd: 0, score: 0, invuln: 0, tail: [{ x: 0.8, y: 0.5 }, { x: 0.84, y: 0.5 }, { x: 0.88, y: 0.5 }], pointerId: null, targetX: null, targetY: null },
    ];
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function dash(si: 0 | 1): void {
    const r = riders[si];
    if (r.dashCd > 0) return;
    r.dashTimer = 0.24;
    r.dashCd = 1.1;
    if (!r.player.isBot) soundEngine.playTap(3);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Revienta la cola del rival!',
      scores: riders.map((r) => ({ playerId: r.player.id, name: r.player.name, color: r.player.color, value: `${'🎈'.repeat(r.balloons)} ${r.score}` })),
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

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🎈', '#ec4899', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 24, { fill: 'rgba(255,253,247,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    riders.forEach((r) => {
      for (let i = 0; i < r.balloons; i++) {
        const tp = r.tail[i];
        drawSketchCircle(ctx, arena.x + tp.x * arena.w, arena.y + tp.y * arena.h, 12, { fill: r.player.accentColor, stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 1 });
      }
      const rx = arena.x + r.x * arena.w;
      const ry = arena.y + r.y * arena.h;
      drawSketchCircle(ctx, rx, ry, 21, { fill: r.player.color, stroke: r.dashTimer > 0 ? '#fde047' : SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, r.player.avatar, rx, ry + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${riders[0].player.avatar} ${riders[0].score}  ·  ${riders[1].score} ${riders[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [riders[0].player, riders[1].player]);
  }

  return {
    id: BATALLA_GLOBOS_METADATA.id,
    name: BATALLA_GLOBOS_METADATA.name,
    duration: DURATION,
    metadata: BATALLA_GLOBOS_METADATA,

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
        if (k === ' ') dash(0);
        if (k === 'enter') dash(1);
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
        riders.forEach((r, idx) => {
          r.dashTimer = Math.max(0, r.dashTimer - dt);
          r.dashCd = Math.max(0, r.dashCd - dt);
          r.invuln = Math.max(0, r.invuln - dt);
          let dx = 0; let dy = 0;
          if (r.player.isBot) {
            const enemy = riders[idx === 0 ? 1 : 0];
            const tgt = enemy.tail[0];
            dx = tgt.x - r.x; dy = tgt.y - r.y;
            if (Math.hypot(dx, dy) < 0.16 && r.dashCd <= 0) dash(idx as 0 | 1);
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) dash(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            r.dirX = dx / len; r.dirY = dy / len;
            const spd = (r.dashTimer > 0 ? 0.92 : 0.44) * (r.player.isBot ? 0.72 : 1);
            r.x = Math.min(0.95, Math.max(0.05, r.x + r.dirX * spd * dt));
            r.y = Math.min(0.95, Math.max(0.05, r.y + r.dirY * spd * dt));
          }
          // Actualizar cola física
          let prevX = r.x; let prevY = r.y;
          r.tail.forEach((tp) => {
            const ddx = prevX - tp.x; const ddy = prevY - tp.y;
            const dd = Math.hypot(ddx, ddy);
            if (dd > 0.052) {
              tp.x += (ddx / dd) * (dd - 0.052);
              tp.y += (ddy / dd) * (dd - 0.052);
            }
            prevX = tp.x; prevY = tp.y;
          });
        });

        // Colisión atacante -> globos del rival
        riders.forEach((atk, ai) => {
          const def = riders[ai === 0 ? 1 : 0];
          if (def.invuln > 0) return;
          for (let i = 0; i < def.balloons; i++) {
            const tp = def.tail[i];
            if (Math.hypot(atk.x - tp.x, atk.y - tp.y) < 0.06) {
              def.balloons = Math.max(0, def.balloons - 1);
              def.invuln = 0.85;
              atk.score += 3;
              scoreMap.set(atk.player.id, atk.score);
              soundEngine.playExplosion();
              particles.burst(arena.x + tp.x * arena.w, arena.y + tp.y * arena.h, def.player.accentColor, 16, 200);
              if (def.balloons === 0) def.balloons = 3; // Reponer tras KO
              emitHud();
              break;
            }
          }
        });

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
