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

export const FUTBOL_PLAYA_METADATA: MinigameMetadata = {
  id: 'futbol-playa-turbo',
  name: 'Fútbol Playa Turbo',
  category: 'mario_party',
  tag: 'Deportes / Física',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Cancha playera con física elástica, viento cambiante y balón dorado (x2 goles). ¡Marca más goles antes de acabar!',
  controlsTouch: 'Joystick de tu lado · Botón ⚽ = Chutar',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '⚽',
  accentColor: '#16a34a',
};

const DURATION = 40;

interface Striker { player: PlayerContext; x: number; y: number; score: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createFutbolPlaya(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let strikers: [Striker, Striker] = [] as unknown as [Striker, Striker];
  let ball = { x: 0.5, y: 0.5, vx: 0, vy: 0, golden: false };
  let wind = 0;
  let windTimer = 7;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let pitch = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '⚽', actionLabel: 'CHUT' });

  function resetKickoff(): void {
    ball = { x: 0.5, y: 0.5, vx: 0, vy: 0, golden: timer < 12 };
    strikers[0].x = 0.2; strikers[0].y = 0.5;
    strikers[1].x = 0.8; strikers[1].y = 0.5;
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    strikers = [
      { player: p[0], x: 0.2, y: 0.5, score: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.8, y: 0.5, score: 0, pointerId: null, targetX: null, targetY: null },
    ];
    wind = 0;
    timer = DURATION;
    resetKickoff();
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
      statusText: ball.golden ? '✨ ¡BALÓN DORADO x2!' : `Viento: ${wind > 0.02 ? '→' : wind < -0.02 ? '←' : '·'}`,
      scores: strikers.map((s) => ({ playerId: s.player.id, name: s.player.name, color: s.player.color, value: `${s.score} ⚽` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} gol${s === 1 ? '' : 'es'}`, isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '⚽', '#16a34a', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    pitch = { x: safe.x + 10, y: safe.y + 38, w: Math.max(80, safe.w - 20), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, pitch.x, pitch.y, pitch.w, pitch.h, 24, { fill: '#dcfce7', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    // Porterías
    ctx.fillStyle = strikers[0].player.color;
    ctx.fillRect(pitch.x - 6, pitch.y + pitch.h * 0.34, 14, pitch.h * 0.32);
    ctx.fillStyle = strikers[1].player.color;
    ctx.fillRect(pitch.x + pitch.w - 8, pitch.y + pitch.h * 0.34, 14, pitch.h * 0.32);

    // Línea central
    ctx.strokeStyle = 'rgba(30,41,59,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pitch.x + pitch.w / 2, pitch.y); ctx.lineTo(pitch.x + pitch.w / 2, pitch.y + pitch.h); ctx.stroke();

    // Balón
    drawSketchCircle(ctx, pitch.x + ball.x * pitch.w, pitch.y + ball.y * pitch.h, 15, {
      fill: ball.golden ? '#fbbf24' : '#fffdf7',
      stroke: SKETCH_PALETTE.ink,
      lineWidth: 3,
      shadowOffset: 2,
    });

    strikers.forEach((s) => {
      const sx = pitch.x + s.x * pitch.w;
      const sy = pitch.y + s.y * pitch.h;
      drawSketchCircle(ctx, sx, sy, 22, { fill: s.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, s.player.avatar, sx, sy + 1, '22px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${strikers[0].player.avatar} ${strikers[0].score}  —  ${strikers[1].score} ${strikers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [strikers[0].player, strikers[1].player]);
  }

  return {
    id: FUTBOL_PLAYA_METADATA.id,
    name: FUTBOL_PLAYA_METADATA.name,
    duration: DURATION,
    metadata: FUTBOL_PLAYA_METADATA,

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
      if (event.type === 'key_down') {
        const raw = event.key ?? '';
        const k = raw.toLowerCase();
        keys.add(raw);
        if (k === ' ') {
          const bdx = ball.x - strikers[0].x; const bdy = ball.y - strikers[0].y;
          const dist = Math.hypot(bdx, bdy);
          if (dist < 0.14 && dist > 0.001) { ball.vx = (bdx / dist) * 1.35; ball.vy = (bdy / dist) * 1.35; soundEngine.playTap(3); }
        } else if (k === 'enter') {
          const bdx = ball.x - strikers[1].x; const bdy = ball.y - strikers[1].y;
          const dist = Math.hypot(bdx, bdy);
          if (dist < 0.14 && dist > 0.001) { ball.vx = (bdx / dist) * 1.35; ball.vy = (bdy / dist) * 1.35; soundEngine.playTap(3); }
        }
      } else if (event.type === 'key_up') keys.delete(event.key ?? '');
      else joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        windTimer -= dt;
        if (windTimer <= 0) { wind = (Math.random() - 0.5) * 0.25; windTimer = 7; }
        ball.golden = timer < 12;

        strikers.forEach((s, idx) => {
          let dx = 0; let dy = 0;
          let kick = false;
          if (s.player.isBot) {
            dx = ball.x + 0.04 - s.x; dy = ball.y - s.y;
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            kick = joysticks.consumeAction(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            s.x = Math.min(0.95, Math.max(0.05, s.x + (dx / len) * (s.player.isBot ? 0.34 : 0.48) * dt));
            s.y = Math.min(0.95, Math.max(0.05, s.y + (dy / len) * (s.player.isBot ? 0.34 : 0.48) * dt));
          }
          const bdx = ball.x - s.x; const bdy = ball.y - s.y;
          const dist = Math.hypot(bdx, bdy);
          if (kick && dist < 0.14 && dist > 0.001) {
            ball.vx = (bdx / dist) * 1.35;
            ball.vy = (bdy / dist) * 1.35;
            if (!s.player.isBot) soundEngine.playTap(3);
          } else if (dist < 0.075 && dist > 0.001) {
            ball.vx = (bdx / dist) * 0.92;
            ball.vy = (bdy / dist) * 0.92;
            if (!s.player.isBot) soundEngine.playTap(2);
          }
        });

        ball.vx += wind * dt;
        ball.vx *= Math.pow(0.45, dt);
        ball.vy *= Math.pow(0.45, dt);
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        if (ball.y < 0.04 || ball.y > 0.96) { ball.y = Math.min(0.96, Math.max(0.04, ball.y)); ball.vy = -ball.vy; }
        const inGoal = ball.y > 0.34 && ball.y < 0.66;
        if (ball.x < 0.02) {
          if (inGoal) {
            strikers[1].score += ball.golden ? 2 : 1;
            scoreMap.set(strikers[1].player.id, strikers[1].score);
            soundEngine.playSuccess();
            resetKickoff();
          } else { ball.x = 0.02; ball.vx = Math.abs(ball.vx); }
        } else if (ball.x > 0.98) {
          if (inGoal) {
            strikers[0].score += ball.golden ? 2 : 1;
            scoreMap.set(strikers[0].player.id, strikers[0].score);
            soundEngine.playSuccess();
            resetKickoff();
          } else { ball.x = 0.98; ball.vx = -Math.abs(ball.vx); }
        }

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
