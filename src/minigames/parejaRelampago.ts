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

export const PAREJA_RELAMPAGO_METADATA: MinigameMetadata = {
  id: 'pareja-relampago',
  name: 'Pareja Relámpago',
  category: 'mario_party',
  tag: 'Percepción',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Encuentra y toca la ficha que coincide con el símbolo objetivo antes que tu rival.',
  controlsTouch: 'Toca la ficha igual al objetivo',
  controlsKeyboard: 'J1: Q/W/A/S · J2: U/I/J/K',
  icon: '🎯',
  accentColor: '#a855f7',
};

const DURATION = 15;
const SYMBOLS = ['🌺', '🐢', '🍍', '🐚', '⭐', '🐬', '🍉', '🦀'];
const K_LEFT = ['q', 'w', 'a', 's'];
const K_RIGHT = ['u', 'i', 'j', 'k'];

interface Tile { sym: string; x: number; y: number; w: number; h: number }

export function createParejaRelampago(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let targetSym = SYMBOLS[0];
  let options: string[] = [];
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let botTimer = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let tiles: [Tile[], Tile[]] = [[], []];
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function nextRound(): void {
    const shuffled = [...SYMBOLS].sort(() => Math.random() - 0.5);
    options = shuffled.slice(0, 4);
    targetSym = options[Math.floor(Math.random() * 4)];
    botTimer = 0;
  }

  function pick(si: 0 | 1, optIdx: number): void {
    if (finished || phase !== 'playing') return;
    const p = pair()[si];
    if (options[optIdx] === targetSym) {
      scoreMap.set(p.id, (scoreMap.get(p.id) ?? 0) + 1);
      if (!p.isBot) soundEngine.playCoin(true);
      const t = tiles[si][optIdx];
      if (t) {
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(t.x + t.w / 2, t.y + t.h / 2, r, isSplitZoneRotated(si, isPortrait));
        particles.burst(pt.x, pt.y, '#fbbf24', 12, 160);
      }
      nextRound();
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
      statusText: `Busca: ${targetSym}`,
      scores: pair().map((p) => ({ playerId: p.id, name: p.name, color: p.color, value: `${scoreMap.get(p.id) ?? 0}` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} parejas`, isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = pair();
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🎯', '#a855f7', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    tiles = [[], []];
    pair().forEach((p, si) => {
      const r = rects[si];
      const rotated = isSplitZoneRotated(si as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: si + 25,
        });

        const cx = r.x + r.w / 2;
        drawBadge(ctx, `${p.avatar} ${p.name} · ${scoreMap.get(p.id) ?? 0}`, cx, r.y + 38, p.color, '#fffdf7', sketchFont(14, 700));
        drawSketchRect(ctx, cx - 44, r.y + 62, 88, 66, 16, { fill: '#fef3c7', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
        drawTextCentered(ctx, targetSym, cx, r.y + 96, '38px system-ui, sans-serif', SKETCH_PALETTE.ink);

        const gridSize = Math.min(r.w - 60, r.h - 170, 220);
        const gap = 12;
        const cell = (gridSize - gap) / 2;
        const sx = cx - gridSize / 2;
        const sy = r.y + 148 + Math.max(0, (r.h - 170 - gridSize) / 2);
        const ks = si === 0 ? K_LEFT : K_RIGHT;

        options.forEach((sym, oi) => {
          const bx = sx + (oi % 2) * (cell + gap);
          const by = sy + Math.floor(oi / 2) * (cell + gap);
          tiles[si].push({ sym, x: bx, y: by, w: cell, h: cell });
          drawSketchRect(ctx, bx, by, cell, cell, 16, { fill: '#f6ebd1', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 3 });
          drawTextCentered(ctx, sym, bx + cell / 2, by + cell / 2 - 4, `${Math.max(24, Math.round(cell * 0.45))}px system-ui, sans-serif`, SKETCH_PALETTE.ink);
          drawTextCentered(ctx, ks[oi].toUpperCase(), bx + cell / 2, by + cell - 13, sketchFont(11, 700), SKETCH_PALETTE.inkMuted);
        });
      });
    });
    particles.draw(ctx);
  }

  return {
    id: PAREJA_RELAMPAGO_METADATA.id,
    name: PAREJA_RELAMPAGO_METADATA.name,
    duration: DURATION,
    metadata: PAREJA_RELAMPAGO_METADATA,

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
      nextRound();
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing';
          timer = DURATION;
          nextRound();
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, r, isSplitZoneRotated(si, isPortrait));
        tiles[si].forEach((t, oi) => {
          if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.y && pt.y <= t.y + t.h) pick(si, oi);
        });
      } else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        const li = K_LEFT.indexOf(k);
        if (li >= 0) pick(0, li);
        const ri = K_RIGHT.indexOf(k);
        if (ri >= 0) pick(1, ri);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (pair()[1].isBot) {
          botTimer += dt;
          if (botTimer >= 1.35) {
            botTimer = 0;
            const idx = options.indexOf(targetSym);
            if (idx >= 0) pick(1, idx);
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
