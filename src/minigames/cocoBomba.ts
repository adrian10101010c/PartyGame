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

export const COCO_BOMBA_METADATA: MinigameMetadata = {
  id: 'coco-bomba',
  name: 'Coco Bomba',
  category: 'mario_party',
  tag: 'Estrategia / Riesgo',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    '¡Pasa el coco-bomba encendido antes de que explote! Quien NO lo lleve al detonar gana +3 puntos.',
  controlsTouch: 'Joystick de tu lado para huir o perseguir',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '💣',
  accentColor: '#dc2626',
};

const DURATION = 30;
interface Fighter {
  player: PlayerContext;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  pointerId: number | null;
  score: number;
}

export function createCocoBomba(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let fighters: [Fighter, Fighter] = [] as unknown as [Fighter, Fighter];
  let holder: 0 | 1 = 0;
  let fuse = 4.2;
  let passCooldown = 0;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 46, w: 752, h: 420 };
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
    fighters = [
      { player: p[0], x: 0.25, y: 0.5, targetX: null, targetY: null, pointerId: null, score: 0 },
      { player: p[1], x: 0.75, y: 0.5, targetX: null, targetY: null, pointerId: null, score: 0 },
    ];
    holder = Math.random() < 0.5 ? 0 : 1;
    fuse = 3.5 + Math.random() * 2.5;
    passCooldown = 0.6;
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
      statusText: `💣 ${fighters[holder].player.name} (${fuse.toFixed(1)}s)`,
      scores: fighters.map((f) => ({ playerId: f.player.id, name: f.player.name, color: f.player.color, value: `${f.score} pts` })),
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
    lastW = width;
    lastH = height;
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'volcano');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '💣', '#dc2626', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 24, { fill: 'rgba(255,253,247,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    drawBadge(ctx, `💣 Mecha: ${fuse.toFixed(1)}s`, width / 2, safe.y + 16, fuse < 1.5 ? '#ef4444' : '#fbbf24', fuse < 1.5 ? '#fffdf7' : SKETCH_PALETTE.ink, sketchFont(14, 700));

    fighters.forEach((f, i) => {
      const fx = arena.x + f.x * arena.w;
      const fy = arena.y + f.y * arena.h;
      const hasBomb = holder === i;
      if (hasBomb) {
        drawSketchCircle(ctx, fx, fy, 32 + Math.sin(timer * 20) * 4, { fill: 'rgba(239,68,68,0.28)', stroke: '#ef4444', lineWidth: 3, shadowOffset: 0 });
      }
      drawSketchCircle(ctx, fx, fy, 22, { fill: f.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, f.player.avatar, fx, fy + 1, '22px system-ui, sans-serif', '#fff');
      if (hasBomb) {
        drawTextCentered(ctx, '💣', fx, fy - 30, '26px system-ui, sans-serif', '#000');
      }
    });
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [fighters[0].player, fighters[1].player]);
  }

  return {
    id: COCO_BOMBA_METADATA.id,
    name: COCO_BOMBA_METADATA.name,
    duration: DURATION,
    metadata: COCO_BOMBA_METADATA,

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
        fuse -= dt;
        passCooldown = Math.max(0, passCooldown - dt);

        fighters.forEach((f, idx) => {
          const speed = holder === idx ? 0.54 : 0.46;
          let dx = 0; let dy = 0;
          if (f.player.isBot) {
            const other = fighters[idx === 0 ? 1 : 0];
            dx = holder === idx ? other.x - f.x : f.x - other.x;
            dy = holder === idx ? other.y - f.y : f.y - other.y;
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            const mult = f.player.isBot ? 0.6 : 1;
            f.x = Math.min(0.94, Math.max(0.06, f.x + (dx / len) * speed * mult * dt));
            f.y = Math.min(0.94, Math.max(0.06, f.y + (dy / len) * speed * mult * dt));
          }
        });

        if (passCooldown <= 0 && Math.hypot(fighters[0].x - fighters[1].x, fighters[0].y - fighters[1].y) < 0.085) {
          holder = holder === 0 ? 1 : 0;
          passCooldown = 0.75;
          soundEngine.playTap(3);
        }

        if (fuse <= 0) {
          const safeIdx: 0 | 1 = holder === 0 ? 1 : 0;
          fighters[safeIdx].score += 3;
          scoreMap.set(fighters[safeIdx].player.id, fighters[safeIdx].score);
          soundEngine.playExplosion();
          const loser = fighters[holder];
          particles.burst(arena.x + loser.x * arena.w, arena.y + loser.y * arena.h, '#ef4444', 28, 250);
          fuse = 3.5 + Math.random() * 2.5;
          passCooldown = 0.7;
          holder = Math.random() < 0.5 ? 0 : 1;
          emitHud();
        }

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
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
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
