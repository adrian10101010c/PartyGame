import { soundEngine } from '../core/audio';
import {
  ParticleSystem,
  SKETCH_PALETTE,
  drawBadge,
  drawHandOffOverlay,
  drawIslandBackdrop,
  drawSketchCircle,
  drawSketchLine,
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

export const TIRA_AFLOJA_METADATA: MinigameMetadata = {
  id: 'tira-y-afloja',
  name: 'Tira y Afloja',
  category: 'mario_party',
  tag: 'Fuerza',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Tira de la cuerda dibujada a tinta para arrastrar la bandera hasta tu lado antes de que acabe el tiempo.',
  controlsTouch: 'Pulsa rápido en tu mitad',
  controlsKeyboard: 'J1: A / Espacio · J2: L / Enter',
  icon: '🪢',
  accentColor: '#e11d48',
};

const DURATION = 12;

export function createTiraYAfloja(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let rope = 0; // -1 (izquierda gana) .. +1 (derecha gana)
  let timer = DURATION;
  let botTimer = 0;
  let scoreMap = new Map<string, number>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let isPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();

  function pair(): [PlayerContext, PlayerContext] {
    return heats[heatIndex];
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    rope = 0;
    timer = DURATION;
    botTimer = 0;
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function pull(side: 0 | 1): void {
    if (finished || phase !== 'playing') return;
    const p = pair()[side];
    rope += side === 0 ? -0.055 : 0.055;
    if (!p.isBot) soundEngine.playTap(side === 0 ? -1 : 2);
    if (canvas) {
      const m = syncCanvasSize(canvas);
      if (m.isPortrait) {
        const ky = m.height / 2 + rope * (m.height * 0.3);
        particles.burst(m.width / 2, ky, p.color, 5, 110);
      } else {
        const kx = m.width / 2 + rope * (m.width * 0.3);
        particles.burst(kx, m.height * 0.45, p.color, 5, 110);
      }
    }
    if (Math.abs(rope) >= 1) {
      rope = Math.sign(rope);
      finishHeat();
    }
  }

  function finishHeat(): void {
    const [p0, p1] = pair();
    const s0 = Math.round(Math.max(0, 50 - rope * 50));
    const s1 = Math.round(Math.max(0, 50 + rope * 50));
    scoreMap.set(p0.id, s0);
    scoreMap.set(p1.id, s1);
    if (heatIndex + 1 >= heats.length) {
      completeGame();
    } else {
      setupHeat(heatIndex + 1, true);
    }
  }

  function emitHud(): void {
    const [p0, p1] = pair();
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: heats.length > 1 ? `Manga ${heatIndex + 1}/${heats.length}` : '¡Tira fuerte!',
      scores: [
        { playerId: p0.id, name: p0.name, color: p0.color, value: `${Math.round(50 - rope * 50)}%` },
        { playerId: p1.id, name: p1.name, color: p1.color, value: `${Math.round(50 + rope * 50)}%` },
      ],
    });
  }

  function computeResults(): MinigameResult[] {
    const seen = new Set<string>();
    const entries = heats.flat().filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    }).map((p) => {
      const s = scoreMap.get(p.id) ?? 50;
      return {
        playerId: p.id,
        playerName: p.name,
        score: s,
        metricLabel: `${s}% de cuerda`,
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

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = pair();
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🪢', '#e11d48', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const [p0, p1] = pair();
    const rects = getSplitRects(width, height, 10);
    [p0, p1].forEach((_, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        drawSketchRect(ctx, r.x + 12, r.y + 12, r.w - 24, r.h - 24, 24, {
          fill: SKETCH_PALETTE.paperCard,
          stroke: SKETCH_PALETTE.ink,
          lineWidth: 3.5,
          shadowOffset: 5,
          seed: i + 8,
        });
      });
    });

    if (isPortrait) {
      // Cuerda vertical cara a cara en móvil/vertical (J1 arriba, J2 abajo)
      const ropeX = width / 2;
      const topAnchor = height * 0.16;
      const botAnchor = height * 0.84;
      const knotY = height / 2 + rope * (height * 0.28);

      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = SKETCH_PALETTE.inkMuted;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ropeX - 75, height / 2);
      ctx.lineTo(ropeX + 75, height / 2);
      ctx.stroke();
      ctx.restore();

      drawSketchLine(ctx, ropeX, topAnchor, ropeX, botAnchor, '#92400e', 11, 4);
      drawSketchLine(ctx, ropeX, topAnchor, ropeX, botAnchor, SKETCH_PALETTE.ink, 3, 5);

      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = SKETCH_PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ropeX, knotY);
      ctx.lineTo(ropeX + 42, knotY);
      ctx.lineTo(ropeX + 28, knotY + 18);
      ctx.lineTo(ropeX + 14, knotY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      drawSketchCircle(ctx, ropeX, knotY, 15, { fill: '#ef4444', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawSketchCircle(ctx, ropeX, topAnchor, 26, { fill: p0.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
      withSplitZoneTransform(ctx, { x: ropeX - 26, y: topAnchor - 26, w: 52, h: 52 }, true, () => {
        drawTextCentered(ctx, p0.avatar, ropeX, topAnchor + 1, '26px system-ui, sans-serif', '#fff');
      });
      drawSketchCircle(ctx, ropeX, botAnchor, 26, { fill: p1.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
      drawTextCentered(ctx, p1.avatar, ropeX, botAnchor + 1, '26px system-ui, sans-serif', '#fff');
    } else {
      // Cuerda horizontal en escritorio/paisaje
      const ropeY = height * 0.48;
      const leftAnchor = width * 0.14;
      const rightAnchor = width * 0.86;
      const knotX = width / 2 + rope * (width * 0.3);

      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = SKETCH_PALETTE.inkMuted;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(width / 2, ropeY - 70);
      ctx.lineTo(width / 2, ropeY + 70);
      ctx.stroke();
      ctx.restore();

      drawSketchLine(ctx, leftAnchor, ropeY, rightAnchor, ropeY, '#92400e', 11, 4);
      drawSketchLine(ctx, leftAnchor, ropeY, rightAnchor, ropeY, SKETCH_PALETTE.ink, 3, 5);

      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = SKETCH_PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(knotX, ropeY);
      ctx.lineTo(knotX, ropeY + 42);
      ctx.lineTo(knotX + 18, ropeY + 28);
      ctx.lineTo(knotX, ropeY + 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      drawSketchCircle(ctx, knotX, ropeY, 15, { fill: '#ef4444', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawSketchCircle(ctx, leftAnchor, ropeY, 26, { fill: p0.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
      drawTextCentered(ctx, p0.avatar, leftAnchor, ropeY + 1, '26px system-ui, sans-serif', '#fff');
      drawSketchCircle(ctx, rightAnchor, ropeY, 26, { fill: p1.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 3 });
      drawTextCentered(ctx, p1.avatar, rightAnchor, ropeY + 1, '26px system-ui, sans-serif', '#fff');
    }

    // Etiquetas dibujadas por encima de la cuerda para máxima legibilidad
    [p0, p1].forEach((p, i) => {
      const r = rects[i];
      const rotated = isSplitZoneRotated(i as 0 | 1, isPortrait);
      withSplitZoneTransform(ctx, r, rotated, () => {
        const badgeY = isPortrait ? r.y + 52 : r.y + 44;
        drawBadge(ctx, `${p.avatar} ${p.name}`, r.x + r.w / 2, badgeY, p.color, '#fffdf7', sketchFont(16, 700));
        drawTextCentered(
          ctx,
          '¡PULSA AQUÍ!',
          r.x + r.w / 2,
          r.y + r.h - 46,
          sketchFont(17, 700),
          SKETCH_PALETTE.inkSoft
        );
      });
    });

    particles.draw(ctx);
  }

  return {
    id: TIRA_AFLOJA_METADATA.id,
    name: TIRA_AFLOJA_METADATA.name,
    duration: DURATION,
    metadata: TIRA_AFLOJA_METADATA,

    start(players, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(players);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 50]));
      finished = false;
      hudAccum = 0;
      particles.clear();
      setupHeat(0, false);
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
      if (event.type === 'pointer_down') {
        pull(hitSplitZone(event.x, event.y, isPortrait));
      } else if (event.type === 'key_down') {
        const k = (event.key ?? '').toLowerCase();
        if (k === 'a' || k === ' ') pull(0);
        else if (k === 'l' || k === 'enter') pull(1);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        const [, p1] = pair();
        if (p1.isBot) {
          botTimer += dt;
          if (botTimer >= 0.16 + Math.random() * 0.05) {
            botTimer = 0;
            pull(1);
          }
        }
        if (timer <= 0 && !finished) {
          timer = 0;
          finishHeat();
          return;
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.08) {
        hudAccum = 0;
        emitHud();
      }
      render();
    },

    finish(): MinigameResult[] {
      finished = true;
      phase = 'done';
      const [p0, p1] = pair();
      if (!scoreMap.has(p0.id)) scoreMap.set(p0.id, Math.round(50 - rope * 50));
      if (!scoreMap.has(p1.id)) scoreMap.set(p1.id, Math.round(50 + rope * 50));
      return computeResults();
    },

    destroy() {
      finished = true;
      particles.clear();
      canvas = null;
    },
  };
}
