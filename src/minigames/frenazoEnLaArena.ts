import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchLine,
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

export const FRENAZO_METADATA: MinigameMetadata = {
  id: 'frenazo-en-la-arena',
  name: 'Frenazo en la Arena',
  category: 'mario_party',
  tag: 'Timing',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'El carrito acelera hacia la bandera junto al agua. Frena teniendo en cuenta el derrape sin caer al mar.',
  controlsTouch: 'Toca la pantalla para frenar',
  controlsKeyboard: 'Espacio / Enter para frenar',
  icon: '🏁',
  accentColor: '#f59e0b',
};

const DURATION = 10;
const FLAG_X = 0.78;
const WATER_X = 0.87;

export function createFrenazoEnLaArena(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let carX = 0.08;
  let speed = 0.34;
  let braking = false;
  let timer = DURATION;
  let revealTimer = 0;
  let results = new Map<string, { score: number; label: string }>();
  let phase: 'handoff' | 'running' | 'braking' | 'reveal' | 'done' = 'running';
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    carX = 0.08;
    speed = 0.38 + Math.random() * 0.1;
    braking = false;
    timer = DURATION;
    revealTimer = 0;
    phase = showHandOff ? 'handoff' : 'running';
    emitHud();
  }

  function brake(): void {
    if (phase !== 'running') return;
    braking = true;
    phase = 'braking';
    soundEngine.playTap(0);
  }

  function settleTurn(fellInWater: boolean): void {
    const p = players[turnIndex];
    if (fellInWater) {
      results.set(p.id, { score: 0, label: '🌊 ¡Al agua! (0 pts)' });
      soundEngine.playExplosion();
    } else {
      const dist = Math.abs(carX - FLAG_X);
      const pts = Math.max(0, Math.round((1 - dist / 0.7) * 500));
      results.set(p.id, { score: pts, label: `${pts} pts (dist ${Math.round(dist * 100)}%)` });
      soundEngine.playSuccess();
    }
    phase = 'reveal';
    revealTimer = 0;
    emitHud();
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: p ? `${p.avatar} ${p.name}` : 'Frenazo',
      scores: players.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: results.get(pl.id) ? `${results.get(pl.id)?.score}` : '—',
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    return rankResults(
      players.map((p) => {
        const r = results.get(p.id);
        return { playerId: p.id, playerName: p.name, score: r?.score ?? 0, metricLabel: r?.label ?? 'Sin intento', isBot: p.isBot };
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

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, '¡Frena lo más cerca de la bandera!');
      return;
    }

    const trackY = height * 0.62;
    const p = players[turnIndex];
    drawBadge(ctx, `${p.avatar} ${p.name} · ¡Frena junto a 🏁!`, width / 2, 42, p.color, '#fffdf7', sketchFont(15, 700));

    // Agua al final
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(width * WATER_X, trackY - 12, width * (1 - WATER_X), height - trackY + 12);
    drawSketchLine(ctx, 20, trackY, width * WATER_X, trackY, SKETCH_PALETTE.ink, 4, 3);

    // Bandera objetivo
    drawTextCentered(ctx, '🏁', width * FLAG_X, trackY - 36, '44px system-ui, sans-serif', SKETCH_PALETTE.ink);

    // Carrito
    const cx = width * carX;
    drawSketchRect(ctx, cx - 32, trackY - 40, 64, 32, 10, { fill: p.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
    drawTextCentered(ctx, p.avatar, cx, trackY - 24, '22px system-ui, sans-serif', '#fff');

    const msg =
      phase === 'reveal'
        ? results.get(p.id)?.label ?? ''
        : braking
        ? '¡DERRAPANDO...!'
        : '¡TOCA O PULSA ESPACIO PARA FRENAR!';
    drawTextCentered(ctx, msg, width / 2, height - 48, sketchFont(20, 700), SKETCH_PALETTE.ink);
    particles.draw(ctx);
  }

  return {
    id: FRENAZO_METADATA.id,
    name: FRENAZO_METADATA.name,
    duration: DURATION,
    metadata: FRENAZO_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      results = new Map();
      finished = false;
      hudAccum = 0;
      particles.clear();
      startTurn(0, players.length > 1);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'running';
          emitHud();
        }
        return;
      }
      if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
        brake();
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'running' || phase === 'braking') {
        timer -= dt;
        carX += speed * dt;
        if (phase === 'braking') {
          speed = Math.max(0, speed - dt * 0.65);
          if (speed === 0) {
            settleTurn(carX >= WATER_X);
          }
        }
        if (carX >= WATER_X) {
          settleTurn(true);
        } else if (timer <= 0) {
          settleTurn(false);
        }
      } else if (phase === 'reveal') {
        revealTimer += dt;
        if (revealTimer >= 1.45) {
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      return computeResults();
    },

    destroy() { finished = true; particles.clear(); canvas = null; },
  };
}
