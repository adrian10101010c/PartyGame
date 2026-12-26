import { beforeAll, describe, expect, it } from 'vitest';
import { BoardEngine, getPhaseForRound } from '../src/board/boardEngine';
import { ISLA_AVENTURA_NODES } from '../src/board/islaAventuraMap';
import { FORTUNE_WEDGES, FortuneWheelEngine } from '../src/wheel/fortuneWheelEngine';
import {
  computeTargetAngleForWedge,
  getWedgeAtPointer,
} from '../src/wheel/fortuneWheelRenderer';
import { isSplitZoneRotated, mapPointForSplitZone } from '../src/core/canvasUtils';
import { InputManager } from '../src/core/input';
import { DEFAULT_PLAYERS } from '../src/core/storage';
import type { InputEventContext, MinigameResult, PlayerContext } from '../src/core/types';
import { DualJoystickController } from '../src/core/virtualJoystick';
import { minigameRegistry } from '../src/minigames';
import { PROHIBIDO_SI_NO_QUESTIONS } from '../src/minigames/gogogoDecks';
import { mountApp } from '../src/ui/appShell';

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => null,
  });
});

function mockRect(el: HTMLElement, rect: Partial<DOMRect>) {
  el.getBoundingClientRect = () =>
    ({
      x: rect.left ?? 0,
      y: rect.top ?? 0,
      left: rect.left ?? 0,
      top: rect.top ?? 0,
      width: rect.width ?? 400,
      height: rect.height ?? 200,
      right: (rect.left ?? 0) + (rect.width ?? 400),
      bottom: (rect.top ?? 0) + (rect.height ?? 200),
      toJSON: () => {},
    }) as DOMRect;
}

describe('Rotación 180° en pantalla dividida vertical (cara a cara)', () => {
  it('solo gira la zona superior (side 0) en modo vertical', () => {
    expect(isSplitZoneRotated(0, true)).toBe(true);
    expect(isSplitZoneRotated(1, true)).toBe(false);
    expect(isSplitZoneRotated(0, false)).toBe(false);
    expect(isSplitZoneRotated(1, false)).toBe(false);
  });

  it('mapea puntos 180° exactamente alrededor del centro del panel y es involutivo', () => {
    const rect = { x: 0, y: 0, w: 400, h: 300 };
    const mapped = mapPointForSplitZone(100, 75, rect, true);
    expect(mapped.x).toBe(300);
    expect(mapped.y).toBe(225);

    // Involución: aplicar dos veces vuelve al punto original
    const back = mapPointForSplitZone(mapped.x, mapped.y, rect, true);
    expect(back.x).toBe(100);
    expect(back.y).toBe(75);

    // Sin rotación no altera las coordenadas
    const same = mapPointForSplitZone(100, 75, rect, false);
    expect(same.x).toBe(100);
    expect(same.y).toBe(75);
  });
});

describe('InputManager (Capa de Entrada Abstracta)', () => {
  it('normaliza coordenadas [0..1] y halfX/halfY en eventos de ratón', () => {
    const el = document.createElement('div');
    mockRect(el, { left: 100, top: 50, width: 400, height: 200 });
    const events: InputEventContext[] = [];
    const manager = new InputManager();
    manager.attach(el, (ev) => events.push(ev));

    el.dispatchEvent(
      new MouseEvent('mousedown', { clientX: 200, clientY: 150, button: 0, bubbles: true })
    );
    window.dispatchEvent(
      new MouseEvent('mouseup', { clientX: 450, clientY: 200, button: 0, bubbles: true })
    );

    expect(events).toHaveLength(2);
    expect(events[0].type).toBe('pointer_down');
    expect(events[0].x).toBeCloseTo(0.25);
    expect(events[0].y).toBeCloseTo(0.5);
    expect(events[0].halfX).toBe(0);
    expect(events[0].halfY).toBe(1);
    expect(events[1].type).toBe('pointer_up');
    expect(events[1].x).toBeCloseTo(0.875);
    expect(events[1].halfX).toBe(1);

    manager.detach();
  });

  it('soporta multitoque real emitiendo un evento por dedo', () => {
    const el = document.createElement('div');
    mockRect(el, { left: 0, top: 0, width: 200, height: 100 });
    const events: InputEventContext[] = [];
    const manager = new InputManager();
    manager.attach(el, (ev) => events.push(ev));

    const touchEvent = new Event('touchstart', { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(touchEvent, 'changedTouches', {
      value: [
        { identifier: 1, clientX: 40, clientY: 50 },
        { identifier: 2, clientX: 180, clientY: 20 },
      ],
    });
    el.dispatchEvent(touchEvent);

    expect(events).toHaveLength(2);
    expect(events[0].pointerId).toBe(1);
    expect(events[0].halfX).toBe(0);
    expect(events[0].source).toBe('touch');
    expect(events[1].pointerId).toBe(2);
    expect(events[1].halfX).toBe(1);
    expect(events[1].x).toBeCloseTo(0.9);

    el.dispatchEvent(
      new MouseEvent('mousedown', { clientX: 40, clientY: 50, button: 0, bubbles: true })
    );
    expect(events).toHaveLength(2);

    manager.detach();
  });

  it('ignora eventos de teclado repetidos (e.repeat)', () => {
    const el = document.createElement('div');
    const events: InputEventContext[] = [];
    const manager = new InputManager();
    manager.attach(el, (ev) => events.push(ev));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', repeat: false }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', repeat: true }));

    expect(events).toHaveLength(1);
    expect(events[0].key).toBe('a');
    expect(events[0].source).toBe('keyboard');

    manager.detach();
  });
});

