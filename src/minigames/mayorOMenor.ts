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
  getSplitRects,
  hitSplitZone,
  isSplitZoneRotated,
  mapPointForSplitZone,
  sketchFont,
  syncCanvasSize,
  withSplitZoneTransform,
} from '../core/canvasUtils';
import { buildDuelHeats } from '../core/heats';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';

export const MAYOR_MENOR_METADATA: MinigameMetadata = {
  id: 'mayor-o-menor',
  name: 'Mayor o Menor',
  category: 'mario_party',
  tag: 'Cálculo rápido',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Dos cartas u operaciones sencillas en pantalla dividida; el primero en elegir la mayor gana el punto.',
  controlsTouch: 'Toca la carta MAYOR en tu mitad',
  controlsKeyboard: 'J1: A / D · J2: ← / →',
  icon: '🃏',
  accentColor: '#3b82f6',
};

const MAX_ROUNDS = 7;
const HEAT_DURATION = 20;

interface CardPair {
  leftExpr: string;
  leftVal: number;
  rightExpr: string;
  rightVal: number;
  winner: 0 | 1;
}

function makeExpr(): { expr: string; val: number } {
  const kind = Math.floor(Math.random() * 4);
  if (kind === 0) {
    const a = 3 + Math.floor(Math.random() * 14);
    const b = 2 + Math.floor(Math.random() * 11);
    return { expr: `${a} + ${b}`, val: a + b };
  }
  if (kind === 1) {
    const a = 12 + Math.floor(Math.random() * 16);
    const b = 2 + Math.floor(Math.random() * 10);
    return { expr: `${a} − ${b}`, val: a - b };
  }
  if (kind === 2) {
    const a = 2 + Math.floor(Math.random() * 6);
    const b = 2 + Math.floor(Math.random() * 6);
    return { expr: `${a} × ${b}`, val: a * b };
  }
  const n = 5 + Math.floor(Math.random() * 24);
  return { expr: String(n), val: n };
}

function generateCardPair(): CardPair {
  let left = makeExpr();
  let right = makeExpr();
  let guard = 0;
  while (left.val === right.val && guard < 20) {
    right = makeExpr();
    guard++;
  }
  if (left.val === right.val) {
    right = { expr: String(left.val + 2), val: left.val + 2 };
  }
  return {
    leftExpr: left.expr,
    leftVal: left.val,
    rightExpr: right.expr,
    rightVal: right.val,
    winner: left.val > right.val ? 0 : 1,
  };
}

