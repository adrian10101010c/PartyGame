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

export const REY_COLINA_METADATA: MinigameMetadata = {
  id: 'rey-de-la-colina',
  name: 'Rey de la Colina',
  category: 'mario_party',
  tag: 'Control de zona',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Permanece dentro de la zona dorada móvil (+2 pts/s) mientras embistes al rival y esquivas cocos rodantes.',
  controlsTouch: 'Joystick de tu lado · Botón ⚡ = Dash',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '👑',
  accentColor: '#eab308',
};

const DURATION = 40;

interface King { player: PlayerContext; x: number; y: number; vx: number; vy: number; score: number; dashCd: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createReyDeLaColina(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let kings: [King, King] = [] as unknown as [King, King];
  let zone = { x: 0.5, y: 0.5, r: 0.14, moveTimer: 8 };
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '⚡', actionLabel: 'DASH' });

  function moveZone(): void {
    zone.x = 0.22 + Math.random() * 0.56;
    zone.y = 0.24 + Math.random() * 0.52;
    zone.moveTimer = 8;
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    kings = [
      { player: p[0], x: 0.2, y: 0.5, vx: 0, vy: 0, score: 0, dashCd: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.8, y: 0.5, vx: 0, vy: 0, score: 0, dashCd: 0, pointerId: null, targetX: null, targetY: null },
    ];
    moveZone();
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function dash(si: 0 | 1): void {
    const k = kings[si];
    if (k.dashCd > 0) return;
    k.dashCd = 1.2;
    const other = kings[si === 0 ? 1 : 0];
    const dx = other.x - k.x; const dy = other.y - k.y;
    const d = Math.hypot(dx, dy) || 1;
    k.vx += (dx / d) * 0.9; k.vy += (dy / d) * 0.9;
    if (!k.player.isBot) soundEngine.playTap(3);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Controla la zona dorada!',
      scores: kings.map((k) => ({ playerId: k.player.id, name: k.player.name, color: k.player.color, value: `${Math.round(k.score)} pts` })),
    });
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = Math.round(scoreMap.get(p.id) ?? 0);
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '👑', '#eab308', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 24, { fill: 'rgba(255,253,247,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    const minD = Math.min(arena.w, arena.h);
    drawSketchCircle(ctx, arena.x + zone.x * arena.w, arena.y + zone.y * arena.h, zone.r * minD, { fill: 'rgba(251, 191, 36, 0.5)', stroke: '#b45309', lineWidth: 4, shadowOffset: 0 });
    drawTextCentered(ctx, '👑', arena.x + zone.x * arena.w, arena.y + zone.y * arena.h, '32px system-ui, sans-serif', '#000');

    kings.forEach((k) => {
      const kx = arena.x + k.x * arena.w; const ky = arena.y + k.y * arena.h;
      drawSketchCircle(ctx, kx, ky, 21, { fill: k.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, k.player.avatar, kx, ky + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${kings[0].player.avatar} ${Math.round(kings[0].score)}  ·  ${Math.round(kings[1].score)} ${kings[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [kings[0].player, kings[1].player]);
  }

  return {
    id: REY_COLINA_METADATA.id,
    name: REY_COLINA_METADATA.name,
    duration: DURATION,
    metadata: REY_COLINA_METADATA,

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
        if (k === ' ') dash(0);
        if (k === 'enter') dash(1);
      } else if (event.type === 'key_up') {
        keys.delete(event.key ?? '');
      } else {
        joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        zone.moveTimer -= dt;
        if (zone.moveTimer <= 0) { moveZone(); soundEngine.playCoin(false); }

        kings.forEach((k, idx) => {
          k.dashCd = Math.max(0, k.dashCd - dt);
          let dx = 0; let dy = 0;
          if (k.player.isBot) { dx = zone.x - k.x; dy = zone.y - k.y; }
          else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) dash(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            const accel = k.player.isBot ? 1.25 : 1.9;
            k.vx += (dx / len) * accel * dt; k.vy += (dy / len) * accel * dt;
          }
          k.vx *= Math.pow(0.14, dt); k.vy *= Math.pow(0.14, dt);
          k.x = Math.min(0.95, Math.max(0.05, k.x + k.vx * dt));
          k.y = Math.min(0.95, Math.max(0.05, k.y + k.vy * dt));

          if (Math.hypot(k.x - zone.x, k.y - zone.y) < zone.r) {
            k.score += dt * 4;
            scoreMap.set(k.player.id, Math.round(k.score));
          }
        });

        // Empuje entre ambos
        const [a, b] = kings;
        const dx = b.x - a.x; const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.085 && dist > 0.001) {
          const nx = dx / dist; const ny = dy / dist;
          a.vx -= nx * 0.7; a.vy -= ny * 0.7;
          b.vx += nx * 0.7; b.vy += ny * 0.7;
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
