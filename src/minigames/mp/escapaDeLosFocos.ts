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
  sketchFont,
  syncCanvasSize,
} from '../../core/canvasUtils';
import { buildDuelHeats } from '../../core/heats';
import { DualJoystickController, getSafeArenaRect } from '../../core/virtualJoystick';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const ESCAPA_FOCOS_METADATA: MinigameMetadata = {
  id: 'escapa-de-los-focos',
  name: 'Escapa de los Focos',
  category: 'mario_party',
  tag: 'Sigilo / Tesoro',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Recoge monedas (+1) y gemas (+3) mientras esquivas 3 focos vigilantes. ¡Si te alumbran pierdes monedas!',
  controlsTouch: 'Joystick de tu lado para esquivar los focos',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🔦',
  accentColor: '#eab308',
};

const DURATION = 35;

interface Spot { x: number; y: number; vx: number; vy: number; r: number }
interface Thief { player: PlayerContext; x: number; y: number; score: number; hitCd: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createEscapaDeLosFocos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let thieves: [Thief, Thief] = [] as unknown as [Thief, Thief];
  let spots: Spot[] = [];
  let coins: Array<{ x: number; y: number; gem: boolean }> = [];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function spawnCoin(): void {
    coins.push({ x: 0.1 + Math.random() * 0.8, y: 0.12 + Math.random() * 0.76, gem: Math.random() < 0.28 });
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    thieves = [
      { player: p[0], x: 0.15, y: 0.5, score: 0, hitCd: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.85, y: 0.5, score: 0, hitCd: 0, pointerId: null, targetX: null, targetY: null },
    ];
    spots = [
      { x: 0.3, y: 0.3, vx: 0.24, vy: 0.18, r: 0.11 },
      { x: 0.7, y: 0.7, vx: -0.22, vy: 0.15, r: 0.11 },
      { x: 0.5, y: 0.5, vx: 0.18, vy: -0.22, r: 0.12 },
    ];
    coins = [];
    for (let i = 0; i < 6; i++) spawnCoin();
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Que no te enfoque la luz!',
      scores: thieves.map((t) => ({ playerId: t.player.id, name: t.player.name, color: t.player.color, value: `${t.score} 🪙` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} monedas`, isBot: p.isBot };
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
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width; lastH = height; lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🔦', '#eab308', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: '#cbd5e1', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    const minD = Math.min(arena.w, arena.h);
    spots.forEach((sp) => {
      drawSketchCircle(ctx, arena.x + sp.x * arena.w, arena.y + sp.y * arena.h, sp.r * minD, {
        fill: 'rgba(253, 224, 71, 0.55)',
        stroke: '#ca8a04',
        lineWidth: 2.5,
        shadowOffset: 0,
      });
    });

    coins.forEach((c) => {
      drawTextCentered(ctx, c.gem ? '💎' : '🪙', arena.x + c.x * arena.w, arena.y + c.y * arena.h, '26px system-ui, sans-serif', '#000');
    });

    thieves.forEach((t) => {
      const tx = arena.x + t.x * arena.w;
      const ty = arena.y + t.y * arena.h;
      drawSketchCircle(ctx, tx, ty, 20, { fill: t.player.color, stroke: t.hitCd > 0 ? '#ef4444' : SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, t.player.avatar, tx, ty + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${thieves[0].player.avatar} ${thieves[0].score}  ·  ${thieves[1].score} ${thieves[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [thieves[0].player, thieves[1].player]);
  }

  return {
    id: ESCAPA_FOCOS_METADATA.id,
    name: ESCAPA_FOCOS_METADATA.name,
    duration: DURATION,
    metadata: ESCAPA_FOCOS_METADATA,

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
      if (event.type === 'key_down') keys.add(event.key ?? '');
      else if (event.type === 'key_up') keys.delete(event.key ?? '');
      else joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        spots.forEach((sp) => {
          sp.x += sp.vx * dt; sp.y += sp.vy * dt;
          if (sp.x < 0.08 || sp.x > 0.92) sp.vx = -sp.vx;
          if (sp.y < 0.1 || sp.y > 0.9) sp.vy = -sp.vy;
        });
        thieves.forEach((t, idx) => {
          t.hitCd = Math.max(0, t.hitCd - dt);
          let dx = 0; let dy = 0;
          if (t.player.isBot) {
            const c = coins[0];
            if (c) { dx = c.x - t.x; dy = c.y - t.y; }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            t.x = Math.min(0.95, Math.max(0.05, t.x + (dx / len) * (t.player.isBot ? 0.34 : 0.48) * dt));
            t.y = Math.min(0.95, Math.max(0.05, t.y + (dy / len) * (t.player.isBot ? 0.34 : 0.48) * dt));
          }
          for (let i = coins.length - 1; i >= 0; i--) {
            if (Math.hypot(t.x - coins[i].x, t.y - coins[i].y) < 0.065) {
              t.score += coins[i].gem ? 3 : 1;
              scoreMap.set(t.player.id, t.score);
              if (!t.player.isBot) soundEngine.playCoin(coins[i].gem);
              coins.splice(i, 1);
              spawnCoin();
            }
          }
          if (t.hitCd <= 0 && spots.some((sp) => Math.hypot(t.x - sp.x, t.y - sp.y) < sp.r * 0.9)) {
            t.score = Math.max(0, t.score - 2);
            t.hitCd = 0.85;
            scoreMap.set(t.player.id, t.score);
            if (!t.player.isBot) soundEngine.playError();
          }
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
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
