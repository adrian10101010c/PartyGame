import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchLine,
  drawSketchRect,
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

export const ROMPE_COCO_METADATA: MinigameMetadata = {
  id: 'rompe-el-coco',
  name: 'Rompe el Coco',
  category: 'mario_party',
  tag: 'Resistencia',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    '¡35 golpes para partir el coco! Golpea rápido hasta abrirlo y llevarte el bonus de tiempo.',
  controlsTouch: 'Toca el coco en tu mitad',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🥥',
  accentColor: '#92400e',
};

const DURATION = 12;
const TARGET_HITS = 35;

export function createRompeElCoco(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let hits = new Map<string, number>();
  let scoreMap = new Map<string, number>();
  let bounce: [number, number] = [0, 0];
  let timer = DURATION;
  let botTimer = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function smash(si: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const p = pair()[si];
    const next = Math.min(TARGET_HITS, (hits.get(p.id) ?? 0) + 1);
    hits.set(p.id, next);
    bounce[si] = 1;
    if (!p.isBot) soundEngine.playTap(next % 6);
    if (canvas) {
      const r = getSplitRects(syncCanvasSize(canvas).width, syncCanvasSize(canvas).height, 10)[si];
      particles.burst(r.x + r.w / 2, r.y + r.h * 0.52, '#d97706', 6, 150);
    }
    if (next >= TARGET_HITS) {
      scoreMap.set(p.id, TARGET_HITS + Math.round(timer * 5));
      const other = pair()[si === 0 ? 1 : 0];
      scoreMap.set(other.id, hits.get(other.id) ?? 0);
      soundEngine.playExplosion();
      if (heatIndex + 1 >= heats.length) {
        completeGame();
      } else {
        heatIndex += 1;
        timer = DURATION;
        phase = 'handoff';
        emitHud();
      }
    } else {
      scoreMap.set(p.id, next);
    }
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: `Meta: ${TARGET_HITS} golpes`,
      scores: pair().map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: `${hits.get(p.id) ?? 0}/${TARGET_HITS}`,
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const sc = scoreMap.get(p.id) ?? 0;
      const h = hits.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: sc,
        metricLabel: h >= TARGET_HITS ? `¡Roto! (${sc} pts)` : `${h}/${TARGET_HITS} golpes`,
        isBot: p.isBot,
      };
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = pair();
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🥥', '#92400e', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    pair().forEach((p, i) => {
      const r = rects[i];
      const h = hits.get(p.id) ?? 0;
      const pct = h / TARGET_HITS;
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 17,
        });

        const cx = r.x + r.w / 2;
        const cy = r.y + r.h * 0.52;
        drawBadge(ctx, `${p.avatar} ${p.name} · ${h}/${TARGET_HITS}`, cx, r.y + 40, p.color, '#fffdf7', sketchFont(14, 700));

        const cocoR = Math.min(r.w, r.h) * 0.24 * (1 - bounce[i] * 0.1);
        drawSketchCircle(ctx, cx, cy, cocoR, { fill: '#92400e', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 4 });
        drawSketchCircle(ctx, cx - cocoR * 0.25, cy - cocoR * 0.2, 6, { fill: '#451a03', shadowOffset: 0, lineWidth: 1.5 });
        drawSketchCircle(ctx, cx + cocoR * 0.25, cy - cocoR * 0.2, 6, { fill: '#451a03', shadowOffset: 0, lineWidth: 1.5 });
        drawSketchCircle(ctx, cx, cy + cocoR * 0.12, 6, { fill: '#451a03', shadowOffset: 0, lineWidth: 1.5 });

        if (pct > 0.2) drawSketchLine(ctx, cx, cy - cocoR, cx - 10, cy - cocoR * 0.2, '#fffdf7', 3.5, 1);
        if (pct > 0.45) drawSketchLine(ctx, cx - 10, cy - cocoR * 0.2, cx + 16, cy + cocoR * 0.25, '#fffdf7', 3.5, 2);
        if (pct > 0.7) drawSketchLine(ctx, cx + 16, cy + cocoR * 0.25, cx - 14, cy + cocoR * 0.85, '#fffdf7', 4, 3);

        const bw = Math.min(r.w - 60, 260);
        drawSketchRect(ctx, cx - bw / 2, r.y + r.h - 46, bw, 18, 9, { fill: '#f6ebd1', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 0 });
        if (pct > 0) {
          ctx.fillStyle = p.color;
          ctx.fillRect(cx - bw / 2 + 2, r.y + r.h - 44, (bw - 4) * pct, 14);
        }
      });
    });
    particles.draw(ctx);
  }

  return {
    id: ROMPE_COCO_METADATA.id,
    name: ROMPE_COCO_METADATA.name,
    duration: DURATION,
    metadata: ROMPE_COCO_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      hits = new Map(heats.flat().map((p) => [p.id, 0]));
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      timer = DURATION;
      phase = 'playing';
      finished = false;
      hudAccum = 0;
      particles.clear();
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing';
          timer = DURATION;
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down') smash(hitSplitZone(event.x, event.y, isPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') smash(0);
        else if (k === 'l' || k === 'enter') smash(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      bounce[0] = Math.max(0, bounce[0] - dt * 8);
      bounce[1] = Math.max(0, bounce[1] - dt * 8);
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (pair()[1].isBot) {
          botTimer += dt;
          if (botTimer >= 0.21 + Math.random() * 0.08) {
            botTimer = 0;
            smash(1);
          }
        }
        if (timer <= 0 && !finished) {
          timer = 0;
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          heatIndex += 1;
          timer = DURATION;
          phase = 'handoff';
          emitHud();
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.08) {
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