describe('MinigameRegistry (50 Mario Party + 50 Gogogo = 100)', () => {
  it('contiene exactamente 100 minijuegos (50 gogogo y 50 mario_party) con IDs únicos', () => {
    const all = minigameRegistry.getAll();
    expect(all).toHaveLength(100);

    const ids = new Set(all.map((g) => g.metadata.id));
    expect(ids.size).toBe(100);

    expect(minigameRegistry.getByCategory('gogogo')).toHaveLength(50);
    expect(minigameRegistry.getByCategory('mario_party')).toHaveLength(50);
  });
});

describe('Navegación de la aplicación (Menú Principal ↔ Catálogos 100 / 50 / 50)', () => {
  it('arranca en el Menú Principal, filtra Gogogo (50), Mario Party (50) y Todos (100)', () => {
    const root = document.createElement('div');
    mountApp(root);

    expect(root.querySelector('.home-shell')).not.toBeNull();
    expect(root.textContent).toContain('Fiesta Isla');

    // Entra directo a Gogogo (50)
    (root.querySelector('#card-gogogo') as HTMLButtonElement).click();
    expect(root.querySelector('.menu-shell')).not.toBeNull();
    expect(root.querySelectorAll('.game-card')).toHaveLength(50);

    // Filtra Mario Party (50)
    (root.querySelector('[data-filter="mario_party"]') as HTMLButtonElement).click();
    expect(root.querySelectorAll('.game-card')).toHaveLength(50);

    // Filtra Todos (100)
    (root.querySelector('[data-filter="all"]') as HTMLButtonElement).click();
    expect(root.querySelectorAll('.game-card')).toHaveLength(100);

    // Regresa al Menú Principal
    (root.querySelector('#btn-home') as HTMLButtonElement).click();
    expect(root.querySelector('.home-shell')).not.toBeNull();
  });
});

