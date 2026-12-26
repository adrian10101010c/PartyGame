// ============================================================
// Vista Interactiva "Isla de Aventura" — Gran Archipiélago 64
// Con cámara inteligente, zoom/paneo táctil, Corona Errante,
// Portales Tiki, Cañones Pirata y Altares del Tótem.
// ============================================================

import {
  BoardEngine,
  SHOP_ITEMS,
  getPhaseLabel,
  type BoardConfig,
  type DiceMode,
  type MinigamePoolMode,
} from '../board/boardEngine';
import {
  computeBoardTransform,
  drawBoardMap,
  type BoardCamera,
} from '../board/boardRenderer';
import {
  BOARD_TILE_META,
  BOARD_WORLD_HEIGHT,
  BOARD_WORLD_WIDTH,
  getBoardNode,
  getForkOptionLabel,
} from '../board/islaAventuraMap';
import { soundEngine } from '../core/audio';
import { syncCanvasSize } from '../core/canvasUtils';
import type { RegisteredMinigame } from '../core/registry';
import type { MinigameResult, PlayerContext } from '../core/types';

export interface BoardViewController {
  destroy(): void;
}

export interface BoardViewProps {
  players: PlayerContext[];
  existingEngine?: BoardEngine | null;
  onStartMinigame: (
    engine: BoardEngine,
    entry: RegisteredMinigame,
    isSpecial: boolean
  ) => void;
  pickMinigame: (mode: MinigamePoolMode) => RegisteredMinigame | null;
  onBackToHome: () => void;
  onToggleMute: () => void;
}

