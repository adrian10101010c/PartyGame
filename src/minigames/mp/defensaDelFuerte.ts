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
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const DEFENSA_FUERTE_METADATA: MinigameMetadata = {
  id: 'defensa-del-fuerte',
  name: 'Defensa del Fuerte',
  category: 'mario_party',
  tag: 'Galería de tiro',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Dispara a barcos piratas (+2), barriles explosivos (+4) y loros dorados (+5). ¡No dispares a los botes salvavidas (−2)!',
  controlsTouch: 'Toca directamente cualquier objetivo',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '🎯',
  accentColor: '#dc2626',
};

const DURATION = 35;
interface Target { x: number; y: number; vx: number; kind: 'ship' | 'barrel' | 'parrot' | 'lifeboat'; life: number }
interface Gunner { player: PlayerContext; x: number; y: number; score: number }

export function createDefensaDelFuerte(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let gunners: [Gunner, Gunner] = [] as unknown as [Gunner, Gunner];
  let targets: Target[] = [];
  let spawnTimer = 0.4;
  let botTimer = 0;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    gunners = [
      { player: p[0], x: 0.32, y: 0.5, score: 0 },
      { player: p[1], x: 0.68, y: 0.5, score: 0 },
    ];
    targets = [];
    spawnTimer = 0.3; botTimer = 0; timer = DURATION;
    keys.clear();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function shootAt(si: 0 | 1, ax: number, ay: number): void {
    const g = gunners[si];
    particles.ring(arena.x + ax * arena.w, arena.y + ay * arena.h, g.player.color, 10);
    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      if (Math.hypot(t.x - ax, t.y - ay) < 0.085) {
        const pts = t.kind === 'parrot' ? 5 : t.kind === 'barrel' ? 4 : t.kind === 'ship' ? 2 : -2;
        g.score = Math.max(0, g.score + pts);
        scoreMap.set(g.player.id, g.score);
        if (!g.player.isBot) {
          if (pts > 0) soundEngine.playCoin(pts >= 4);
          else soundEngine.playError();
        }
        particles.burst(arena.x + t.x * arena.w, arena.y + t.y * arena.h, pts > 0 ? '#fbbf24' : '#ef4444', 12, 180);
        targets.splice(i, 1);
        emitHud();
        return;
      }
    }
    if (!g.player.isBot) soundEngine.playTap(0);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Defiende la bahía!',
      scores: gunners.map((g) => ({ playerId: g.player.id, name: g.player.name, color: g.player.color, value: `${g.score} pts` })),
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
    const { ctx, width, height } = syncCanvasSize(canvas);
    lastW = width; lastH = height;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🎯', '#dc2626', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    arena = { x: 24, y: 48, w: width - 48, h: height - 70 };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: 'rgba(224,242,254,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    targets.forEach((t) => {
      const em = t.kind === 'parrot' ? '🦜' : t.kind === 'barrel' ? '🛢️' : t.kind === 'ship' ? '🏴‍☠️' : '🛟';
      drawTextCentered(ctx, em, arena.x + t.x * arena.w, arena.y + t.y * arena.h, '38px system-ui, sans-serif', '#000');
    });

    gunners.forEach((g) => {
      const gx = arena.x + g.x * arena.w;
      const gy = arena.y + g.y * arena.h;
      drawSketchCircle(ctx, gx, gy, 18, { fill: 'rgba(255,255,255,0.2)', stroke: g.player.color, lineWidth: 4, shadowOffset: 0 });
      drawTextCentered(ctx, '+', gx, gy - 1, sketchFont(24, 700), g.player.color);
    });

    drawBadge(ctx, `${gunners[0].player.avatar} ${gunners[0].score}  ·  ${gunners[1].score} ${gunners[1].player.avatar}`, width / 2, 26, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(15, 700));
    particles.draw(ctx);
  }

  return {
    id: DEFENSA_FUERTE_METADATA.id,
    name: DEFENSA_FUERTE_METADATA.name,
    duration: DURATION,
    metadata: DEFENSA_FUERTE_METADATA,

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
        const k = (event.key ?? '').toLowerCase();
        keys.add(k);
        if (k === ' ') shootAt(0, gunners[0].x, gunners[0].y);
        if (k === 'enter') shootAt(1, gunners[1].x, gunners[1].y);
      } else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down') {
        const ax = Math.min(0.95, Math.max(0.05, (event.x * lastW - arena.x) / Math.max(1, arena.w)));
        const ay = Math.min(0.95, Math.max(0.05, (event.y * lastH - arena.y) / Math.max(1, arena.h)));
        const si: 0 | 1 = gunners[1].player.isBot ? 0 : event.x < 0.5 ? 0 : 1;
        gunners[si].x = ax; gunners[si].y = ay;
        shootAt(si, ax, ay);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        spawnTimer -= dt;
        if (spawnTimer <= 0 && targets.length < 7) {
          const r = Math.random();
          const kind: Target['kind'] = r < 0.16 ? 'parrot' : r < 0.36 ? 'barrel' : r < 0.55 ? 'lifeboat' : 'ship';
          const fromLeft = Math.random() < 0.5;
          targets.push({ x: fromLeft ? -0.05 : 1.05, y: 0.16 + Math.random() * 0.68, vx: (fromLeft ? 1 : -1) * (0.22 + Math.random() * 0.2), kind, life: 6 });
          spawnTimer = 0.65;
        }
        for (let i = targets.length - 1; i >= 0; i--) {
          targets[i].x += targets[i].vx * dt;
          if (targets[i].x < -0.15 || targets[i].x > 1.15) targets.splice(i, 1);
        }

        gunners.forEach((g, idx) => {
          if (g.player.isBot) {
            botTimer += dt;
            if (botTimer >= 1.15) {
              botTimer = 0;
              const t = targets.find((x) => x.kind !== 'lifeboat');
              if (t) { g.x = t.x; g.y = t.y; shootAt(idx as 0 | 1, t.x, t.y); }
            }
            return;
          }
          let dx = 0; let dy = 0;
          if (idx === 0) {
            if (keys.has('a')) dx -= 1;
            if (keys.has('d')) dx += 1;
            if (keys.has('w')) dy -= 1;
            if (keys.has('s')) dy += 1;
          } else {
            if (keys.has('arrowleft')) dx -= 1;
            if (keys.has('arrowright')) dx += 1;
            if (keys.has('arrowup')) dy -= 1;
            if (keys.has('arrowdown')) dy += 1;
          }
          if (dx !== 0 || dy !== 0) {
            g.x = Math.min(0.95, Math.max(0.05, g.x + dx * 0.72 * dt));
            g.y = Math.min(0.95, Math.max(0.05, g.y + dy * 0.72 * dt));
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
