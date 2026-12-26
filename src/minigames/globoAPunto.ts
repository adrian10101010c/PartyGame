import { soundEngine } from '../core/audio';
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

export const GLOBO_METADATA: MinigameMetadata = {
  id: 'globo-a-punto',
  name: 'Globo a Punto',
  category: 'mario_party',
  tag: 'Riesgo',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Mantén pulsado para inflar el globo hasta el círculo punteado objetivo. ¡Si te pasas, explota (0 pts)!',
  controlsTouch: 'Mantén pulsado y suelta cerca de la meta',
  controlsKeyboard: 'Mantén Espacio / Enter y suelta',
  icon: '🎈',
  accentColor: '#ec4899',
};

const DURATION = 12;

export function createGloboAPunto(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let targetSize = 0.72;
  let maxSize = 0.92;
  let size = 0.16;
  let holding = false;
  let popped = false;
  let timer = DURATION;
  let revealTimer = 0;
  let results = new Map<string, { score: number; label: string }>();
  let phase: 'handoff' | 'playing' | 'reveal' | 'done' = 'playing';
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    size = 0.16;
    holding = false;
    popped = false;
    timer = DURATION;
    revealTimer = 0;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function finishTurn(didPop: boolean): void {
    if (phase !== 'playing') return;
    holding = false;
    popped = didPop;
    const p = players[turnIndex];
    if (didPop) {
      results.set(p.id, { score: 0, label: '💥 ¡Explotó! (0 pts)' });
      soundEngine.playExplosion();
      if (canvas) {
        const m = syncCanvasSize(canvas);
        particles.burst(m.width / 2, m.height * 0.5, '#ef4444', 24, 240);
      }
    } else {
      const diff = Math.abs(size - targetSize);
      const pts = Math.max(0, Math.round((1 - diff / 0.6) * 500));
      results.set(p.id, { score: pts, label: `${pts} pts (error ${Math.round(diff * 100)}%)` });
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
      statusText: p ? `${p.avatar} ${p.name}` : 'Globo a Punto',
      scores: players.map((pl) => {
        const r = results.get(pl.id);
        return { playerId: pl.id, name: pl.name, color: pl.color, value: r ? `${r.score} pts` : '—' };
      }),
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

    drawIslandBackdrop(ctx, width, height, timer, 'sunset');
    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, 'Mantén pulsado para inflar el globo');
      return;
    }

    const p = players[turnIndex];
    const cx = width / 2;
    const cy = height * 0.49;
    const maxR = Math.min(width, height) * 0.36;

    drawBadge(ctx, `${p.avatar} ${p.name} · Infla hasta el círculo punteado`, cx, 40, p.color, '#fffdf7', sketchFont(15, 700));

    // Meta punteada
    ctx.save();
    ctx.setLineDash([10, 7]);
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, targetSize * maxR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (!popped) {
      drawSketchLine(ctx, cx, cy + size * maxR, cx, cy + size * maxR + 58, SKETCH_PALETTE.ink, 3, 2);
      drawSketchCircle(ctx, cx, cy, size * maxR, {
        fill: size > targetSize + 0.08 ? '#ef4444' : p.color,
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 4,
        shadowOffset: 5,
      });
    }

    const msg =
      phase === 'reveal'
        ? results.get(p.id)?.label ?? ''
        : holding
        ? '¡Sigue inflando... suelta justo a tiempo!'
        : 'Mantén pulsado o mantén ESPACIO';
    drawTextCentered(ctx, msg, cx, height - 42, sketchFont(19, 700), popped ? '#be123c' : SKETCH_PALETTE.ink);
    particles.draw(ctx);
  }

  return {
    id: GLOBO_METADATA.id,
    name: GLOBO_METADATA.name,
    duration: DURATION,
    metadata: GLOBO_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      targetSize = 0.62 + Math.random() * 0.18;
      maxSize = targetSize + 0.18 + Math.random() * 0.1;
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
          phase = 'playing';
          emitHud();
        }
        return;
      }
      if (phase !== 'playing') return;
      const isActionKey = event.key === ' ' || event.key === 'Enter';
      if (event.type === 'pointer_down' || (event.type === 'key_down' && isActionKey)) {
        holding = true;
        soundEngine.playTap(2);
      } else if (event.type === 'pointer_up' || (event.type === 'key_up' && isActionKey)) {
        if (holding) finishTurn(false);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        if (holding) {
          size += dt * 0.42;
          if (size >= maxSize) {
            finishTurn(true);
            return;
          }
        }
        if (timer <= 0) {
          timer = 0;
          finishTurn(false);
          return;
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
