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

export const DUELO_FLECHAS_METADATA: MinigameMetadata = {
  id: 'duelo-de-flechas',
  name: 'Duelo de Flechas',
  category: 'mario_party',
  tag: 'Reacción',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Pulsa la dirección de la flecha verde. ¡Si la flecha es ROJA, pulsa la dirección CONTRARIA!',
  controlsTouch: 'Toca la flecha en tu pad táctil',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🧭',
  accentColor: '#0ea5e9',
};

const DURATION = 15;
type Dir = 0 | 1 | 2 | 3; // 0:up, 1:left, 2:down, 3:right
const DIR_EMOJI = ['⬆️', '⬅️', '⬇️', '➡️'];
const OPPOSITE: Dir[] = [2, 3, 0, 1];

interface Btn { dir: Dir; x: number; y: number; w: number; h: number }

export function createDueloDeFlechas(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let currentDir: Dir = 0;
  let inverted = false;
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let botTimer = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let pads: [Btn[], Btn[]] = [[], []];
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function nextArrow(): void {
    currentDir = Math.floor(Math.random() * 4) as Dir;
    inverted = Math.random() < 0.38;
    botTimer = 0;
  }

  function answer(si: 0 | 1, dir: Dir): void {
    if (finished || phase !== 'playing') return;
    const target = inverted ? OPPOSITE[currentDir] : currentDir;
    const p = pair()[si];
    if (dir === target) {
      scoreMap.set(p.id, (scoreMap.get(p.id) ?? 0) + 1);
      if (!p.isBot) soundEngine.playSuccess();
      if (canvas) {
        const r = getSplitRects(lastW, lastH, 10)[si];
        particles.burst(r.x + r.w / 2, r.y + r.h / 2, '#22c55e', 12, 160);
      }
      nextArrow();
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
      statusText: inverted ? '¡ROJA = CONTRARIA!' : '¡VERDE = IGUAL!',
      scores: pair().map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: `${scoreMap.get(p.id) ?? 0}`,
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
      const s = scoreMap.get(p.id) ?? 0;
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} aciertos`, isBot: p.isBot };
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
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🧭', '#0ea5e9', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    pads = [[], []];
    pair().forEach((p, si) => {
      const r = rects[si];
      const rotated = isSplitZoneRotated(si as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: si + 3,
        });

        const cx = r.x + r.w / 2;
        drawBadge(ctx, `${p.avatar} ${p.name} · ${scoreMap.get(p.id) ?? 0}`, cx, r.y + 38, p.color, '#fffdf7', sketchFont(14, 700));

        // Flecha objetivo
        drawSketchRect(ctx, cx - 54, r.y + 68, 108, 78, 18, {
          fill: inverted ? '#fecaca' : '#bbf7d0',
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3,
          shadowOffset: 3,
        });
        drawTextCentered(ctx, DIR_EMOJI[currentDir], cx, r.y + 102, '42px system-ui, sans-serif', SKETCH_PALETTE.ink);
        drawTextCentered(ctx, inverted ? '¡AL REVÉS!' : '¡IGUAL!', cx, r.y + 132, sketchFont(12, 700), inverted ? '#be123c' : '#166534');

        // Cruceta táctil
        const btnSize = Math.max(46, Math.min(68, (r.w - 80) / 3));
        const padCy = r.y + r.h - btnSize * 1.4 - 24;
        const layout: Array<{ dir: Dir; dx: number; dy: number }> = [
          { dir: 0, dx: 0, dy: -btnSize * 0.9 },
          { dir: 1, dx: -btnSize * 1.1, dy: 0 },
          { dir: 2, dx: 0, dy: btnSize * 0.15 },
          { dir: 3, dx: btnSize * 1.1, dy: 0 },
        ];
        for (const it of layout) {
          const bx = cx + it.dx - btnSize / 2;
          const by = padCy + it.dy - btnSize * 0.42;
          const bh = btnSize * 0.84;
          pads[si].push({ dir: it.dir, x: bx, y: by, w: btnSize, h: bh });
          drawSketchRect(ctx, bx, by, btnSize, bh, 12, { fill: '#f6ebd1', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 2.5 });
          drawTextCentered(ctx, DIR_EMOJI[it.dir], bx + btnSize / 2, by + bh / 2, '24px system-ui, sans-serif', SKETCH_PALETTE.ink);
        }
      });
    });
    particles.draw(ctx);
  }

  return {
    id: DUELO_FLECHAS_METADATA.id,
    name: DUELO_FLECHAS_METADATA.name,
    duration: DURATION,
    metadata: DUELO_FLECHAS_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      timer = DURATION;
      phase = 'playing';
      finished = false;
      hudAccum = 0;
      particles.clear();
      nextArrow();
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing';
          timer = DURATION;
          nextArrow();
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, r, isSplitZoneRotated(si, isPortrait));
        for (const b of pads[si]) {
          if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
            answer(si, b.dir);
            return;
          }
        }
      } else if (event.type === 'key_down') {
        const k = event.key ?? '';
        if (k === 'w' || k === 'W') answer(0, 0);
        else if (k === 'a' || k === 'A') answer(0, 1);
        else if (k === 's' || k === 'S') answer(0, 2);
        else if (k === 'd' || k === 'D') answer(0, 3);
        else if (k === 'ArrowUp') answer(1, 0);
        else if (k === 'ArrowLeft') answer(1, 1);
        else if (k === 'ArrowDown') answer(1, 2);
        else if (k === 'ArrowRight') answer(1, 3);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (pair()[1].isBot) {
          botTimer += dt;
          if (botTimer >= 1.25) {
            botTimer = 0;
            answer(1, inverted ? OPPOSITE[currentDir] : currentDir);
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
