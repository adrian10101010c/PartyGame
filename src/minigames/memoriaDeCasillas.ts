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

export const MEMORIA_METADATA: MinigameMetadata = {
  id: 'memoria-de-casillas',
  name: 'Memoria de Casillas',
  category: 'mario_party',
  tag: 'Memoria',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Reproduce secuencias luminosas y sonoras estilo Simon Says, con incremento gradual de elementos por ronda.',
  controlsTouch: 'Toca los 4 cuadrantes en orden',
  controlsKeyboard: 'Teclas Q/W/A/S o 1/2/3/4',
  icon: '🎵',
  accentColor: '#8b5cf6',
};

const TURN_DURATION = 45;
const PAD_COLORS = [
  { base: '#e11d48', lit: '#fda4af', label: 'Q / 1' }, // Coral
  { base: '#0284c7', lit: '#7dd3fc', label: 'W / 2' }, // Océano
  { base: '#d97706', lit: '#fde047', label: 'A / 3' }, // Oro
  { base: '#059669', lit: '#6ee7b7', label: 'S / 4' }, // Palma
];

interface PadRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TurnResult {
  player: PlayerContext;
  roundsCleared: number;
  correctNotes: number;
}

type Phase = 'handoff' | 'showing' | 'input' | 'round_ok' | 'fail' | 'done';