describe('Motor de Árbitro Gogogo (Vida Real)', () => {
  it('permite elegir ganador en winner_pick (Avión de Papel)', () => {
    const container = document.createElement('div');
    const plugin = minigameRegistry.createInstance('gg-avion-de-papel')!;
    let completed: MinigameResult[] | null = null;
    const players = DEFAULT_PLAYERS.slice(0, 3);

    plugin.start(players, container, {
      onComplete: (res) => { completed = res; },
    });

    // Seleccionar al jugador 2 como 1.º puesto
    const p2Btn = container.querySelector(`[data-pick="${players[1].id}"]`) as HTMLButtonElement;
    p2Btn.click();
    (container.querySelector('#gg-finish') as HTMLButtonElement).click();

    expect(completed).not.toBeNull();
    expect(completed![0].playerId).toBe(players[1].id);
    expect(completed![0].rank).toBe(1);
    plugin.destroy?.();
  });

  it('oculta/muestra pista secreta, baraja y suma puntos en Mímica Exprés', () => {
    const container = document.createElement('div');
    const plugin = minigameRegistry.createInstance('gg-mimica-expres')!;
    const players = DEFAULT_PLAYERS.slice(0, 2);
    plugin.start(players, container);

    const promptBox = container.querySelector('#gg-prompt-box') as HTMLElement;
    expect(promptBox.classList.contains('is-hidden')).toBe(true);

    (container.querySelector('#gg-toggle-prompt') as HTMLButtonElement).click();
    expect(promptBox.classList.contains('is-hidden')).toBe(false);
    expect(promptBox.textContent!.length).toBeGreaterThan(3);

    (container.querySelector('#gg-next-prompt') as HTMLButtonElement).click();
    expect(promptBox.classList.contains('is-hidden')).toBe(true);

    // Sumar 2 puntos a jugador 1
    const incBtn = container.querySelector(`[data-inc="${players[0].id}"]`) as HTMLButtonElement;
    incBtn.click();
    incBtn.click();

    const results = plugin.finish();
    expect(results[0].playerId).toBe(players[0].id);
    expect(results[0].score).toBe(2);
    plugin.destroy?.();
  });

  it('activa y silencia la baliza sonora en Esconde el Móvil', () => {
    const container = document.createElement('div');
    const plugin = minigameRegistry.createInstance('gg-esconde-el-movil')!;
    plugin.start(DEFAULT_PLAYERS.slice(0, 2), container);

    const status = container.querySelector('#gg-beacon-status') as HTMLElement;
    const startBtn = container.querySelector('#gg-beacon-start') as HTMLButtonElement;
    const foundBtn = container.querySelector('#gg-beacon-found') as HTMLButtonElement;

    startBtn.click();
    expect(foundBtn.hidden).toBe(false);
    expect(status.textContent).toContain('Escóndelo');

    // Avanzar más de 10s para activar la baliza
    for (let i = 0; i < 220; i++) plugin.tick(0.05);
    expect(status.textContent).toContain('Baliza activa');

    foundBtn.click();
    expect(status.textContent).toContain('Encontrado');
    plugin.destroy?.();
  });

  it('genera 100+ preguntas únicas sin repetir en Prohibido "Sí" ni "No"', () => {
    expect(PROHIBIDO_SI_NO_QUESTIONS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(PROHIBIDO_SI_NO_QUESTIONS).size).toBe(PROHIBIDO_SI_NO_QUESTIONS.length);

    const container = document.createElement('div');
    const plugin = minigameRegistry.createInstance('gg-sin-si-ni-no')!;
    plugin.start(DEFAULT_PLAYERS.slice(0, 2), container);

    const genBox = container.querySelector('#gg-gen-box') as HTMLElement;
    const genCount = container.querySelector('#gg-gen-count') as HTMLElement;
    const genBtn = container.querySelector('#gg-generate') as HTMLButtonElement;

    const seen = new Set<string>();
    expect(genBox.textContent!.length).toBeGreaterThan(5);
    expect(genCount.textContent).toBe(`1 / ${PROHIBIDO_SI_NO_QUESTIONS.length}`);
    seen.add(genBox.textContent!);

    for (let i = 0; i < 10; i++) {
      genBtn.click();
      seen.add(genBox.textContent!);
    }

    expect(seen.size).toBe(11);
    expect(genCount.textContent).toBe(`11 / ${PROHIBIDO_SI_NO_QUESTIONS.length}`);
    plugin.destroy?.();
  });

  it('con 3 jugadores designa 1 árbitro visible, compiten los otros 2 y el árbitro es neutro en el tablero', () => {
    const container = document.createElement('div');
    const plugin = minigameRegistry.createInstance('gg-dibuja-en-la-espalda')!;
    const threePlayers = DEFAULT_PLAYERS.slice(0, 3);
    plugin.start(threePlayers, container);

    const banner = container.querySelector('#gg-referee-banner') as HTMLElement;
    expect(banner.hidden).toBe(false);
    expect(banner.textContent).toContain('Árbitro de esta ronda');
    expect(banner.textContent).toContain('Juegan 2');

    // Solo deben aparecer 2 jugadores en el marcador
    const rows = container.querySelectorAll('.referee-player-row');
    expect(rows.length).toBe(2);

    // Cambiar de árbitro actualiza el banner y mantiene 2 competidores
    const prevText = banner.textContent;
    (container.querySelector('#gg-swap-ref') as HTMLButtonElement).click();
    expect(banner.textContent).not.toBe(prevText);
    expect(container.querySelectorAll('.referee-player-row').length).toBe(2);

    // Sumar 1 punto al primer competidor visible y finalizar
    const firstInc = container.querySelector('[data-inc]') as HTMLButtonElement;
    firstInc.click();
    const results = plugin.finish();
    expect(results).toHaveLength(3);
    const refRes = results.find((r) => r.isReferee);
    expect(refRes).toBeDefined();

    // En BoardEngine el árbitro no pierde ni gana monedas por el duelo
    const board = new BoardEngine(threePlayers, { totalRounds: 8, minigameMode: 'gogogo' });
    const refBefore = board.state.players.find((bp) => bp.player.id === refRes!.playerId)!.coins;
    board.applyMinigameResults(results, false);
    const refAfter = board.state.players.find((bp) => bp.player.id === refRes!.playerId)!.coins;
    expect(refAfter).toBe(refBefore);

    plugin.destroy?.();
  });
});

