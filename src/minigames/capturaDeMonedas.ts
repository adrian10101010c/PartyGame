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
import { buildDuelHeats } from '../core/heats';
import { DualJoystickController, getSafeArenaRect } from '../core/virtualJoystick';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const CAPTURA_MONEDAS_METADATA: MinigameMetadata = {
  id: 'captura-de-monedas',
  name: 'Captura de Monedas',
  category: 'mario_party',
  tag: 'Habilidad',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Recoge monedas (+1) y gemas (+3) que aparecen en la arena mientras evitas las bombas temporales (−3).',
  controlsTouch: 'Joystick de tu lado para recoger monedas',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🪙',
  accentColor: '#eab308',
};

const HEAT_DURATION = 30;
const AVATAR_R = 0.04;

interface Item {
  x: number;
  y: number;
  kind: 'coin' | 'gem' | 'bomb';
  life: number;
  maxLife: number;
  radius: number;
}

interface RunnerAvatar {
  player: PlayerContext;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  pointerId: number | null;
  stun: number;
  score: number;
}

export function createCapturaDeMonedas(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let avatars: RunnerAvatar[] = [];
  let items: Item[] = [];
  let scoreMap = new Map<string, number>();
  let timer = HEAT_DURATION;
  let spawnTimer = 0.4;
  let shake = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let keys = new Set<string>();
  let arena = { x: 20, y: 20, w: 760, h: 460 };
  let lastW = 800;
  let lastH = 500;
  let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const pair = heats[idx];
    avatars = pair.map((p, i) => ({
      player: p,
      x: i === 0 ? 0.3 : 0.7,
      y: 0.5,
      targetX: null,
      targetY: null,
      pointerId: null,
      stun: 0,
      score: 0,
    }));
    items = [];
    timer = HEAT_DURATION;
    spawnTimer = 0.2;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!pair[0].isBot, !pair[1].isBot);
    for (let i = 0; i < 4; i++) spawnItem();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function spawnItem(): void {
    const r = Math.random();
    const fever = timer <= 10;
    let kind: Item['kind'] = 'coin';
    if (r < (fever ? 0.2 : 0.28)) kind = 'bomb';
    else if (r < (fever ? 0.45 : 0.4)) kind = 'gem';

    items.push({
      x: 0.08 + Math.random() * 0.84,
      y: 0.1 + Math.random() * 0.8,
      kind,
      life: kind === 'bomb' ? 3.8 : 6.0,
      maxLife: kind === 'bomb' ? 3.8 : 6.0,
      radius: kind === 'gem' ? 0.032 : 0.03,
    });
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: HEAT_DURATION,
      statusText: timer <= 10 ? '¡LLUVIA DE MONEDAS!' : heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Recoge monedas!',
      scores: avatars.map((a) => ({
        playerId: a.player.id,
        name: a.player.name,
        color: a.player.color,
        value: `${a.score} 🪙`,
      })),
    });
  }

  function saveScores(): void {
    for (const a of avatars) {
      scoreMap.set(a.player.id, a.score);
    }
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = scoreMap.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: s,
        metricLabel: `${s} moneda${s === 1 ? '' : 's'}`,
        isBot: p.isBot,
      };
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
    lastW = width;
    lastH = height;
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');

    if (phase === 'handoff') {
      const pair = heats[heatIndex];
      drawHandOffOverlay(
        ctx,
        width,
        height,
        `${pair[0].name} vs ${pair[1].name}`,
        '🪙',
        '#eab308',
        `Manga ${heatIndex + 1}/${heats.length} — ¡Atrapa monedas y evita bombas!`
      );
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    const sx = shake > 0 ? Math.sin(timer * 60) * 9 * shake : 0;
    const sy = shake > 0 ? Math.cos(timer * 50) * 6 * shake : 0;
    arena = { x: safe.x + 8 + sx, y: safe.y + 8 + sy, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 16) };

    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 24, {
      fill: 'rgba(255, 253, 247, 0.84)',
      stroke: timer <= 10 ? '#d97706' : SKETCH_PALETTE.ink,
      lineWidth: 4,
      shadowOffset: 5,
    });

    if (timer <= 10 && phase === 'playing') {
      drawBadge(
        ctx,
        '✨ ¡LLUVIA DE MONEDAS! ✨',
        width / 2,
        arena.y + 24,
        '#fbbf24',
        SKETCH_PALETTE.ink,
        sketchFont(14, 700),
        16,
        6
      );
    }

    const minDim = Math.min(arena.w, arena.h);

    for (const it of items) {
      const ix = arena.x + it.x * arena.w;
      const iy = arena.y + it.y * arena.h;
      const pulse = it.kind === 'bomb' && it.life < 1.2 ? 1 + Math.sin(timer * 28) * 0.18 : 1;
      const size = Math.max(20, Math.round(it.radius * minDim * 2 * pulse));
      const emoji = it.kind === 'coin' ? '🪙' : it.kind === 'gem' ? '💎' : '💣';
      if (it.kind === 'bomb') {
        ctx.beginPath();
        ctx.arc(ix, iy, size * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = it.life < 1.2 ? 'rgba(239,68,68,0.42)' : 'rgba(15,23,42,0.35)';
        ctx.fill();
      }
      drawTextCentered(ctx, emoji, ix, iy + 1, `${size}px system-ui, sans-serif`, '#fff');
    }

    for (const a of avatars) {
      const ax = arena.x + a.x * arena.w;
      const ay = arena.y + a.y * arena.h;
      const r = Math.max(18, AVATAR_R * minDim);
      ctx.save();
      if (a.stun > 0) ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(ax, ay, r, 0, Math.PI * 2);
      ctx.fillStyle = a.player.color;
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = a.stun > 0 ? '#ef4444' : SKETCH_PALETTE.ink;
      ctx.stroke();
      drawTextCentered(ctx, a.player.avatar, ax, ay + 1, `${Math.round(r * 1.1)}px system-ui, sans-serif`, '#fff');
      drawBadge(
        ctx,
        `${a.score}`,
        ax,
        ay - r - 12,
        'rgba(15,23,42,0.75)',
        '#fde047',
        '800 11px system-ui, sans-serif',
        8,
        3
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
    id: CAPTURA_MONEDAS_METADATA.id,
    name: CAPTURA_MONEDAS_METADATA.name,
    duration: HEAT_DURATION,
    metadata: CAPTURA_MONEDAS_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      hudAccum = 0;
      shake = 0;
      finished = false;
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
      shake = Math.max(0, shake - deltaTime * 3.5);

      if (phase === 'playing') {
        timer -= deltaTime;
        spawnTimer -= deltaTime;
        const maxItems = timer <= 10 ? 11 : 7;
        if (spawnTimer <= 0 && items.length < maxItems) {
          spawnItem();
          spawnTimer = timer <= 10 ? 0.35 : 0.72;
        }

        // Actualizar avatares
        const speed = 0.52;
        avatars.forEach((a, idx) => {
          a.stun = Math.max(0, a.stun - deltaTime);
          if (a.stun > 0) return;

          if (a.player.isBot) {
            let target: Item | null = null;
            let bestScore = -Infinity;
            for (const it of items) {
              if (it.kind === 'bomb') continue;
              const d = Math.hypot(it.x - a.x, it.y - a.y);
              const val = (it.kind === 'gem' ? 3 : 1) / (d + 0.08);
              if (val > bestScore) {
                bestScore = val;
                target = it;
              }
            }
            if (target) {
              const dx = target.x - a.x;
              const dy = target.y - a.y;
              const dist = Math.hypot(dx, dy);
              if (dist > 0.01) {
                a.x += (dx / dist) * speed * 0.68 * deltaTime;
                a.y += (dy / dist) * speed * 0.68 * deltaTime;
              }
            }
            // Evitar bombas cercanas
            for (const it of items) {
              if (it.kind !== 'bomb') continue;
              const dx = a.x - it.x;
              const dy = a.y - it.y;
              const d = Math.hypot(dx, dy);
              if (d < 0.14 && d > 0.001) {
                a.x += (dx / d) * speed * 0.8 * deltaTime;
                a.y += (dy / d) * speed * 0.8 * deltaTime;
              }
            }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            const len = Math.hypot(v.vx, v.vy);
            if (len > 0.01) {
              a.x += v.vx * speed * deltaTime;
              a.y += v.vy * speed * deltaTime;
            }
          }

          a.x = Math.min(0.95, Math.max(0.05, a.x));
          a.y = Math.min(0.95, Math.max(0.05, a.y));
        });

        // Items y colisiones
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i];
          it.life -= deltaTime;
          if (it.life <= 0) {
            if (it.kind === 'bomb') {
              particles.burst(arena.x + it.x * arena.w, arena.y + it.y * arena.h, '#94a3b8', 8, 120);
            }
            items.splice(i, 1);
            continue;
          }
          for (const a of avatars) {
            if (Math.hypot(a.x - it.x, a.y - it.y) < AVATAR_R + it.radius) {
              const px = arena.x + it.x * arena.w;
              const py = arena.y + it.y * arena.h;
              if (it.kind === 'coin') {
                a.score += 1;
                if (!a.player.isBot) soundEngine.playCoin(false);
                particles.burst(px, py, '#fde047', 10, 150);
              } else if (it.kind === 'gem') {
                a.score += 3;
                if (!a.player.isBot) soundEngine.playCoin(true);
                particles.burst(px, py, '#38bdf8', 16, 200);
              } else {
                a.score = Math.max(0, a.score - 3);
                a.stun = 0.7;
                shake = 1;
                soundEngine.playExplosion();
                particles.burst(px, py, '#ef4444', 20, 240);
              }
              scoreMap.set(a.player.id, a.score);
              items.splice(i, 1);
              break;
            }
          }
        }

        if (timer <= 0) {
          timer = 0;
          saveScores();
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          setupHeat(heatIndex + 1, true);
        }
      }

      hudAccum += deltaTime;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      saveScores();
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
