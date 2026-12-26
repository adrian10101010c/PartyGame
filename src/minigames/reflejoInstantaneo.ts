import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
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

export const REFLEJO_METADATA: MinigameMetadata = {
  id: 'reflejo-instantaneo',
  name: 'Reflejo Instantáneo',
  category: 'mario_party',
  tag: 'Reflejos',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Pantalla dividida en dos mitades; pulsa en tu zona tan pronto cambie el estímulo a verde. El toque prematuro penaliza.',
  controlsTouch: 'Toca tu mitad cuando se ponga VERDE',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '⚡',
  accentColor: '#10b981',
};

const ROUNDS_PER_HEAT = 3;
const MAX_DURATION = 22;

interface PlayerStats {
  player: PlayerContext;
  wins: number;
  reactionSumMs: number;
  reactionCount: number;
  falseStarts: number;
}

type RoundPhase = 'waiting' | 'signal' | 'round_end' | 'heat_handoff' | 'done';

export function createReflejoInstantaneo(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let roundIndex = 0;
  let phase: RoundPhase = 'waiting';
  let phaseTimer = 0;
  let waitDuration = 2.0;
  let signalElapsed = 0;
  let elapsed = 0;
  let isPortrait = false;
  let lockedSides: [boolean, boolean] = [false, false];
  let roundWinnerText = '';
  let roundSubText = '';
  let roundWinnerSide: 0 | 1 | null = null;
  let botReactionAt = Infinity;
  let flashAlpha = 0;
  let hudAccum = 0;
  let finished = false;
  let statsMap = new Map<string, PlayerStats>();
  const particles = new ParticleSystem();

  function currentPair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function getStats(player: PlayerContext): PlayerStats {
    let s = statsMap.get(player.id);
    if (!s) {
      s = { player, wins: 0, reactionSumMs: 0, reactionCount: 0, falseStarts: 0 };
      statsMap.set(player.id, s);
    }
    return s;
  }

  function setupRound(): void {
    phase = 'waiting';
    phaseTimer = 0;
    signalElapsed = 0;
    waitDuration = 1.4 + Math.random() * 2.2;
    lockedSides = [false, false];
    roundWinnerText = '';
    roundSubText = '';
    roundWinnerSide = null;
    botReactionAt = 0.23 + Math.random() * 0.21;
  }

  function emitHud(): void {
    const pair = currentPair();
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, MAX_DURATION - elapsed),
      totalDuration: MAX_DURATION,
      statusText:
        heats.length > 1
          ? `Manga ${heatIndex + 1}/${heats.length} · Ronda ${roundIndex + 1}/${ROUNDS_PER_HEAT}`
          : `Ronda ${Math.min(roundIndex + 1, ROUNDS_PER_HEAT)}/${ROUNDS_PER_HEAT}`,
      scores: pair.map((p) => ({
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: `${getStats(p).wins} pts`,
      })),
    });
  }

  function awardRound(side: 0 | 1, reason: string, sub: string): void {
    const pair = currentPair();
    const winner = pair[side];
    getStats(winner).wins += 1;
    roundWinnerSide = side;
    roundWinnerText = reason;
    roundSubText = sub;
    phase = 'round_end';
    phaseTimer = 0;

    if (canvas) {
      const m = syncCanvasSize(canvas);
      const rects = getSplitRects(m.width, m.height, 8);
      const r = rects[side];
      particles.burst(r.x + r.w / 2, r.y + r.h / 2, '#34d399', 18, 220);
    }
    emitHud();
  }

  function triggerSide(side: 0 | 1): void {
    if (finished || phase === 'done' || phase === 'round_end') return;
    if (phase === 'heat_handoff') {
      roundIndex = 0;
      setupRound();
      emitHud();
      return;
    }
    if (lockedSides[side]) return;

    const pair = currentPair();
    const other: 0 | 1 = side === 0 ? 1 : 0;

    if (phase === 'waiting') {
      lockedSides[side] = true;
      getStats(pair[side]).falseStarts += 1;
      soundEngine.playError();
      awardRound(
        other,
        `¡Falsa salida de ${pair[side].name}!`,
        `Punto para ${pair[other].name}`
      );
      return;
    }

    if (phase === 'signal') {
      const ms = Math.max(1, Math.round(signalElapsed * 1000));
      const s = getStats(pair[side]);
      s.reactionSumMs += ms;
      s.reactionCount += 1;
      soundEngine.playSuccess();
      awardRound(side, `¡${pair[side].name} gana la ronda!`, `Reacción: ${ms} ms`);
    }
  }

  function advanceAfterRound(): void {
    roundIndex += 1;
    if (roundIndex >= ROUNDS_PER_HEAT) {
      heatIndex += 1;
      if (heatIndex >= heats.length) {
        completeGame();
        return;
      }
      phase = 'heat_handoff';
      phaseTimer = 0;
      emitHud();
      return;
    }
    setupRound();
    emitHud();
  }

  function computeResults(): MinigameResult[] {
    const entries = [...statsMap.values()].map((s) => {
      const avgMs =
        s.reactionCount > 0 ? Math.round(s.reactionSumMs / s.reactionCount) : 999;
      return {
        playerId: s.player.id,
        playerName: s.player.name,
        score: s.wins,
        tieBreaker: 1000 - avgMs - s.falseStarts * 50,
        metricLabel:
          s.reactionCount > 0
            ? `${s.wins} ronda${s.wins === 1 ? '' : 's'} · ${avgMs} ms`
            : `${s.wins} ronda${s.wins === 1 ? '' : 's'}`,
        isBot: s.player.isBot,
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

    drawIslandBackdrop(ctx, width, height, elapsed, 'ocean');

    if (phase === 'heat_handoff') {
      const pair = currentPair();
      drawHandOffOverlay(
        ctx,
        width,
        height,
        `${pair[0].name} vs ${pair[1].name}`,
        `${pair[0].avatar}⚡${pair[1].avatar}`,
        '#10b981',
        `Manga ${heatIndex + 1} de ${heats.length} — ¡Listos para los reflejos!`
      );
      return;
    }

    const pair = currentPair();
    const rects = getSplitRects(width, height, 10);

    for (let i = 0; i < 2; i++) {
      const r = rects[i];
      const p = pair[i];
      const s = getStats(p);

      let bg = '#ffe4e6';
      let circleColor = '#fb7185';
      let label = 'ESPERA...';
      let sub = 'No pulses todavía';

      if (phase === 'signal') {
        bg = '#bbf7d0';
        circleColor = '#22c55e';
        label = '¡PULSA YA!';
        sub = i === 0 ? 'Toca · A / Espacio' : 'Toca · L / Enter';
      } else if (phase === 'round_end') {
        if (roundWinnerSide === i) {
          bg = '#fef08a';
          circleColor = '#fbbf24';
          label = '¡PUNTO! 🏆';
          sub = roundSubText;
        } else {
          bg = '#e2e8f0';
          circleColor = lockedSides[i] ? '#fb7185' : '#94a3b8';
          label = lockedSides[i] ? 'FALSA SALIDA' : 'DEMASIADO LENTO';
          sub = roundWinnerText;
        }
      }

      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 24, {
          fill: bg,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 10,
        });

        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;

        drawBadge(
          ctx,
          `${p.avatar} ${p.name} · ${s.wins}/${ROUNDS_PER_HEAT}`,
          cx,
          r.y + 42,
          p.color,
          '#fffdf7',
          sketchFont(15, 700),
          14,
          6
        );

        const circleR = Math.max(28, Math.min(r.w, r.h) * 0.14);
        drawSketchCircle(ctx, cx, cy - 36, circleR, {
          fill: circleColor,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 4,
        });

        drawTextCentered(
          ctx,
          label,
          cx,
          cy + 28,
          sketchFont(Math.min(34, Math.max(22, Math.floor(r.w * 0.08))), 700),
          SKETCH_PALETTE.ink
        );
        drawTextCentered(
          ctx,
          sub,
          cx,
          cy + 64,
          sketchFont(15, 600),
          SKETCH_PALETTE.inkSoft
        );

        for (let d = 0; d < ROUNDS_PER_HEAT; d++) {
          const dx = cx + (d - (ROUNDS_PER_HEAT - 1) / 2) * 26;
          const dy = r.y + r.h - 36;
          ctx.beginPath();
          ctx.arc(dx, dy, 8, 0, Math.PI * 2);
          ctx.fillStyle = d < s.wins ? '#fbbf24' : '#fffdf7';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = SKETCH_PALETTE.ink;
          ctx.stroke();
        }
      });
    }

    if (flashAlpha > 0) {
      ctx.fillStyle = `rgba(255,255,255,${flashAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
    particles.draw(ctx);
  }

  return {
    id: REFLEJO_METADATA.id,
    name: REFLEJO_METADATA.name,
    duration: MAX_DURATION,
    metadata: REFLEJO_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      roundIndex = 0;
      elapsed = 0;
      finished = false;
      flashAlpha = 0;
      hudAccum = 0;
      statsMap = new Map();
      particles.clear();
      for (const pair of heats) {
        getStats(pair[0]);
        getStats(pair[1]);
      }
      setupRound();
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (event.type === 'pointer_down') {
        if (phase === 'heat_handoff') {
          roundIndex = 0;
          setupRound();
          emitHud();
          return;
        }
        const side = hitSplitZone(event.x, event.y, isPortrait);
        triggerSide(side);
      } else if (event.type === 'key_down') {
        const k = event.key?.toLowerCase() ?? '';
        if (phase === 'heat_handoff' && (k === ' ' || k === 'enter')) {
          roundIndex = 0;
          setupRound();
          emitHud();
          return;
        }
        if (k === 'a' || k === ' ') {
          triggerSide(0);
        } else if (k === 'l' || k === 'enter') {
          triggerSide(1);
        }
      }
    },

    tick(deltaTime: number) {
      if (finished) return;
      elapsed += deltaTime;
      phaseTimer += deltaTime;
      flashAlpha = Math.max(0, flashAlpha - deltaTime * 3.5);
      particles.update(deltaTime);

      if (phase === 'waiting' && phaseTimer >= waitDuration) {
        phase = 'signal';
        phaseTimer = 0;
        signalElapsed = 0;
        flashAlpha = 0.35;
        soundEngine.playCountdown(true);
      } else if (phase === 'signal') {
        signalElapsed += deltaTime;
        const pair = currentPair();
        if (pair[1].isBot && signalElapsed >= botReactionAt) {
          triggerSide(1);
        } else if (pair[0].isBot && signalElapsed >= botReactionAt) {
          triggerSide(0);
        }
      } else if (phase === 'round_end' && phaseTimer >= 1.25) {
        advanceAfterRound();
      }

      hudAccum += deltaTime;
      if (hudAccum >= 0.12) {
        hudAccum = 0;
        emitHud();
      }

      if (elapsed >= MAX_DURATION) {
        completeGame();
        return;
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
