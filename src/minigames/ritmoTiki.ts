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

export const RITMO_TIKI_METADATA: MinigameMetadata = {
  id: 'ritmo-tiki',
  name: 'Ritmo Tiki',
  category: 'mario_party',
  tag: 'Ritmo',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Toca el tambor cuando la nota musical pase justo por el aro dorado (+3 Perfecto, +1 Bien).',
  controlsTouch: 'Toca tu mitad al compás',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🥁',
  accentColor: '#d946ef',
};

const DURATION = 15;
interface Note { y: number; hit: boolean }
interface Lane { player: PlayerContext; score: number; notes: Note[]; spawnTimer: number; flash: string; flashTimer: number }

export function createRitmoTiki(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let lanes: [Lane, Lane] = [] as unknown as [Lane, Lane];
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    lanes = [
      { player: p[0], score: 0, notes: [], spawnTimer: 0.4, flash: '', flashTimer: 0 },
      { player: p[1], score: 0, notes: [], spawnTimer: 0.4, flash: '', flashTimer: 0 },
    ];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function beat(si: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const l = lanes[si];
    let best: Note | null = null;
    let bestD = Infinity;
    for (const n of l.notes) {
      if (n.hit) continue;
      const d = Math.abs(n.y - 0.8);
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best && bestD < 0.14) {
      best.hit = true;
      const pts = bestD < 0.055 ? 3 : 1;
      l.score += pts;
      l.flash = pts === 3 ? '¡PERFECTO +3!' : 'BIEN +1';
      l.flashTimer = 0.5;
      if (!l.player.isBot) soundEngine.playCoin(pts === 3);
      scoreMap.set(l.player.id, l.score);
    } else {
      l.flash = '¡DESCOMPÁS!';
      l.flashTimer = 0.4;
      if (!l.player.isBot) soundEngine.playError();
    }
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Al ritmo!',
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts de ritmo`, isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🥁', '#d946ef', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    lanes.forEach((l, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 19,
        });
        const cx = r.x + r.w / 2;
        drawBadge(ctx, `${l.player.avatar} ${l.player.name} · ${l.score}`, cx, r.y + 38, l.player.color, '#fffdf7', sketchFont(14, 700));

        const ringY = r.y + 62 + 0.8 * (r.h - 110);
        drawSketchCircle(ctx, cx, ringY, 30, { fill: '#fef3c7', stroke: '#d97706', lineWidth: 4, shadowOffset: 2 });

        for (const n of l.notes) {
          if (n.hit) continue;
          const ny = r.y + 62 + n.y * (r.h - 110);
          drawSketchCircle(ctx, cx, ny, 20, { fill: l.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
          drawTextCentered(ctx, '🎵', cx, ny + 1, '18px system-ui, sans-serif', '#fff');
        }

        if (l.flashTimer > 0) {
          drawTextCentered(ctx, l.flash, cx, r.y + 84, sketchFont(18, 700), l.flash.includes('PERFECTO') ? '#b45309' : l.flash.includes('BIEN') ? '#15803d' : '#be123c');
        }
      });
    });
    particles.draw(ctx);
  }

  return {
    id: RITMO_TIKI_METADATA.id,
    name: RITMO_TIKI_METADATA.name,
    duration: DURATION,
    metadata: RITMO_TIKI_METADATA,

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
      if (event.type === 'pointer_down') beat(hitSplitZone(event.x, event.y, isPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') beat(0);
        else if (k === 'l' || k === 'enter') beat(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        lanes.forEach((l, si) => {
          l.flashTimer = Math.max(0, l.flashTimer - dt);
          l.spawnTimer -= dt;
          if (l.spawnTimer <= 0) {
            l.notes.push({ y: 0, hit: false });
            l.spawnTimer = 0.72 + Math.random() * 0.28;
          }
          for (let i = l.notes.length - 1; i >= 0; i--) {
            const n = l.notes[i];
            n.y += dt * 0.62;
            if (l.player.isBot && !n.hit && Math.abs(n.y - 0.8) < 0.05 && Math.random() < 0.9) {
              beat(si as 0 | 1);
            }
            if (n.y > 1.1) l.notes.splice(i, 1);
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