describe('Contrato MinigamePlugin en los 100 minijuegos', () => {
  const playerCounts: Array<{ label: string; players: PlayerContext[] }> = [
    { label: '1 jugador', players: DEFAULT_PLAYERS.slice(0, 1) },
    { label: '2 jugadores', players: DEFAULT_PLAYERS.slice(0, 2) },
    { label: '4 jugadores', players: DEFAULT_PLAYERS.slice(0, 4) },
  ];

  for (const entry of minigameRegistry.getAll()) {
    for (const cfg of playerCounts) {
      it(`${entry.metadata.id} cumple el contrato con ${cfg.label}`, () => {
        const container = document.createElement('div');
        mockRect(container, { width: 800, height: 500 });
        const plugin = entry.create();

        plugin.start(cfg.players, container);

        plugin.handleInput({
          type: 'pointer_down',
          pointerId: 1,
          x: 0.25,
          y: 0.5,
          halfX: 0,
          halfY: 1,
          timestamp: 100,
          source: 'touch',
        });
        plugin.handleInput({
          type: 'key_down',
          pointerId: -2,
          x: 0.5,
          y: 0.5,
          halfX: 0,
          halfY: 0,
          key: ' ',
          timestamp: 150,
          source: 'keyboard',
        });
        plugin.handleInput({
          type: 'pointer_up',
          pointerId: 1,
          x: 0.25,
          y: 0.5,
          halfX: 0,
          halfY: 1,
          timestamp: 200,
          source: 'touch',
        });

        for (let i = 0; i < 8; i++) {
          plugin.tick(0.05);
        }

        const results = plugin.finish();
        expect(Array.isArray(results)).toBe(true);
        expect(results.length).toBeGreaterThanOrEqual(cfg.players.length);

        for (let i = 0; i < results.length; i++) {
          const r = results[i];
          expect(r.playerId).toBeTruthy();
          expect(r.playerName).toBeTruthy();
          expect(typeof r.score).toBe('number');
          expect(Number.isFinite(r.score)).toBe(true);
          expect(r.rank).toBeGreaterThanOrEqual(1);
          expect(typeof r.metricLabel).toBe('string');
          if (i > 0) {
            expect(r.rank).toBeGreaterThanOrEqual(results[i - 1].rank);
          }
        }

        plugin.destroy?.();
      });
    }
  }
});

