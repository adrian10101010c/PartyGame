import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawRoundedRect,
  drawSketchCircle,
  drawSketchRect,
  drawTextCentered,
  ensureCanvas,
  getSplitRects,
  hitSplitZone,
  isSplitZoneRotated,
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

export const TAPOMETRO_METADATA: MinigameMetadata = {
  id: 'tapometro',
  name: 'Tapómetro',
  category: 'mario_party',
  tag: 'Velocidad',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Duelo de resistencia táctil: acumula la mayor cantidad de pulsaciones en una ventana estricta de 10 segundos.',
  controlsTouch: 'Pulsa rápido en tu mitad',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '👆',
  accentColor: '#ff6b4a',
};

const HEAT_DURATION = 10;

export function createTapometro(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let counts = new Map<string, number>();
  let bounce: [number, number] = [0, 0];
  let timer = HEAT_DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let botTimer = 0;
  let botInterval = 0.155;
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function currentPair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function emitHud(): void {
    const pair = currentPair();
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: HEAT_DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Pulsa sin parar!',
      scores: pair.map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: `${counts.get(p.id) ?? 0}`,
      })),
    });
  }

  function tapSide(side: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const p = currentPair()[side];
    const next = (counts.get(p.id) ?? 0) + 1;
    counts.set(p.id, next);
    bounce[side] = 1;
    if (!p.isBot) {
      soundEngine.playTap(side === 0 ? 0 : 2);
    }
    if (canvas) {
      const m = syncCanvasSize(canvas);
      const rects = getSplitRects(m.width, m.height, 8);
      const r = rects[side];
      particles.ring(r.x + r.w / 2, r.y + r.h / 2 + 24, p.accentColor, 26);
    }
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const c = counts.get(p.id) ?? 0;
      return {
        playerId: p.id,
        playerName: p.name,
        score: c,
        metricLabel: `${c} toque${c === 1 ? '' : 's'}`,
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
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');

    if (phase === 'handoff') {
      const pair = currentPair();
      drawHandOffOverlay(
        ctx,
        width,
        height,
        `${pair[0].name} vs ${pair[1].name}`,
        `${pair[0].avatar}👆${pair[1].avatar}`,
        '#ff6b4a',
        `Manga ${heatIndex + 1} de ${heats.length} — ¡10 segundos de pura velocidad!`
      );
      return;
    }

    const pair = currentPair();
    const rects = getSplitRects(width, height, 10);
    const maxCount = Math.max(25, counts.get(pair[0].id) ?? 0, counts.get(pair[1].id) ?? 0);

    for (let i = 0; i < 2; i++) {
      const r = rects[i];
      const p = pair[i];
      const c = counts.get(p.id) ?? 0;
      const ratio = Math.min(1, c / maxCount);

      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 24, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 20,
        });

        const fillH = (r.h - 28) * ratio;
        ctx.save();
        drawRoundedRect(ctx, r.x + 14, r.y + 14, r.w - 28, r.h - 28, 20);
        ctx.clip();
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.2;
        ctx.fillRect(r.x + 14, r.y + r.h - 14 - fillH, r.w - 28, fillH);
        ctx.restore();

        const cx = r.x + r.w / 2;
        drawBadge(ctx, `${p.avatar} ${p.name}`, cx, r.y + 42, p.color, '#fffdf7', sketchFont(15, 700), 16, 6);

        const baseR = Math.min(r.w, r.h) * 0.22;
        const btnR = baseR * (1 + bounce[i] * 0.14);
        const btnY = r.y + r.h * 0.56;

        drawSketchCircle(ctx, cx, btnY, btnR, {
          fill: p.color,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 4,
          shadowOffset: bounce[i] > 0.2 ? 2 : 5,
        });

        drawTextCentered(
          ctx,
          String(c),
          cx,
          btnY - 4,
          sketchFont(Math.max(36, Math.round(btnR * 0.78)), 700),
          '#fffdf7',
          'rgba(30,41,59,0.35)'
        );
        drawTextCentered(ctx, 'TOQUES', cx, btnY + btnR * 0.45, sketchFont(12, 700), '#fffdf7');

        drawTextCentered(
          ctx,
          i === 0 ? 'A / Espacio' : 'L / Enter',
          cx,
          r.y + r.h - 30,
          sketchFont(13, 600),
          SKETCH_PALETTE.inkMuted
        );
      });
    }

    particles.draw(ctx);
  }

  return {
    id: TAPOMETRO_METADATA.id,
    name: TAPOMETRO_METADATA.name,
    duration: HEAT_DURATION,
    metadata: TAPOMETRO_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      counts = new Map();
      heats.flat().forEach((p) => counts.set(p.id, 0));
      bounce = [0, 0];
      timer = HEAT_DURATION;
      phase = 'playing';
      botTimer = 0;
      botInterval = 0.145 + Math.random() * 0.03;
      hudAccum = 0;
      finished = false;
      particles.clear();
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
          timer = HEAT_DURATION;
          soundEngine.playCountdown(true);
          emitHud();
        }
        return;
      }

      if (event.type === 'pointer_down') {
        tapSide(hitSplitZone(event.x, event.y, isPortrait));
      } else if (event.type === 'key_down') {
        const k = event.key?.toLowerCase() ?? '';
        if (k === 'a' || k === ' ') tapSide(0);
        else if (k === 'l' || k === 'enter') tapSide(1);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      bounce[0] = Math.max(0, bounce[0] - deltaTime * 6);
      bounce[1] = Math.max(0, bounce[1] - deltaTime * 6);
      particles.update(deltaTime);

      if (phase === 'playing') {
        timer -= deltaTime;

        const pair = currentPair();
        if (pair[1].isBot || pair[0].isBot) {
          botTimer += deltaTime;
          if (botTimer >= botInterval) {
            botTimer = 0;
            botInterval = 0.135 + Math.random() * 0.045;
            tapSide(pair[1].isBot ? 1 : 0);
          }
        }

        if (timer <= 0) {
          timer = 0;
          heatIndex += 1;
          if (heatIndex >= heats.length) {
            completeGame();
            return;
          }
          phase = 'handoff';
          emitHud();
        }
      }

      hudAccum += deltaTime;
      if (hudAccum >= 0.08) {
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
