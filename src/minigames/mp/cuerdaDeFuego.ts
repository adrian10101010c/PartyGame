import { soundEngine } from '../../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchLine,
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

export const CUERDA_FUEGO_METADATA: MinigameMetadata = {
  id: 'cuerda-de-fuego',
  name: 'Cuerda de Fuego',
  category: 'mario_party',
  tag: 'Ritmo / Supervivencia',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Un rayo de fuego gira desde el volcán central. ¡Salta sobre él al compás y recoge monedas flotantes!',
  controlsTouch: 'Toca tu mitad para saltar',
  controlsKeyboard: 'J1: A / W / Espacio · J2: L / ↑ / Enter',
  icon: '🔥',
  accentColor: '#ef4444',
};

const DURATION = 35;

interface Jumper { player: PlayerContext; angle: number; z: number; vz: number; invuln: number; score: number }

export function createCuerdaDeFuego(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let players: [Jumper, Jumper] = [] as unknown as [Jumper, Jumper];
  let beamAngle = 0;
  let beamDir: 1 | -1 = 1;
  let flipTimer = 9;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let hudAccum = 0;
  let lastIsPortrait = false;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    players = [
      { player: p[0], angle: Math.PI, z: 0, vz: 0, invuln: 0, score: 0 },
      { player: p[1], angle: 0, z: 0, vz: 0, invuln: 0, score: 0 },
    ];
    beamAngle = Math.PI / 2;
    beamDir = 1;
    flipTimer = 9;
    timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function jump(si: 0 | 1): void {
    const p = players[si];
    if (p.z === 0) {
      p.vz = 3.2;
      if (!p.player.isBot) soundEngine.playTap(si === 0 ? 1 : 3);
    }
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: flipTimer < 1.5 ? '↺ ¡Cambio de giro!' : '¡Salta el fuego!',
      scores: players.map((p) => ({ playerId: p.player.id, name: p.player.name, color: p.player.color, value: `${p.score} pts` })),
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

    drawIslandBackdrop(ctx, width, height, timer, 'volcano');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🔥', '#ef4444', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const cx = width / 2; const cy = height / 2 + 12;
    const ringR = Math.min(width, height) * 0.34;
    drawSketchCircle(ctx, cx, cy, ringR + 28, { fill: 'rgba(255,253,247,0.8)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });
    drawSketchCircle(ctx, cx, cy, 34, { fill: '#f97316', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
    drawTextCentered(ctx, '🌋', cx, cy + 1, '30px system-ui, sans-serif', '#fff');

    // Rayos de fuego (2 en la segunda mitad)
    const beams = timer < DURATION * 0.55 ? [beamAngle, beamAngle + Math.PI] : [beamAngle];
    beams.forEach((ang, bi) => {
      const bx = cx + Math.cos(ang) * (ringR + 18);
      const by = cy + Math.sin(ang) * (ringR + 18);
      drawSketchLine(ctx, cx, cy, bx, by, '#ef4444', 12, bi + 1);
      drawSketchLine(ctx, cx, cy, bx, by, '#fde047', 4, bi + 2);
    });

    players.forEach((p) => {
      const px = cx + Math.cos(p.angle) * ringR;
      const py = cy + Math.sin(p.angle) * ringR;
      // Sombra en el suelo
      ctx.fillStyle = 'rgba(30,41,59,0.22)';
      ctx.beginPath(); ctx.ellipse(px, py + 12, 18, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      if (p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;
      drawSketchCircle(ctx, px, py - p.z * 56, 22, { fill: p.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 2 });
      drawTextCentered(ctx, p.player.avatar, px, py - p.z * 56 + 1, '22px system-ui, sans-serif', '#fff');
      ctx.restore();
    });

    drawBadge(ctx, `${players[0].player.avatar} ${players[0].score}  vs  ${players[1].score} ${players[1].player.avatar}`, width / 2, 28, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(15, 700));
    particles.draw(ctx);
  }

  function normAngleDiff(a: number, b: number): number {
    let d = Math.abs(a - b) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    return d;
  }

  return {
    id: CUERDA_FUEGO_METADATA.id,
    name: CUERDA_FUEGO_METADATA.name,
    duration: DURATION,
    metadata: CUERDA_FUEGO_METADATA,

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
      if (event.type === 'pointer_down') jump(hitSplitZone(event.x, event.y, lastIsPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === 'w' || k === ' ') jump(0);
        if (k === 'l' || k === 'arrowup' || k === 'enter') jump(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        flipTimer -= dt;
        if (flipTimer <= 0) {
          beamDir = beamDir === 1 ? -1 : 1;
          flipTimer = 7 + Math.random() * 4;
          soundEngine.playCountdown(false);
        }
        const speed = 1.65 + ((DURATION - timer) / DURATION) * 0.85;
        beamAngle = (beamAngle + beamDir * speed * dt + Math.PI * 2) % (Math.PI * 2);
        const beams = timer < DURATION * 0.55 ? [beamAngle, (beamAngle + Math.PI) % (Math.PI * 2)] : [beamAngle];

        players.forEach((p, si) => {
          p.invuln = Math.max(0, p.invuln - dt);
          if (p.z > 0 || p.vz > 0) {
            p.z += p.vz * dt;
            p.vz -= 9.5 * dt;
            if (p.z <= 0) { p.z = 0; p.vz = 0; }
          }
          beams.forEach((ba) => {
            const diff = normAngleDiff(p.angle, ba);
            if (p.player.isBot && diff < 0.4 && diff > 0.15 && p.z === 0) jump(si as 0 | 1);
            if (diff < 0.12 && p.invuln <= 0) {
              if (p.z > 0.18) {
                p.score += 1;
                p.invuln = 0.45;
                scoreMap.set(p.player.id, p.score);
                if (!p.player.isBot) soundEngine.playCoin(false);
              } else {
                p.score = Math.max(0, p.score - 2);
                p.invuln = 0.9;
                scoreMap.set(p.player.id, p.score);
                soundEngine.playExplosion();
              }
            }
          });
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
    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
