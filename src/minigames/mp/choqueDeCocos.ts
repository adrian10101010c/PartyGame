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

export const CHOQUE_COCOS_METADATA: MinigameMetadata = {
  id: 'choque-de-cocos',
  name: 'Choque de Cocos',
  category: 'mario_party',
  tag: 'Sumo / Física',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Arena circular que se encoge con postes de rebote. ¡Embiste con Dash para expulsar al rival al agua!',
  controlsTouch: 'Joystick de tu lado · Botón ⚡ = Dash',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '🥥',
  accentColor: '#92400e',
};

const DURATION = 35;
const POSTS = [
  { x: 0.5, y: 0.34, r: 0.04 },
  { x: 0.36, y: 0.62, r: 0.04 },
  { x: 0.64, y: 0.62, r: 0.04 },
];

interface Sumo {
  player: PlayerContext;
  x: number; y: number;
  vx: number; vy: number;
  dirX: number; dirY: number;
  dashCd: number;
  score: number;
  targetX: number | null; targetY: number | null;
  pointerId: number | null;
}

export function createChoqueDeCocos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let fighters: [Sumo, Sumo] = [] as unknown as [Sumo, Sumo];
  let arenaR = 0.44;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '⚡', actionLabel: 'DASH' });

  function resetPositions(): void {
    fighters[0].x = 0.38; fighters[0].y = 0.5; fighters[0].vx = 0; fighters[0].vy = 0;
    fighters[1].x = 0.62; fighters[1].y = 0.5; fighters[1].vx = 0; fighters[1].vy = 0;
    arenaR = Math.max(0.28, arenaR);
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    fighters = [
      { player: p[0], x: 0.38, y: 0.5, vx: 0, vy: 0, dirX: 1, dirY: 0, dashCd: 0, score: 0, targetX: null, targetY: null, pointerId: null },
      { player: p[1], x: 0.62, y: 0.5, vx: 0, vy: 0, dirX: -1, dirY: 0, dashCd: 0, score: 0, targetX: null, targetY: null, pointerId: null },
    ];
    arenaR = 0.44;
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function dash(si: 0 | 1): void {
    const f = fighters[si];
    if (f.dashCd > 0) return;
    f.dashCd = 1.4;
    f.vx += f.dirX * 1.15;
    f.vy += f.dirY * 1.15;
    if (!f.player.isBot) soundEngine.playTap(3);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Empújalo fuera!',
      scores: fighters.map((f) => ({ playerId: f.player.id, name: f.player.name, color: f.player.color, value: `${f.score} KO` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} KO`, isBot: p.isBot };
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
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🥥', '#92400e', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    const badgeSpace = isPortrait ? 0 : 40;
    const minD = Math.min(safe.w, safe.h - badgeSpace);
    const cx = safe.x + safe.w / 2;
    const cy = safe.y + badgeSpace * 0.5 + safe.h / 2;
    // Plataforma circular encogible
    drawSketchCircle(ctx, cx, cy, arenaR * minD, { fill: '#fde68a', stroke: SKETCH_PALETTE.ink, lineWidth: 5, shadowOffset: 6 });
    drawSketchCircle(ctx, cx, cy, arenaR * minD * 0.72, { fill: 'rgba(186, 230, 253, 0.35)', stroke: 'rgba(30,41,59,0.2)', lineWidth: 2, shadowOffset: 0 });

    // Postes de rebote
    POSTS.forEach((po) => {
      drawSketchCircle(ctx, cx + (po.x - 0.5) * minD, cy + (po.y - 0.5) * minD, po.r * minD, { fill: '#d97706', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
    });

    fighters.forEach((f) => {
      const fx = cx + (f.x - 0.5) * minD;
      const fy = cy + (f.y - 0.5) * minD;
      drawSketchCircle(ctx, fx, fy, Math.max(16, minD * 0.055), { fill: f.player.color, stroke: f.dashCd > 0.9 ? '#fde047' : SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 3 });
      drawTextCentered(ctx, f.player.avatar, fx, fy + 1, `${Math.max(16, Math.round(minD * 0.055))}px system-ui, sans-serif`, '#fff');
    });

    const badgeY = isPortrait ? safe.y + 18 : 28;
    drawBadge(ctx, `${fighters[0].player.avatar} ${fighters[0].score} KO  ·  ${fighters[1].score} KO ${fighters[1].player.avatar}`, width / 2, badgeY, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [fighters[0].player, fighters[1].player]);
  }

  return {
    id: CHOQUE_COCOS_METADATA.id,
    name: CHOQUE_COCOS_METADATA.name,
    duration: DURATION,
    metadata: CHOQUE_COCOS_METADATA,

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
        arenaR = Math.max(0.24, 0.44 - ((DURATION - timer) / DURATION) * 0.16);

        fighters.forEach((f, idx) => {
          f.dashCd = Math.max(0, f.dashCd - dt);
          let dx = 0; let dy = 0;
          if (f.player.isBot) {
            const other = fighters[idx === 0 ? 1 : 0];
            dx = other.x - f.x; dy = other.y - f.y;
            if (Math.hypot(dx, dy) < 0.22 && f.dashCd <= 0) dash(idx as 0 | 1);
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) dash(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            f.dirX = dx / len; f.dirY = dy / len;
            f.vx += f.dirX * (f.player.isBot ? 1.1 : 1.7) * dt;
            f.vy += f.dirY * (f.player.isBot ? 1.1 : 1.7) * dt;
          }
          f.vx *= Math.pow(0.18, dt);
          f.vy *= Math.pow(0.18, dt);
          f.x += f.vx * dt; f.y += f.vy * dt;

          // Rebote en postes
          for (const po of POSTS) {
            const px = f.x - po.x; const py = f.y - po.y;
            const d = Math.hypot(px, py);
            if (d < po.r + 0.05 && d > 0.001) {
              const nx = px / d; const ny = py / d;
              f.x = po.x + nx * (po.r + 0.05); f.y = po.y + ny * (po.r + 0.05);
              f.vx = nx * 0.65; f.vy = ny * 0.65;
            }
          }
        });

        // Choque entre ambos
        const [a, b] = fighters;
        const dx = b.x - a.x; const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.095 && dist > 0.001) {
          const nx = dx / dist; const ny = dy / dist;
          const overlap = 0.095 - dist;
          a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
          b.x += nx * overlap / 2; b.y += ny * overlap / 2;
          const force = 0.9;
          a.vx -= nx * force; a.vy -= ny * force;
          b.vx += nx * force; b.vy += ny * force;
          soundEngine.playTap(1);
          particles.burst(lastW / 2 + ((a.x + b.x) / 2 - 0.5) * Math.min(lastW, lastH), lastH / 2 + ((a.y + b.y) / 2 - 0.5) * Math.min(lastW, lastH), '#fbbf24', 10, 170);
        }

        // Comprobar caídas al agua
        fighters.forEach((f, idx) => {
          if (Math.hypot(f.x - 0.5, f.y - 0.5) > arenaR) {
            const winner = fighters[idx === 0 ? 1 : 0];
            winner.score += 1;
            scoreMap.set(winner.player.id, winner.score);
            soundEngine.playExplosion();
            resetPositions();
            emitHud();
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
