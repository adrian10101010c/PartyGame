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
  getSplitRects,
  isSplitZoneRotated,
  mapPointForSplitZone,
  sketchFont,
  syncCanvasSize,
  withSplitZoneTransform,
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

export const COLOR_INTRUS_METADATA: MinigameMetadata = {
  id: 'color-intrus',
  name: 'Color Intrús',
  category: 'mario_party',
  tag: 'Percepción',
  playersLabel: '1J Por turnos / 2J',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Cuadrícula de tonos casi idénticos; toca el único cuadrado diferente antes de que se agote el tiempo.',
  controlsTouch: 'Toca la casilla con color diferente',
  controlsKeyboard: 'Ratón / Táctil directo en la casilla',
  icon: '🎨',
  accentColor: '#ec4899',
};

const ROUND_DURATION = 15;

interface GridPuzzle {
  size: number;
  oddIndex: number;
  baseColor: string;
  oddColor: string;
  rect: { x: number; y: number; w: number; h: number };
}

interface BoardState {
  player: PlayerContext;
  score: number;
  cooldown: number;
  shake: number;
  puzzle: GridPuzzle;
}

function generatePuzzle(level: number): GridPuzzle {
  const size = level < 2 ? 3 : level < 5 ? 4 : level < 9 ? 5 : 6;
  const total = size * size;
  const oddIndex = Math.floor(Math.random() * total);
  const hue = Math.floor(Math.random() * 360);
  const sat = 65 + Math.floor(Math.random() * 20);
  const light = 46 + Math.floor(Math.random() * 14);
  const delta = Math.max(6, 18 - level * 1.4);
  const oddLight = light > 52 ? light - delta : light + delta;
  return {
    size,
    oddIndex,
    baseColor: `hsl(${hue}, ${sat}%, ${light}%)`,
    oddColor: `hsl(${hue}, ${sat}%, ${oddLight}%)`,
    rect: { x: 0, y: 0, w: 0, h: 0 },
  };
}

