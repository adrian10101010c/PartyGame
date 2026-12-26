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
  getSplitRects,
  hitSplitZone,
  isSplitZoneRotated,
  mapPointForSplitZone,
  sketchFont,
  syncCanvasSize,
  withSplitZoneTransform,
} from '../../core/canvasUtils';
import { buildDuelHeats } from '../../core/heats';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const PINBALL_METADATA: MinigameMetadata = {
  id: 'pinball-tiki',
  name: 'Pinball Tiki',
  category: 'mario_party',
  tag: 'Física / Pinball',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Dos mesas de pinball gemelas con flippers, bumpers elásticos y ¡bola extra!. Gana quien sume más puntos.',
  controlsTouch: 'Toca izq / der de tu mesa para accionar flippers',
  controlsKeyboard: 'J1: A / D · J2: ← / →',
  icon: '🕹️',
  accentColor: '#a855f7',
};

const DURATION = 40;
const BUMPERS = [
  { x: 0.34, y: 0.32, r: 0.08, pts: 10 },
  { x: 0.66, y: 0.32, r: 0.08, pts: 10 },
  { x: 0.5, y: 0.5, r: 0.09, pts: 20 },
];

interface Table {
  player: PlayerContext;
  ballX: number; ballY: number;
  vx: number; vy: number;
  flipL: number; flipR: number;
  score: number;
}

export function createPinballTiki(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let tables: [Table, Table] = [] as unknown as [Table, Table];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let lastW = 800; let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function makeTable(player: PlayerContext): Table {
    return { player, ballX: 0.5, ballY: 0.2, vx: (Math.random() - 0.5) * 0.6, vy: -0.25, flipL: 0, flipR: 0, score: 0 };
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    tables = [makeTable(p[0]), makeTable(p[1])];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function flip(si: 0 | 1, side: 'L' | 'R'): void {
    const t = tables[si];
    if (side === 'L') t.flipL = 0.22;
    else t.flipR = 0.22;
    if (!t.player.isBot) soundEngine.playTap(side === 'L' ? 1 : 3);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Golpea los bumpers!',
      scores: tables.map((t) => ({ playerId: t.player.id, name: t.player.name, color: t.player.color, value: `${t.score}` })),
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
    lastW = width; lastH = height; isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🕹️', '#a855f7', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    tables.forEach((t, si) => {
      const r = rects[si];
      withSplitZoneTransform(ctx, r, isSplitZoneRotated(si as 0 | 1, isPortrait), () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, { fill: '#faf5ff', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5, seed: si + 9 });
        drawBadge(ctx, `${t.player.avatar} ${t.player.name} · ${t.score}`, r.x + r.w / 2, r.y + 34, t.player.color, '#fffdf7', sketchFont(14, 700));

        const minD = Math.min(r.w, r.h);
        BUMPERS.forEach((b) => {
          const bx = r.x + b.x * r.w; const by = r.y + b.y * r.h;
          drawSketchCircle(ctx, bx, by, b.r * minD * 0.78, { fill: b.pts >= 20 ? '#fbbf24' : '#38bdf8', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
          drawTextCentered(ctx, `+${b.pts}`, bx, by + 1, sketchFont(12, 700), SKETCH_PALETTE.ink);
        });

        // Flippers
        const fy = r.y + r.h * 0.86;
        drawSketchRect(ctx, r.x + r.w * 0.14, fy - (t.flipL > 0 ? 14 : 4), r.w * 0.3, 14, 7, { fill: t.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 1 });
        drawSketchRect(ctx, r.x + r.w * 0.56, fy - (t.flipR > 0 ? 14 : 4), r.w * 0.3, 14, 7, { fill: t.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 1 });

        // Bola
        drawSketchCircle(ctx, r.x + t.ballX * r.w, r.y + t.ballY * r.h, 11, { fill: '#ef4444', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 2 });
      });
    });
    particles.draw(ctx);
  }

  return {
    id: PINBALL_METADATA.id,
    name: PINBALL_METADATA.name,
    duration: DURATION,
    metadata: PINBALL_METADATA,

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
      if (event.type === 'pointer_down') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, r, isSplitZoneRotated(si, isPortrait));
        flip(si, pt.x - r.x < r.w / 2 ? 'L' : 'R');
      } else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a') flip(0, 'L');
        else if (k === 'd') flip(0, 'R');
        else if (k === 'arrowleft') flip(1, 'L');
        else if (k === 'arrowright') flip(1, 'R');
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        tables.forEach((t, si) => {
          t.flipL = Math.max(0, t.flipL - dt);
          t.flipR = Math.max(0, t.flipR - dt);
          t.vy += 1.05 * dt;
          t.ballX += t.vx * dt; t.ballY += t.vy * dt;

          if (t.ballX < 0.08) { t.ballX = 0.08; t.vx = Math.abs(t.vx) * 0.92; }
          if (t.ballX > 0.92) { t.ballX = 0.92; t.vx = -Math.abs(t.vx) * 0.92; }
          if (t.ballY < 0.12) { t.ballY = 0.12; t.vy = Math.abs(t.vy) * 0.92; }

          BUMPERS.forEach((b) => {
            const dx = t.ballX - b.x; const dy = t.ballY - b.y;
            const d = Math.hypot(dx, dy);
            if (d < b.r + 0.03 && d > 0.001) {
              t.vx = (dx / d) * 0.72;
              t.vy = (dy / d) * 0.72;
              t.ballX = b.x + (dx / d) * (b.r + 0.032);
              t.ballY = b.y + (dy / d) * (b.r + 0.032);
              t.score += b.pts;
              scoreMap.set(t.player.id, t.score);
              if (!t.player.isBot) soundEngine.playCoin(b.pts >= 20);
            }
          });

          if (t.player.isBot && t.ballY > 0.76 && t.ballY < 0.9) {
            flip(si as 0 | 1, t.ballX < 0.5 ? 'L' : 'R');
          }

          if (t.ballY >= 0.82 && t.ballY <= 0.9) {
            if (t.ballX < 0.48 && t.flipL > 0) { t.vy = -1.08; t.vx = (t.ballX - 0.3) * 1.4; t.score += 5; }
            else if (t.ballX >= 0.52 && t.flipR > 0) { t.vy = -1.08; t.vx = (t.ballX - 0.7) * 1.4; t.score += 5; }
          }

          if (t.ballY > 0.98) {
            t.ballX = 0.5; t.ballY = 0.2; t.vx = (Math.random() - 0.5) * 0.6; t.vy = -0.2;
          }
          scoreMap.set(t.player.id, t.score);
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
    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
