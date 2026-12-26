import { soundEngine } from '../../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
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

export const ISLAS_HUNDEN_METADATA: MinigameMetadata = {
  id: 'islas-que-se-hunden',
  name: 'Islas que se Hunden',
  category: 'mario_party',
  tag: 'Supervivencia / Memoria',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'El tótem muestra el símbolo seguro. Corre a esa plataforma antes de que las otras 6 se hundan. ¡Puedes empujar al rival!',
  controlsTouch: 'Joystick de tu lado para correr a la isla segura',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🏝️',
  accentColor: '#0ea5e9',
};

const DURATION = 40;
const SYMBOLS = ['🌺', '🐢', '🍍', '🐚', '⭐', '🦀', '🐬'];

interface IslandPad { x: number; y: number; r: number; sym: string; sunk: number }
interface Jumper {
  player: PlayerContext;
  x: number; y: number;
  vx: number; vy: number;
  targetX: number | null; targetY: number | null;
  pointerId: number | null;
  lives: number;
  score: number;
  invuln: number;
}

export function createIslasQueSeHunden(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let players: [Jumper, Jumper] = [] as unknown as [Jumper, Jumper];
  let pads: IslandPad[] = [];
  let safeIdx = 0;
  let roundPhase: 'announce' | 'sunk' = 'announce';
  let roundTimer = 2.8;
  let roundCount = 0;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 50, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function buildPads(): void {
    pads = [{ x: 0.5, y: 0.5, r: 0.105, sym: SYMBOLS[0], sunk: 0 }];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * 2 * i) / 6 - Math.PI / 2;
      pads.push({
        x: 0.5 + Math.cos(a) * 0.31,
        y: 0.5 + Math.sin(a) * 0.31,
        r: 0.105,
        sym: SYMBOLS[i + 1],
        sunk: 0,
      });
    }
    safeIdx = Math.floor(Math.random() * pads.length);
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    players = [
      { player: p[0], x: 0.35, y: 0.5, vx: 0, vy: 0, targetX: null, targetY: null, pointerId: null, lives: 3, score: 0, invuln: 0 },
      { player: p[1], x: 0.65, y: 0.5, vx: 0, vy: 0, targetX: null, targetY: null, pointerId: null, lives: 3, score: 0, invuln: 0 },
    ];
    roundCount = 0;
    roundPhase = 'announce';
    roundTimer = 2.8;
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    buildPads();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function saveScores(): void {
    players.forEach((p) => scoreMap.set(p.player.id, p.score + p.lives * 2));
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: roundPhase === 'announce' ? `Segura: ${pads[safeIdx]?.sym ?? ''} (${roundTimer.toFixed(1)}s)` : '¡Al agua!',
      scores: players.map((p) => ({
        playerId: p.player.id,
        name: p.player.name,
        color: p.player.color,
        value: `${'❤️'.repeat(Math.max(0, p.lives))} ${p.score}`,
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts`, isBot: p.isBot };
    });
    return rankResults(entries, { excludeBotsWhenMultiHuman: true });
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    phase = 'done';
    saveScores();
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
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🏝️', '#0ea5e9', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 44, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 52) };
    const minD = Math.min(arena.w, arena.h);

    // Islas flotantes
    pads.forEach((pad, idx) => {
      if (pad.sunk >= 0.99) return;
      const px = arena.x + pad.x * arena.w;
      const py = arena.y + pad.y * arena.h;
      const pr = pad.r * minD * (1 - pad.sunk * 0.7);
      const isSafe = idx === safeIdx;
      const warn = roundPhase === 'announce' && roundTimer < 1.1 && !isSafe;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - pad.sunk);
      drawSketchCircle(ctx, px, py, pr, {
        fill: roundPhase === 'sunk' && isSafe ? '#bbf7d0' : warn ? '#fecaca' : '#fde68a',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 3.5,
        shadowOffset: 4,
      });
      drawTextCentered(ctx, pad.sym, px, py + 1, `${Math.round(pr * 0.95)}px system-ui, sans-serif`, '#000');
      ctx.restore();
    });

    // Tótem superior con el símbolo seguro
    drawBadge(
      ctx,
      roundPhase === 'announce'
        ? `🗿 ¡CORRE A ${pads[safeIdx].sym}! (${roundTimer.toFixed(1)}s)`
        : `✅ ¡A salvo en ${pads[safeIdx].sym}!`,
      width / 2,
      safe.y + 20,
      roundPhase === 'announce' ? '#fbbf24' : '#4ade80',
      SKETCH_PALETTE.ink,
      sketchFont(15, 700),
      16,
      6
    );

    // Jugadores
    players.forEach((p) => {
      if (p.lives <= 0) return;
      const px = arena.x + p.x * arena.w;
      const py = arena.y + p.y * arena.h;
      ctx.save();
      if (p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;
      drawSketchCircle(ctx, px, py, 20, { fill: p.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, p.player.avatar, px, py + 1, '20px system-ui, sans-serif', '#fff');
      ctx.restore();
    });
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [players[0].player, players[1].player]);
  }

  return {
    id: ISLAS_HUNDEN_METADATA.id,
    name: ISLAS_HUNDEN_METADATA.name,
    duration: DURATION,
    metadata: ISLAS_HUNDEN_METADATA,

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
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing'; emitHud();
        }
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
        roundTimer -= dt;
        const safe = pads[safeIdx];

        players.forEach((p, idx) => {
          if (p.lives <= 0) return;
          p.invuln = Math.max(0, p.invuln - dt);
          let dx = 0; let dy = 0;
          if (p.player.isBot) {
            dx = safe.x - p.x;
            dy = safe.y - p.y;
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          const accel = p.player.isBot ? 1.55 : 2.4;
          if (len > 0.015) {
            p.vx += (dx / len) * accel * dt;
            p.vy += (dy / len) * accel * dt;
          }
          p.vx *= Math.pow(0.06, dt);
          p.vy *= Math.pow(0.06, dt);
          p.x = Math.min(0.95, Math.max(0.05, p.x + p.vx * dt));
          p.y = Math.min(0.95, Math.max(0.05, p.y + p.vy * dt));
        });

        // Empuje físico entre jugadores
        const [a, b] = players;
        if (a.lives > 0 && b.lives > 0) {
          const dx = b.x - a.x; const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          if (d < 0.08 && d > 0.001) {
            const nx = dx / d; const ny = dy / d;
            const push = 0.65;
            a.vx -= nx * push; a.vy -= ny * push;
            b.vx += nx * push; b.vy += ny * push;
          }
        }

        if (roundPhase === 'announce' && roundTimer <= 0) {
          roundPhase = 'sunk';
          roundTimer = 1.4;
          soundEngine.playExplosion();
          players.forEach((p) => {
            if (p.lives <= 0) return;
            const onSafe = Math.hypot(p.x - safe.x, p.y - safe.y) <= safe.r * 1.15;
            if (onSafe) {
              p.score += 3;
              soundEngine.playCoin(true);
            } else {
              p.lives -= 1;
              p.invuln = 1.0;
              particles.burst(arena.x + p.x * arena.w, arena.y + p.y * arena.h, '#38bdf8', 18, 220);
              p.x = safe.x + (Math.random() - 0.5) * 0.04;
              p.y = safe.y + (Math.random() - 0.5) * 0.04;
            }
          });
          saveScores();
        } else if (roundPhase === 'sunk') {
          pads.forEach((pad, idx) => {
            if (idx !== safeIdx) pad.sunk = Math.min(1, pad.sunk + dt * 3.2);
          });
          if (roundTimer <= 0) {
            roundCount += 1;
            pads.forEach((pad) => { pad.sunk = 0; });
            safeIdx = Math.floor(Math.random() * pads.length);
            roundPhase = 'announce';
            roundTimer = Math.max(1.3, 2.8 - roundCount * 0.18);
          }
        }

        const anyDead = players.some((p) => p.lives <= 0);
        if (timer <= 0 || anyDead) {
          saveScores();
          if (heatIndex + 1 >= heats.length) { completeGame(); return; }
          setupHeat(heatIndex + 1, true);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] { finished = true; phase = 'done'; saveScores(); return computeResults(); },
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
