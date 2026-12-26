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

export const FABRICA_COCOS_METADATA: MinigameMetadata = {
  id: 'fabrica-de-cocos',
  name: 'Fábrica de Cocos',
  category: 'mario_party',
  tag: 'Cintas / Acción',
  playersLabel: '2J Simultáneo',
  minPlayers: 1,
  maxPlayers: 4,
  description:
    '4 cintas transportadoras que cambian de dirección cada 6s. ¡Recoge cofres (+2) y gemas (+4) evitando cajas!',
  controlsTouch: 'Joystick de tu lado para moverte entre cintas',
  controlsKeyboard: 'J1: WASD · J2: Flechas',
  icon: '🏭',
  accentColor: '#64748b',
};

const DURATION = 35;
interface Worker { player: PlayerContext; x: number; y: number; score: number; pointerId: number | null; targetX: number | null; targetY: number | null }
interface FallItem { x: number; y: number; kind: 'crate' | 'gold' | 'gem' }

export function createFabricaDeCocos(): MinigamePlugin {
  let canvas: HTMLCanvasElement | null = null;
  let callbacks: MinigameCallbacks = {};
  let heats: Array<[PlayerContext, PlayerContext]> = [];
  let heatIndex = 0;
  let workers: [Worker, Worker] = [] as unknown as [Worker, Worker];
  let items: FallItem[] = [];
  let beltDir: 1 | -1 = 1;
  let flipTimer = 6;
  let spawnTimer = 0.5;
  let timer = DURATION;
  let scoreMap = new Map<string, number>();
  let keys = new Set<string>();
  let phase: 'playing' | 'handoff' | 'done' = 'playing';
  let arena = { x: 24, y: 48, w: 752, h: 420 };
  let lastW = 800; let lastH = 500; let lastIsPortrait = false;
  let hudAccum = 0;
  let finished = false;
  const particles = new ParticleSystem();
  const joysticks = new DualJoystickController();

  function setupHeat(idx: number, showHandOff: boolean): void {
    heatIndex = idx;
    const p = heats[idx];
    workers = [
      { player: p[0], x: 0.3, y: 0.5, score: 0, pointerId: null, targetX: null, targetY: null },
      { player: p[1], x: 0.7, y: 0.5, score: 0, pointerId: null, targetX: null, targetY: null },
    ];
    items = [];
    beltDir = 1; flipTimer = 6; spawnTimer = 0.5; timer = DURATION;
    keys.clear();
    joysticks.reset();
    joysticks.setActiveSides(!p[0].isBot, !p[1].isBot);
    phase = showHandOff ? 'handoff' : 'playing';
    emitHud();
  }

  function emitHud(): void {
    callbacks.onHudUpdate?.({
      timeRemaining: Math.max(0, timer),
      totalDuration: DURATION,
      statusText: `Cintas ${beltDir > 0 ? '→' : '←'}`,
      scores: workers.map((w) => ({ playerId: w.player.id, name: w.player.name, color: w.player.color, value: `${w.score} pts` })),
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

    drawIslandBackdrop(ctx, width, height, timer, 'ocean');
    if (phase === 'handoff') {
      const p = heats[heatIndex];
      drawHandOffOverlay(ctx, width, height, `${p[0].name} vs ${p[1].name}`, '🏭', '#64748b', `Manga ${heatIndex + 1}/${heats.length}`);
      return;
    }

    const safe = getSafeArenaRect(width, height, isPortrait);
    arena = { x: safe.x + 8, y: safe.y + 38, w: Math.max(80, safe.w - 16), h: Math.max(80, safe.h - 46) };
    drawSketchRect(ctx, arena.x, arena.y, arena.w, arena.h, 22, { fill: '#f1f5f9', stroke: SKETCH_PALETTE.ink, lineWidth: 4, shadowOffset: 5 });

    for (let b = 0; b < 4; b++) {
      const by = arena.y + (b / 4) * arena.h + 12;
      const bh = arena.h / 4 - 24;
      const dir = (b % 2 === 0 ? 1 : -1) * beltDir;
      drawSketchRect(ctx, arena.x + 12, by, arena.w - 24, bh, 12, { fill: '#cbd5e1', stroke: SKETCH_PALETTE.ink, lineWidth: 2.5, shadowOffset: 0 });
      drawTextCentered(ctx, dir > 0 ? '»  »  »  »' : '«  «  «  «', arena.x + arena.w / 2, by + bh / 2, sketchFont(20, 700), 'rgba(30,41,59,0.28)');
    }

    items.forEach((it) => {
      const em = it.kind === 'gem' ? '💎' : it.kind === 'gold' ? '💰' : '📦';
      drawTextCentered(ctx, em, arena.x + it.x * arena.w, arena.y + it.y * arena.h, '28px system-ui, sans-serif', '#000');
    });

    workers.forEach((w) => {
      const wx = arena.x + w.x * arena.w;
      const wy = arena.y + w.y * arena.h;
      drawSketchCircle(ctx, wx, wy, 20, { fill: w.player.color, stroke: SKETCH_PALETTE.ink, lineWidth: 3.5, shadowOffset: 3 });
      drawTextCentered(ctx, w.player.avatar, wx, wy + 1, '20px system-ui, sans-serif', '#fff');
    });

    drawBadge(ctx, `${workers[0].player.avatar} ${workers[0].score}  ·  ${workers[1].score} ${workers[1].player.avatar}`, width / 2, safe.y + 16, SKETCH_PALETTE.paperCard, SKETCH_PALETTE.ink, sketchFont(14, 700));
    particles.draw(ctx);
    joysticks.draw(ctx, width, height, isPortrait, [workers[0].player, workers[1].player]);
  }

  return {
    id: FABRICA_COCOS_METADATA.id,
    name: FABRICA_COCOS_METADATA.name,
    duration: DURATION,
    metadata: FABRICA_COCOS_METADATA,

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
        flipTimer -= dt;
        if (flipTimer <= 0) { beltDir = beltDir === 1 ? -1 : 1; flipTimer = 6; soundEngine.playCountdown(false); }
        spawnTimer -= dt;
        if (spawnTimer <= 0 && items.length < 9) {
          const r = Math.random();
          items.push({ x: 0.1 + Math.random() * 0.8, y: 0.05, kind: r < 0.25 ? 'crate' : r < 0.5 ? 'gem' : 'gold' });
          spawnTimer = 0.6;
        }
        for (let i = items.length - 1; i >= 0; i--) {
          items[i].y += dt * 0.26;
          if (items[i].y > 1.05) items.splice(i, 1);
        }

        workers.forEach((w, idx) => {
          const beltIdx = Math.min(3, Math.floor(w.y * 4));
          const push = (beltIdx % 2 === 0 ? 1 : -1) * beltDir * 0.14;
          w.x = Math.min(0.95, Math.max(0.05, w.x + push * dt));

          let dx = 0; let dy = 0;
          if (w.player.isBot) {
            const target = items.find((it) => it.kind !== 'crate');
            if (target) { dx = target.x - w.x; dy = target.y - w.y; }
          } else {
            const v = joysticks.getVector(idx as 0 | 1, keys);
            dx = v.vx; dy = v.vy;
          }
          const len = Math.hypot(dx, dy);
          if (len > 0.01) {
            w.x = Math.min(0.95, Math.max(0.05, w.x + (dx / len) * 0.44 * dt));
            w.y = Math.min(0.95, Math.max(0.05, w.y + (dy / len) * 0.44 * dt));
          }
          for (let i = items.length - 1; i >= 0; i--) {
            if (Math.hypot(w.x - items[i].x, w.y - items[i].y) < 0.07) {
              const it = items.splice(i, 1)[0];
              if (it.kind === 'crate') { w.score = Math.max(0, w.score - 2); if (!w.player.isBot) soundEngine.playError(); }
              else { w.score += it.kind === 'gem' ? 4 : 2; if (!w.player.isBot) soundEngine.playCoin(it.kind === 'gem'); }
              scoreMap.set(w.player.id, w.score);
            }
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
