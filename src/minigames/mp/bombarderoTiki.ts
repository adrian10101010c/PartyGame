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

export const BOMBARDERO_METADATA: MinigameMetadata = {
  id: 'bombardero-tiki',
  name: 'Bombardero Tiki',
  category: 'mario_party',
  tag: 'Estrategia / Bomberman',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    'Coloca bombas en el laberinto para romper cajas de madera, recoger monedas (+2) y alcanzar al rival (+3).',
  controlsTouch: 'Joystick de tu lado · Botón 💣 = Bomba',
  controlsKeyboard: 'J1: WASD + Espacio · J2: Flechas + Enter',
  icon: '💣',
  accentColor: '#dc2626',
};

const DURATION = 40;
const COLS = 9;
const ROWS = 7;

type Cell = 'empty' | 'wall' | 'crate' | 'coin';
interface Bomb { owner: 0 | 1; c: number; r: number; fuse: number; range: number }
interface Fighter { player: PlayerContext; x: number; y: number; score: number; cd: number; range: number; pointerId: number | null; targetX: number | null; targetY: number | null }

export function createBombarderoTiki(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let grid: Cell[] = [];
  let bombs: Bomb[] = [];
  let blasts: Array<{ c: number; r: number; life: number }> = [];
  let fighters: [Fighter, Fighter] = [] as unknown as [Fighter, Fighter];
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let board = { x: 24, y: 48, w: 600, h: 400 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController({ hasAction: true, actionIcon: '💣', actionLabel: 'BOMBA' });

  function buildGrid(): void {
    grid = Array(COLS * ROWS).fill('empty');
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (r % 2 === 1 && c % 2 === 1) grid[r * COLS + c] = 'wall';
        else if ((r <= 1 && c <= 1) || (r >= ROWS - 2 && c >= COLS - 2)) continue;
        else if (Math.random() < 0.58) grid[r * COLS + c] = 'crate';
      }
    }
  }

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    buildGrid();
    bombs = []; blasts = [];
    fighters = [
      { player: p[0], x: 0.5, y: 0.5, score: 0, cd: 0, range: 2, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: COLS - 0.5, y: ROWS - 0.5, score: 0, cd: 0, range: 2, pointerId: null, targetX: null, targetY: null },
    ];
    timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function placeBomb(si: 0 | 1): void {
    const f = fighters[si];
    if (f.cd > 0) return;
    const c = Math.min(COLS - 1, Math.max(0, Math.floor(f.x)));
    const r = Math.min(ROWS - 1, Math.max(0, Math.floor(f.y)));
    if (bombs.some((b) => b.c === c && b.r === r)) return;
    bombs.push({ owner: si, c, r, fuse: 2.0, range: f.range });
    f.cd = 0.85;
    if (!f.player.isBot) soundEngine.playTap(0);
  }

  function explode(b: Bomb): void {
    soundEngine.playExplosion();
    const cells: Array<[number, number]> = [[b.c, b.r]];
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dc, dr]) => {
      for (let step = 1; step <= b.range; step++) {
        const nc = b.c + dc * step; const nr = b.r + dr * step;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) break;
        const t = grid[nr * COLS + nc];
        if (t === 'wall') break;
        cells.push([nc, nr]);
        if (t === 'crate') {
          grid[nr * COLS + nc] = Math.random() < 0.55 ? 'coin' : 'empty';
          fighters[b.owner].score += 1;
          scoreMap.set(fighters[b.owner].player.id, fighters[b.owner].score);
          break;
        }
      }
    });
    cells.forEach(([cc, rr]) => {
      blasts.push({ c: cc, r: rr, life: 0.35 });
      fighters.forEach((f, fi) => {
        if (Math.floor(f.x) === cc && Math.floor(f.y) === rr && fi !== b.owner) {
          fighters[b.owner].score += 3;
          scoreMap.set(fighters[b.owner].player.id, fighters[b.owner].score);
        }
      });
    });
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: '¡Coloca bombas!',
      scores: fighters.map((f) => ({ playerId: f.player.id, name: f.player.name, color: f.player.color, value: `${f.score} pts` })),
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
    soundEngine.playWin();
    callbacks.onComplete?.(computeResults());
  }

  function render(): void {
    if (!canvas) return;
    const { ctx, width, height, isPortrait } = syncCanvasSize(canvas);
    lastW = width; lastH = height; lastIsPortrait = isPortrait;
    if (!ctx) return;

    drawIslandBackdrop(ctx, width, height, timer, 'sand');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '💣', '#dc2626', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    const maxW = Math.min(safe.w - 16, 630);
    const maxH = safe.h - 46;
    const cell = Math.min(maxW / COLS, maxH / ROWS);
    const bw = cell * COLS;
    const bh = cell * ROWS;
    board = { x: safe.x + (safe.w - bw) / 2, y: safe.y + 36 + (safe.h - 38 - bh) / 2, w: bw, h: bh };
    drawSketchRect(ctx, board.x - 6, board.y - 6, board.w + 12, board.h + 12, 16, { fill: '#fef3c7', stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 5 });

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cx = board.x + c * cell; const cy = board.y + r * cell;
        const t = grid[r * COLS + c];
        if (t === 'wall') {
          drawSketchRect(ctx, cx + 2, cy + 2, cell - 4, cell - 4, 8, { fill: '#64748b', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 0 });
        } else if (t === 'crate') {
          drawSketchRect(ctx, cx + 3, cy + 3, cell - 6, cell - 6, 8, { fill: '#d97706', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 0 });
        } else if (t === 'coin') {
          drawTextCentered(ctx, '🪙', cx + cell / 2, cy + cell / 2, `${Math.round(cell * 0.5)}px system-ui, sans-serif`, '#000');
        }
      }
    }

    blasts.forEach((bl) => {
      ctx.fillStyle = 'rgba(239,68,68,0.65)';
      ctx.fillRect(board.x + bl.c * cell, board.y + bl.r * cell, cell, cell);
    });
    bombs.forEach((b) => {
      drawTextCentered(ctx, '💣', board.x + (b.c + 0.5) * cell, board.y + (b.r + 0.5) * cell, `${Math.round(cell * 0.6)}px system-ui, sans-serif`, '#000');
    });
    fighters.forEach((f) => {
      drawSketchCircle(ctx, board.x + f.x * cell, board.y + f.y * cell, cell * 0.34, { fill: f.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3, shadowOffset: 2 });
      drawTextCentered(ctx, f.player.avatar, board.x + f.x * cell, board.y + f.y * cell + 1, `${Math.round(cell * 0.38)}px system-ui, sans-serif`, '#fff');
    });

    drawBadge(ctx, `${fighters[0].player.avatar} ${fighters[0].score}  vs  ${fighters[1].score} ${fighters[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [fighters[0].player, fighters[1].player]);
  }

  return {
    id: BOMBARDERO_METADATA.id,
    name: BOMBARDERO_METADATA.name,
    duration: DURATION,
    metadata: BOMBARDERO_METADATA,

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
      if (event.type === 'key_down') {
        const raw = event.key ?? '';
        const k = raw.toLowerCase();
        keys.add(raw);
        if (k === ' ') placeBomb(0);
        if (k === 'enter') placeBomb(1);
      } else if (event.type === 'key_up') {
        keys.delete(event.key ?? '');
      } else {
        joysticks.handleInput(event, lastW, lastH, lastIsPortrait);
      }
    },

    tick(dt: number) {
      if (finished) return;
      particles.update(dt);
      if (phase === 'playing') {
        timer -= dt;
        blasts = blasts.filter((b) => { b.life -= dt; return b.life > 0; });
        for (let i = bombs.length - 1; i >= 0; i--) {
          bombs[i].fuse -= dt;
          if (bombs[i].fuse <= 0) {
            const b = bombs.splice(i, 1)[0];
            explode(b);
          }
        }
        fighters.forEach((f, idx) => {
          f.cd = Math.max(0, f.cd - dt);
          let dx = 0; let dy = 0;
          if (f.player.isBot) {
            dx = Math.cos(timer * 1.4); dy = Math.sin(timer * 1.1);
            if (f.cd <= 0 && Math.random() < 0.04) placeBomb(idx as 0 | 1);
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
            if (joysticks.consumeAction(idx as 0 | 1)) placeBomb(idx as 0 | 1);
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.05) {
            const nx = Math.min(COLS - 0.35, Math.max(0.35, f.x + (dx / len) * 2.8 * dt));
            const ny = Math.min(ROWS - 0.35, Math.max(0.35, f.y + (dy / len) * 2.8 * dt));
            const tc = grid[Math.floor(f.y) * COLS + Math.floor(nx)];
            const tr = grid[Math.floor(ny) * COLS + Math.floor(f.x)];
            if (tc === 'empty' || tc === 'coin') f.x = nx;
            if (tr === 'empty' || tr === 'coin') f.y = ny;
          }
          const curIdx = Math.floor(f.y) * COLS + Math.floor(f.x);
          if (grid[curIdx] === 'coin') {
            grid[curIdx] = 'empty';
            f.score += 2;
            scoreMap.set(f.player.id, f.score);
            if (!f.player.isBot) soundEngine.playCoin(true);
          }
        });
        if (timer <= 0) {
          if (heatIndex + 1 >= heats.length) { completeGame(); return; }
          setupHeat(heatIndex + 1, true);
        }
      }
      hudAccum += dt;
      if (hudAccum >= 0.1) { hudAccum = 0; emitHud(); }
      render();
    },

    finish(): MinigameResult[] { finished = true; phase = 'done'; return computeResults(); },
    destroy() { finished = true; keys.clear(); particles.clear(); canvas = null; },
  };
}
