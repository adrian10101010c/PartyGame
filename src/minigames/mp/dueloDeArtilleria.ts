import { soundEngine } from '../../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchLine,
  drawSketchRect,
  drawTextCentered,
  ensureCanvas,
  hitSplitZone,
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

export const ARTILLERIA_METADATA: MinigameMetadata = {
  id: 'duelo-de-artilleria',
  name: 'Duelo de Artillería',
  category: 'mario_party',
  tag: 'Trayectoria / Física',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Dos islas separadas por una montaña con viento cambiante. Ajusta ángulo y lanza cocos explosivos en parábola.',
  controlsTouch: 'Toca tu mitad para disparar un coco',
  controlsKeyboard: 'J1: W/S ángulo + Espacio · J2: ↑/↓ + Enter',
  icon: '💣',
  accentColor: '#7c3aed',
};

const DURATION = 40;
interface Cannon { player: PlayerContext; angle: number; cd: number; score: number }
interface Shot { owner: 0 | 1; x: number; y: number; vx: number; vy: number }

export function createDueloDeArtilleria(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let cannons: [Cannon, Cannon] = [] as unknown as [Cannon, Cannon];
  let shots: Shot[] = [];
  let wind = 0;
  let windTimer = 6;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let hudAccum = 0;
  let lastIsPortrait = false;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    cannons = [
      { player: p[0], angle: 0.78, cd: 0, score: 0 },
      { player: p[1], angle: 0.78, cd: 0, score: 0 },
    ];
    shots = []; wind = (Math.random() - 0.5) * 0.25; windTimer = 6; timer = DURATION;
    keys.clear();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function fire(si: 0 | 1): void {
    const c = cannons[si];
    if (c.cd > 0) return;
    c.cd = 0.9;
    const speed = 0.95;
    const dir = si === 0 ? 1 : -1;
    shots.push({
      owner: si,
      x: si === 0 ? 0.14 : 0.86,
      y: 0.68,
      vx: dir * Math.cos(c.angle) * speed,
      vy: -Math.sin(c.angle) * speed,
    });
    if (!c.player.isBot) soundEngine.playTap(2);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: `Viento: ${wind > 0.03 ? '→→' : wind < -0.03 ? '←←' : 'Suave'}`,
      scores: cannons.map((c) => ({ playerId: c.player.id, name: c.player.name, color: c.player.color, value: `${c.score} pts` })),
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
    lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '💣', '#7c3aed', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    // Montaña central
    ctx.save();
    ctx.fillStyle = '#a8a29e'; ctx.strokeStyle = SKETCH_PALETTE.ink; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(width * 0.36, height); ctx.lineTo(width * 0.5, height * 0.42); ctx.lineTo(width * 0.64, height); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Islas laterales
    drawSketchRect(ctx, width * 0.04, height * 0.72, width * 0.22, height * 0.24, 18, { fill: '#fde68a', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 4 });
    drawSketchRect(ctx, width * 0.74, height * 0.72, width * 0.22, height * 0.24, 18, { fill: '#fde68a', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 4 });

    cannons.forEach((c, si) => {
      const cx = width * (si === 0 ? 0.14 : 0.86); const cy = height * 0.7;
      const dir = si === 0 ? 1 : -1;
      drawSketchLine(ctx, cx, cy, cx + dir * Math.cos(c.angle) * 44, cy - Math.sin(c.angle) * 44, SKETCH_PALETTE.ink, 10, si + 1);
      drawSketchCircle(ctx, cx, cy, 22, { fill: c.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, c.player.avatar, cx, cy + 1, '20px system-ui, sans-serif', '#fff');
    });

    shots.forEach((s) => {
      drawSketchCircle(ctx, s.x * width, s.y * height, 9, { fill: '#451a03', stroke: '#fde047', lineWidth: 2, shadowOffset: 0 });
    });

    drawBadge(ctx, `${cannons[0].player.avatar} ${cannons[0].score}  ·  Viento ${wind >= 0 ? '→' : '←'}  ·  ${cannons[1].score} ${cannons[1].player.avatar}`, width / 2, 28, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
  }

  return {
    id: ARTILLERIA_METADATA.id,
    name: ARTILLERIA_METADATA.name,
    duration: DURATION,
    metadata: ARTILLERIA_METADATA,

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
        if (k === ' ') fire(0);
        if (k === 'enter') fire(1);
      } else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down') {
        const si: 0 | 1 = hitSplitZone(event.x, event.y, lastIsPortrait);
        const aimVal = lastIsPortrait ? event.x : event.y;
        cannons[si].angle = Math.min(1.3, Math.max(0.45, 1.3 - aimVal * 0.9));
        fire(si);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        windTimer -= dt;
        if (windTimer <= 0) { wind = (Math.random() - 0.5) * 0.35; windTimer = 6; }

        cannons.forEach((c, si) => {
          c.cd = Math.max(0, c.cd - dt);
          if (c.player.isBot) {
            c.angle = 0.72 + Math.sin(timer * 1.1) * 0.25;
            if (c.cd <= 0 && Math.random() < 0.04) fire(si as 0 | 1);
          } else if (si === 0) {
            if (keys.has('w')) c.angle = Math.min(1.3, c.angle + dt * 1.1);
            if (keys.has('s')) c.angle = Math.max(0.4, c.angle - dt * 1.1);
          } else {
            if (keys.has('arrowup')) c.angle = Math.min(1.3, c.angle + dt * 1.1);
            if (keys.has('arrowdown')) c.angle = Math.max(0.4, c.angle - dt * 1.1);
          }
        });

        for (let i = shots.length - 1; i >= 0; i--) {
          const s = shots[i];
          s.vx += wind * dt;
          s.vy += 0.95 * dt;
          s.x += s.vx * dt; s.y += s.vy * dt;
          if (s.x < -0.1 || s.x > 1.1 || s.y > 1.1) { shots.splice(i, 1); continue; }
          const enemyIdx: 0 | 1 = s.owner === 0 ? 1 : 0;
          const ex = enemyIdx === 0 ? 0.14 : 0.86;
          if (Math.hypot(s.x - ex, s.y - 0.7) < 0.085) {
            cannons[s.owner].score += 3;
            scoreMap.set(cannons[s.owner].player.id, cannons[s.owner].score);
            soundEngine.playExplosion();
            shots.splice(i, 1);
            emitHud();
          }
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