describe('DualJoystickController (multitoque + teclado)', () => {
  it('rastrea J1 y J2 simultáneamente en vertical sin interferirse', () => {
    const ctrl = new DualJoystickController({ hasAction: true, actionIcon: '⚡' });
    ctrl.setActiveSides(true, true);
    const W = 400;
    const H = 800;

    // J1 (arriba): stick está en top-right (~x:0.86, y:0.07)
    expect(
      ctrl.handleInput(
        { type: 'pointer_down', pointerId: 10, x: 0.86, y: 0.07, halfX: 1, halfY: 0, timestamp: 1, source: 'touch' },
        W,
        H,
        true
      )
    ).toBe(true);
    // J2 (abajo): stick está en bottom-left (~x:0.14, y:0.93)
    expect(
      ctrl.handleInput(
        { type: 'pointer_down', pointerId: 20, x: 0.14, y: 0.93, halfX: 0, halfY: 1, timestamp: 2, source: 'touch' },
        W,
        H,
        true
      )
    ).toBe(true);

    // Arrastrar J1 hacia la izquierda y J2 hacia arriba
    ctrl.handleInput(
      { type: 'pointer_move', pointerId: 10, x: 0.72, y: 0.07, halfX: 1, halfY: 0, timestamp: 10, source: 'touch' },
      W,
      H,
      true
    );
    ctrl.handleInput(
      { type: 'pointer_move', pointerId: 20, x: 0.14, y: 0.86, halfX: 0, halfY: 1, timestamp: 11, source: 'touch' },
      W,
      H,
      true
    );

    const v1 = ctrl.getStickVector(0);
    const v2 = ctrl.getStickVector(1);
    expect(v1.vx).toBeLessThan(-0.5);
    expect(v2.vy).toBeLessThan(-0.5);

    // Soltar solo J1 no afecta a J2
    ctrl.handleInput(
      { type: 'pointer_up', pointerId: 10, x: 0.72, y: 0.07, halfX: 1, halfY: 0, timestamp: 20, source: 'touch' },
      W,
      H,
      true
    );
    expect(ctrl.getStickVector(0)).toEqual({ vx: 0, vy: 0 });
    expect(ctrl.getStickVector(1).vy).toBeLessThan(-0.5);
  });

  it('dispara botón de acción independiente y combina teclado WASD/Flechas', () => {
    const ctrl = new DualJoystickController({ hasAction: true, actionIcon: '⚡' });
    ctrl.setActiveSides(true, true);
    const W = 400;
    const H = 800;

    // Acción de J1 está en top-left (~x:0.14, y:0.07)
    expect(
      ctrl.handleInput(
        { type: 'pointer_down', pointerId: 30, x: 0.14, y: 0.07, halfX: 0, halfY: 0, timestamp: 1, source: 'touch' },
        W,
        H,
        true
      )
    ).toBe(true);
    expect(ctrl.consumeAction(0)).toBe(true);
    expect(ctrl.consumeAction(0)).toBe(false);
    expect(ctrl.consumeAction(1)).toBe(false);

    const keys = new Set<string>(['d', 'ArrowUp']);
    expect(ctrl.getVector(0, keys).vx).toBeCloseTo(1, 2);
    expect(ctrl.getVector(1, keys).vy).toBeCloseTo(-1, 2);
  });
});

