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

export const ATRAPA_FRUTA_METADATA: MinigameMetadata = {
  id: 'atrapa-la-fruta',
  name: 'Atrapa la Fruta',
  category: 'mario_party',
  tag: 'Reflejos',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Desliza tu cesta para recoger frutas (+1) y estrellas (+3) mientras esquivas las botas viejas (−2).',
  controlsTouch: 'Arrastra o toca hacia donde mover tu cesta',
  controlsKeyboard: 'J1: A / D · J2: ← / →',
  icon: '🍍',
  accentColor: '#ea580c',
};

const DURATION = 15;
interface Drop { x: number; y: number; kind: 'fruit' | 'star' | 'boot'; speed: number }
interface Lane {
  player: PlayerContext;
  basketX: number;
  score: number;
  drops: Drop[];
  spawnTimer: number;
  pointerId: number | null;
}

export function createAtrapaLaFruta(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let lanes: [Lane, Lane] = [] as unknown as [Lane, Lane];
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    lanes = [
      { player: p[0], basketX: 0.5, score: 0, drops: [], spawnTimer: 0.3, pointerId: null },
      { player: p[1], basketX: 0.5, score: 0, drops: [], spawnTimer: 0.3, pointerId: null },
    ];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Atrapa fruta!',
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🍍', '#ea580c', `Manga ${heatIndex + 1}/${heats.length}`);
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
          seed: i + 6,
        });
        drawBadge(ctx, `${l.player.avatar} ${l.player.name} · ${l.score}`, r.x + r.w / 2, r.y + 38, l.player.color, '#fffdf7', sketchFont(14, 700));

        for (const d of l.drops) {
          const dx = r.x + 28 + d.x * (r.w - 56);
          const dy = r.y + 62 + d.y * (r.h - 110);
          const em = d.kind === 'fruit' ? '🍍' : d.kind === 'star' ? '⭐' : '🥾';
          drawTextCentered(ctx, em, dx, dy, '28px system-ui, sans-serif', '#000');
        }

        const bx = r.x + 28 + l.basketX * (r.w - 56);
        const by = r.y + r.h - 46;
        drawSketchRect(ctx, bx - 30, by - 14, 60, 26, 8, { fill: '#d97706', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 2 });
        drawTextCentered(ctx, '🧺', bx, by - 1, '20px system-ui, sans-serif', '#000');
      });
    });
    particles.draw(ctx);
  }

  return {
    id: ATRAPA_FRUTA_METADATA.id,
    name: ATRAPA_FRUTA_METADATA.name,
    duration: DURATION,
    metadata: ATRAPA_FRUTA_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      keys.clear();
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
      if (event.type === 'key_down') keys.add((event.key ?? '').toLowerCase());
      else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down' || event.type === 'pointer_move') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const r = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, r, isSplitZoneRotated(si, isPortrait));
        const l = lanes[si];
        if (!l.player.isBot) {
          l.basketX = Math.min(0.95, Math.max(0.05, (pt.x - r.x - 28) / Math.max(1, r.w - 56)));
        }
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        lanes.forEach((l, si) => {
          if (l.player.isBot) {
            const target = l.drops.find((d) => d.kind !== 'boot');
            if (target) {
              l.basketX += Math.sign(target.x - l.basketX) * Math.min(Math.abs(target.x - l.basketX), dt * 0.75);
            }
          } else {
            let dir = 0;
            if (si === 0) {
              if (keys.has('a')) dir -= 1;
              if (keys.has('d')) dir += 1;
            } else {
              if (keys.has('arrowleft')) dir -= 1;
              if (keys.has('arrowright')) dir += 1;
            }
            l.basketX = Math.min(0.95, Math.max(0.05, l.basketX + dir * dt * 1.1));
          }
          l.spawnTimer -= dt;
          if (l.spawnTimer <= 0) {
            const roll = Math.random();
            l.drops.push({
              x: 0.08 + Math.random() * 0.84,
              y: 0,
              kind: roll < 0.22 ? 'boot' : roll < 0.4 ? 'star' : 'fruit',
              speed: 0.55 + Math.random() * 0.25,
            });
            l.spawnTimer = 0.55 + Math.random() * 0.35;
          }
          for (let i = l.drops.length - 1; i >= 0; i--) {
            const d = l.drops[i];
            d.y += d.speed * dt;
            if (d.y >= 0.88 && d.y <= 1.0 && Math.abs(d.x - l.basketX) < 0.14) {
              if (d.kind === 'fruit') { l.score += 1; if (!l.player.isBot) soundEngine.playCoin(false); }
              else if (d.kind === 'star') { l.score += 3; if (!l.player.isBot) soundEngine.playCoin(true); }
              else { l.score = Math.max(0, l.score - 2); if (!l.player.isBot) soundEngine.playError(); }
              scoreMap.set(l.player.id, l.score);
              l.drops.splice(i, 1);
            } else if (d.y > 1.05) {
              l.drops.splice(i, 1);
            }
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

    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
