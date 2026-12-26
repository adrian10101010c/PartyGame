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
  getSplitRects,
  hitSplitZone,
  isSplitZoneRotated,
  sketchFont,
  syncCanvasSize,
  withSplitZoneTransform,
} from '../core/canvasUtils';
import { buildDuelHeats } from '../core/heats';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const SALTO_OLA_METADATA: MinigameMetadata = {
  id: 'salto-de-ola',
  name: 'Salto de Ola',
  category: 'mario_party',
  tag: 'Ritmo',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Salta sobre los troncos y olas que avanzan hacia tu tabla. ¡Cada obstáculo esquivado suma +1!',
  controlsTouch: 'Toca tu mitad para saltar',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🏄',
  accentColor: '#0284c7',
};

const DURATION = 15;

interface Obstacle {
  x: number; // 1 -> 0
  passed: boolean;
  hit: boolean;
  kind: 'log' | 'wave';
}

interface SurferLane {
  player: PlayerContext;
  y: number;
  vy: number;
  stun: number;
  score: number;
  obstacles: Obstacle[];
  spawnTimer: number;
}

export function createSaltoDeOla(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let lanes: [SurferLane, SurferLane] = [] as unknown as [SurferLane, SurferLane];
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function makeLane(player: PlayerContext): SurferLane {
    return { player, y: 0, vy: 0, stun: 0, score: 0, obstacles: [], spawnTimer: 0.9 };
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    lanes = [makeLane(p[0]), makeLane(p[1])];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function jump(si: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const l = lanes[si];
    if (l.y === 0 && l.stun <= 0) {
      l.vy = 2.6;
      if (!l.player.isBot) soundEngine.playTap(si === 0 ? 1 : 3);
    }
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Salta!',
      scores: lanes.map((l) => ({ playerId: l.player.id, name: l.player.name, color: l.player.color, value: `${l.score}` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} saltos`, isBot: p.isBot };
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
    const { ctx, width, height, isPortrait: portrait } = syncCanvasSize(canvas);
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🏄', '#0284c7', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    lanes.forEach((l, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: '#e0f2fe',
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 12,
        });

        const groundY = r.y + r.h * 0.72;
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(r.x + 13, groundY, r.w - 26, r.y + r.h - 13 - groundY);
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(r.x + 13, groundY);
        ctx.lineTo(r.x + r.w - 13, groundY);
        ctx.stroke();

        drawBadge(ctx, `${l.player.avatar} ${l.player.name} · ${l.score}`, r.x + r.w / 2, r.y + 38, l.player.color, '#fffdf7', sketchFont(14, 700));

        const px = r.x + r.w * 0.24;
        const py = groundY - 22 - l.y * (r.h * 0.32);
        ctx.save();
        if (l.stun > 0) ctx.globalAlpha = 0.5;
        drawSketchCircle(ctx, px, py, 20, { fill: l.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
        drawTextCentered(ctx, l.player.avatar, px, py + 1, '22px system-ui, sans-serif', '#fff');
        ctx.restore();

        for (const ob of l.obstacles) {
          const ox = r.x + 28 + ob.x * (r.w - 56);
          const oy = groundY - 16;
          drawTextCentered(ctx, ob.kind === 'log' ? '🪵' : '🌊', ox, oy, '30px system-ui, sans-serif', '#fff');
        }

        drawTextCentered(ctx, i === 0 ? 'Toca · A / Espacio' : 'Toca · L / Enter', r.x + r.w / 2, r.y + r.h - 24, sketchFont(13, 600), SKETCH_PALETTE.ink);
      });
    });
    particles.draw(ctx);
  }

  return {
    id: SALTO_OLA_METADATA.id,
    name: SALTO_OLA_METADATA.name,
    duration: DURATION,
    metadata: SALTO_OLA_METADATA,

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
      if (event.type === 'pointer_down') jump(hitSplitZone(event.x, event.y, isPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') jump(0);
        else if (k === 'l' || k === 'enter') jump(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        lanes.forEach((l, si) => {
          l.stun = Math.max(0, l.stun - dt);
          if (l.y > 0 || l.vy > 0) {
            l.y += l.vy * dt;
            l.vy -= 7.2 * dt;
            if (l.y <= 0) {
              l.y = 0;
              l.vy = 0;
            }
          }
          l.spawnTimer -= dt;
          if (l.spawnTimer <= 0) {
            l.obstacles.push({ x: 1.0, passed: false, hit: false, kind: Math.random() < 0.5 ? 'log' : 'wave' });
            l.spawnTimer = 1.05 + Math.random() * 0.65;
          }
          for (let i = l.obstacles.length - 1; i >= 0; i--) {
            const ob = l.obstacles[i];
            ob.x -= dt * 0.65;
            if (l.player.isBot && ob.x > 0.28 && ob.x < 0.36 && l.y === 0 && Math.random() < 0.85) {
              jump(si as 0 | 1);
            }
            if (!ob.hit && ob.x > 0.17 && ob.x < 0.28 && l.y < 0.22) {
              ob.hit = true;
              l.stun = 0.45;
              if (!l.player.isBot) soundEngine.playError();
            } else if (!ob.passed && !ob.hit && ob.x < 0.14) {
              ob.passed = true;
              l.score += 1;
              scoreMap.set(l.player.id, l.score);
              if (!l.player.isBot) soundEngine.playCoin(false);
            }
            if (ob.x < -0.1) l.obstacles.splice(i, 1);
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
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      return computeResults();
    },

    destroy() {
      finished = true;
      particles.clear();
      canvas = null;
    },
  };
}
