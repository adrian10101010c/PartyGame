import { soundEngine } from '../../core/audio';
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
  sketchFont,
  syncCanvasSize,
} from '../../core/canvasUtils';
import { buildDuelHeats } from '../../core/heats';
import { DualJoystickController, getSafeArenaRect } from '../../core/virtualJoystick';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from '../../core/types';

export const SUELO_FRAGIL_METADATA: MinigameMetadata = {
  id: 'suelo-fragil',
  name: 'Suelo Frágil',
  category: 'mario_party',
  tag: 'Estrategia / Supervivencia',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Tablero 6×6 de losetas que se agrietan y caen al pisarlas. ¡Corta el paso del rival y recoge gemas (+2)!',
  controlsTouch: 'Joystick de tu lado para moverte por las losetas',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🧱',
  accentColor: '#f97316',
};

const DURATION = 40;
const SIZE = 6;

interface Tile { state: 'ok' | 'cracked' | 'gone'; timer: number; gem: boolean }
interface Runner {
  player: PlayerContext;
  x: number; y: number;
  targetX: number | null; targetY: number | null;
  pointerId: number | null;
  lives: number;
  score: number;
  invuln: number;
}

export function createSueloFragil(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let tiles: Tile[] = [];
  let runners: [Runner, Runner] = [] as unknown as [Runner, Runner];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let board = { x: 40, y: 50, w: 360, h: 360 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function buildBoard(): void {
    tiles = Array.from({ length: SIZE * SIZE }, () => ({
      state: 'ok',
      timer: 0,
      gem: Math.random() < 0.14,
    }));
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    buildBoard();
    runners = [
      { player: p[0], x: 0.15, y: 0.15, targetX: null, targetY: null, pointerId: null, lives: 3, score: 0, invuln: 0 },
      { player: p[1], x: 0.85, y: 0.85, targetX: null, targetY: null, pointerId: null, lives: 3, score: 0, invuln: 0 },
    ];
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function saveScores(): void {
    runners.forEach((r) => scoreMap.set(r.player.id, r.score + r.lives * 3));
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡No te caigas!',
      scores: runners.map((r) => ({ playerId: r.player.id, name: r.player.name, color: r.player.color, value: `${'❤️'.repeat(Math.max(0, r.lives))} ${r.score}` })),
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
      return { playerId: p.id, playerName: p.name, score: s, metricLabel: `${s} pts`, isBot: p.isBot };
    });
    return rankResults(entries, { excludeBotsWhenMultiHuman: true });
  }

  function completeGame(): void {
    if (finished) return;
    finished = true;
    phase = 'done';
    saveScores();
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width; lastH = height; lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🧱', '#f97316', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    const side = Math.min(safe.w - 16, safe.h - 46, 440);
    board = { x: safe.x + (safe.w - side) / 2, y: safe.y + 36 + (safe.h - 38 - side) / 2, w: side, h: side };
    const cell = side / SIZE;

    tiles.forEach((t, i) => {
      if (t.state === 'gone') return;
      const tx = board.x + (i % SIZE) * cell + 3;
      const ty = board.y + Math.floor(i / SIZE) * cell + 3;
      drawSketchRect(ctx, tx, ty, cell - 6, cell - 6, 10, {
        fill: t.state === 'cracked' ? '#fecaca' : '#fde68a',
        stroke: SKETCH_PALETTE.ink,
        lineWidth: 2.8,
        shadowOffset: 3,
      });
      if (t.gem) {
        drawTextCentered(ctx, '💎', tx + (cell - 6) / 2, ty + (cell - 6) / 2, `${Math.round(cell * 0.4)}px system-ui, sans-serif`, '#000');
      }
    });

    runners.forEach((r) => {
      if (r.lives <= 0) return;
      const rx = board.x + r.x * board.w;
      const ry = board.y + r.y * board.h;
      ctx.save();
      if (r.invuln > 0 && Math.floor(r.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;
      drawSketchCircle(ctx, rx, ry, 18, { fill: r.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, r.player.avatar, rx, ry + 1, '18px system-ui, sans-serif', '#fff');
      ctx.restore();
    });

    drawBadge(ctx, `${runners[0].player.avatar} ${runners[0].score}  vs  ${runners[1].score} ${runners[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [runners[0].player, runners[1].player]);
  }

  return {
    id: SUELO_FRAGIL_METADATA.id,
    name: SUELO_FRAGIL_METADATA.name,
    duration: DURATION,
    metadata: SUELO_FRAGIL_METADATA,

    start(pList, container, cb) {
      canvas = ensureCanvas(container);
      callbacks = cb ?? {};
      heats = buildDuelHeats(pList);
      scoreMap = new Map(heats.flat().map((p) => [p.id, 0]));
      finished = false;
      hudAccum = 0;
      particles.clear();
      setupHeat(0, false);
      render();
    },

    handleInput(event: InputEventContext) {
      if (finished) return;
      if (phase === 'handoff') {
        if (event.type === 'pointer_down' || (event.type === 'key_down' && (event.key === ' ' || event.key === 'Enter'))) { phase = 'playing'; emitHud(); }
        return;
      }
      if (event.type === 'key_down') keys.add(event.key ?? '');
      else if (event.type === 'key_up') keys.delete(event.key ?? '');
      else joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        tiles.forEach((t) => {
          if (t.state === 'cracked') {
            t.timer -= dt;
            if (t.timer <= 0) t.state = 'gone';
          }
        });
        const aliveTiles = tiles.filter((t) => t.state !== 'gone').length;
        if (aliveTiles < 10) buildBoard();

        runners.forEach((r, idx) => {
          if (r.lives <= 0) return;
          r.invuln = Math.max(0, r.invuln - dt);
          let dx = 0; let dy = 0;
          if (r.player.isBot) {
            let bestD = Infinity;
            tiles.forEach((t, ti) => {
              if (t.state !== 'ok') return;
              const tx = ((ti % SIZE) + 0.5) / SIZE;
              const ty = (Math.floor(ti / SIZE) + 0.5) / SIZE;
              const d = Math.hypot(tx - r.x, ty - r.y) - (t.gem ? 0.2 : 0);
              if (d < bestD) { bestD = d; dx = tx - r.x; dy = ty - r.y; }
            });
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            const spd = r.player.isBot ? 0.34 : 0.48;
            r.x = Math.min(0.97, Math.max(0.03, r.x + (dx / len) * spd * dt));
            r.y = Math.min(0.97, Math.max(0.03, r.y + (dy / len) * spd * dt));
          }
          const col = Math.min(SIZE - 1, Math.floor(r.x * SIZE));
          const row = Math.min(SIZE - 1, Math.floor(r.y * SIZE));
          const tile = tiles[row * SIZE + col];
          if (tile.gem) {
            tile.gem = false;
            r.score += 2;
            saveScores();
            if (!r.player.isBot) soundEngine.playCoin(true);
          }
          if (tile.state === 'ok') {
            tile.state = 'cracked';
            tile.timer = 0.58;
          } else if (tile.state === 'gone' && r.invuln <= 0) {
            r.lives -= 1;
            r.invuln = 1.0;
            soundEngine.playExplosion();
            const safeIdx = tiles.findIndex((t) => t.state === 'ok');
            if (safeIdx >= 0) {
              r.x = ((safeIdx % SIZE) + 0.5) / SIZE;
              r.y = (Math.floor(safeIdx / SIZE) + 0.5) / SIZE;
            }
            saveScores();
          }
        });

        if (timer <= 0 || runners.some((r) => r.lives <= 0)) {
          saveScores();
          if (heatIndex + 1 >= heats.length) { completeGame(); return; }
          setupHeat(heatIndex + 1, true);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] { finished = true; phase = 'done'; saveScores(); return computeResults(); },
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
