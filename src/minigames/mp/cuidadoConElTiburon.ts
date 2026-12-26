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

export const TIBURON_METADATA: MinigameMetadata = {
  id: 'cuidado-con-el-tiburon',
  name: '¡Cuidado con el Tiburón!',
  category: 'mario_party',
  tag: 'Supervivencia / IA',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'El tiburón embiste en línea recta. ¡Hazlo chocar contra una roca para aturdirlo y recoger sus perlas (+3)!',
  controlsTouch: 'Joystick de tu lado para esquivar al tiburón',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🦈',
  accentColor: '#0284c7',
};

const DURATION = 35;
const ROCKS = [{ x: 0.3, y: 0.32 }, { x: 0.7, y: 0.68 }, { x: 0.5, y: 0.5 }];

interface Swimmer { player: PlayerContext; x: number; y: number; score: number; invuln: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createCuidadoConElTiburon(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let swimmers: [Swimmer, Swimmer] = [] as unknown as [Swimmer, Swimmer];
  let shark = { x: 0.5, y: 0.16, vx: 0, vy: 0, stun: 0, chargeCd: 1.4 };
  let pearls: Array<{ x: number; y: number; val: number }> = [];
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

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    swimmers = [
      { player: p[0], x: 0.2, y: 0.78, score: 0, invuln: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.8, y: 0.22, score: 0, invuln: 0, pointerId: null, targetX: null, targetY: null },
    ];
    shark = { x: 0.5, y: 0.15, vx: 0, vy: 0, stun: 0, chargeCd: 1.4 };
    pearls = [{ x: 0.2, y: 0.2, val: 1 }, { x: 0.8, y: 0.8, val: 1 }];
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
      statusText: shark.stun > 0 ? '💫 ¡Aturdido! ¡Perlas!' : '🦈 ¡Esquívalo!',
      scores: swimmers.map((s) => ({ playerId: s.player.id, name: s.player.name, color: s.player.color, value: `${s.score} 🦪` })),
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
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width; lastH = height; lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🦈', '#0284c7', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: '#e0f2fe', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    ROCKS.forEach((rk) => {
      drawSketchCircle(ctx, arena.x + rk.x * arena.w, arena.y + rk.y * arena.h, 26, { fill: '#94a3b8', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
    });

    pearls.forEach((pr) => {
      drawTextCentered(ctx, pr.val >= 3 ? '🦪' : '🐚', arena.x + pr.x * arena.w, arena.y + pr.y * arena.h, '28px system-ui, sans-serif', '#000');
    });

    drawTextCentered(ctx, shark.stun > 0 ? '💫' : '🦈', arena.x + shark.x * arena.w, arena.y + shark.y * arena.h, '46px system-ui, sans-serif', '#000');

    swimmers.forEach((s) => {
      ctx.save();
      if (s.invuln > 0 && Math.floor(s.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;
      drawSketchCircle(ctx, arena.x + s.x * arena.w, arena.y + s.y * arena.h, 20, { fill: s.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, s.player.avatar, arena.x + s.x * arena.w, arena.y + s.y * arena.h + 1, '20px system-ui, sans-serif', '#fff');
      ctx.restore();
    });

    drawBadge(ctx, `${swimmers[0].player.avatar} ${swimmers[0].score}  ·  ${swimmers[1].score} ${swimmers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [swimmers[0].player, swimmers[1].player]);
  }

  return {
    id: TIBURON_METADATA.id,
    name: TIBURON_METADATA.name,
    duration: DURATION,
    metadata: TIBURON_METADATA,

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
        // IA del tiburón
        if (shark.stun > 0) {
          shark.stun -= dt;
        } else {
          shark.chargeCd -= dt;
          if (shark.chargeCd <= 0) {
            const target = swimmers[Math.hypot(swimmers[0].x - shark.x, swimmers[0].y - shark.y) < Math.hypot(swimmers[1].x - shark.x, swimmers[1].y - shark.y) ? 0 : 1];
            const dx = target.x - shark.x; const dy = target.y - shark.y;
            const d = Math.hypot(dx, dy) || 1;
            shark.vx = (dx / d) * 0.58; shark.vy = (dy / d) * 0.58;
            shark.chargeCd = 1.9;
          }
          shark.x = Math.min(0.95, Math.max(0.05, shark.x + shark.vx * dt));
          shark.y = Math.min(0.95, Math.max(0.05, shark.y + shark.vy * dt));
          if (ROCKS.some((rk) => Math.hypot(shark.x - rk.x, shark.y - rk.y) < 0.08)) {
            shark.stun = 1.6; shark.vx = -shark.vx * 0.4; shark.vy = -shark.vy * 0.4;
            soundEngine.playExplosion();
            pearls.push({ x: Math.min(0.9, Math.max(0.1, shark.x + (Math.random() - 0.5) * 0.2)), y: Math.min(0.9, Math.max(0.1, shark.y + (Math.random() - 0.5) * 0.2)), val: 3 });
          }
        }

        swimmers.forEach((s, idx) => {
          s.invuln = Math.max(0, s.invuln - dt);
          let dx = 0; let dy = 0;
          if (s.player.isBot) {
            const pr = pearls[0];
            if (pr) { dx = pr.x - s.x; dy = pr.y - s.y; }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            s.x = Math.min(0.95, Math.max(0.05, s.x + (dx / len) * 0.45 * dt));
            s.y = Math.min(0.95, Math.max(0.05, s.y + (dy / len) * 0.45 * dt));
          }
          if (shark.stun <= 0 && s.invuln <= 0 && Math.hypot(s.x - shark.x, s.y - shark.y) < 0.08) {
            s.score = Math.max(0, s.score - 2);
            s.invuln = 1.0;
            scoreMap.set(s.player.id, s.score);
            if (!s.player.isBot) soundEngine.playError();
          }
          for (let i = pearls.length - 1; i >= 0; i--) {
            if (Math.hypot(s.x - pearls[i].x, s.y - pearls[i].y) < 0.07) {
              s.score += pearls[i].val;
              scoreMap.set(s.player.id, s.score);
              if (!s.player.isBot) soundEngine.playCoin(pearls[i].val >= 3);
              pearls.splice(i, 1);
              if (pearls.length < 2) pearls.push({ x: 0.12 + Math.random() * 0.76, y: 0.12 + Math.random() * 0.76, val: 1 });
            }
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