export function createColorIntrus(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let mode: 'split' | 'turn' = 'turn';
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let boards: BoardState[] = [];
  let scoreMap = new Map<string, number>();
  let timer = ROUND_DURATION;
  let totalTime = 0;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let hudAccum = 0;
  let finished = false;
  let lastW = 800;
  let lastH = 500;
  let isPortrait = false;
  const particles = new ParticleSystem();

  function setupCurrent(): void {
    if (mode === 'split') {
      boards = players.slice(0, 2).map((p) => ({
        player: p,
        score: 0,
        cooldown: 0,
        shake: 0,
        puzzle: generatePuzzle(0),
      }));
    } else {
      const p = players[turnIndex];
      boards = [
        {
          player: p,
          score: 0,
          cooldown: 0,
          shake: 0,
          puzzle: generatePuzzle(0),
        },
      ];
    }
    timer = ROUND_DURATION;
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: ROUND_DURATION,
      statusText:
        mode === 'split'
          ? '¡Encuentra el color intruso!'
          : `${players[turnIndex]?.avatar ?? ''} ${players[turnIndex]?.name ?? ''} (${turnIndex + 1}/${players.length})`,
      scores: players.map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: `${scoreMap.get(p.id) ?? 0}`,
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    const entries = players.map((p) => {
      const s = scoreMap.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: s,
        metricLabel: `${s} acierto${s === 1 ? '' : 's'}`,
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

  function handleTap(normX: number, normY: number): void {
    if (phase !== 'playing' || finished) return;
    const px = normX * lastW;
    const py = normY * lastH;

    const containers =
      boards.length === 2
        ? getSplitRects(lastW, lastH, 10)
        : [{ x: 0, y: 0, w: lastW, h: lastH }];

    for (let bi = 0; bi < boards.length; bi++) {
      const b = boards[bi];
      if (b.cooldown > 0) continue;
      const box = containers[bi];
      const pt =
        boards.length === 2
          ? mapPointForSplitZone(px, py, box, isSplitZoneRotated(bi as 0 | 1, isPortrait))
          : { x: px, y: py };
      const r = b.puzzle.rect;
      if (pt.x < r.x || pt.x > r.x + r.w || pt.y < r.y || pt.y > r.y + r.h) continue;

      const gap = Math.max(4, Math.floor(10 - b.puzzle.size));
      const cell = (r.w - gap * (b.puzzle.size - 1)) / b.puzzle.size;
      const col = Math.floor((pt.x - r.x) / (cell + gap));
      const row = Math.floor((pt.y - r.y) / (cell + gap));
      if (col < 0 || col >= b.puzzle.size || row < 0 || row >= b.puzzle.size) return;

      const idx = row * b.puzzle.size + col;
      if (idx === b.puzzle.oddIndex) {
        b.score += 1;
        scoreMap.set(b.player.id, b.score);
        soundEngine.playCoin(b.score % 5 === 0);
        particles.burst(px, py, b.puzzle.oddColor, 14, 180);
        b.puzzle = generatePuzzle(b.score);
      } else {
        b.cooldown = 0.75;
        b.shake = 1;
        soundEngine.playError();
      }
      emitHud();
      return;
    }
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height, isPortrait: portrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    isPortrait = portrait;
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
        `Tienes ${ROUND_DURATION}s para detectar el color intruso`
      );
      return;
    }

    const containers =
      boards.length === 2
        ? getSplitRects(width, height, 10)
        : [{ x: 0, y: 0, w: width, h: height }];

    boards.forEach((b, idx) => {
      const box = containers[idx];
      const shakeX = b.shake > 0 ? Math.sin(totalTime * 60) * 8 * b.shake : 0;
      const rotated = boards.length === 2 && isSplitZoneRotated(idx as 0 | 1, isPortrait);

      withSplitZoneTransform(ctx, box, rotated, () => {
        drawSketchRect(ctx, box.x + 10, box.y + 10, box.w - 20, box.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: b.cooldown > 0 ? '#ef4444' : SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: idx + 13,
        });

        drawBadge(
          ctx,
          `${b.player.avatar} ${b.player.name} · ${b.score} aciertos`,
          box.x + box.w / 2,
          box.y + 38,
          b.player.color,
          '#fffdf7',
          sketchFont(14, 700),
          14,
          6
        );

        const maxSide = Math.min(box.w - 44, box.h - 86, 380);
        const side = Math.max(120, maxSide);
        const gx = box.x + (box.w - side) / 2 + shakeX;
        const gy = box.y + 62 + (box.h - 80 - side) / 2;
        b.puzzle.rect = { x: gx, y: gy, w: side, h: side };

        const gap = Math.max(4, Math.floor(10 - b.puzzle.size));
        const cell = (side - gap * (b.puzzle.size - 1)) / b.puzzle.size;

        for (let i = 0; i < b.puzzle.size * b.puzzle.size; i++) {
          const col = i % b.puzzle.size;
          const row = Math.floor(i / b.puzzle.size);
          const cx = gx + col * (cell + gap);
          const cy = gy + row * (cell + gap);
          drawRoundedRect(ctx, cx, cy, cell, cell, Math.max(6, Math.min(14, cell * 0.2)));
          ctx.fillStyle = i === b.puzzle.oddIndex ? b.puzzle.oddColor : b.puzzle.baseColor;
          ctx.fill();
          ctx.strokeStyle = SKETCH_PALETTE.ink;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        if (b.cooldown > 0) {
          drawRoundedRect(ctx, gx, gy, side, side, 16);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
          ctx.fill();
          drawTextCentered(
            ctx,
            'ESPERA...',
            gx + side / 2,
            gy + side / 2,
            '800 22px system-ui, sans-serif',
            '#ffffff'
          );
        }
      });
    });

    particles.draw(ctx);
  }

  return {
    id: COLOR_INTRUS_METADATA.id,
    name: COLOR_INTRUS_METADATA.name,
    duration: ROUND_DURATION,
    metadata: COLOR_INTRUS_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList.length > 0 ? pList : [];
      mode = players.length === 2 ? 'split' : 'turn';
      turnIndex = 0;
      scoreMap = new Map(players.map((p) => [p.id, 0]));
      totalTime = 0;
      hudAccum = 0;
      finished = false;
      phase = 'playing';
      particles.clear();
      setupCurrent();
      emitHud();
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
          timer = ROUND_DURATION;
          soundEngine.playCountdown(true);
          emitHud();
        }
        return;
      }

      if (event.type === 'pointer_down') {
        handleTap(event.x, event.y);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      totalTime += deltaTime;
      particles.update(deltaTime);

      for (const b of boards) {
        b.cooldown = Math.max(0, b.cooldown - deltaTime);
        b.shake = Math.max(0, b.shake - deltaTime * 3.5);
      }

      if (phase === 'playing') {
        timer -= deltaTime;
        if (timer <= 0) {
          timer = 0;
          if (mode === 'split' || turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          turnIndex += 1;
          setupCurrent();
          phase = 'handoff';
          emitHud();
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
