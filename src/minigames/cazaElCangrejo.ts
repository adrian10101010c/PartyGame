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

export const CAZA_CANGREJO_METADATA: MinigameMetadata = {
  id: 'caza-el-cangrejo',
  name: 'Caza el Cangrejo',
  category: 'mario_party',
  tag: 'Reflejos',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Toca los cangrejos (+1) y dorados (+3) que asoman por los hoyos de arena. ¡Evita los erizos (−2)!',
  controlsTouch: 'Toca directamente cada hoyo',
  controlsKeyboard: 'J1: Q/W/E/A/S/D · J2: U/I/O/J/K/L',
  icon: '🦀',
  accentColor: '#f97316',
};

const DURATION = 15;
const KEYS_LEFT = ['q', 'w', 'e', 'a', 's', 'd'];
const KEYS_RIGHT = ['u', 'i', 'o', 'j', 'k', 'l'];

type Critter = 'none' | 'crab' | 'gold' | 'urchin';
interface Hole {
  critter: Critter;
  timer: number;
  cx: number;
  cy: number;
  r: number;
}

interface SideState {
  player: PlayerContext;
  score: number;
  holes: Hole[];
  spawnTimer: number;
  botCooldown: number;
}

export function createCazaElCangrejo(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let sides: [SideState, SideState] = [] as unknown as [SideState, SideState];
  let scoreMap = new Map<string, number>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function makeSide(player: PlayerContext): SideState {
    return {
      player,
      score: 0,
      holes: Array.from({ length: 6 }, () => ({ critter: 'none', timer: 0, cx: 0, cy: 0, r: 28 })),
      spawnTimer: 0.3,
      botCooldown: 0.45,
    };
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    sides = [makeSide(p[0]), makeSide(p[1])];
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Atrapa cangrejos!',
      scores: sides.map((s) => ({
        playerId: s.player.id,
        name: s.player.name,
        color: s.player.color,
        value: `${s.score}`,
      })),
    });
  }

  function hitHole(sideIdx: 0 | 1, holeIdx: number): void {
    if (finished || phase !== 'playing') return;
    const s = sides[sideIdx];
    const h = s.holes[holeIdx];
    if (!h || h.critter === 'none') return;

    const zone = getSplitRects(lastW, lastH, 10)[sideIdx];
    const pPt = mapPointForSplitZone(h.cx, h.cy, zone, isSplitZoneRotated(sideIdx, isPortrait));
    if (h.critter === 'crab') {
      s.score += 1;
      if (!s.player.isBot) soundEngine.playTap(2);
      particles.burst(pPt.x, pPt.y, '#fb923c', 10, 150);
    } else if (h.critter === 'gold') {
      s.score += 3;
      if (!s.player.isBot) soundEngine.playCoin(true);
      particles.burst(pPt.x, pPt.y, '#fbbf24', 16, 200);
    } else {
      s.score = Math.max(0, s.score - 2);
      if (!s.player.isBot) soundEngine.playError();
      particles.burst(pPt.x, pPt.y, '#ef4444', 12, 160);
    }
    h.critter = 'none';
    h.timer = 0;
    scoreMap.set(s.player.id, s.score);
    emitHud();
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const sc = scoreMap.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: sc,
        metricLabel: `${sc} pt${sc === 1 ? '' : 's'}`,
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
    lastW = width;
    lastH = height;
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🦀', '#f97316', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const rects = getSplitRects(width, height, 10);
    sides.forEach((s, si) => {
      const r = rects[si];
      const rotated = isSplitZoneRotated(si as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: '#fef3c7',
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: si + 1,
        });

        drawBadge(ctx, `${s.player.avatar} ${s.player.name} · ${s.score} pts`, r.x + r.w / 2, r.y + 38, s.player.color, '#fffdf7', sketchFont(14, 700));

        const cols = 3;
        const rows = 2;
        const padX = 28;
        const padTop = 70;
        const padBot = 36;
        const cellW = (r.w - padX * 2) / cols;
        const cellH = (r.h - padTop - padBot) / rows;
        const holeR = Math.max(20, Math.min(cellW, cellH) * 0.36);

        const keys = si === 0 ? KEYS_LEFT : KEYS_RIGHT;
        s.holes.forEach((h, hi) => {
          const col = hi % cols;
          const row = Math.floor(hi / cols);
          h.cx = r.x + padX + cellW * (col + 0.5);
          h.cy = r.y + padTop + cellH * (row + 0.5);
          h.r = holeR;

          drawSketchCircle(ctx, h.cx, h.cy, holeR, {
            fill: h.critter === 'gold' ? '#fde047' : h.critter === 'urchin' ? '#fecaca' : h.critter === 'crab' ? '#fed7aa' : '#d6b98c',
            stroke: SKETCH_PALETTE.ink,
            lineWidth: 3,
            shadowOffset: 2,
          });

          const emoji = h.critter === 'crab' ? '🦀' : h.critter === 'gold' ? '👑' : h.critter === 'urchin' ? '🦔' : '';
          if (emoji) {
            drawTextCentered(ctx, emoji, h.cx, h.cy, `${Math.round(holeR * 1.1)}px system-ui, sans-serif`, SKETCH_PALETTE.ink);
          }
          drawTextCentered(ctx, keys[hi].toUpperCase(), h.cx, h.cy + holeR + 12, sketchFont(11, 700), SKETCH_PALETTE.inkMuted);
        });
      });
    });
    particles.draw(ctx);
  }

  return {
    id: CAZA_CANGREJO_METADATA.id,
    name: CAZA_CANGREJO_METADATA.name,
    duration: DURATION,
    metadata: CAZA_CANGREJO_METADATA,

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
      if (event.type === 'pointer_down') {
        const si = hitSplitZone(event.x, event.y, isPortrait);
        const zone = getSplitRects(lastW, lastH, 10)[si];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, zone, isSplitZoneRotated(si, isPortrait));
        const s = sides[si];
        for (let i = 0; i < s.holes.length; i++) {
          const h = s.holes[i];
          if (Math.hypot(pt.x - h.cx, pt.y - h.cy) <= h.r * 1.25) {
            hitHole(si, i);
            return;
          }
        }
      } else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        const li = KEYS_LEFT.indexOf(k);
        if (li >= 0) hitHole(0, li);
        const ri = KEYS_RIGHT.indexOf(k);
        if (ri >= 0) hitHole(1, ri);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        sides.forEach((s, si) => {
          s.holes.forEach((h) => {
            if (h.critter !== 'none') {
              h.timer -= dt;
              if (h.timer <= 0) h.critter = 'none';
            }
          });
          s.spawnTimer -= dt;
          if (s.spawnTimer <= 0) {
            const empties = s.holes.map((h, i) => (h.critter === 'none' ? i : -1)).filter((i) => i >= 0);
            if (empties.length > 0) {
              const pick = empties[Math.floor(Math.random() * empties.length)];
              const roll = Math.random();
              s.holes[pick].critter = roll < 0.16 ? 'gold' : roll < 0.4 ? 'urchin' : 'crab';
              s.holes[pick].timer = 0.85 + Math.random() * 0.65;
            }
            s.spawnTimer = 0.42 + Math.random() * 0.3;
          }
          if (s.player.isBot) {
            s.botCooldown -= dt;
            if (s.botCooldown <= 0) {
              const idx = s.holes.findIndex((h) => h.critter === 'crab' || h.critter === 'gold');
              if (idx >= 0) {
                hitHole(si as 0 | 1, idx);
                s.botCooldown = 0.55 + Math.random() * 0.35;
              }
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