export function createMemoriaDeCasillas(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let phase: Phase = 'showing';
  let turnTimer = TURN_DURATION;
  let sequence: number[] = [];
  let inputPos = 0;
  let showIndex = 0;
  let showTimer = 0;
  let activePad = -1;
  let activePadTimer = 0;
  let roundOkTimer = 0;
  let roundsCleared = 0;
  let totalNotes = 0;
  let totalTime = 0;
  let resultsMap = new Map<string, TurnResult>();
  let padRects: PadRect[] = [];
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function addStep(): void {
    sequence.push(Math.floor(Math.random() * 4));
  }

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    turnTimer = TURN_DURATION;
    roundsCleared = 0;
    totalNotes = 0;
    sequence = [];
    for (let i = 0; i < 3; i++) addStep();
    inputPos = 0;
    showIndex = 0;
    showTimer = 0.45;
    activePad = -1;
    phase = showHandOff ? 'handoff' : 'showing';
    emitHud();
  }

  function saveCurrentTurn(): void {
    const p = players[turnIndex];
    if (!p) return;
    resultsMap.set(p.id, { player: p, roundsCleared, correctNotes: totalNotes });
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, turnTimer),
      totalDuration: TURN_DURATION,
      statusText: p
        ? `${p.avatar} ${p.name} · Nivel ${roundsCleared + 1}`
        : 'Memoria de Casillas',
      scores: players.map((pl) => {
        const res = resultsMap.get(pl.id);
        const val =
          pl.id === p?.id
            ? `R${roundsCleared + 1} (${totalNotes})`
            : res
            ? `R${res.roundsCleared} (${res.correctNotes})`
            : '—';
        return { playerId: pl.id, name: pl.name, color: pl.color, value: val };
      }),
    });
  }

  function pressPad(idx: number): void {
    if (phase !== 'input' || finished) return;
    activePad = idx;
    activePadTimer = 0.25;
    soundEngine.playSimonNote(idx, 0.22);

    const rect = padRects[idx];
    if (rect) {
      particles.ring(rect.x + rect.w / 2, rect.y + rect.h / 2, PAD_COLORS[idx].lit, 20);
    }

    if (sequence[inputPos] === idx) {
      inputPos += 1;
      totalNotes += 1;
      if (inputPos >= sequence.length) {
        roundsCleared += 1;
        phase = 'round_ok';
        roundOkTimer = 0;
        soundEngine.playSuccess();
        if (rect) {
          particles.burst(lastW / 2, lastH / 2, '#fde047', 20, 220);
        }
      }
      emitHud();
    } else {
      soundEngine.playError();
      saveCurrentTurn();
      phase = 'fail';
      roundOkTimer = 0;
      emitHud();
    }
  }

  function computeResults(): MinigameResult[] {
    const entries = players.map((p) => {
      const r = resultsMap.get(p.id);
      const rc = r ? r.roundsCleared : p.id === players[turnIndex]?.id ? roundsCleared : 0;
      const tn = r ? r.correctNotes : p.id === players[turnIndex]?.id ? totalNotes : 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: rc * 100 + tn * 10,
        metricLabel: `Ronda ${rc} (${tn} notas)`,
        isBot: p.isBot,
      };
    });
    return rankResults(entries);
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
        'Observa la secuencia luminosa y repítela'
      );
      return;
    }

    const status =
      phase === 'showing'
        ? 'OBSERVA LA SECUENCIA...'
        : phase === 'input'
        ? `¡TU TURNO! (${inputPos}/${sequence.length})`
        : phase === 'round_ok'
        ? '¡PERFECTO! +1 casilla'
        : '¡UPS! Fin del turno';
    const statusBg =
      phase === 'input' ? '#10b981' : phase === 'fail' ? '#ef4444' : phase === 'round_ok' ? '#f59e0b' : 'rgba(15,23,42,0.75)';

    drawBadge(ctx, status, width / 2, 34, statusBg, '#ffffff', '800 15px system-ui, sans-serif', 20, 9);

    const boardSize = Math.min(width - 48, height - 110, 420);
    const gap = 14;
    const cell = (boardSize - gap) / 2;
    const startX = (width - boardSize) / 2;
    const startY = 64 + (height - 84 - boardSize) / 2;

    padRects = [];
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = startX + col * (cell + gap);
      const y = startY + row * (cell + gap);
      padRects.push({ x, y, w: cell, h: cell });

      const lit = activePad === i;
      const cfg = PAD_COLORS[i];
      ctx.save();
      drawSketchRect(ctx, x, y, cell, cell, 24, {
        fill: lit ? cfg.lit : cfg.base,
        stroke: SKETCH_PALETTE.ink,
        lineWidth: lit ? 5 : 3.5,
        shadowOffset: lit ? 2 : 5,
        seed: i + 31,
      });
      if (lit) {
        ctx.shadowColor = cfg.lit;
        ctx.shadowBlur = 18;
      }
      ctx.restore();

      drawTextCentered(
        ctx,
        cfg.label,
        x + cell / 2,
        y + cell / 2,
        sketchFont(20, 700),
        lit ? SKETCH_PALETTE.ink : '#fffdf7'
      );
    }

    particles.draw(ctx);
  }

  return {
    id: MEMORIA_METADATA.id,
    name: MEMORIA_METADATA.name,
    duration: TURN_DURATION,
    metadata: MEMORIA_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList.length > 0 ? pList : [];
      resultsMap = new Map();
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
          phase = 'showing';
          emitHud();
        }
        return;
      }

      if (phase !== 'input') return;
      if (event.type === 'pointer_down') {
        const px = event.x * lastW;
        const py = event.y * lastH;
        for (let i = 0; i < padRects.length; i++) {
          const r = padRects[i];
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            pressPad(i);
            return;
          }
        }
      } else if (event.type === 'key_down') {
        const k = event.key?.toLowerCase() ?? '';
        if (k === 'q' || k === '1') pressPad(0);
        else if (k === 'w' || k === '2') pressPad(1);
        else if (k === 'a' || k === '3') pressPad(2);
        else if (k === 's' || k === '4') pressPad(3);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      totalTime += deltaTime;
      particles.update(deltaTime);

      if (activePadTimer > 0) {
        activePadTimer -= deltaTime;
        if (activePadTimer <= 0 && phase !== 'showing') {
          activePad = -1;
        }
      }

      if (phase === 'showing' || phase === 'input') {
        turnTimer -= deltaTime;
        if (turnTimer <= 0) {
          turnTimer = 0;
          saveCurrentTurn();
          phase = 'fail';
          roundOkTimer = 0;
          emitHud();
        }
      }

      if (phase === 'showing') {
        showTimer -= deltaTime;
        if (showTimer <= 0) {
          if (activePad !== -1) {
            activePad = -1;
            showTimer = 0.22;
          } else if (showIndex < sequence.length) {
            const idx = sequence[showIndex];
            activePad = idx;
            activePadTimer = 0.36;
            soundEngine.playSimonNote(idx, 0.3);
            showIndex += 1;
            showTimer = 0.42;
          } else {
            activePad = -1;
            inputPos = 0;
            phase = 'input';
            emitHud();
          }
        }
      } else if (phase === 'round_ok') {
        roundOkTimer += deltaTime;
        if (roundOkTimer >= 0.85) {
          addStep();
          showIndex = 0;
          showTimer = 0.35;
          phase = 'showing';
          emitHud();
        }
      } else if (phase === 'fail') {
        roundOkTimer += deltaTime;
        if (roundOkTimer >= 1.2) {
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
        }
      }

      hudAccum += deltaTime;
      if (hudAccum >= 0.12) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      saveCurrentTurn();
      return computeResults();
    },

    destroy() {
      finished = true;
      particles.clear();
      canvas = null;
    },
  };
}