export function mountBoardView(
  root: HTMLElement,
  props: BoardViewProps
): BoardViewController {
  const {
    players,
    existingEngine,
    onStartMinigame,
    pickMinigame,
    onBackToHome,
    onToggleMute,
  } = props;

  let engine: BoardEngine | null = existingEngine ?? null;
  let config: BoardConfig = { totalRounds: 12, minigameMode: 'mario_party' };
  let destroyed = false;
  let rafId: number | null = null;
  let stepTimer: number | null = null;
  let botTimer: number | null = null;
  let shopMsg = '';
  let lastTime = performance.now();
  let animTime = 0;
  const visualPos = new Map<string, { x: number; y: number }>();

  // Cámara del Gran Archipiélago (zoom cercano siguiendo al jugador o vista panorámica)
  const camera: BoardCamera = { cx: 0.23, cy: 0.82, zoom: 1.7 };
  let targetCam: BoardCamera = { cx: 0.23, cy: 0.82, zoom: 1.7 };
  let autoFollow = true;
  let isDragging = false;
  let dragLastX = 0;
  let dragLastY = 0;

  function clearTimers(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stepTimer !== null) {
      window.clearTimeout(stepTimer);
      stepTimer = null;
    }
    if (botTimer !== null) {
      window.clearTimeout(botTimer);
      botTimer = null;
    }
  }

  function focusActivePlayer(zoomLevel?: number): void {
    if (!engine) return;
    autoFollow = true;
    const node = getBoardNode(engine.currentPlayer.nodeId);
    targetCam.cx = node.x;
    targetCam.cy = node.y;
    if (zoomLevel !== undefined) {
      targetCam.zoom = zoomLevel;
    } else if (targetCam.zoom < 1.35) {
      targetCam.zoom = 1.7;
    }
    updateCameraControlsLabel();
  }

  function toggleOverview(): void {
    if (targetCam.zoom > 1.15) {
      autoFollow = false;
      targetCam = { cx: 0.5, cy: 0.5, zoom: 1.0 };
    } else {
      focusActivePlayer(1.75);
    }
    updateCameraControlsLabel();
  }

  function focusWanderingCrown(): void {
    if (!engine) return;
    autoFollow = false;
    const node = getBoardNode(engine.state.wanderingCrownNodeId);
    targetCam.cx = node.x;
    targetCam.cy = node.y;
    targetCam.zoom = Math.max(1.55, targetCam.zoom);
    updateCameraControlsLabel();
  }

  function renderSetup(): void {
    clearTimers();
    const shell = document.createElement('main');
    shell.className = 'home-shell board-setup-shell';
    shell.innerHTML = `
      <div class="home-topbar">
        <button type="button" class="icon-btn" id="bsetup-back">← Menú</button>
        <button type="button" class="icon-btn" id="bsetup-mute">
          ${soundEngine.isMuted() ? '🔇 Silencio' : '🔊 Sonido'}
        </button>
      </div>

      <section class="board-setup-card tape">
        <div class="overlay-icon">🗺️</div>
        <h1 class="home-title" style="font-size:clamp(2rem,5vw,2.9rem)">Gran Archipiélago · Isla de Aventura</h1>
        <p class="overlay-sub">
          Mapa gigante dibujado a mano de <strong>64 casillas</strong> repartidas en <strong>5 islas temáticas</strong>
          (Bahía Coral, Jungla Maya, Cumbre Celeste, Volcán Rugiente y Cala de los Galeones),
          con <strong>Corona Errante</strong>, <strong>Cañones Pirata</strong>, <strong>Portales Tiki</strong> y <strong>4 bifurcaciones</strong>.
        </p>

        <div class="board-setup-section">
          <div class="panel-label">⏱️ Duración de la expedición</div>
          <div class="count-toggle" role="group" aria-label="Número de rondas">
            ${([8, 12, 15, 18] as const)
              .map(
                (r) =>
                  `<button type="button" class="count-btn ${
                    config.totalRounds === r ? 'active' : ''
                  }" data-rounds="${r}">${r} rondas</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="board-setup-section">
          <div class="panel-label">🎮 Tipo de minijuegos</div>
          <div class="board-pool-toggle" role="group" aria-label="Catálogo de minijuegos">
            <button type="button" class="filter-chip ${config.minigameMode === 'mario_party' ? 'active' : ''}" data-pool="mario_party">
              🎮 Solo Pantalla (50)
            </button>
            <button type="button" class="filter-chip ${config.minigameMode === 'mixed' ? 'active' : ''}" data-pool="mixed">
              🎲 Mixto (100)
            </button>
            <button type="button" class="filter-chip ${config.minigameMode === 'gogogo' ? 'active' : ''}" data-pool="gogogo">
              📣 Solo Gogogo (50)
            </button>
          </div>
        </div>

        <div class="board-setup-section">
          <div class="panel-label">👥 Aventureros (${players.length === 1 ? '1J vs Bot Isla' : `${players.length}J`})</div>
          <div class="overlay-players">
            ${players
              .map(
                (p) =>
                  `<span class="mini-player-pill" style="--p-color:${p.color}">${p.avatar} ${escapeHtml(p.name)}</span>`
              )
              .join('')}
            ${
              players.length === 1
                ? `<span class="mini-player-pill" style="--p-color:#64748b">🤖 Bot Isla</span>`
                : ''
            }
          </div>
        </div>

        <div class="board-legend">
          ${Object.values(BOARD_TILE_META)
            .map(
              (tm) =>
                `<span class="board-legend-item"><i style="background:${tm.color}"></i>${tm.icon} ${tm.label}</span>`
            )
            .join('')}
        </div>

        <div class="home-hero-actions" style="justify-content:center; margin-top: 8px;">
          <button type="button" class="sketch-btn btn-hero-play" id="bsetup-start">
            🎲 ¡Zarpar a la Aventura!
          </button>
        </div>
      </section>
    `;

    shell.querySelector('#bsetup-back')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    shell.querySelector('#bsetup-mute')?.addEventListener('click', () => {
      soundEngine.unlock();
      onToggleMute();
      renderSetup();
    });
    shell.querySelectorAll('[data-rounds]').forEach((btn) => {
      btn.addEventListener('click', () => {
        config.totalRounds = Number((btn as HTMLElement).dataset.rounds);
        renderSetup();
      });
    });
    shell.querySelectorAll('[data-pool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        config.minigameMode = (btn as HTMLElement).dataset.pool as MinigamePoolMode;
        renderSetup();
      });
    });
    shell.querySelector('#bsetup-start')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playCountdown(true);
      engine = new BoardEngine(players, config);
      const startNode = getBoardNode(0);
      camera.cx = startNode.x;
      camera.cy = startNode.y;
      camera.zoom = 1.7;
      targetCam = { ...camera };
      autoFollow = true;
      renderBoard();
    });

    root.innerHTML = '';
    root.appendChild(shell);
  }

  function startMovingLoop(): void {
    if (!engine || destroyed) return;
    if (engine.state.turnState !== 'moving') {
      updatePanel();
      return;
    }

    autoFollow = true;
    const res = engine.stepForward();
    soundEngine.playTap(res === 'fork' || res === 'crown_chest' ? 3 : 1);
    updateScoreboard();
    updatePanel();

    if (res === 'moved') {
      stepTimer = window.setTimeout(startMovingLoop, 230);
    } else if (res === 'fork' || res === 'crown_chest') {
      if (res === 'crown_chest') soundEngine.playCoin(true);
      maybeScheduleBotAction();
    } else if (res === 'landed') {
      const ts: string = engine.state.turnState;
      if (ts === 'shop') soundEngine.playCoin(true);
      else if (ts === 'minigame_prompt') soundEngine.playCountdown(false);
      else soundEngine.playSuccess();
      maybeScheduleBotAction();
    }
  }

  function maybeScheduleBotAction(): void {
    if (!engine || destroyed) return;
    const cp = engine.currentPlayer;
    if (!cp.player.isBot) return;

    const st = engine.state.turnState;
    if (st === 'finished' || st === 'minigame_prompt') return;

    if (botTimer !== null) window.clearTimeout(botTimer);
    botTimer = window.setTimeout(() => {
      if (!engine || destroyed) return;
      const nowState = engine.state.turnState;
      if (nowState === 'rolling') {
        autoFollow = true;
        if (cp.goldenDice > 0) engine.rollDice('golden');
        else if (cp.bonusDice > 0) engine.rollDice('bonus_plus2');
        else engine.rollDice('normal');
        updatePanel();
        startMovingLoop();
      } else if (nowState === 'choosing_fork') {
        const opts = engine.state.forkOptions;
        const pick = cp.coins >= 15 ? opts[opts.length - 1] : opts[0];
        engine.chooseFork(pick);
        updatePanel();
        if (engine.state.turnState === 'moving') startMovingLoop();
        else maybeScheduleBotAction();
      } else if (nowState === 'crown_chest') {
        engine.resolveWanderingCrown(true);
        soundEngine.playCoin(true);
        updateScoreboard();
        updatePanel();
        if (engine.state.turnState === 'moving') startMovingLoop();
        else maybeScheduleBotAction();
      } else if (nowState === 'shop') {
        if (cp.coins >= 20) engine.buyShopItem('crown');
        else if (cp.coins >= 7) engine.buyShopItem('golden_dice');
        engine.leaveShop();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      } else if (nowState === 'tile_action') {
        engine.finishTurn();
        if (engine.state.turnState === 'rolling') focusActivePlayer();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      }
    }, 800);
  }

  let canvasEl: HTMLCanvasElement | null = null;
  let scoreStripEl: HTMLElement | null = null;
  let panelEl: HTMLElement | null = null;
  let roundBadgeEl: HTMLElement | null = null;
  let phaseBadgeEl: HTMLElement | null = null;
  let bannerEl: HTMLElement | null = null;
  let overviewBtnEl: HTMLButtonElement | null = null;
  let crownTrackerBtnEl: HTMLButtonElement | null = null;

  function updateCameraControlsLabel(): void {
    if (overviewBtnEl) {
      overviewBtnEl.textContent = targetCam.zoom <= 1.15 ? '🎯 Cámara Cercana' : '🗺️ Mapa Completo';
    }
    if (crownTrackerBtnEl && engine) {
      crownTrackerBtnEl.textContent = `👑 Cofre: #${engine.state.wanderingCrownNodeId + 1} (${engine.state.wanderingCrownCost}🪙)`;
    }
  }

  function updateHeader(): void {
    if (!engine) return;
    if (roundBadgeEl) {
      roundBadgeEl.textContent = `Ronda ${engine.state.round}/${engine.state.totalRounds}`;
    }
    if (phaseBadgeEl) {
      const ph = engine.currentPhase;
      phaseBadgeEl.textContent = getPhaseLabel(ph);
      phaseBadgeEl.className = `board-phase-badge phase-${ph}`;
    }
    if (bannerEl) {
      if (engine.state.phaseBanner) {
        bannerEl.textContent = engine.state.phaseBanner;
        bannerEl.style.display = 'block';
      } else {
        bannerEl.style.display = 'none';
      }
    }
    updateCameraControlsLabel();
  }

  function updateScoreboard(): void {
    if (!engine || !scoreStripEl) return;
    const activeId = engine.currentPlayer.player.id;
    scoreStripEl.innerHTML = engine.state.players
      .map(
        (bp) => `
        <div class="board-player-pill ${bp.player.id === activeId ? 'is-active' : ''}" data-focus-player="${bp.player.id}" style="--p-color:${bp.player.color}" title="Centrar cámara en ${escapeHtml(bp.player.name)}">
          <span class="bp-avatar">${bp.player.avatar}</span>
          <div class="bp-info">
            <span class="bp-name">${escapeHtml(bp.player.name)}${bp.player.isBot ? ' 🤖' : ''} #${bp.nodeId + 1}</span>
            <span class="bp-stats">👑${bp.crowns} · 🪙${bp.coins}${bp.bonusDice > 0 ? ` · 🎲${bp.bonusDice}` : ''}${bp.goldenDice > 0 ? ` · 🌟${bp.goldenDice}` : ''}</span>
          </div>
        </div>`
      )
      .join('');

    scoreStripEl.querySelectorAll('[data-focus-player]').forEach((pill) => {
      pill.addEventListener('click', () => {
        if (!engine) return;
        const pid = (pill as HTMLElement).dataset.focusPlayer;
        const found = engine.state.players.find((p) => p.player.id === pid);
        if (found) {
          autoFollow = pid === engine.currentPlayer.player.id;
          const n = getBoardNode(found.nodeId);
          targetCam.cx = n.x;
          targetCam.cy = n.y;
          targetCam.zoom = Math.max(1.6, targetCam.zoom);
          updateCameraControlsLabel();
        }
      });
    });

    updateHeader();
  }

  function launchPendingMinigame(): void {
    if (!engine || !engine.state.pendingMinigame) return;
    const picked = pickMinigame(engine.state.minigameMode);
    if (!picked) {
      engine.skipPendingMinigame();
      updateScoreboard();
      updatePanel();
      return;
    }
    const isSpecial = engine.state.pendingMinigame.isSpecial;
    clearTimers();
    onStartMinigame(engine, picked, isSpecial);
  }

  function updatePanel(): void {
    if (!engine || !panelEl) return;
    const st = engine.state;
    const cp = engine.currentPlayer;
    const isBot = Boolean(cp.player.isBot);
    const curNode = getBoardNode(cp.nodeId);

    if (st.turnState === 'rolling') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-turn-avatar" style="background:${cp.player.color}">${cp.player.avatar}</span>
          <div>
            <div class="bp-turn-title">Turno de ${escapeHtml(cp.player.name)}${isBot ? ' (Bot)' : ''}</div>
            <div class="bp-turn-sub">Casilla #${cp.nodeId + 1}/64 · ${BOARD_TILE_META[curNode.type].label}${curNode.label ? ` (${curNode.label})` : ''}</div>
          </div>
        </div>
        <div class="bp-actions">
          ${
            isBot
              ? `<span class="notice-pill">🤖 Bot Isla está eligiendo su dado...</span>`
              : `
                <button type="button" class="sketch-btn btn-hero-play" id="b-roll-normal">
                  🎲 Tirar Dado (1–8)
                </button>
                ${
                  cp.bonusDice > 0
                    ? `<button type="button" class="btn-secondary" id="b-roll-plus2">✨ Bonus +3 (4–11) [${cp.bonusDice}]</button>
                       <button type="button" class="btn-secondary" id="b-roll-pick1">Elegir 1</button>
                       <button type="button" class="btn-secondary" id="b-roll-pick2">Elegir 2</button>
                       <button type="button" class="btn-secondary" id="b-roll-pick3">Elegir 3</button>`
                    : ''
                }
                ${
                  cp.goldenDice > 0
                    ? `<button type="button" class="btn-primary" id="b-roll-gold">🌟 Dado Dorado (2–12) [${cp.goldenDice}]</button>`
                    : ''
                }
              `
          }
        </div>
      `;

      const doRoll = (mode: DiceMode, pick?: 1 | 2 | 3) => {
        if (!engine) return;
        soundEngine.unlock();
        soundEngine.playTap(2);
        focusActivePlayer();
        engine.rollDice(mode, pick);
        updatePanel();
        startMovingLoop();
      };
      panelEl.querySelector('#b-roll-normal')?.addEventListener('click', () => doRoll('normal'));
      panelEl.querySelector('#b-roll-plus2')?.addEventListener('click', () => doRoll('bonus_plus2'));
      panelEl.querySelector('#b-roll-pick1')?.addEventListener('click', () => doRoll('bonus_pick', 1));
      panelEl.querySelector('#b-roll-pick2')?.addEventListener('click', () => doRoll('bonus_pick', 2));
      panelEl.querySelector('#b-roll-pick3')?.addEventListener('click', () => doRoll('bonus_pick', 3));
      panelEl.querySelector('#b-roll-gold')?.addEventListener('click', () => doRoll('golden'));
      return;
    }

    if (st.turnState === 'moving') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-turn-avatar" style="background:${cp.player.color}">${cp.player.avatar}</span>
          <div>
            <div class="bp-turn-title">🎲 Salió un <strong>${st.lastRoll}</strong></div>
            <div class="bp-turn-sub">Avanzando por el archipiélago · Pasos restantes: <strong>${st.stepsRemaining}</strong></div>
          </div>
        </div>
      `;
      return;
    }

    if (st.turnState === 'crown_chest') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">👑</span>
          <div>
            <div class="bp-turn-title">¡Cofre de la Corona Errante! (${st.wanderingCrownCost} 🪙)</div>
            <div class="bp-turn-sub">${escapeHtml(cp.player.name)} tiene 🪙 ${cp.coins}. ¿Reclamar +1 Corona antes de que vuele a otra isla?</div>
          </div>
        </div>
        <div class="bp-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="b-buy-wandering" ${isBot ? 'disabled' : ''}>
            👑 ¡Reclamar Corona! (−${st.wanderingCrownCost} 🪙)
          </button>
          <button type="button" class="btn-secondary" id="b-skip-wandering" ${isBot ? 'disabled' : ''}>
            Pasar de largo
          </button>
        </div>
      `;
      panelEl.querySelector('#b-buy-wandering')?.addEventListener('click', () => {
        if (!engine) return;
        soundEngine.playCoin(true);
        engine.resolveWanderingCrown(true);
        updateScoreboard();
        updatePanel();
        if (engine.state.turnState === 'moving') startMovingLoop();
        else maybeScheduleBotAction();
      });
      panelEl.querySelector('#b-skip-wandering')?.addEventListener('click', () => {
        if (!engine) return;
        soundEngine.playTap(1);
        engine.resolveWanderingCrown(false);
        updateScoreboard();
        updatePanel();
        if (engine.state.turnState === 'moving') startMovingLoop();
        else maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'choosing_fork') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-turn-avatar" style="background:${cp.player.color}">${cp.player.avatar}</span>
          <div>
            <div class="bp-turn-title">⇄ ¡Cruce en ${curNode.label ?? 'la Isla'}! (${st.stepsRemaining} pasos restantes)</div>
            <div class="bp-turn-sub">${isBot ? 'Bot Isla decide su ruta...' : 'Elige qué sendero tomar:'}</div>
          </div>
        </div>
        <div class="bp-actions">
          ${st.forkOptions
            .map((nextId) => {
              const info = getForkOptionLabel(cp.nodeId, nextId);
              return `
                <button type="button" class="fork-btn ${info.kind}" data-fork="${nextId}" ${isBot ? 'disabled' : ''}>
                  <strong>${info.kind === 'adventure' ? '👑' : '🛡️'} ${info.title}</strong>
                  <span>${info.subtitle}</span>
                </button>`;
            })
            .join('')}
        </div>
      `;
      panelEl.querySelectorAll('[data-fork]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!engine) return;
          const nextId = Number((btn as HTMLElement).dataset.fork);
          soundEngine.playTap(2);
          engine.chooseFork(nextId);
          updateScoreboard();
          updatePanel();
          if (engine.state.turnState === 'moving') startMovingLoop();
          else maybeScheduleBotAction();
        });
      });
      return;
    }

    if (st.turnState === 'tile_action') {
      const ev = st.lastEvent;
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">${ev?.icon ?? '✨'}</span>
          <div>
            <div class="bp-turn-title">${escapeHtml(ev?.title ?? 'Casilla resuelta')}</div>
            <div class="bp-turn-sub">${escapeHtml(ev?.detail ?? '')}</div>
          </div>
        </div>
        <div class="bp-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="b-next-turn" ${isBot ? 'disabled' : ''}>
            Siguiente turno →
          </button>
        </div>
      `;
      panelEl.querySelector('#b-next-turn')?.addEventListener('click', () => {
        if (!engine) return;
        soundEngine.playTap(1);
        engine.finishTurn();
        if (engine.state.turnState === 'rolling') focusActivePlayer();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'shop') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">👑</span>
          <div>
            <div class="bp-turn-title">${escapeHtml(curNode.label ?? 'Tienda de la Corona')} — ${escapeHtml(cp.player.name)} (🪙 ${cp.coins})</div>
            <div class="bp-turn-sub">${shopMsg || 'Canjea tus monedas por Coronas o reliquias de navegación.'}</div>
          </div>
        </div>
        <div class="shop-grid">
          ${SHOP_ITEMS.map((item) => {
            const canBuy = cp.coins >= item.cost && !isBot;
            return `
              <button type="button" class="shop-item-btn ${canBuy ? '' : 'disabled'}" data-item="${item.id}" ${canBuy ? '' : 'disabled'}>
                <span class="shop-icon">${item.icon}</span>
                <strong>${item.name}</strong>
                <span class="shop-desc">${item.description}</span>
                <span class="shop-cost">🪙 ${item.cost}</span>
              </button>`;
          }).join('')}
        </div>
        <div class="bp-actions">
          <button type="button" class="btn-secondary" id="b-shop-leave" ${isBot ? 'disabled' : ''}>Salir y continuar →</button>
        </div>
      `;
      panelEl.querySelectorAll('[data-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!engine) return;
          const id = (btn as HTMLElement).dataset.item as (typeof SHOP_ITEMS)[number]['id'];
          const res = engine.buyShopItem(id);
          shopMsg = res.message;
          if (res.ok) {
            soundEngine.playCoin(true);
            focusActivePlayer();
          } else {
            soundEngine.playError();
          }
          updateScoreboard();
          updatePanel();
        });
      });
      panelEl.querySelector('#b-shop-leave')?.addEventListener('click', () => {
        if (!engine) return;
        shopMsg = '';
        engine.leaveShop();
        if (engine.state.turnState === 'rolling') focusActivePlayer();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'minigame_prompt' && st.pendingMinigame) {
      const pm = st.pendingMinigame;
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">${pm.isSpecial ? '⭐' : '🎮'}</span>
          <div>
            <div class="bp-turn-title">${escapeHtml(pm.reason)}</div>
            <div class="bp-turn-sub">1.º: +10 🪙 + 🎲 Bonus · 2.º: +5 🪙 · Último: fricción ligera (sin perder turno)${pm.isSpecial ? ' · +Robo 4🪙' : ''}</div>
          </div>
        </div>
        <div class="bp-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="b-play-mg">
            🎮 ¡Jugar Minijuego!
          </button>
          <button type="button" class="btn-secondary" id="b-skip-mg">Saltar</button>
        </div>
      `;
      panelEl.querySelector('#b-play-mg')?.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.playCountdown(true);
        launchPendingMinigame();
      });
      panelEl.querySelector('#b-skip-mg')?.addEventListener('click', () => {
        if (!engine) return;
        engine.skipPendingMinigame();
        if (engine.state.turnState === 'rolling') focusActivePlayer();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'finished') {
      autoFollow = false;
      targetCam = { cx: 0.5, cy: 0.5, zoom: 1.0 };
      const standings = engine.getStandings();
      const medal = (i: number) => (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '4.º');
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">🏆</span>
          <div>
            <div class="bp-turn-title">¡Fin de la Expedición! Campeón: ${escapeHtml(standings[0].player.name)}</div>
            <div class="bp-turn-sub">Clasificación final por Coronas → Monedas → Minijuegos ganados.</div>
          </div>
        </div>
        <div class="results-list" style="margin-top:8px">
          ${standings
            .map(
              (bp, i) => `
              <div class="result-row ${i === 0 ? 'rank-1' : ''}">
                <div class="result-left">
                  <span class="result-medal">${medal(i)}</span>
                  <div>
                    <div class="result-name">${bp.player.avatar} ${escapeHtml(bp.player.name)}${bp.player.isBot ? ' 🤖' : ''}</div>
                    <div class="result-metric">Minijuegos ganados: ${bp.minigamesWon}</div>
                  </div>
                </div>
                <span class="result-reward">👑 ${bp.crowns} · 🪙 ${bp.coins}</span>
              </div>`
            )
            .join('')}
        </div>
        <div class="bp-actions" style="margin-top:10px">
          <button type="button" class="btn-secondary" id="b-fin-home">🏠 Menú Principal</button>
          <button type="button" class="sketch-btn btn-hero-play" id="b-fin-replay">↻ Nueva Expedición</button>
        </div>
      `;
      panelEl.querySelector('#b-fin-home')?.addEventListener('click', () => {
        destroy();
        onBackToHome();
      });
      panelEl.querySelector('#b-fin-replay')?.addEventListener('click', () => {
        engine = null;
        renderSetup();
      });
    }
  }

  function attachMapPanAndZoom(canvas: HTMLCanvasElement): void {
    const onDown = (clientX: number, clientY: number) => {
      isDragging = true;
      dragLastX = clientX;
      dragLastY = clientY;
    };
    const onMove = (clientX: number, clientY: number) => {
      if (!isDragging) return;
      const dx = clientX - dragLastX;
      const dy = clientY - dragLastY;
      if (Math.hypot(dx, dy) > 2) {
        autoFollow = false;
      }
      dragLastX = clientX;
      dragLastY = clientY;
      const rect = canvas.getBoundingClientRect();
      const { scale } = computeBoardTransform(rect.width || 800, rect.height || 500, camera);
      targetCam.cx = Math.max(0.05, Math.min(0.95, targetCam.cx - dx / (BOARD_WORLD_WIDTH * scale)));
      targetCam.cy = Math.max(0.05, Math.min(0.95, targetCam.cy - dy / (BOARD_WORLD_HEIGHT * scale)));
      camera.cx = targetCam.cx;
      camera.cy = targetCam.cy;
    };
    const onUp = () => {
      isDragging = false;
    };

    canvas.addEventListener('mousedown', (e) => onDown(e.clientX, e.clientY));
    window.addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
    window.addEventListener('mouseup', onUp);

    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          onDown(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: true }
    );
    canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 1) {
          onMove(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: true }
    );
    canvas.addEventListener('touchend', onUp);

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.18 : 0.18;
        targetCam.zoom = Math.max(1.0, Math.min(2.6, targetCam.zoom + delta));
        if (targetCam.zoom <= 1.05) {
          autoFollow = false;
          targetCam.cx = 0.5;
          targetCam.cy = 0.5;
        }
        updateCameraControlsLabel();
      },
      { passive: false }
    );
  }

  function renderBoard(): void {
    if (!engine) return;
    clearTimers();

    const shell = document.createElement('section');
    shell.className = 'board-shell';
    shell.innerHTML = `
      <header class="stage-hud board-hud">
        <div class="hud-left">
          <button type="button" class="icon-btn" id="board-home">← Menú</button>
          <span class="board-round-badge" id="board-round"></span>
          <span class="board-phase-badge" id="board-phase"></span>
        </div>
        <div class="hud-right">
          <button type="button" class="icon-btn" id="board-crown-btn" title="Ver dónde está el Cofre de Corona Errante"></button>
          <button type="button" class="icon-btn" id="board-overview-btn"></button>
          <button type="button" class="icon-btn" id="board-mute">${soundEngine.isMuted() ? '🔇' : '🔊'}</button>
        </div>
      </header>
      <div class="board-banner" id="board-banner" style="display:none"></div>
      <div class="board-scoreboard" id="board-scoreboard"></div>
      <div class="board-canvas-wrap">
        <canvas id="board-canvas" class="board-canvas"></canvas>
        <div class="board-cam-controls">
          <button type="button" class="cam-fab" id="cam-follow" title="Centrar en jugador activo">🎯</button>
          <button type="button" class="cam-fab" id="cam-zin" title="Acercar mapa">➕</button>
          <button type="button" class="cam-fab" id="cam-zout" title="Alejar mapa">➖</button>
        </div>
      </div>
      <footer class="board-action-panel" id="board-panel"></footer>
    `;

    root.innerHTML = '';
    root.appendChild(shell);

    canvasEl = shell.querySelector('#board-canvas') as HTMLCanvasElement;
    scoreStripEl = shell.querySelector('#board-scoreboard') as HTMLElement;
    panelEl = shell.querySelector('#board-panel') as HTMLElement;
    roundBadgeEl = shell.querySelector('#board-round') as HTMLElement;
    phaseBadgeEl = shell.querySelector('#board-phase') as HTMLElement;
    bannerEl = shell.querySelector('#board-banner') as HTMLElement;
    overviewBtnEl = shell.querySelector('#board-overview-btn') as HTMLButtonElement;
    crownTrackerBtnEl = shell.querySelector('#board-crown-btn') as HTMLButtonElement;

    attachMapPanAndZoom(canvasEl);

    shell.querySelector('#board-home')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    overviewBtnEl?.addEventListener('click', () => {
      soundEngine.playTap(1);
      toggleOverview();
    });
    crownTrackerBtnEl?.addEventListener('click', () => {
      soundEngine.playTap(2);
      focusWanderingCrown();
    });
    shell.querySelector('#cam-follow')?.addEventListener('click', () => {
      soundEngine.playTap(1);
      focusActivePlayer(1.75);
    });
    shell.querySelector('#cam-zin')?.addEventListener('click', () => {
      targetCam.zoom = Math.min(2.6, targetCam.zoom + 0.3);
      updateCameraControlsLabel();
    });
    shell.querySelector('#cam-zout')?.addEventListener('click', () => {
      targetCam.zoom = Math.max(1.0, targetCam.zoom - 0.3);
      if (targetCam.zoom <= 1.05) {
        autoFollow = false;
        targetCam.cx = 0.5;
        targetCam.cy = 0.5;
      }
      updateCameraControlsLabel();
    });
    shell.querySelector('#board-mute')?.addEventListener('click', (e) => {
      soundEngine.unlock();
      onToggleMute();
      (e.currentTarget as HTMLButtonElement).textContent = soundEngine.isMuted() ? '🔇' : '🔊';
    });

    focusActivePlayer();
    updateScoreboard();
    updatePanel();

    const tickLoop = (now: number) => {
      if (destroyed || !engine || !canvasEl) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      animTime += dt;

      if (autoFollow) {
        const activeId = engine.currentPlayer.player.id;
        const vPos = visualPos.get(activeId) ?? getBoardNode(engine.currentPlayer.nodeId);
        targetCam.cx = vPos.x;
        targetCam.cy = vPos.y;
      }

      camera.cx += (targetCam.cx - camera.cx) * Math.min(1, dt * 7);
      camera.cy += (targetCam.cy - camera.cy) * Math.min(1, dt * 7);
      camera.zoom += (targetCam.zoom - camera.zoom) * Math.min(1, dt * 7);

      const { ctx, width, height } = syncCanvasSize(canvasEl);
      if (ctx) {
        drawBoardMap(ctx, width, height, {
          state: engine.state,
          time: animTime,
          camera,
          visualPos,
          forkHighlights:
            engine.state.turnState === 'choosing_fork' ? engine.state.forkOptions : [],
        });
      }
      rafId = requestAnimationFrame(tickLoop);
    };

    lastTime = performance.now();
    rafId = requestAnimationFrame(tickLoop);
    maybeScheduleBotAction();
  }

  function destroy(): void {
    destroyed = true;
    clearTimers();
  }

  if (engine) {
    renderBoard();
  } else {
    renderSetup();
  }

  return { destroy };
}

export function applyBoardMinigameResults(
  engine: BoardEngine,
  results: MinigameResult[],
  isSpecial: boolean
): void {
  engine.applyMinigameResults(results, isSpecial);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
