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

export const CRUCE_RIO_METADATA: MinigameMetadata = {
  id: 'cruce-del-rio',
  name: 'Cruce del Río Salvaje',
  category: 'mario_party',
  tag: 'Timing / Frogger',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Cruza 5 carriles saltando sobre troncos y esquivando lanchas piratas para robar la corona (+5) y volver.',
  controlsTouch: 'Joystick de tu lado para cruzar el río',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🐊',
  accentColor: '#10b981',
};

const DURATION = 40;
interface LaneLog { lane: number; x: number; w: number; vx: number; kind: 'log' | 'boat' }
interface Crosser { player: PlayerContext; x: number; y: number; carrying: boolean; score: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createCruceDelRio(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let crossers: [Crosser, Crosser] = [] as unknown as [Crosser, Crosser];
  let obstacles: LaneLog[] = [];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function buildObstacles(): void {
    obstacles = [];
    for (let l = 0; l < 5; l++) {
      const dir = l % 2 === 0 ? 1 : -1;
      const count = 2;
      for (let i = 0; i < count; i++) {
        obstacles.push({ lane: l, x: (i + 0.5) / count, w: 0.16, vx: dir * (0.2 + l * 0.03), kind: l % 2 === 0 ? 'boat' : 'log' });
      }
    }
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    crossers = [
      { player: p[0], x: 0.3, y: 0.92, carrying: false, score: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.7, y: 0.92, carrying: false, score: 0, pointerId: null, targetX: null, targetY: null },
    ];
    buildObstacles();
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
      statusText: '¡Cruza el río!',
      scores: crossers.map((c) => ({ playerId: c.player.id, name: c.player.name, color: c.player.color, value: `${c.score} 👑` })),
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

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🐊', '#10b981', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: '#bae6fd', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    // Islas segura arriba y abajo
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(arena.x + 3, arena.y + 3, arena.w - 6, arena.h * 0.14);
    ctx.fillRect(arena.x + 3, arena.y + arena.h * 0.86, arena.w - 6, arena.h * 0.14 - 3);
    drawTextCentered(ctx, '👑  👑  👑', arena.x + arena.w / 2, arena.y + arena.h * 0.08, '28px system-ui, sans-serif', '#000');

    obstacles.forEach((ob) => {
      const ly = arena.y + (0.2 + ob.lane * 0.13) * arena.h;
      const ox = arena.x + ob.x * arena.w;
      const ow = ob.w * arena.w;
      drawSketchRect(ctx, ox - ow / 2, ly - 16, ow, 32, 10, {
        fill: ob.kind === 'boat' ? '#ef4444' : '#92400e',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.5,
        shadowOffset: 2,
      });
      drawTextCentered(ctx, ob.kind === 'boat' ? '🚤' : '🪵', ox, ly, '20px system-ui, sans-serif', '#fff');
    });

    crossers.forEach((c) => {
      const cx = arena.x + c.x * arena.w;
      const cy = arena.y + c.y * arena.h;
      drawSketchCircle(ctx, cx, cy, 20, { fill: c.player.color, stroke: c.carrying ? '#fbbf24' : SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, c.carrying ? '👑' : c.player.avatar, cx, cy + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${crossers[0].player.avatar} ${crossers[0].score}  ·  ${crossers[1].score} ${crossers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [crossers[0].player, crossers[1].player]);
  }

  return {
    id: CRUCE_RIO_METADATA.id,
    name: CRUCE_RIO_METADATA.name,
    duration: DURATION,
    metadata: CRUCE_RIO_METADATA,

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
      if (event.type === 'key_down') keys.add(event.key ?? '');
      else if (event.type === 'key_up') keys.delete(event.key ?? '');
      else joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        obstacles.forEach((ob) => {
          ob.x += ob.vx * dt;
          if (ob.x > 1.15) ob.x = -0.15;
          if (ob.x < -0.15) ob.x = 1.15;
        });
        crossers.forEach((c, idx) => {
          let dx = 0; let dy = 0;
          if (c.player.isBot) {
            dy = c.carrying ? 1 : -1;
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            c.x = Math.min(0.95, Math.max(0.05, c.x + (dx / len) * (c.player.isBot ? 0.2 : 0.42) * dt));
            c.y = Math.min(0.95, Math.max(0.05, c.y + (dy / len) * (c.player.isBot ? 0.2 : 0.42) * dt));
          }
          obstacles.forEach((ob) => {
            const ly = 0.2 + ob.lane * 0.13;
            if (Math.abs(c.y - ly) < 0.05 && Math.abs(c.x - ob.x) < ob.w * 0.52) {
              if (ob.kind === 'boat') {
                c.y = c.carrying ? 0.12 : 0.92;
                if (!c.player.isBot) soundEngine.playError();
              } else {
                c.x = Math.min(0.95, Math.max(0.05, c.x + ob.vx * dt * 0.6));
              }
            }
          });
          if (!c.carrying && c.y <= 0.13) {
            c.carrying = true;
            c.score += 2;
            scoreMap.set(c.player.id, c.score);
            if (!c.player.isBot) soundEngine.playCoin(true);
          } else if (c.carrying && c.y >= 0.88) {
            c.carrying = false;
            c.score += 3;
            scoreMap.set(c.player.id, c.score);
            if (!c.player.isBot) soundEngine.playSuccess();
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
