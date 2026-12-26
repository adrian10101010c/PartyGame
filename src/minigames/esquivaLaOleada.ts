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
  sketchFont,
  syncCanvasSize,
} from '../core/canvasUtils';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';
import { DualJoystickController, getSafeArenaRect } from '../core/virtualJoystick';

export const ESQUIVA_METADATA: MinigameMetadata = {
  id: 'esquiva-la-oleada',
  name: 'Esquiva la Oleada',
  category: 'mario_party',
  tag: 'Habilidad',
  playersLabel: '2J Simultáneo / Turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Supervivencia en una arena 2D. Arrastra tu avatar evitando proyectiles con patrones crecientes de velocidad.',
  controlsTouch: 'Joystick de tu lado para esquivar',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🌋',
  accentColor: '#ef4444',
};

const MAX_DURATION = 35;
const AVATAR_RADIUS_NORM = 0.036;

interface AvatarState {
  player: PlayerContext;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  pointerId: number | null;
  lives: number;
  invuln: number;
  survivalTime: number;
  alive: boolean;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  warnTimer: number;
  kind: 'fire' | 'urchin' | 'coco';
}

export function createEsquivaLaOleada(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: PlayerContext[][] = [];
  let heatIndex = 0;
  let avatars: AvatarState[] = [];
  let projectiles: Projectile[] = [];
  let timer = 0;
  let spawnTimer = 0.8;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let keys = new Set<string>();
  let allResults = new Map<string, { player: PlayerContext; survival: number; lives: number; score: number }>();
  let hudAccum = 0;
  let finished = false;
  let arenaRect = { x: 24, y: 24, w: 752, h: 452 };
  let lastW = 800;
  let lastH = 500;
  let lastIsPortrait = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const group = heats[idx];
    avatars = group.map((p, i) => ({
      player: p,
      x: group.length === 1 ? 0.5 : i === 0 ? 0.35 : 0.65,
      y: 0.55,
      targetX: null,
      targetY: null,
      pointerId: null,
      lives: 3,
      invuln: 0,
      survivalTime: 0,
      alive: true,
    }));
    projectiles = [];
    timer = 0;
    spawnTimer = 0.6;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(Boolean(group[0] && !group[0].isBot), Boolean(group[1] && !group[1].isBot));
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function spawnProjectile(): void {
    const waveFactor = 1 + (timer / MAX_DURATION) * 1.15;
    const edge = Math.floor(Math.random() * 4);
    let x = 0;
    let y = 0;
    let vx = 0;
    let vy = 0;
    const speed = (0.22 + Math.random() * 0.12) * waveFactor;

    if (edge === 0) {
      x = 0.08 + Math.random() * 0.84;
      y = -0.02;
      vx = (Math.random() - 0.5) * 0.18;
      vy = speed;
    } else if (edge === 1) {
      x = 0.08 + Math.random() * 0.84;
      y = 1.02;
      vx = (Math.random() - 0.5) * 0.18;
      vy = -speed;
    } else if (edge === 2) {
      x = -0.02;
      y = 0.08 + Math.random() * 0.84;
      vx = speed;
      vy = (Math.random() - 0.5) * 0.18;
    } else {
      x = 1.02;
      y = 0.08 + Math.random() * 0.84;
      vx = -speed;
      vy = (Math.random() - 0.5) * 0.18;
    }

    const kinds: Projectile['kind'][] = ['fire', 'urchin', 'coco'];
    projectiles.push({
      x,
      y,
      vx,
      vy,
      radius: 0.028,
      warnTimer: 0.45,
      kind: kinds[Math.floor(Math.random() * kinds.length)],
    });
  }

  function saveHeatScores(): void {
    for (const a of avatars) {
      const score = Math.round(a.survivalTime * 10) + a.lives * 40;
      allResults.set(a.player.id, {
        player: a.player,
        survival: a.survivalTime,
        lives: a.lives,
        score,
      });
    }
  }

  function computeResults(): MinigameResult[] {
    const entries = heats.flat().map((p) => {
      const saved = allResults.get(p.id);
      if (saved) {
        return {
          playerId: p.id,
          playerName: p.name,
          score: saved.score,
          metricLabel: `${saved.survival.toFixed(1)}s · ${saved.lives} ❤️`,
          isBot: p.isBot,
        };
      }
      const live = avatars.find((a) => a.player.id === p.id);
      const surv = live?.survivalTime ?? 0;
      const lives = live?.lives ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: Math.round(surv * 10) + lives * 40,
        metricLabel: `${surv.toFixed(1)}s · ${lives} ❤️`,
        isBot: p.isBot,
      };
    });
    return rankResults(entries);
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    phase = 'done';
    saveHeatScores();
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, MAX_DURATION - timer),
      totalDuration: MAX_DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Esquiva!',
      scores: avatars.map((a) => ({
        playerId: a.player.id,
        name: a.player.name,
        color: a.player.color,
        value: a.alive ? '❤️'.repeat(a.lives) : 'KO',
      })),
    });
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'volcano');

    if (phase === 'handoff') {
      const names = heats[heatIndex].map((p) => p.name).join(' y ');
      drawHandOffOverlay(
        ctx,
        width,
        height,
        names,
        '🌋',
        '#ef4444',
        `Manga ${heatIndex + 1}/${heats.length} — ¡Aguanta la oleada!`
      );
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arenaRect = {
      x: safe.x + 8,
      y: safe.y + 8,
      w: Math.max(80, safe.w - 16),
      h: Math.max(80, safe.h - 16),
    };

    drawSketchRect(ctx, arenaRect.x, arenaRect.y, arenaRect.w, arenaRect.h, 24, {
      fill: 'rgba(255, 253, 247, 0.88)',
      stroke: SKETCH_PALETTE.ink,
      lineWidth: 4,
      shadowOffset: 5,
    });

    // Cuadrícula sutil de cuaderno
    ctx.save();
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 6]);
    for (let i = 1; i < 6; i++) {
      const gx = arenaRect.x + (arenaRect.w * i) / 6;
      ctx.beginPath();
      ctx.moveTo(gx, arenaRect.y);
      ctx.lineTo(gx, arenaRect.y + arenaRect.h);
      ctx.stroke();
    }
    for (let j = 1; j < 4; j++) {
      const gy = arenaRect.y + (arenaRect.h * j) / 4;
      ctx.beginPath();
      ctx.moveTo(arenaRect.x, gy);
      ctx.lineTo(arenaRect.x + arenaRect.w, gy);
      ctx.stroke();
    }
    ctx.restore();

    // Proyectiles e indicadores de aviso
    const minDim = Math.min(arenaRect.w, arenaRect.h);
    for (const pr of projectiles) {
      const px = arenaRect.x + pr.x * arenaRect.w;
      const py = arenaRect.y + pr.y * arenaRect.h;
      if (pr.warnTimer > 0) {
        const wx = Math.min(arenaRect.x + arenaRect.w - 18, Math.max(arenaRect.x + 18, px));
        const wy = Math.min(arenaRect.y + arenaRect.h - 18, Math.max(arenaRect.y + 18, py));
        drawBadge(ctx, '!', wx, wy, '#ef4444', '#ffffff', '900 14px system-ui, sans-serif', 8, 4);
      } else {
        const r = pr.radius * minDim;
        const emoji = pr.kind === 'fire' ? '🔥' : pr.kind === 'urchin' ? '🟣' : '🥥';
        ctx.beginPath();
        ctx.arc(px, py, r * 1.15, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
        ctx.fill();
        drawTextCentered(ctx, emoji, px, py + 1, `${Math.max(18, Math.round(r * 1.9))}px system-ui, sans-serif`, '#fff');
      }
    }

    // Avatares
    for (const a of avatars) {
      if (!a.alive) continue;
      const ax = arenaRect.x + a.x * arenaRect.w;
      const ay = arenaRect.y + a.y * arenaRect.h;
      const r = Math.max(16, AVATAR_RADIUS_NORM * minDim);
      ctx.save();
      if (a.invuln > 0 && Math.floor(a.invuln * 12) % 2 === 0) {
        ctx.globalAlpha = 0.45;
      }
      ctx.beginPath();
      ctx.arc(ax, ay, r, 0, Math.PI * 2);
      ctx.fillStyle = a.player.color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = SKETCH_PALETTE.ink;
      ctx.stroke();
      drawTextCentered(ctx, a.player.avatar, ax, ay + 1, `${Math.round(r * 1.05)}px system-ui, sans-serif`, '#fff');
      drawTextCentered(
        ctx,
        `${a.player.name}`,
        ax,
        ay - r - 12,
        sketchFont(13, 700),
        SKETCH_PALETTE.ink
      );
      ctx.restore();
    }

    particles.draw(ctx);
    joysticks.draw(
      ctx,
      width,
      height,
      isPortrait,
      avatars.map((a) => a.player)
    );
  }

  return {
    id: ESQUIVA_METADATA.id,
    name: ESQUIVA_METADATA.name,
    duration: MAX_DURATION,
    metadata: ESQUIVA_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = [];
      const list = players.length > 0 ? players : [];
      if (list.length <= 2) {
        heats.push(list);
      } else {
        for (let i = 0; i < list.length; i += 2) {
          heats.push(list.slice(i, i + 2));
        }
      }
      allResults = new Map();
      finished = false;
      hudAccum = 0;
      particles.clear();
      setupHeat(0, false);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (
          event.type === 'pointer_down' ||
          (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))
        ) {
          phase = 'playing';
          soundEngine.playCountdown(true);
          emitHud();
        }
        return;
      }

      if (event.type === 'key_down') {
        keys.add(event.key ?? '');
      } else if (event.type === 'key_up') {
        keys.delete(event.key ?? '');
      } else {
        joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      particles.update(deltaTime);

      if (phase === 'playing') {
        timer += deltaTime;
        spawnTimer -= deltaTime;
        if (spawnTimer <= 0) {
          const count = timer > 20 ? 2 : 1;
          for (let i = 0; i < count; i++) spawnProjectile();
          spawnTimer = Math.max(0.38, 1.05 - (timer / MAX_DURATION) * 0.62);
        }

        // Movimiento de avatares
        const keySpeed = 0.56;
        avatars.forEach((a, idx) => {
          if (!a.alive) return;
          a.survivalTime = timer;
          a.invuln = Math.max(0, a.invuln - deltaTime);

          const v = joysticks.getVector(idx as 0 | 1, keys);
          let dx = v.vx;
          let dy = v.vy;
          if (avatars.length === 1) {
            const v2 = joysticks.getVector(1, keys);
            dx += v2.vx;
            dy += v2.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            const mag = Math.min(1, len);
            a.x = Math.min(0.95, Math.max(0.05, a.x + (dx / len) * mag * keySpeed * deltaTime));
            a.y = Math.min(0.95, Math.max(0.05, a.y + (dy / len) * mag * keySpeed * deltaTime));
          }
        });

        // Actualizar proyectiles y colisiones
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const pr = projectiles[i];
          if (pr.warnTimer > 0) {
            pr.warnTimer -= deltaTime;
            continue;
          }
          pr.x += pr.vx * deltaTime;
          pr.y += pr.vy * deltaTime;

          if (pr.x < -0.15 || pr.x > 1.15 || pr.y < -0.15 || pr.y > 1.15) {
            projectiles.splice(i, 1);
            continue;
          }

          for (const a of avatars) {
            if (!a.alive || a.invuln > 0) continue;
            const d = Math.hypot(a.x - pr.x, a.y - pr.y);
            if (d < AVATAR_RADIUS_NORM + pr.radius * 0.85) {
              a.lives -= 1;
              a.invuln = 0.85;
              soundEngine.playExplosion();
              particles.burst(
                arenaRect.x + a.x * arenaRect.w,
                arenaRect.y + a.y * arenaRect.h,
                '#fb7185',
                16,
                210
              );
              projectiles.splice(i, 1);
              if (a.lives <= 0) {
                a.alive = false;
              }
              break;
            }
          }
        }

        const anyAlive = avatars.some((a) => a.alive);
        if (!anyAlive || timer >= MAX_DURATION) {
          saveHeatScores();
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          setupHeat(heatIndex + 1, true);
        }
      }

      hudAccum += deltaTime;
      if (hudAccum >= 0.12) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      saveHeatScores();
      return computeResults();
    },

    destroy() {
      finished = true;
      keys.clear();
      particles.clear();
      canvas = null;
    },
  };
}
