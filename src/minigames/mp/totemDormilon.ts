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

export const TOTEM_DORMILON_METADATA: MinigameMetadata = {
  id: 'totem-dormilon',
  name: 'El Tótem Dormilón',
  category: 'mario_party',
  tag: 'Sigilo / Reflejos',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Luz verde / luz roja en la jungla. Avanza cuando el tótem duerme (💤) y quédate quieto cuando vigila (🔴).',
  controlsTouch: 'Mantén pulsada tu mitad para avanzar',
  controlsKeyboard: 'J1: D / Espacio · J2: → / Enter',
  icon: '🗿',
  accentColor: '#16a34a',
};

const DURATION = 35;

interface Sneaker { player: PlayerContext; x: number; score: number; moving: boolean }

export function createTotemDormilon(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let players: [Sneaker, Sneaker] = [] as unknown as [Sneaker, Sneaker];
  let totemState: 'sleep' | 'warn' | 'watch' = 'sleep';
  let stateTimer = 2.6;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let pointers = new Map<number, 0 | 1>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    players = [
      { player: p[0], x: 0.08, score: 0, moving: false },
      { player: p[1], x: 0.08, score: 0, moving: false },
    ];
    totemState = 'sleep';
    stateTimer = 2.6;
    timer = DURATION;
    keys.clear(); pointers.clear();
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: totemState === 'sleep' ? '💤 ¡AVANZA!' : totemState === 'warn' ? '👀 ¡CUIDADO!' : '🔴 ¡QUIETO!',
      scores: players.map((p) => ({ playerId: p.player.id, name: p.player.name, color: p.player.color, value: `${p.score} 💰` })),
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
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🗿', '#16a34a', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const bg = totemState === 'watch' ? '#fecaca' : totemState === 'warn' ? '#fef08a' : '#dcfce7';
    drawSketchRect(ctx, 22, 52, width - 44, height - 74, 24, { fill: bg, stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    // Tótem derecho
    drawTextCentered(ctx, totemState === 'sleep' ? '😴' : totemState === 'warn' ? '👀' : '😡', width - 74, height / 2, '64px system-ui, sans-serif', '#000');
    drawTextCentered(ctx, '💰', width - 110, height * 0.34, '34px system-ui, sans-serif', '#000');
    drawTextCentered(ctx, '💰', width - 110, height * 0.66, '34px system-ui, sans-serif', '#000');

    players.forEach((p, idx) => {
      const py = height * (idx === 0 ? 0.36 : 0.66);
      const px = 60 + p.x * (width - 190);
      drawSketchCircle(ctx, px, py, 24, { fill: p.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, p.player.avatar, px, py + 1, '24px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, totemState === 'sleep' ? '💤 ¡AVANZA!' : totemState === 'warn' ? '👀 ¡YA CASI MIRA!' : '🔴 ¡QUIETO!', width / 2, 28, totemState === 'watch' ? '#ef4444' : totemState === 'warn' ? '#fbbf24' : '#22c55e', totemState === 'warn' ? SKETCH_PALETTE.ink : '#fffdf7', sketchFont(16, 700));
    particles.draw(ctx);
  }

  return {
    id: TOTEM_DORMILON_METADATA.id,
    name: TOTEM_DORMILON_METADATA.name,
    duration: DURATION,
    metadata: TOTEM_DORMILON_METADATA,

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
      if (event.type === 'key_down') keys.add((event.key ?? '').toLowerCase());
      else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down') pointers.set(event.pointerId, event.y < 0.5 ? 0 : 1);
      else if (event.type === 'pointer_up') pointers.delete(event.pointerId);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        stateTimer -= dt;
        if (stateTimer <= 0) {
          if (totemState === 'sleep') { totemState = 'warn'; stateTimer = 0.65; soundEngine.playCountdown(false); }
          else if (totemState === 'warn') { totemState = 'watch'; stateTimer = 1.4 + Math.random() * 0.9; soundEngine.playError(); }
          else { totemState = 'sleep'; stateTimer = 1.9 + Math.random() * 1.4; soundEngine.playCountdown(true); }
        }

        players.forEach((p, idx) => {
          const heldPtr = [...pointers.values()].includes(idx as 0 | 1);
          const wantMove = p.player.isBot
            ? totemState === 'sleep' || (totemState === 'warn' && Math.random() < 0.2)
            : idx === 0
            ? keys.has('d') || keys.has(' ') || heldPtr
            : keys.has('arrowright') || keys.has('enter') || heldPtr;
          p.moving = wantMove;
          if (wantMove) {
            if (totemState === 'watch') {
              p.x = Math.max(0.08, p.x - 0.35);
              if (!p.player.isBot) soundEngine.playExplosion();
            } else {
              p.x += (p.player.isBot ? 0.26 : 0.36) * dt;
              if (p.x >= 0.98) {
                p.score += 5;
                p.x = 0.08;
                scoreMap.set(p.player.id, p.score);
                soundEngine.playSuccess();
              }
            }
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
    destroy() { finished = true; keys.clear(); pointers.clear(); particles.clear(); canvas = null; },
  };
}
