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
  getSplitRects,
  hitSplitZone,
  isSplitZoneRotated,
  mapPointForSplitZone,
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

export const SUMA_EXPRES_METADATA: MinigameMetadata = {
  id: 'suma-expres',
  name: 'Suma Exprés V/F',
  category: 'mario_party',
  tag: 'Cálculo rápido',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    '¿La suma en la pizarra es correcta o falsa? El primero en acertar gana +2, fallar resta −1.',
  controlsTouch: 'Pulsa ✓ Cierto o ✗ Falso',
  controlsKeyboard: 'J1: A (✓) / D (✗) · J2: ← (✓) / → (✗)',
  icon: '🧮',
  accentColor: '#16a34a',
};

const DURATION = 15;

interface Eq { text: string; isTrue: boolean }
function makeEq(): Eq {
  const a = 2 + Math.floor(Math.random() * 14);
  const b = 2 + Math.floor(Math.random() * 12);
  const real = a + b;
  const isTrue = Math.random() < 0.5;
  const shown = isTrue ? real : real + (Math.random() < 0.5 ? 1 : -1) * (1 + Math.floor(Math.random() * 3));
  return { text: `${a} + ${b} = ${shown}`, isTrue };
}

export function createSumaExpres(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let eq: Eq = makeEq();
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let botTimer = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] { return heats[heatIndex]; }

  function answer(si: 0 | 1, guessTrue: boolean): void {
    if (finished || phase !== 'playing') return;
    const p = pair()[si];
    if (guessTrue === eq.isTrue) {
      scoreMap.set(p.id, (scoreMap.get(p.id) ?? 0) + 2);
      if (!p.isBot) soundEngine.playSuccess();
      const r = getSplitRects(lastW, lastH, 10)[si];
      particles.burst(r.x + r.w / 2, r.y + r.h / 2, '#22c55e', 12, 170);
      eq = makeEq();
      botTimer = 0;
    } else {
      scoreMap.set(p.id, Math.max(0, (scoreMap.get(p.id) ?? 0) - 1));
      if (!p.isBot) soundEngine.playError();
    }
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¿Verdadero o Falso?',
      scores: pair().map((p) => ({ playerId: p.id, name: p.name, color: p.color, value: `${scoreMap.get(p.id) ?? 0} pts` })),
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
    const { ctx, width, height, isPortrait: portrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = pair();
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🧮', '#16a34a', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    pair().forEach((p, si) => {
      const r = rects[si];
      const rotated = isSplitZoneRotated(si as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: si + 33,
        });
        const cx = r.x + r.w / 2;
        drawBadge(ctx, `${p.avatar} ${p.name} · ${scoreMap.get(p.id) ?? 0} pts`, cx, r.y + 38, p.color, '#fffdf7', sketchFont(14, 700));

        drawSketchRect(ctx, cx - Math.min(r.w - 60, 250) / 2, r.y + r.h * 0.28, Math.min(r.w - 60, 250), 86, 18, {
          fill: '#fef3c7',
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3,
          shadowOffset: 3,
        });
        drawTextCentered(ctx, eq.text, cx, r.y + r.h * 0.28 + 44, sketchFont(30, 700), SKETCH_PALETTE.ink);

        const gap = 14;
        const bw = Math.min(130, (r.w - 60 - gap) / 2);
        const bh = 68;
        const by = r.y + r.h * 0.65;
        drawSketchRect(ctx, cx - bw - gap / 2, by, bw, bh, 16, { fill: '#4ade80', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
        drawTextCentered(ctx, '✓ Cierto', cx - bw / 2 - gap / 2, by + bh / 2, sketchFont(19, 700), SKETCH_PALETTE.ink);

        drawSketchRect(ctx, cx + gap / 2, by, bw, bh, 16, { fill: '#fb7185', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
        drawTextCentered(ctx, '✗ Falso', cx + bw / 2 + gap / 2, by + bh / 2, sketchFont(19, 700), '#fffdf7');

        drawTextCentered(ctx, si === 0 ? 'A (✓) · D (✗)' : '← (✓) · → (✗)', cx, r.y + r.h - 26, sketchFont(13, 600), SKETCH_PALETTE.inkMuted);
      });
    });
    particles.draw(ctx);
  }

  return {
    id: SUMA_EXPRES_METADATA.id,
    name: SUMA_EXPRES_METADATA.name,
    duration: DURATION,
    metadata: SUMA_EXPRES_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      eq = makeEq();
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
          eq = makeEq();
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, r, isSplitZoneRotated(si, isPortrait));
        const localX = pt.x - r.x;
        answer(si, localX < r.w / 2);
      } else if (event.type === 'key_down') {
        const k = event.key ?? '';
        if (k === 'a' || k === 'A') answer(0, true);
        else if (k === 'd' || k === 'D') answer(0, false);
        else if (k === 'ArrowLeft') answer(1, true);
        else if (k === 'ArrowRight') answer(1, false);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (pair()[1].isBot) {
          botTimer += dt;
          if (botTimer >= 1.7) {
            botTimer = 0;
            answer(1, Math.random() < 0.8 ? eq.isTrue : !eq.isTrue);
          }
        }
        if (timer <= 0) {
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
