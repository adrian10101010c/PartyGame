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

export const TORRE_COCOS_METADATA: MinigameMetadata = {
  id: 'torre-de-cocos',
  name: 'Torre de Cocos',
  category: 'mario_party',
  tag: 'Precisión',
  playersLabel: '1J Por turnos',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Suelta los bloques de coco para apilar la torre más alta posible. ¡Alinear perfecto suma +2!',
  controlsTouch: 'Toca para soltar el bloque',
  controlsKeyboard: 'Espacio / Enter para soltar',
  icon: '🏗️',
  accentColor: '#d97706',
};

const DURATION = 15;
interface Block {
  x: number; // centro 0..1
  w: number; // 0..1
  color: string;
}

const COLORS = ['#fbbf24', '#f97316', '#4ade80', '#38bdf8', '#a78bfa'];

export function createTorreDeCocos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let players: PlayerContext[] = [];
  let turnIndex = 0;
  let timer = DURATION;
  let stack: Block[] = [];
  let swingX = 0.5;
  let swingDir: 1 | -1 = 1;
  let score = 0;
  let bonusText = '';
  let bonusTimer = 0;
  let scoresMap = new Map<string, number>();
  let phase: 'handoff' | 'playing' | 'fail' | 'done' = 'playing';
  let failTimer = 0;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function startTurn(idx: number, showHandOff: boolean): void {
    turnIndex = idx;
    timer = DURATION;
    score = 0;
    stack = [{ x: 0.5, w: 0.34, color: '#92400e' }];
    swingX = 0.25;
    swingDir = 1;
    bonusText = '';
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function drop(): void {
    if (phase !== 'playing' || finished) return;
    const top = stack[stack.length - 1];
    const dist = Math.abs(swingX - top.x);
    if (dist > top.w * 0.65) {
      soundEngine.playError();
      scoresMap.set(players[turnIndex].id, score);
      phase = 'fail';
      failTimer = 0;
      bonusText = '¡Se cayó la torre!';
      return;
    }

    const perfect = dist < 0.03;
    const newW = perfect ? top.w : Math.max(0.1, top.w - dist * 0.55);
    const newX = perfect ? top.x : (top.x + swingX) / 2;
    stack.push({ x: newX, w: newW, color: COLORS[stack.length % COLORS.length] });
    score += perfect ? 2 : 1;
    scoresMap.set(players[turnIndex].id, score);
    bonusText = perfect ? '¡PERFECTO +2!' : '+1';
    bonusTimer = 0.6;
    soundEngine.playCoin(perfect);
    if (canvas) {
      const m = syncCanvasSize(canvas);
      particles.burst(newX * m.width, m.height * 0.65, perfect ? '#fbbf24' : '#4ade80', 12, 160);
    }
    emitHud();
  }

  function emitHud(): void {
    const p = players[turnIndex];
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: p ? `${p.avatar} ${p.name}` : 'Torre de Cocos',
      scores: players.map((pl) => ({
        playerId: pl.id,
        name: pl.name,
        color: pl.color,
        value: `${pl.id === p?.id ? score : scoresMap.get(pl.id) ?? '—'}`,
      })),
    });
  }

  function computeResults(): MinigameResult[] {
    const entries = players.map((p) => {
      const s = scoresMap.get(p.id) ?? 0;
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts (${Math.max(0, s)} altura)`, isBot: p.isBot };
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
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = players[turnIndex];
      drawHandOffOverlay(ctx, width, height, p.name, p.avatar, p.color, '¡Apila los bloques de coco!');
      return;
    }

    const p = players[turnIndex];
    drawBadge(ctx, `${p.avatar} ${p.name} · ${score} pts`, width / 2, 36, p.color, '#fffdf7', sketchFont(15, 700));

    const arenaW = Math.min(width - 40, 480);
    const arenaX = (width - arenaW) / 2;
    const baseY = height - 48;
    const blockH = 26;

    // Mostrar los últimos 9 bloques visibles
    const visibleStart = Math.max(0, stack.length - 9);
    const visible = stack.slice(visibleStart);
    visible.forEach((b, vi) => {
      const bw = b.w * arenaW;
      const bx = arenaX + b.x * arenaW - bw / 2;
      const by = baseY - (vi + 1) * (blockH + 4);
      drawSketchRect(ctx, bx, by, bw, blockH, 8, { fill: b.color, stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 2.5 });
    });

    if (phase === 'playing') {
      const top = stack[stack.length - 1];
      const bw = top.w * arenaW;
      const bx = arenaX + swingX * arenaW - bw / 2;
      const by = Math.max(76, baseY - (visible.length + 2.2) * (blockH + 4));
      drawSketchRect(ctx, bx, by, bw, blockH, 8, { fill: '#fb7185', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 3 });
    }

    if (bonusTimer > 0 || phase === 'fail') {
      drawTextCentered(ctx, bonusText, width / 2, 74, sketchFont(22, 700), phase === 'fail' ? '#be123c' : '#15803d');
    }

    drawTextCentered(ctx, 'Toca o pulsa ESPACIO para soltar', width / 2, height - 18, sketchFont(13, 600), SKETCH_PALETTE.inkMuted);
    particles.draw(ctx);
  }

  return {
    id: TORRE_COCOS_METADATA.id,
    name: TORRE_COCOS_METADATA.name,
    duration: DURATION,
    metadata: TORRE_COCOS_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      players = pList;
      scoresMap = new Map();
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
      if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
        drop();
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      bonusTimer = Math.max(0, bonusTimer - dt);

      if (phase === 'playing') {
        timer -= dt;
        const speed = Math.min(1.15, 0.55 + stack.length * 0.045);
        swingX += swingDir * speed * dt;
        if (swingX >= 0.85) { swingX = 0.85; swingDir = -1; }
        if (swingX <= 0.15) { swingX = 0.15; swingDir = 1; }
        if (timer <= 0) {
          timer = 0;
          scoresMap.set(players[turnIndex].id, score);
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
        }
      } else if (phase === 'fail') {
        failTimer += dt;
        if (failTimer >= 1.1) {
          if (turnIndex + 1 >= players.length) {
            completeGame();
            return;
          }
          startTurn(turnIndex + 1, players.length > 1);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      if (players[turnIndex]) scoresMap.set(players[turnIndex].id, score);
      return computeResults();
    },

    destroy() {
      finished = true;
      particles.clear();
      canvas = null;
    },
  };
}
