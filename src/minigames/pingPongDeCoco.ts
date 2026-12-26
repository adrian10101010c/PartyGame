import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchRect,
  ensureCanvas,
  sketchFont,
  syncCanvasSize,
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

export const PING_PONG_METADATA: MinigameMetadata = {
  id: 'ping-pong-de-coco',
  name: 'Ping-Pong de Coco',
  category: 'mario_party',
  tag: 'Habilidad',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Defiende tu lado de la playa con la pala y devuelve el coco. ¡Cada rebote lo acelera!',
  controlsTouch: 'Arrastra verticalmente en tu lado',
  controlsKeyboard: 'J1: W / S · J2: ↑ / ↓',
  icon: '🏓',
  accentColor: '#0ea5e9',
};

const DURATION = 35;

export function createPingPongDeCoco(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let pY: [number, number] = [0.5, 0.5];
  let ballX = 0.5;
  let ballY = 0.5;
  let vx = 0.55;
  let vy = 0.34;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let timer = DURATION;
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] { return heats[heatIndex]; }

  function resetBall(dir: 1 | -1): void {
    ballX = 0.5;
    ballY = 0.5;
    vx = dir * 0.52;
    vy = (Math.random() < 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.16);
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡No dejes pasar el coco!',
      scores: pair().map((p) => ({ playerId: p.id, name: p.name, color: p.color, value: `${scoreMap.get(p.id) ?? 0}` })),
    });
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = scoreMap.get(p.id) ?? 0;
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} goles`, isBot: p.isBot };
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
    const { ctx, width, height } = syncCanvasSize(canvas);
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = pair();
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🏓', '#0ea5e9', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const pad = 22;
    const ax = pad;
    const ay = pad + 18;
    const aw = width - pad * 2;
    const ah = height - pad * 2 - 22;
    drawSketchRect(ctx, ax, ay, aw, ah, 24, { fill: 'rgba(255,253,247,0.88)', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    // Red central punteada
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = SKETCH_PALETTE.inkMuted;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ax + aw / 2, ay + 10);
    ctx.lineTo(ax + aw / 2, ay + ah - 10);
    ctx.stroke();
    ctx.restore();

    const [p0, p1] = pair();
    drawBadge(ctx, `${p0.avatar} ${p0.name}: ${scoreMap.get(p0.id) ?? 0}`, ax + aw * 0.25, ay + 24, p0.color, '#fffdf7', sketchFont(14, 700));
    drawBadge(ctx, `${p1.avatar} ${p1.name}: ${scoreMap.get(p1.id) ?? 0}`, ax + aw * 0.75, ay + 24, p1.color, '#fffdf7', sketchFont(14, 700));

    const paddleH = ah * 0.22;
    const paddleW = 16;
    drawSketchRect(ctx, ax + 18, ay + pY[0] * ah - paddleH / 2, paddleW, paddleH, 8, { fill: p0.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
    drawSketchRect(ctx, ax + aw - 34, ay + pY[1] * ah - paddleH / 2, paddleW, paddleH, 8, { fill: p1.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });

    const bx = ax + ballX * aw;
    const by = ay + ballY * ah;
    drawSketchCircle(ctx, bx, by, 13, { fill: '#92400e', stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
    particles.draw(ctx);
  }

  return {
    id: PING_PONG_METADATA.id,
    name: PING_PONG_METADATA.name,
    duration: DURATION,
    metadata: PING_PONG_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      heatIndex = 0;
      pY = [0.5, 0.5];
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      keys.clear();
      timer = DURATION;
      phase = 'playing';
      finished = false;
      hudAccum = 0;
      particles.clear();
      resetBall(Math.random() < 0.5 ? 1 : -1);
      emitHud();
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) {
          phase = 'playing';
          timer = DURATION;
          pY = [0.5, 0.5];
          resetBall(1);
          emitHud();
        }
        return;
      }
      if (event.type === 'key_down') keys.add((event.key ?? '').toLowerCase());
      else if (event.type === 'key_up') keys.delete((event.key ?? '').toLowerCase());
      else if (event.type === 'pointer_down' || event.type === 'pointer_move') {
        const si = event.x < 0.5 ? 0 : 1;
        if (!pair()[si].isBot) {
          pY[si] = Math.min(0.88, Math.max(0.12, event.y));
        }
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        const speed = 0.85;
        if (keys.has('w')) pY[0] = Math.max(0.12, pY[0] - speed * dt);
        if (keys.has('s')) pY[0] = Math.min(0.88, pY[0] + speed * dt);
        if (pair()[1].isBot) {
          pY[1] += Math.sign(ballY - pY[1]) * Math.min(Math.abs(ballY - pY[1]), dt * 0.62);
        } else {
          if (keys.has('arrowup')) pY[1] = Math.max(0.12, pY[1] - speed * dt);
          if (keys.has('arrowdown')) pY[1] = Math.min(0.88, pY[1] + speed * dt);
        }

        ballX += vx * dt;
        ballY += vy * dt;
        if (ballY < 0.04 || ballY > 0.96) {
          ballY = Math.min(0.96, Math.max(0.04, ballY));
          vy = -vy;
          soundEngine.playTap(0);
        }

        if (ballX <= 0.06 && ballX >= 0.02 && Math.abs(ballY - pY[0]) < 0.13 && vx < 0) {
          vx = Math.min(1.15, -vx * 1.07);
          soundEngine.playTap(3);
        } else if (ballX >= 0.94 && ballX <= 0.98 && Math.abs(ballY - pY[1]) < 0.13 && vx > 0) {
          vx = Math.max(-1.15, -vx * 1.07);
          soundEngine.playTap(3);
        }

        if (ballX < 0) {
          const p1 = pair()[1];
          scoreMap.set(p1.id, (scoreMap.get(p1.id) ?? 0) + 1);
          soundEngine.playCoin(true);
          resetBall(1);
        } else if (ballX > 1) {
          const p0 = pair()[0];
          scoreMap.set(p0.id, (scoreMap.get(p0.id) ?? 0) + 1);
          soundEngine.playCoin(true);
          resetBall(-1);
        }

        if (timer <= 0) {
          timer = 0;
          if (heatIndex + 1 >= heats.length) {
            completeGame();
            return;
          }
          heatIndex += 1;
          timer = DURATION;
          phase = 'handoff';
          emitHud();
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

    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