describe('Fase 2 — Gran Archipiélago Isla de Aventura (64 nodos y mecánicas originales)', () => {
  it('el grafo tiene exactamente 64 nodos, 4 bifurcaciones, 5 biomas, 9 tipos y está 100% conectado', () => {
    expect(ISLA_AVENTURA_NODES).toHaveLength(64);
    const ids = new Set(ISLA_AVENTURA_NODES.map((n) => n.id));
    expect(ids.size).toBe(64);

    const types = new Set(ISLA_AVENTURA_NODES.map((n) => n.type));
    expect(types).toEqual(
      new Set([
        'blue',
        'red',
        'minigame_fast',
        'minigame_special',
        'event',
        'shop',
        'cannon',
        'portal',
        'shrine',
      ])
    );

    const zones = new Set(ISLA_AVENTURA_NODES.map((n) => n.zone));
    expect(zones).toEqual(new Set(['bahia', 'jungla', 'cumbre', 'volcan', 'galeon']));

    const forks = ISLA_AVENTURA_NODES.filter((n) => n.next.length > 1);
    expect(forks).toHaveLength(4);

    for (const n of ISLA_AVENTURA_NODES) {
      expect(n.next.length).toBeGreaterThanOrEqual(1);
      expect(n.x).toBeGreaterThan(0);
      expect(n.x).toBeLessThan(1);
      expect(n.y).toBeGreaterThan(0);
      expect(n.y).toBeLessThan(1);
      for (const nxt of n.next) {
        expect(ids.has(nxt)).toBe(true);
      }
    }

    // BFS desde nodo 0 alcanza los 64 nodos
    const visited = new Set<number>([0]);
    const queue = [0];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const node = ISLA_AVENTURA_NODES.find((n) => n.id === cur)!;
      for (const nxt of node.next) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    expect(visited.size).toBe(64);
  });

  it('soporta dados Bonus/Dorado, bifurcación, Corona Errante, Cañón, Portal Tiki y Tienda', () => {
    const engine = new BoardEngine(
      DEFAULT_PLAYERS.slice(0, 2),
      { totalRounds: 12, minigameMode: 'mario_party' },
      () => 0.99
    );
    expect(engine.state.players).toHaveLength(2);

    // Llegar a bifurcación 1 (nodo 4 → [5, 8])
    engine.state.players[0].nodeId = 3;
    engine.state.turnState = 'rolling';
    engine.state.players[0].bonusDice = 1;
    const rolled = engine.rollDice('bonus_pick', 3);
    expect(rolled).toBe(3);
    expect(engine.state.players[0].bonusDice).toBe(0);

    expect(engine.stepForward()).toBe('moved');
    expect(engine.state.players[0].nodeId).toBe(4);
    expect(engine.stepForward()).toBe('fork');
    expect(engine.state.turnState).toBe('choosing_fork');
    expect(engine.chooseFork(8)).toBe(true); // Ruta de Aventura 1
    expect(engine.state.players[0].nodeId).toBe(8);

    // Probar Tienda de la Corona (nodo 9)
    engine.state.players[0].coins = 25;
    engine.state.players[0].nodeId = 9;
    engine.state.turnState = 'moving';
    engine.state.stepsRemaining = 0;
    engine.stepForward();
    expect(engine.state.turnState).toBe('shop');
    const buy = engine.buyShopItem('crown');
    expect(buy.ok).toBe(true);
    expect(engine.state.players[0].crowns).toBe(1);
    expect(engine.state.players[0].coins).toBe(5);

    // Probar Cofre de Corona Errante al pasar por su casilla
    engine.state.wanderingCrownNodeId = 20;
    engine.state.players[0].nodeId = 19;
    engine.state.players[0].coins = 20;
    engine.state.turnState = 'moving';
    engine.state.stepsRemaining = 2;
    engine.state.crownOfferedThisTurn = false;
    expect(engine.stepForward()).toBe('crown_chest');
    engine.resolveWanderingCrown(true);
    expect(engine.state.players[0].crowns).toBe(2);
    expect(engine.state.players[0].coins).toBe(5);
    expect(engine.state.wanderingCrownNodeId).not.toBe(20);
    expect(engine.state.turnState).toBe('moving'); // conserva el paso restante

    // Probar Cañón Pirata (nodo 10 → salta +6 casillas hasta nodo 16)
    engine.state.players[0].nodeId = 10;
    engine.state.turnState = 'moving';
    engine.state.stepsRemaining = 0;
    engine.stepForward();
    expect(engine.state.players[0].nodeId).toBe(16);

    // Probar Portal Tiki (nodo 16 ↔ nodo 47)
    engine.state.turnState = 'moving';
    engine.state.stepsRemaining = 0;
    engine.stepForward();
    expect(engine.state.players[0].nodeId).toBe(47);
  });

  it('aplica recompensas GDD §4 y activa Recta Final x2 + contingencia', () => {
    const engine = new BoardEngine(DEFAULT_PLAYERS.slice(0, 2), { totalRounds: 8, minigameMode: 'mario_party' }, () => 0.5);
    expect(getPhaseForRound(1, 8)).toBe('apertura');
    expect(getPhaseForRound(6, 8)).toBe('recta_final');

    engine.state.players[0].coins = 10;
    engine.state.players[1].coins = 10;
    engine.state.round = 5;
    engine.state.turnIndex = 1;
    engine.finishTurn();
    expect(engine.state.turnState).toBe('minigame_prompt');

    const res: MinigameResult[] = [
      { playerId: engine.state.players[0].player.id, playerName: 'Tiki', score: 10, rank: 1, metricLabel: '10 pts' },
      { playerId: engine.state.players[1].player.id, playerName: 'Marea', score: 4, rank: 2, metricLabel: '4 pts' },
    ];
    engine.applyMinigameResults(res, false);

    expect(engine.state.round).toBe(6);
    expect(engine.currentPhase).toBe('recta_final');
    expect(engine.state.contingencyTriggered).toBe(true);
    expect(engine.state.wanderingCrownCost).toBe(10);
    expect(engine.state.players[0].coins).toBe(21);
    expect(engine.state.players[0].bonusDice).toBe(1);
    expect(engine.state.players[1].coins).toBe(22);
    expect(engine.state.players[1].bonusDice).toBe(1);

    engine.state.players[0].crowns = 1;
    const standings = engine.getStandings();
    expect(standings[0].player.id).toBe(engine.state.players[0].player.id);
  });
});

