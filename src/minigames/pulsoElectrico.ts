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

export const PULSO_METADATA: MinigameMetadata = {
  id: 'pulso-electrico',
  name: 'Pulso Eléctrico',
  category: 'mario_party',
  tag: 'Estrategia / Riesgo',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Una barra de energía oscila de lado a lado; pulsa en verde (+1) o dorado (+3). Fallar en rojo resta puntos (−2).',
  controlsTouch: 'Toca tu mitad en el momento justo',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🔋',
  accentColor: '#22c55e',
};

const HEAT_DURATION = 30;

interface PulseLane {
  player: PlayerContext;
  score: number;
  streak: number;
  pos: number; // 0..1
  dir: 1 | -1;
  speed: number;
  flashText: string;
  flashColor: string;
  flashTimer: number;
  botCooldown: number;
}

export function createPulsoElectrico(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let lanes: [PulseLane, PulseLane] = [] as unknown as [PulseLane, PulseLane];
  let scoreMap = new Map<string, number>();
  let timer = HEAT_DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function makeLane(player: PlayerContext, seedDir: 1 | -1): PulseLane {
    return {
      player,
      score: 0,
      streak: 0,
      pos: seedDir === 1 ? 0.15 : 0.85,
      dir: seedDir,
      speed: 1.05,
      flashText: '',
      flashColor: '#fff',
      flashTimer: 0,
      botCooldown: 0.7,
    };
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const pair = heats[idx];
    lanes = [makeLane(pair[0], 1), makeLane(pair[1], -1)];
    timer = HEAT_DURATION;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: HEAT_DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Clava la zona verde!',
      scores: lanes.map((l) => ({
        playerId: l.player.id,
        name: l.player.name,
        color: l.player.color,
        value: `${l.score} pts`,
      })),
    });
  }

  function triggerPulse(side: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const l = lanes[side];
    const dist = Math.abs(l.pos - 0.5);
    const goldHalf = Math.max(0.03, 0.055 - Math.min(4, l.streak) * 0.005);
    const greenHalf = Math.max(0.11, 0.18 - Math.min(5, l.streak) * 0.012);
    const neutralHalf = 0.28;

    let delta = 0;
    if (dist <= goldHalf) {
      delta = 3;
      l.streak += 1;
      l.speed = Math.min(2.25, 1.05 + l.streak * 0.13);
      l.flashText = `¡CRÍTICO +3! (x${l.streak})`;
      l.flashColor = '#fde047';
      if (!l.player.isBot) soundEngine.playCoin(true);
    } else if (dist <= greenHalf) {
      delta = 1;
      l.streak += 1;
      l.speed = Math.min(2.25, 1.05 + l.streak * 0.1);
      l.flashText = '+1 BIEN';
      l.flashColor = '#34d399';
      if (!l.player.isBot) soundEngine.playSuccess();
    } else if (dist <= neutralHalf) {
      delta = 0;
      l.streak = 0;
      l.speed = 1.05;
      l.flashText = '0 NEUTRO';
      l.flashColor = '#cbd5e1';
      if (!l.player.isBot) soundEngine.playTap(-1);
    } else {
      delta = -2;
      l.streak = 0;
      l.speed = 1.05;
      l.flashText = '−2 ¡CORTOCIRCUITO!';
      l.flashColor = '#fb7185';
      if (!l.player.isBot) soundEngine.playError();
    }

    l.score += delta;
    l.flashTimer = 0.65;
    scoreMap.set(l.player.id, l.score);

    if (canvas) {
      const m = syncCanvasSize(canvas);
      const rects = getSplitRects(m.width, m.height, 8);
      const r = rects[side];
      particles.burst(r.x + r.w / 2, r.y + r.h * 0.56, l.flashColor, delta > 0 ? 16 : 10, 180);
    }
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
    isPortrait = portrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');

    if (phase === 'handoff') {
      const pair = heats[heatIndex];
      drawHandOffOverlay(
        ctx,
        width,
        height,
        `${pair[0].name} vs ${pair[1].name}`,
        '🔋',
        '#22c55e',
        `Manga ${heatIndex + 1}/${heats.length} — ¡Domina el pulso eléctrico!`
      );
      return;
    }

    const rects = getSplitRects(width, height, 10);
    lanes.forEach((l, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 22, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: l.flashTimer > 0 ? l.flashColor : SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 50,
        });

        const cx = r.x + r.w / 2;
        drawBadge(
          ctx,
          `${l.player.avatar} ${l.player.name}`,
          cx,
          r.y + 38,
          l.player.color,
          '#fffdf7',
          sketchFont(14, 700),
          16,
          6
        );

        drawTextCentered(
          ctx,
          `${l.score} pts`,
          cx,
          r.y + r.h * 0.3,
          sketchFont(Math.min(48, Math.max(32, Math.round(r.w * 0.1))), 700),
          SKETCH_PALETTE.ink
        );

        if (l.streak > 1) {
          drawBadge(
            ctx,
            `🔥 Racha x${l.streak}`,
            cx,
            r.y + r.h * 0.42,
            '#fbbf24',
            SKETCH_PALETTE.ink,
            sketchFont(13, 700),
            12,
            4
          );
        }

        const barW = Math.min(r.w - 56, 360);
        const barH = 42;
        const barX = cx - barW / 2;
        const barY = r.y + r.h * 0.56 - barH / 2;

        const goldHalf = Math.max(0.03, 0.055 - Math.min(4, l.streak) * 0.005);
        const greenHalf = Math.max(0.11, 0.18 - Math.min(5, l.streak) * 0.012);
        const neutralHalf = 0.28;

        ctx.save();
        drawRoundedRect(ctx, barX, barY, barW, barH, 14);
        ctx.clip();

        ctx.fillStyle = '#fb7185';
        ctx.fillRect(barX, barY, barW, barH);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(barX + barW * (0.5 - neutralHalf), barY, barW * neutralHalf * 2, barH);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(barX + barW * (0.5 - greenHalf), barY, barW * greenHalf * 2, barH);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(barX + barW * (0.5 - goldHalf), barY, barW * goldHalf * 2, barH);
        ctx.restore();

        drawRoundedRect(ctx, barX, barY, barW, barH, 14);
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 3.5;
        ctx.stroke();

        const cursorX = barX + l.pos * barW;
        ctx.fillStyle = '#fffdf7';
        ctx.fillRect(cursorX - 5, barY - 9, 10, barH + 18);
        ctx.strokeStyle = SKETCH_PALETTE.ink;
        ctx.lineWidth = 3;
        ctx.strokeRect(cursorX - 5, barY - 9, 10, barH + 18);

        drawTextCentered(
          ctx,
          '−2   0   +1  [+3]  +1   0   −2',
          cx,
          barY + barH + 22,
          '700 12px ui-monospace, monospace',
          SKETCH_PALETTE.inkSoft
        );

        if (l.flashTimer > 0) {
          drawTextCentered(
            ctx,
            l.flashText,
            cx,
            barY + barH + 54,
            sketchFont(19, 700),
            l.flashColor === '#fde047' ? '#b45309' : l.flashColor === '#34d399' ? '#15803d' : l.flashColor === '#fb7185' ? '#be123c' : SKETCH_PALETTE.inkSoft
          );
        }

        drawTextCentered(
          ctx,
          i === 0 ? 'Toca · A / Espacio' : 'Toca · L / Enter',
          cx,
          r.y + r.h - 26,
          sketchFont(13, 600),
          SKETCH_PALETTE.inkMuted
        );
      });
    });

    particles.draw(ctx);
  }

  return {
    id: PULSO_METADATA.id,
    name: PULSO_METADATA.name,
    duration: HEAT_DURATION,
    metadata: PULSO_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      hudAccum = 0;
      finished = false;
      particles.clear();
      setupHeat(0, false);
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

      if (event.type === 'pointer_down') {
        triggerPulse(hitSplitZone(event.x, event.y, isPortrait));
      } else if (event.type === 'key_down') {
        const k = event.key?.toLowerCase() ?? '';
        if (k === 'a' || k === ' ') triggerPulse(0);
        else if (k === 'l' || k === 'enter') triggerPulse(1);
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      particles.update(deltaTime);

      if (phase === 'playing') {
        timer -= deltaTime;

        lanes.forEach((l, side) => {
          l.flashTimer = Math.max(0, l.flashTimer - deltaTime);
          l.pos += l.dir * l.speed * deltaTime;
          if (l.pos >= 1) {
            l.pos = 1;
            l.dir = -1;
          } else if (l.pos <= 0) {
            l.pos = 0;
            l.dir = 1;
          }

          if (l.player.isBot) {
            l.botCooldown -= deltaTime;
            if (l.botCooldown <= 0 && Math.abs(l.pos - 0.5) < 0.14) {
              l.botCooldown = 0.75 + Math.random() * 0.55;
              triggerPulse(side as 0 | 1);
            }
          }
        });

        if (timer <= 0) {
          timer = 0;
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          setupHeat(heatIndex + 1, true);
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
