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

export const ASALTO_TREN_METADATA: MinigameMetadata = {
  id: 'asalto-al-tren',
  name: 'Asalto al Tren Dorado',
  category: 'mario_party',
  tag: 'Timing / Acción',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Un tren de vagones cruza la vía. ¡Salta justo al pasar un vagón de oro (+2) o gema (+5), evitando bombas (−3)!',
  controlsTouch: 'Toca tu mitad para saltar al vagón',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🚂',
  accentColor: '#d97706',
};

const DURATION = 35;
interface Wagon { x: number; kind: 'gold' | 'gem' | 'bomb' }
interface Bandit { player: PlayerContext; score: number; jump: number; vj: number }

export function createAsaltoAlTren(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let bandits: [Bandit, Bandit] = [] as unknown as [Bandit, Bandit];
  let wagons: Wagon[] = [];
  let spawnTimer = 0.2;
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
    bandits = [
      { player: p[0], score: 0, jump: 0, vj: 0 },
      { player: p[1], score: 0, jump: 0, vj: 0 },
    ];
    wagons = []; spawnTimer = 0.2; timer = DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function grab(si: 0 | 1): void {
    const b = bandits[si];
    if (b.jump > 0) return;
    b.vj = 3.2;
    const bx = si === 0 ? 0.34 : 0.66;
    for (let i = wagons.length - 1; i >= 0; i--) {
      if (Math.abs(wagons[i].x - bx) < 0.08) {
        const w = wagons[i];
        const pts = w.kind === 'gem' ? 5 : w.kind === 'gold' ? 2 : -3;
        b.score = Math.max(0, b.score + pts);
        scoreMap.set(b.player.id, b.score);
        if (!b.player.isBot) {
          if (pts > 0) soundEngine.playCoin(pts >= 5);
          else soundEngine.playExplosion();
        }
        wagons.splice(i, 1);
        emitHud();
        return;
      }
    }
    if (!b.player.isBot) soundEngine.playTap(0);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Atrapa oro y gemas!',
      scores: bandits.map((b) => ({ playerId: b.player.id, name: b.player.name, color: b.player.color, value: `${b.score} 💰` })),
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🚂', '#d97706', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const railY = height * 0.56;
    drawSketchRect(ctx, 0, railY - 12, width, 24, 0, { fill: '#78350f', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 0 });

    wagons.forEach((w) => {
      const wx = w.x * width;
      drawSketchRect(ctx, wx - 38, railY - 56, 76, 48, 12, {
        fill: w.kind === 'gem' ? '#bae6fd' : w.kind === 'gold' ? '#fde047' : '#fecaca',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 3,
        shadowOffset: 3,
      });
      drawTextCentered(ctx, w.kind === 'gem' ? '💎' : w.kind === 'gold' ? '💰' : '💣', wx, railY - 32, '28px system-ui, sans-serif', '#000');
    });

    bandits.forEach((b, si) => {
      const bx = width * (si === 0 ? 0.34 : 0.66);
      const by = railY + 56 - b.jump * 85;
      drawSketchCircle(ctx, bx, by, 24, { fill: b.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, b.player.avatar, bx, by + 1, '24px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${bandits[0].player.avatar} ${bandits[0].score}  ·  ${bandits[1].score} ${bandits[1].player.avatar}`, width / 2, 28, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(15, 700));
    particles.draw(ctx);
  }

  return {
    id: ASALTO_TREN_METADATA.id,
    name: ASALTO_TREN_METADATA.name,
    duration: DURATION,
    metadata: ASALTO_TREN_METADATA,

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
      if (event.type === 'pointer_down') grab(hitSplitZone(event.x, event.y, lastIsPortrait));
      else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') grab(0);
        if (k === 'l' || k === 'enter') grab(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          const r = Math.random();
          wagons.push({ x: -0.08, kind: r < 0.25 ? 'gem' : r < 0.52 ? 'bomb' : 'gold' });
          spawnTimer = 0.72 + Math.random() * 0.4;
        }
        for (let i = wagons.length - 1; i >= 0; i--) {
          wagons[i].x += dt * 0.42;
          if (wagons[i].x > 1.12) wagons.splice(i, 1);
        }
        bandits.forEach((b, si) => {
          if (b.jump > 0 || b.vj > 0) {
            b.jump += b.vj * dt; b.vj -= 11 * dt;
            if (b.jump <= 0) { b.jump = 0; b.vj = 0; }
          }
          if (b.player.isBot && b.jump === 0) {
            if (wagons.some((w) => w.kind !== 'bomb' && Math.abs(w.x - 0.66) < 0.06)) grab(si as 0 | 1);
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
    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
