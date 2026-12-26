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
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const CRONOMETRO_METADATA: MinigameMetadata = {
  id: 'cronometro-ciego',
  name: 'Cronómetro Ciego',
  category: 'mario_party',
  tag: 'Precisión',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'El contador se oculta tras 2 segundos; detén el cronómetro lo más cerca posible del tiempo objetivo.',
  controlsTouch: 'Toca la pantalla para detener el reloj',
  controlsKeyboard: 'Espacio / Enter para detener',
  icon: '⏱️',
  accentColor: '#06b6d4',
};

const HIDE_AFTER = 2.0;

interface TurnEntry {
  player: PlayerContext;
  stoppedAt: number;
  error: number;
  score: number;
}

type Phase = 'handoff' | 'running' | 'reveal' | 'done';

export function createCronometroCiego(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let targetTime = 6.0;
  let maxTurnDuration = 12.0;
  let turnIndex = 0;
  let clock = 0;
  let revealTimer = 0;
  let totalTime = 0;
  let phase: Phase = 'running';
  let entries: TurnEntry[] = [];
  let hudAccum = 0;
  let finished = false;
  let lastW = 800;
  let lastH = 500;
  const particles = new ParticleSystem();

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    clock = 0;
    revealTimer = 0;
    phase = showHandOff ? 'handoff' : 'running';
    emitHud();
  }

  function stopClock(): void {
    if (phase !== 'running') return;
    const p = players[turnIndex];
    const err = Math.abs(clock - targetTime);
    const score = Math.max(0, Math.round((5 - err) * 100));
    entries.push({ player: p, stoppedAt: clock, error: err, score });

    if (err <= 0.25) {
      soundEngine.playSuccess();
      particles.burst(lastW / 2, lastH / 2, '#fbbf24', 28, 260);
    } else if (err <= 0.75) {
      soundEngine.playCoin(true);
      particles.burst(lastW / 2, lastH / 2, '#34d399', 16, 180);
    } else {
      soundEngine.playError();
    }
    phase = 'reveal';
    revealTimer = 0;
    emitHud();
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, maxTurnDuration - clock),
      totalDuration: maxTurnDuration,
      statusText: `Objetivo: ${targetTime.toFixed(2)}s · ${p?.avatar ?? ''} ${p?.name ?? ''}`,
      scores: players.map((pl) => {
        const e = entries.find((x) => x.player.id === pl.id);
        return {
          playerId: pl.id,
          name: pl.name,
          color: pl.color,
          value: e ? `±${e.error.toFixed(2)}s` : '—',
        };
      }),
    });
  }

  function computeResults(): MinigameResult[] {
    const list = players.map((p) => {
      const e = entries.find((x) => x.player.id === p.id);
      if (!e) {
        return {
          playerId: p.id,
          playerName: p.name,
          score: 0,
          metricLabel: 'Sin intento',
          isBot: p.isBot,
        };
      }
      return {
        playerId: p.id,
        playerName: p.name,
        score: e.score,
        tieBreaker: -e.error,
        metricLabel: `${e.stoppedAt.toFixed(2)}s (error ±${e.error.toFixed(2)}s)`,
        isBot: p.isBot,
      };
    });
    return rankResults(list);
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
    lastW = width;
    lastH = height;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, totalTime, 'sunset');

    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(
        ctx,
        width,
        height,
        p.name,
        p.avatar,
        p.color,
        `Detén el cronómetro exactamente en ${targetTime.toFixed(2)}s`
      );
      return;
    }

    const cx = width / 2;
    const cy = height / 2;
    const hidden = phase === 'running' && clock >= HIDE_AFTER;
    const p = players[turnIndex];

    drawBadge(
      ctx,
      `${p.avatar} ${p.name} · OBJETIVO: ${targetTime.toFixed(2)}s`,
      cx,
      Math.max(46, cy - 140),
      p.color,
      '#ffffff',
      '800 16px system-ui, sans-serif',
      20,
      8
    );

    const panelW = Math.min(width - 48, 380);
    const panelH = 160;
    drawSketchRect(ctx, cx - panelW / 2, cy - panelH / 2 - 12, panelW, panelH, 28, {
      fill: hidden ? '#bae6fd' : SKETCH_PALETTE.paperCard,
      stroke: SKETCH_PALETTE.ink,
      lineWidth: 4,
      shadowOffset: 6,
    });

    const clockText = hidden ? '??.??' : `${clock.toFixed(2)}s`;
    drawTextCentered(
      ctx,
      clockText,
      cx,
      cy - 18,
      '900 60px ui-monospace, SFMono-Regular, Menlo, monospace',
      SKETCH_PALETTE.ink
    );

    if (phase === 'running') {
      drawTextCentered(
        ctx,
        hidden ? 'El reloj está oculto... ¡confía en tu ritmo!' : `Se oculta en ${(HIDE_AFTER - clock).toFixed(1)}s`,
        cx,
        cy + 36,
        sketchFont(16, 600),
        SKETCH_PALETTE.inkSoft
      );
      drawBadge(
        ctx,
        '¡TOCA O PULSA ESPACIO PARA PARAR!',
        cx,
        Math.min(height - 52, cy + 125),
        '#06b6d4',
        '#fffdf7',
        sketchFont(15, 700),
        20,
        9
      );
    } else if (phase === 'reveal') {
      const last = entries[entries.length - 1];
      drawTextCentered(
        ctx,
        last ? `Error: ±${last.error.toFixed(2)}s · ${last.score} pts` : '',
        cx,
        cy + 36,
        sketchFont(19, 700),
        last && last.error <= 0.35 ? '#15803d' : '#b45309'
      );
    }

    particles.draw(ctx);
  }

  return {
    id: CRONOMETRO_METADATA.id,
    name: CRONOMETRO_METADATA.name,
    duration: 15,
    metadata: CRONOMETRO_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList.length > 0 ? pList : [];
      // Objetivo entre 5.0s y 9.0s en pasos de 0.5s
      targetTime = 5.0 + Math.floor(Math.random() * 9) * 0.5;
      maxTurnDuration = targetTime + 6.0;
      entries = [];
      totalTime = 0;
      hudAccum = 0;
      finished = false;
      particles.clear();
      startTurn(0, players.length > 1);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (
          event.type === 'pointer_down' ||
          (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))
        ) {
          phase = 'running';
          clock = 0;
          soundEngine.playCountdown(true);
          emitHud();
        }
        return;
      }

      if (phase === 'running') {
        if (
          event.type === 'pointer_down' ||
          (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))
        ) {
          stopClock();
        }
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      totalTime += deltaTime;
      particles.update(deltaTime);

      if (phase === 'running') {
        clock += deltaTime;
        if (clock >= maxTurnDuration) {
          clock = maxTurnDuration;
          stopClock();
        }
      } else if (phase === 'reveal') {
        revealTimer += deltaTime;
        if (revealTimer >= 1.65) {
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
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
      return computeResults();
    },

    destroy() {
      finished = true;
      particles.clear();
      canvas = null;
    },
  };
}
