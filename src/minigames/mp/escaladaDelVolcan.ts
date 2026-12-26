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
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const ESCALADA_VOLCAN_METADATA: MinigameMetadata = {
  id: 'escalada-del-volcan',
  name: 'Escalada del Volcán',
  category: 'mario_party',
  tag: 'Plataformas',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Rebota automáticamente por plataformas móviles y resortes mientras la lava sube. ¡Alcanza la mayor altura!',
  controlsTouch: 'Pulsa o arrastra izquierda / derecha',
  controlsKeyboard: 'A / D o ← / →',
  icon: '🌋',
  accentColor: '#ea580c',
};

const DURATION = 35;

interface Plat { x: number; y: number; w: number; kind: 'normal' | 'move' | 'spring'; dir: 1 | -1; coin: boolean }

export function createEscaladaDelVolcan(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIdx = 0;
  let px = 0.5; let py = 0.7;
  let vx = 0; let vy = -0.8;
  let camY = 0;
  let maxAlt = 0;
  let coins = 0;
  let plats: Plat[] = [];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let touchX: number | null = null;
  let phase: 'handoff' | 'playing' | 'done' = 'playing';
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function buildInitialPlats(): void {
    plats = [{ x: 0.5, y: 0.85, w: 0.42, kind: 'normal', dir: 1, coin: false }];
    for (let i = 1; i <= 18; i++) {
      const roll = Math.random();
      plats.push({
        x: 0.16 + Math.random() * 0.68,
        y: 0.85 - i * 0.13,
        w: 0.22,
        kind: roll < 0.2 ? 'spring' : roll < 0.45 ? 'move' : 'normal',
        dir: Math.random() < 0.5 ? 1 : -1,
        coin: Math.random() < 0.35,
      });
    }
  }

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIdx = idx;
    px = 0.5; py = 0.72; vx = 0; vy = -1.05;
    camY = 0; maxAlt = 0; coins = 0;
    timer = DURATION;
    keys.clear(); touchX = null;
    buildInitialPlats();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function finishTurn(): void {
    const p = players[turnIdx];
    const total = Math.round(maxAlt * 100) + coins * 15;
    scoreMap.set(p.id, total);
    if (turnIdx + 1 >= players.length) {
      completeGame();
    } else {
      startTurn(turnIdx + 1, players.length > 1);
    }
  }

  function emitHud(): void {
    const p = players[turnIdx];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: p ? `${p.avatar} ${p.name}` : 'Volcán',
      scores: players.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: pl.id === p?.id ? `${Math.round(maxAlt * 100) + coins * 15}` : `${scoreMap.get(pl.id) ?? '—'}`,
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    return rankResults(
      players.map((p) => {
        const s = scoreMap.get(p.id) ?? 0;
        return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts`, isBot: p.isBot };
      })
    );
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
    const { ctx, width, height } = syncCanvasSize(canvas);
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'volcano');
    if (phase === 'handoff') {
      const p = players[turnIdx];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, '¡Sube antes de que te alcance la lava!');
      return;
    }

    const p = players[turnIdx];
    const w = Math.min(width - 40, 460);
    const sx = (width - w) / 2;
    drawSketchRect(ctx, sx, 44, w, height - 60, 20, { fill: 'rgba(255,253,247,0.84)', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5 });

    plats.forEach((pl) => {
      const sy = (pl.y - camY) * height;
      if (sy < 30 || sy > height) return;
      const pw = pl.w * w;
      drawSketchRect(ctx, sx + pl.x * w - pw / 2, sy, pw, 16, 8, {
        fill: pl.kind === 'spring' ? '#4ade80' : pl.kind === 'move' ? '#7dd3fc' : '#d97706',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.5,
        shadowOffset: 2,
      });
      if (pl.coin) {
        drawTextCentered(ctx, '🪙', sx + pl.x * w, sy - 16, '22px system-ui, sans-serif', '#000');
      }
    });

    // Lava abajo
    ctx.fillStyle = 'rgba(239,68,68,0.68)';
    ctx.fillRect(sx + 2, height - 34, w - 4, 24);

    const drawX = sx + px * w;
    const drawY = (py - camY) * height;
    drawSketchCircle(ctx, drawX, drawY, 20, { fill: p.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 2 });
    drawTextCentered(ctx, p.avatar, drawX, drawY + 1, '20px system-ui, sans-serif', '#fff');

    drawBadge(ctx, `${p.avatar} Altura: ${Math.round(maxAlt * 100)}m · 🪙 ${coins}`, width / 2, 24, p.color, '#fffdf7', sketchFont(14, 700));
    particles.draw(ctx);
  }

  return {
    id: ESCALADA_VOLCAN_METADATA.id,
    name: ESCALADA_VOLCAN_METADATA.name,
    duration: DURATION,
    metadata: ESCALADA_VOLCAN_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      scoreMap = new Map();
      finished = false;
      hudAccum = 0;
      particles.clear();
      startTurn(0, players.length > 1);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) { phase = 'playing'; emitHud(); }
        return;
      }
      if (event.type === 'key_down') keys.add((event.key ?? '').toLowerCase());
      else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down' || event.type === 'pointer_move') touchX = event.x;
      else if (event.type === 'pointer_up') touchX = null;
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        let dir = 0;
        if (keys.has('a') || keys.has('arrowleft')) dir -= 1;
        if (keys.has('d') || keys.has('arrowright')) dir += 1;
        if (touchX !== null) dir = touchX < 0.5 ? -1 : 1;
        vx = dir * 0.78;
        px += vx * dt;
        if (px < 0.05) px = 0.95;
        if (px > 0.95) px = 0.05;

        const prevY = py;
        vy += 2.35 * dt;
        py += vy * dt;

        plats.forEach((pl) => {
          if (pl.kind === 'move') {
            pl.x += pl.dir * 0.22 * dt;
            if (pl.x > 0.85) pl.dir = -1;
            if (pl.x < 0.15) pl.dir = 1;
          }
          if (vy > 0 && prevY <= pl.y + 0.02 && py >= pl.y - 0.02 && Math.abs(px - pl.x) <= pl.w * 0.62) {
            vy = pl.kind === 'spring' ? -1.48 : -1.04;
            soundEngine.playTap(pl.kind === 'spring' ? 4 : 1);
            if (pl.coin) { pl.coin = false; coins += 1; soundEngine.playCoin(true); }
          }
        });

        const alt = 0.85 - py;
        if (alt > maxAlt) {
          maxAlt = alt;
          camY = Math.min(camY, py - 0.42);
        }

        // Generar más plataformas arriba
        const highestY = Math.min(...plats.map((p) => p.y));
        if (highestY > camY - 0.5) {
          const roll = Math.random();
          plats.push({
            x: 0.16 + Math.random() * 0.68,
            y: highestY - 0.13,
            w: 0.22,
            kind: roll < 0.18 ? 'spring' : roll < 0.42 ? 'move' : 'normal',
            dir: Math.random() < 0.5 ? 1 : -1,
            coin: Math.random() < 0.35,
          });
        }

        if (py > camY + 1.05 || timer <= 0) {
          soundEngine.playExplosion();
          finishTurn();
          return;
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      if (players[turnIdx]) scoreMap.set(players[turnIdx].id, Math.round(maxAlt * 100) + coins * 15);
      return computeResults();
    },
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