describe('Modo Rueda de la Fortuna (motor y geometría de gajos)', () => {
  it('alinea exactamente los 12 gajos bajo el puntero superior (-PI/2)', () => {
    expect(FORTUNE_WEDGES).toHaveLength(12);
    let angle = 0;
    for (let i = 0; i < FORTUNE_WEDGES.length; i++) {
      angle = computeTargetAngleForWedge(angle, i, 4, 0);
      expect(getWedgeAtPointer(angle)).toBe(i);
    }
  });

  it('resuelve Corona directa, Multiplicador x3, Escudo vs Bomba, Bote y Duelo de Corona', () => {
    const wheel = new FortuneWheelEngine(
      DEFAULT_PLAYERS.slice(0, 2),
      { totalRounds: 6, minigameMode: 'mixed' },
      () => 0.2
    );

    // 1) Gajo 0: Corona directa
    wheel.startSpin(0);
    wheel.completeSpin();
    expect(wheel.state.players[0].crowns).toBe(1);
    wheel.finishTurn(); // pasa a jugador 2

    // 2) Jugador 2 cae en Multi x3 (gajo 8) y compra Giro Extra
    wheel.state.players[1].coins = 15;
    expect(wheel.buyItem('extra_spin').ok).toBe(true);
    wheel.startSpin(8);
    wheel.completeSpin();
    expect(wheel.state.players[1].multiplier).toBe(3);
    wheel.finishTurn(); // consume Giro Extra -> sigue siendo turno de Jugador 2
    expect(wheel.state.turnIndex).toBe(1);

    // Jugador 2 cae en +10 monedas (gajo 1) con Multi x3 -> gana +30 monedas
    const before = wheel.state.players[1].coins;
    wheel.startSpin(1);
    wheel.completeSpin();
    expect(wheel.state.players[1].coins).toBe(before + 30);
    expect(wheel.state.players[1].multiplier).toBe(1);

    // 3) Escudo bloquea Coco Bomba (gajo 4); sin escudo engorda el Bote
    wheel.finishTurn(); // cierra ronda 1 -> minijuego de fin de ronda
    expect(wheel.state.turnState).toBe('minigame_prompt');
    wheel.skipPendingMinigame();
    expect(wheel.state.round).toBe(2);

    wheel.state.players[0].shield = true;
    const coinsP0 = wheel.state.players[0].coins;
    wheel.startSpin(4);
    wheel.completeSpin();
    expect(wheel.state.players[0].coins).toBe(coinsP0);
    expect(wheel.state.players[0].shield).toBe(false);

    // Sin escudo, Bomba envía monedas al Bote y luego gajo 7 (Jackpot) lo reclama
    wheel.state.turnState = 'ready_to_spin';
    const potBefore = wheel.state.jackpotCoins;
    wheel.startSpin(4);
    wheel.completeSpin();
    expect(wheel.state.jackpotCoins).toBeGreaterThan(potBefore);

    wheel.state.turnState = 'ready_to_spin';
    const potToWin = wheel.state.jackpotCoins;
    const cBeforeJackpot = wheel.state.players[0].coins;
    wheel.startSpin(7);
    wheel.completeSpin();
    expect(wheel.state.players[0].coins).toBe(cBeforeJackpot + potToWin);
    expect(wheel.state.jackpotCoins).toBe(10);

    // 4) Duelo Especial por la Corona (gajo 10) entrega +1 Corona al ganador
    wheel.state.turnState = 'ready_to_spin';
    wheel.startSpin(10);
    wheel.completeSpin();
    expect(wheel.state.turnState).toBe('minigame_prompt');
    expect(wheel.state.pendingMinigame?.isCrownDuel).toBe(true);
    const crownsBefore = wheel.state.players[0].crowns;
    wheel.applyMinigameResults(
      [
        { playerId: wheel.state.players[0].player.id, playerName: 'Tiki', score: 9, rank: 1, metricLabel: '9' },
        { playerId: wheel.state.players[1].player.id, playerName: 'Marea', score: 3, rank: 2, metricLabel: '3' },
      ],
      true
    );
    expect(wheel.state.players[0].crowns).toBe(crownsBefore + 1);
  });
});
