import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchLine,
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

export const PESCA_METADATA: MinigameMetadata = {
  id: 'pesca-del-tesoro',
  name: 'Pesca del Tesoro',
  category: 'mario_party',
  tag: 'Estrategia',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Lanza el anzuelo oscilante para pescar cofres (+5), peces (+3) y estrellas (+2). ¡Cuidado con las anclas (−1)!',
  controlsTouch: 'Toca tu mitad para lanzar el anzuelo',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🎣',
  accentColor: '#0891b2',
};

const DURATION = 35;
interface Loot { x: number; y: number; kind: 'chest' | 'fish' | 'star' | 'anchor'; pts: number; alive: boolean }
interface Fisher {
  player: PlayerContext;
  score: number;
  angle: number;
  dir: 1 | -1;
  hookLen: number;
  state: 'swing' | 'extend' | 'retract';
  caught: Loot | null;
  loots: Loot[];
  botTimer: number;
}

function makeLoots(): Loot[] {
  const list: Loot[] = [];
  for (let i = 0; i < 6; i++) {
    const roll = Math.random();
    const kind: Loot['kind'] = roll < 0.2 ? 'chest' : roll < 0.45 ? 'fish' : roll < 0.72 ? 'star' : 'anchor';
    const pts = kind === 'chest' ? 5 : kind === 'fish' ? 3 : kind === 'star' ? 2 : -1;
    list.push({ x: 0.16 + Math.random() * 0.68, y: 0.42 + Math.random() * 0.45, kind, pts, alive: true });
  }
  return list;
}

export function createPescaDelTesoro(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let fishers: [Fisher, Fisher] = [] as unknown as [Fisher, Fisher];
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
    fishers = [
      { player: p[0], score: 0, angle: -0.7, dir: 1, hookLen: 0.08, state: 'swing', caught: null, loots: makeLoots(), botTimer: 1.5 },
      { player: p[1], score: 0, angle: 0.7, dir: -1, hookLen: 0.08, state: 'swing', caught: null, loots: makeLoots(), botTimer: 1.5 },
    ];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function cast(si: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const f = fishers[si];
    if (f.state === 'swing') {
      f.state = 'extend';
      if (!f.player.isBot) soundEngine.playTap(2);
    }
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Pesca tesoros!',
      scores: fishers.map((f) => ({ playerId: f.player.id, name: f.player.name, color: f.player.color, value: `${f.score}` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts de pesca`, isBot: p.isBot };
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
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🎣', '#0891b2', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    fishers.forEach((f, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, { fill: '#e0f2fe', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5, seed: i + 7 });
        const ox = r.x + r.w / 2;
        const oy = r.y + 82;
        drawBadge(ctx, `${f.player.avatar} ${f.player.name} · ${f.score} pts`, ox, r.y + 38, f.player.color, '#fffdf7', sketchFont(14, 700));

        for (const l of f.loots) {
          if (!l.alive || l === f.caught) continue;
          const lx = r.x + l.x * r.w;
          const ly = r.y + l.y * r.h;
          const em = l.kind === 'chest' ? '💰' : l.kind === 'fish' ? '🐠' : l.kind === 'star' ? '⭐' : '⚓';
          drawTextCentered(ctx, em, lx, ly, '30px system-ui, sans-serif', '#000');
        }

        const maxLen = Math.min(r.w, r.h) * 0.85;
        const hx = ox + Math.sin(f.angle) * (f.hookLen * maxLen);
        const hy = oy + Math.cos(f.angle) * (f.hookLen * maxLen);
        drawSketchLine(ctx, ox, oy, hx, hy, SKETCH_PALETTE.ink, 3, i + 1);
        drawTextCentered(ctx, '🪝', hx, hy, '22px system-ui, sans-serif', '#000');
        if (f.caught) {
          const em = f.caught.kind === 'chest' ? '💰' : f.caught.kind === 'fish' ? '🐠' : f.caught.kind === 'star' ? '⭐' : '⚓';
          drawTextCentered(ctx, em, hx, hy + 16, '28px system-ui, sans-serif', '#000');
        }
      });
    });
    particles.draw(ctx);
  }

  return {
    id: PESCA_METADATA.id,
    name: PESCA_METADATA.name,
    duration: DURATION,
    metadata: PESCA_METADATA,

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
      if (event.type === 'pointer_down') cast(hitSplitZone(event.x, event.y, isPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') cast(0);
        else if (k === 'l' || k === 'enter') cast(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        fishers.forEach((f, si) => {
          if (f.state === 'swing') {
            f.angle += f.dir * dt * 1.45;
            if (f.angle > 1.05) { f.angle = 1.05; f.dir = -1; }
            if (f.angle < -1.05) { f.angle = -1.05; f.dir = 1; }
            if (f.player.isBot) {
              f.botTimer -= dt;
              if (f.botTimer <= 0) {
                f.botTimer = 1.4 + Math.random() * 1.0;
                cast(si as 0 | 1);
              }
            }
          } else if (f.state === 'extend') {
            f.hookLen += dt * 0.95;
            const hx = 0.5 + Math.sin(f.angle) * (f.hookLen * 0.85);
            const hy = 0.16 + Math.cos(f.angle) * (f.hookLen * 0.85);
            for (const l of f.loots) {
              if (l.alive && Math.hypot(hx - l.x, hy - l.y) < 0.085) {
                f.caught = l;
                f.state = 'retract';
                break;
              }
            }
            if (f.hookLen >= 0.92 || hx < 0.05 || hx > 0.95 || hy > 0.95) {
              f.state = 'retract';
            }
          } else if (f.state === 'retract') {
            f.hookLen -= dt * (f.caught?.kind === 'chest' ? 0.55 : 0.95);
            if (f.hookLen <= 0.08) {
              f.hookLen = 0.08;
              if (f.caught) {
                f.caught.alive = false;
                f.score = Math.max(0, f.score + f.caught.pts);
                scoreMap.set(f.player.id, f.score);
                if (!f.player.isBot) {
                  if (f.caught.pts > 0) soundEngine.playCoin(f.caught.pts >= 5);
                  else soundEngine.playError();
                }
                f.caught = null;
                if (f.loots.filter((l) => l.alive).length <= 2) {
                  f.loots = makeLoots();
                }
              }
              f.state = 'swing';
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

    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
