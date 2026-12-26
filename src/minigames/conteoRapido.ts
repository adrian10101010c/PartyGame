import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawRoundedRect,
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

export const CONTEO_METADATA: MinigameMetadata = {
  id: 'conteo-rapido',
  name: 'Conteo Rápido',
  category: 'mario_party',
  tag: 'Agilidad mental',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Lluvia de objetos tropicales en pantalla. Ingresa la cifra exacta antes de que expire el temporizador de 8 segundos.',
  controlsTouch: 'Usa el teclado numérico en pantalla',
  controlsKeyboard: 'Teclas 0–9 · Backspace · Enter',
  icon: '🥥',
  accentColor: '#f59e0b',
};

const TURN_DURATION = 8;
const ICONS = ['🥥', '🍍', '⭐', '🐚'];

interface FallingObject {
  icon: string;
  xNorm: number;
  yNorm: number;
  driftX: number;
  speedY: number;
  phase: number;
  size: number;
}

interface TurnScore {
  player: PlayerContext;
  score: number;
  target: number;
  answer: number | null;
  diff: number;
}

interface KeyButton {
  label: string;
  value: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

type Phase = 'handoff' | 'playing' | 'reveal' | 'done';

export function createConteoRapido(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let phase: Phase = 'playing';
  let turnTimer = TURN_DURATION;
  let revealTimer = 0;
  let totalTime = 0;
  let targetCount = 10;
  let inputText = '';
  let objects: FallingObject[] = [];
  let keypadButtons: KeyButton[] = [];
  let scores: TurnScore[] = [];
  let hudAccum = 0;
  let finished = false;
  let lastWidth = 800;
  let lastHeight = 500;
  const particles = new ParticleSystem();

  function spawnObjects(count: number): FallingObject[] {
    const list: FallingObject[] = [];
    const cols = Math.ceil(Math.sqrt(count * 1.6));
    const rows = Math.ceil(count / cols);
    const chosenIcon = ICONS[Math.floor(Math.random() * ICONS.length)];
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const xBase = (col + 0.5) / cols;
      const yBase = (row + 0.5) / rows;
      list.push({
        icon: chosenIcon,
        xNorm: Math.min(0.92, Math.max(0.08, xBase + (Math.random() - 0.5) * 0.08)),
        yNorm: Math.min(0.88, Math.max(0.14, yBase + (Math.random() - 0.5) * 0.1)),
        driftX: (Math.random() - 0.5) * 0.04,
        speedY: 0.06 + Math.random() * 0.05,
        phase: Math.random() * Math.PI * 2,
        size: 32 + Math.random() * 10,
      });
    }
    return list;
  }

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    targetCount = 7 + Math.floor(Math.random() * 10); // 7..16
    objects = spawnObjects(targetCount);
    inputText = '';
    turnTimer = TURN_DURATION;
    revealTimer = 0;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, turnTimer),
      totalDuration: TURN_DURATION,
      statusText: p
        ? `${p.avatar} ${p.name} (${turnIndex + 1}/${players.length})`
        : 'Conteo Rápido',
      scores: players.map((pl) => {
        const sc = scores.find((s) => s.player.id === pl.id);
        return {
          playerId: pl.id,
          name: pl.name,
          color: pl.color,
          value: sc ? `${sc.score} pts` : '—',
        };
      }),
    });
  }

  function submitAnswer(): void {
    if (phase !== 'playing') return;
    const p = players[turnIndex];
    const parsed = inputText.length > 0 ? parseInt(inputText, 10) : null;
    const diff = parsed === null ? targetCount : Math.abs(parsed - targetCount);
    const pts =
      parsed === targetCount
        ? 100 + Math.round(Math.max(0, turnTimer) * 10)
        : parsed === null
        ? 0
        : Math.max(0, 80 - diff * 20);

    scores.push({
      player: p,
      score: pts,
      target: targetCount,
      answer: parsed,
      diff,
    });

    if (parsed === targetCount) {
      soundEngine.playSuccess();
      particles.burst(lastWidth / 2, lastHeight * 0.36, '#fbbf24', 24, 240);
    } else {
      soundEngine.playError();
    }

    phase = 'reveal';
    revealTimer = 0;
    emitHud();
  }

  function handleKeyValue(val: string): void {
    if (phase !== 'playing') return;
    if (val === 'DEL') {
      inputText = inputText.slice(0, -1);
      soundEngine.playTap(-2);
    } else if (val === 'OK') {
      submitAnswer();
    } else if (/^\d$/.test(val) && inputText.length < 2) {
      inputText += val;
      soundEngine.playTap(parseInt(val, 10) % 5);
    }
  }

  function computeResults(): MinigameResult[] {
    const entries = players.map((p) => {
      const s = scores.find((x) => x.player.id === p.id);
      if (!s) {
        return {
          playerId: p.id,
          playerName: p.name,
          score: 0,
          metricLabel: 'Sin respuesta',
          isBot: p.isBot,
        };
      }
      const label =
        s.answer === null
          ? `Tiempo (real: ${s.target})`
          : s.diff === 0
          ? `¡Exacto ${s.target}! (${s.score} pts)`
          : `Dijo ${s.answer} · real ${s.target} (${s.score} pts)`;
      return {
        playerId: p.id,
        playerName: p.name,
        score: s.score,
        tieBreaker: -s.diff,
        metricLabel: label,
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

  function computeKeypadLayout(width: number, height: number): KeyButton[] {
    const rows = [
      ['1', '2', '3', '4', '5'],
      ['6', '7', '8', '9', '0'],
      ['DEL', 'OK'],
    ];
    const padAreaTop = height * 0.65;
    const padAreaH = Math.min(height - padAreaTop - 14, 185);
    const padAreaW = Math.min(width - 28, 440);
    const startX = (width - padAreaW) / 2;
    const gap = 8;
    const rowH = (padAreaH - gap * 2) / 3;
    const out: KeyButton[] = [];

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const y = padAreaTop + r * (rowH + gap);
      if (r < 2) {
        const btnW = (padAreaW - gap * (row.length - 1)) / row.length;
        row.forEach((v, c) => {
          out.push({
            label: v,
            value: v,
            x: startX + c * (btnW + gap),
            y,
            w: btnW,
            h: rowH,
          });
        });
      } else {
        const delW = padAreaW * 0.35;
        const okW = padAreaW - delW - gap;
        out.push({ label: '⌫ Borrar', value: 'DEL', x: startX, y, w: delW, h: rowH });
        out.push({ label: '✓ Confirmar', value: 'OK', x: startX + delW + gap, y, w: okW, h: rowH });
      }
    }
    return out;
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height } = syncCanvasSize(canvas);
    lastWidth = width;
    lastHeight = height;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, totalTime, 'ocean');

    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(
        ctx,
        width,
        height,
        p.name,
        p.avatar,
        p.color,
        `Tienes ${TURN_DURATION}s para contar los objetos`
      );
      return;
    }

    // Arena de lluvia de objetos
    const arenaX = 16;
    const arenaY = 16;
    const arenaW = width - 32;
    const arenaH = height * 0.56 - 16;
    drawSketchRect(ctx, arenaX, arenaY, arenaW, arenaH, 22, {
      fill: 'rgba(255, 253, 247, 0.85)',
      stroke: SKETCH_PALETTE.ink,
      lineWidth: 3.5,
      shadowOffset: 5,
    });

    const p = players[turnIndex];
    drawBadge(
      ctx,
      phase === 'reveal'
        ? `Resultado: ${targetCount} objetos`
        : `${p.avatar} ${p.name} · ¿Cuántos ves?`,
      width / 2,
      arenaY + 26,
      p.color,
      '#fffdf7',
      sketchFont(15, 700)
    );

    ctx.save();
    ctx.beginPath();
    drawRoundedRect(ctx, arenaX, arenaY, arenaW, arenaH, 20);
    ctx.clip();
    for (const o of objects) {
      const ox = arenaX + o.xNorm * arenaW + Math.sin(totalTime * 2 + o.phase) * 8;
      const oy =
        arenaY +
        38 +
        ((o.yNorm * (arenaH - 64) + totalTime * o.speedY * arenaH) %
          Math.max(40, arenaH - 64));
      drawTextCentered(ctx, o.icon, ox, oy, `${Math.round(o.size)}px system-ui, sans-serif`, '#fff');
    }
    ctx.restore();

    // Pantalla de cifra ingresada
    const boxY = height * 0.56 + 6;
    const boxH = Math.max(38, height * 0.08);
    const boxW = Math.min(260, width - 60);
    drawSketchRect(ctx, width / 2 - boxW / 2, boxY, boxW, boxH, 14, {
      fill: SKETCH_PALETTE.paperCard,
      stroke: turnTimer < 2.5 ? '#ef4444' : SKETCH_PALETTE.ink,
      lineWidth: 3,
      shadowOffset: 3,
    });

    const displayVal =
      phase === 'reveal'
        ? (() => {
            const last = scores[scores.length - 1];
            return last && last.answer === targetCount
              ? `¡${targetCount} exacto! +${last.score}`
              : `Real: ${targetCount} · Tuyo: ${last?.answer ?? '—'}`;
          })()
        : inputText.length > 0
        ? inputText
        : '??';
    drawTextCentered(
      ctx,
      displayVal,
      width / 2,
      boxY + boxH / 2,
      phase === 'reveal' ? sketchFont(18, 700) : sketchFont(26, 700),
      phase === 'reveal'
        ? scores[scores.length - 1]?.diff === 0
          ? '#15803d'
          : '#b45309'
        : inputText.length > 0
        ? SKETCH_PALETTE.ink
        : SKETCH_PALETTE.inkMuted
    );

    // Teclado numérico táctil
    keypadButtons = computeKeypadLayout(width, height);
    for (const btn of keypadButtons) {
      drawSketchRect(ctx, btn.x, btn.y, btn.w, btn.h, 12, {
        fill: btn.value === 'OK' ? '#22c55e' : btn.value === 'DEL' ? '#fb7185' : SKETCH_PALETTE.paperCard,
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.5,
        shadowOffset: 2.5,
      });
      drawTextCentered(
        ctx,
        btn.label,
        btn.x + btn.w / 2,
        btn.y + btn.h / 2,
        sketchFont(19, 700),
        btn.value === 'OK' || btn.value === 'DEL' ? '#fffdf7' : SKETCH_PALETTE.ink
      );
    }

    particles.draw(ctx);
  }

  return {
    id: CONTEO_METADATA.id,
    name: CONTEO_METADATA.name,
    duration: TURN_DURATION,
    metadata: CONTEO_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList.length > 0 ? pList : [];
      scores = [];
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
          phase = 'playing';
          soundEngine.playCountdown(true);
          emitHud();
        }
        return;
      }

      if (event.type === 'pointer_down' && phase === 'playing') {
        const px = event.x * lastWidth;
        const py = event.y * lastHeight;
        for (const btn of keypadButtons) {
          if (px >= btn.x && px <= btn.x + btn.w && py >= btn.y && py <= btn.y + btn.h) {
            handleKeyValue(btn.value);
            return;
          }
        }
      } else if (event.type === 'key_down' && phase === 'playing') {
        const k = event.key ?? '';
        if (/^\d$/.test(k)) handleKeyValue(k);
        else if (k === 'Backspace') handleKeyValue('DEL');
        else if (k === 'Enter') handleKeyValue('OK');
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      totalTime += deltaTime;
      particles.update(deltaTime);

      if (phase === 'playing') {
        turnTimer -= deltaTime;
        if (turnTimer <= 0) {
          turnTimer = 0;
          submitAnswer();
        }
      } else if (phase === 'reveal') {
        revealTimer += deltaTime;
        if (revealTimer >= 1.55) {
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