export function createMayorOMenor(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let roundIndex = 0;
  let timer = HEAT_DURATION;
  let pair: CardPair = generateCardPair();
  let scoreMap = new Map<string, number>();
  let phase: 'playing' | 'round_end' | 'handoff' | 'done' = 'playing';
  let roundEndTimer = 0;
  let winnerSide: 0 | 1 | null = null;
  let feedbackText = '';
  let botTimer = 0;
  let botDelay = 1.6;
  let isPortrait = false;
  let cardRects: Array<[{ x: number; y: number; w: number; h: number }, { x: number; y: number; w: number; h: number }]> = [];
  let lastW = 800;
  let lastH = 500;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function currentPlayers(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function nextRound(): void {
    pair = generateCardPair();
    phase = 'playing';
    winnerSide = null;
    feedbackText = '';
    botTimer = 0;
    botDelay = 1.2 + Math.random() * 1.1;
  }

  function emitHud(): void {
    const p = currentPlayers();
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: HEAT_DURATION,
      statusText: `Ronda ${Math.min(roundIndex + 1, MAX_ROUNDS)}/${MAX_ROUNDS}`,
      scores: p.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: `${scoreMap.get(pl.id) ?? 0} pts`,
      })),
    });
  }

  function choose(side: 0 | 1, cardChoice: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const players = currentPlayers();
    const other: 0 | 1 = side === 0 ? 1 : 0;

    if (cardChoice === pair.winner) {
      const w = players[side];
      scoreMap.set(w.id, (scoreMap.get(w.id) ?? 0) + 1);
      winnerSide = side;
      feedbackText = `¡${w.name} acertó!`;
      soundEngine.playSuccess();
    } else {
      const w = players[other];
      scoreMap.set(w.id, (scoreMap.get(w.id) ?? 0) + 1);
      winnerSide = other;
      feedbackText = `Error de ${players[side].name} · +1 para ${w.name}`;
      soundEngine.playError();
    }

    if (canvas) {
      const rects = getSplitRects(lastW, lastH, 8);
      const r = rects[winnerSide];
      particles.burst(r.x + r.w / 2, r.y + r.h / 2, '#fbbf24', 16, 200);
    }

    phase = 'round_end';
    roundEndTimer = 0;
    emitHud();
  }

  function advanceHeatOrRound(): void {
    roundIndex += 1;
    if (roundIndex >= MAX_ROUNDS || timer <= 0) {
      heatIndex += 1;
      if (heatIndex >= heats.length) {
        completeGame();
        return;
      }
      roundIndex = 0;
      timer = HEAT_DURATION;
      phase = 'handoff';
      emitHud();
      return;
    }
    nextRound();
    emitHud();
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = scoreMap.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: s,
        metricLabel: `${s} pt${s === 1 ? '' : 's'}`,
        isBot: p.isBot,
      };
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
    const { ctx, width, height, isPortrait: portrait } = syncCanvasSize(canvas);
    lastW = width;
    lastH = height;
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');

    if (phase === 'handoff') {
      const p = currentPlayers();
      drawHandOffOverlay(
        ctx,
        width,
        height,
        `${p[0].name} vs ${p[1].name}`,
        '🃏',
        '#3b82f6',
        `Manga ${heatIndex + 1}/${heats.length} — ¡Elige la carta MAYOR!`
      );
      return;
    }

    const pList = currentPlayers();
    const rects = getSplitRects(width, height, 10);
    cardRects = [];

    for (let s = 0; s < 2; s++) {
      const r = rects[s];
      const p = pList[s];
      const rotated = isSplitZoneRotated(s as 0 | 1, isPortrait);

      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: phase === 'round_end' && winnerSide === s ? '#dcfce7' : SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: s + 40,
        });

        const cx = r.x + r.w / 2;
        drawBadge(
          ctx,
          `${p.avatar} ${p.name} · ${scoreMap.get(p.id) ?? 0} pts`,
          cx,
          r.y + 38,
          p.color,
          '#fffdf7',
          sketchFont(14, 700),
          14,
          6
        );

        drawTextCentered(
          ctx,
          phase === 'round_end' ? feedbackText : '¿Cuál es MAYOR?',
          cx,
          r.y + 72,
          sketchFont(16, 700),
          SKETCH_PALETTE.inkSoft
        );

        const gap = 16;
        const cardW = Math.min(180, (r.w - 52 - gap) / 2);
        const cardH = Math.min(170, Math.max(96, r.h - 140));
        const startX = cx - cardW - gap / 2;
        const cardY = r.y + (r.h - cardH) / 2 + 16;

        const c0 = { x: startX, y: cardY, w: cardW, h: cardH };
        const c1 = { x: startX + cardW + gap, y: cardY, w: cardW, h: cardH };
        cardRects.push([c0, c1]);

        const cards = [
          { rect: c0, expr: pair.leftExpr, val: pair.leftVal, idx: 0 },
          { rect: c1, expr: pair.rightExpr, val: pair.rightVal, idx: 1 },
        ];

        for (const c of cards) {
          const isCorrect = phase === 'round_end' && c.idx === pair.winner;
          drawSketchRect(ctx, c.rect.x, c.rect.y, c.rect.w, c.rect.h, 18, {
            fill: isCorrect ? '#86efac' : SKETCH_PALETTE.paperWarm,
            stroke: SKETCH_PALETTE.ink,
            lineWidth: isCorrect ? 4 : 3,
            shadowOffset: 4,
            seed: c.idx + s * 5,
          });

          drawTextCentered(
            ctx,
            c.expr,
            c.rect.x + c.rect.w / 2,
            c.rect.y + c.rect.h / 2 - (phase === 'round_end' ? 12 : 0),
            sketchFont(Math.min(28, Math.max(18, Math.round(cardW * 0.2))), 700),
            SKETCH_PALETTE.ink
          );

          if (phase === 'round_end') {
            drawTextCentered(
              ctx,
              `= ${c.val}`,
              c.rect.x + c.rect.w / 2,
              c.rect.y + c.rect.h / 2 + 22,
              sketchFont(16, 700),
              isCorrect ? '#166534' : SKETCH_PALETTE.inkSoft
            );
          }
        }

        drawTextCentered(
          ctx,
          s === 0 ? 'A (Izq) · D (Der)' : '← (Izq) · → (Der)',
          cx,
          r.y + r.h - 26,
          sketchFont(13, 600),
          SKETCH_PALETTE.inkMuted
        );
      });
    }

    particles.draw(ctx);
  }

  return {
    id: MAYOR_MENOR_METADATA.id,
    name: MAYOR_MENOR_METADATA.name,
    duration: HEAT_DURATION,
    metadata: MAYOR_MENOR_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      roundIndex = 0;
      timer = HEAT_DURATION;
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      hudAccum = 0;
      finished = false;
      particles.clear();
      nextRound();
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
          nextRound();
          emitHud();
        }
        return;
      }

      if (phase !== 'playing') return;
      if (event.type === 'pointer_down') {
        const side = hitSplitZone(event.x, event.y, isPortrait);
        const zone = getSplitRects(lastW, lastH, 8)[side];
        const pt = mapPointForSplitZone(event.x * lastW, event.y * lastH, zone, isSplitZoneRotated(side, isPortrait));
        const rects = cardRects[side];
        if (!rects) return;
        for (let c = 0; c < 2; c++) {
          const r = rects[c];
          if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
            choose(side, c as 0 | 1);
            return;
          }
        }
      } else if (event.type === 'key_down') {
        const k = event.key ?? '';
        if (k === 'a' || k === 'A') choose(0, 0);
        else if (k === 'd' || k === 'D') choose(0, 1);
        else if (k === 'ArrowLeft') choose(1, 0);
        else if (k === 'ArrowRight') choose(1, 1);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      particles.update(deltaTime);

      if (phase === 'playing') {
        timer -= deltaTime;
        const p = currentPlayers();
        if (p[1].isBot) {
          botTimer += deltaTime;
          if (botTimer >= botDelay) {
            const pickRight = Math.random() < 0.78 ? pair.winner : (pair.winner === 0 ? 1 : 0);
            choose(1, pickRight as 0 | 1);
          }
        }
        if (timer <= 0) {
          timer = 0;
          advanceHeatOrRound();
        }
      } else if (phase === 'round_end') {
        roundEndTimer += deltaTime;
        if (roundEndTimer >= 0.95) {
          advanceHeatOrRound();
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
