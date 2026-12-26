// ============================================================
// Vista Interactiva — Modo "Rueda de la Fortuna"
// Giro con botón o deslizando el dedo sobre la ruleta,
// claqueta con sonido de clavijas, Bote central y minijuegos.
// ============================================================

import type { MinigamePoolMode } from '../board/boardEngine';
import { soundEngine } from '../core/audio';
import { ParticleSystem, syncCanvasSize } from '../core/canvasUtils';
import type { RegisteredMinigame } from '../core/registry';
import type { MinigameResult, PlayerContext } from '../core/types';
import {
  FORTUNE_WEDGES,
  FortuneWheelEngine,
  WHEEL_MARKET_ITEMS,
  type FortuneWheelConfig,
} from '../wheel/fortuneWheelEngine';
import {
  computeTargetAngleForWedge,
  drawFortuneWheel,
  getWedgeAtPointer,
} from '../wheel/fortuneWheelRenderer';

export interface FortuneWheelViewController {
  destroy(): void;
}

export interface FortuneWheelViewProps {
  players: PlayerContext[];
  existingEngine?: FortuneWheelEngine | null;
  onStartMinigame: (
    engine: FortuneWheelEngine,
    entry: RegisteredMinigame,
    isCrownDuel: boolean
  ) => void;
  pickMinigame: (mode: MinigamePoolMode) => RegisteredMinigame | null;
  onBackToHome: () => void;
  onToggleMute: () => void;
}

export function mountFortuneWheelView(
  root: HTMLElement,
  props: FortuneWheelViewProps
): FortuneWheelViewController {
  const {
    players,
    existingEngine,
    onStartMinigame,
    pickMinigame,
    onBackToHome,
    onToggleMute,
  } = props;

  let engine: FortuneWheelEngine | null = existingEngine ?? null;
  let config: FortuneWheelConfig = { totalRounds: 8, minigameMode: 'mario_party' };
  let destroyed = false;
  let rafId: number | null = null;
  let botTimer: number | null = null;
  let marketMsg = '';

  // Estado físico/animado de la rueda
  let wheelAngle = 0;
  let spinStartAngle = 0;
  let spinTargetAngle = 0;
  let spinElapsed = 0;
  let spinDuration = 3.4;
  let isAnimatingSpin = false;
  let lastTickWedge = -1;
  let clapperKick = 0;
  let animTime = 0;
  let lastFrameNow = performance.now();
  const particles = new ParticleSystem();

  function clearTimers(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (botTimer !== null) {
      window.clearTimeout(botTimer);
      botTimer = null;
    }
  }

  function renderSetup(): void {
    clearTimers();
    const shell = document.createElement('main');
    shell.className = 'home-shell board-setup-shell';
    shell.innerHTML = `
      <div class="home-topbar">
        <button type="button" class="icon-btn" id="wsetup-back">← Menú</button>
        <button type="button" class="icon-btn" id="wsetup-mute">
          ${soundEngine.isMuted() ? '🔇 Silencio' : '🔊 Sonido'}
        </button>
      </div>

      <section class="board-setup-card tape">
        <div class="overlay-icon">🎡</div>
        <h1 class="home-title" style="font-size:clamp(2rem,5vw,2.9rem)">Rueda de la Fortuna</h1>
        <p class="overlay-sub">
          ¡Modo rápido y explosivo sin tablero! Gira la gran ruleta de <strong>12 gajos</strong> para ganar
          <strong>Coronas directas</strong>, vaciar el <strong>Bote de la Isla</strong>, cargar
          <strong>Multiplicadores x2/x3</strong>, robar monedas o activar <strong>Duelos por la Corona</strong>.
        </p>

        <div class="board-setup-section">
          <div class="panel-label">⏱️ Duración de la partida</div>
          <div class="count-toggle" role="group" aria-label="Número de rondas">
            ${([5, 8, 10, 12] as const)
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
          <div class="panel-label">🎮 Catálogo de minijuegos</div>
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
          <div class="panel-label">👥 Concursantes (${players.length === 1 ? '1J vs Bot Isla' : `${players.length}J`})</div>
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
          ${FORTUNE_WEDGES.map(
            (w) =>
              `<span class="board-legend-item"><i style="background:${w.color}"></i>${w.icon} ${w.shortLabel}</span>`
          ).join('')}
        </div>

        <div class="home-hero-actions" style="justify-content:center; margin-top: 8px;">
          <button type="button" class="sketch-btn btn-hero-play" id="wsetup-start">
            🎡 ¡Abrir la Ruleta!
          </button>
        </div>
      </section>
    `;

    shell.querySelector('#wsetup-back')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    shell.querySelector('#wsetup-mute')?.addEventListener('click', () => {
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
    shell.querySelector('#wsetup-start')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playCountdown(true);
      engine = new FortuneWheelEngine(players, config);
      renderWheelStage();
    });

    root.innerHTML = '';
    root.appendChild(shell);
  }

  let canvasEl: HTMLCanvasElement | null = null;
  let scoreStripEl: HTMLElement | null = null;
  let panelEl: HTMLElement | null = null;
  let roundBadgeEl: HTMLElement | null = null;
  let phaseBadgeEl: HTMLElement | null = null;
  let bannerEl: HTMLElement | null = null;

  function triggerSpin(extraRevs = 5): void {
    if (!engine || engine.state.turnState !== 'ready_to_spin' || isAnimatingSpin) return;
    soundEngine.unlock();
    const targetIdx = engine.startSpin();
    spinStartAngle = wheelAngle;
    spinTargetAngle = computeTargetAngleForWedge(
      wheelAngle,
      targetIdx,
      extraRevs,
      (Math.random() - 0.5) * 0.52
    );
    spinElapsed = 0;
    spinDuration = 3.1 + Math.random() * 0.5;
    isAnimatingSpin = true;
    lastTickWedge = getWedgeAtPointer(wheelAngle);
    updatePanel();
  }

  function onSpinAnimationFinished(): void {
    if (!engine) return;
    isAnimatingSpin = false;
    const ev = engine.completeSpin();
    const w = FORTUNE_WEDGES[engine.state.lastWedgeIndex ?? 0];

    if (canvasEl) {
      const cx = canvasEl.clientWidth * 0.5;
      const cy = canvasEl.clientHeight * 0.5;
      if (w?.kind === 'bomb') {
        soundEngine.playExplosion();
        particles.burst(cx, cy, '#ef4444', 24, 240);
      } else if (w?.kind === 'crown' || w?.kind === 'jackpot') {
        soundEngine.playWin();
        particles.burst(cx, cy, '#fde047', 34, 280);
      } else {
        soundEngine.playCoin(true);
        particles.burst(cx, cy, w?.color ?? '#38bdf8', 20, 200);
      }
    }

    marketMsg = ev.detail;
    updateScoreboard();
    updatePanel();
    maybeScheduleBotAction();
  }

  function maybeScheduleBotAction(): void {
    if (!engine || destroyed) return;
    const cp = engine.currentPlayer;
    if (!cp.player.isBot) return;

    const st = engine.state.turnState;
    if (st === 'finished' || st === 'minigame_prompt' || st === 'spinning') return;

    if (botTimer !== null) window.clearTimeout(botTimer);
    botTimer = window.setTimeout(() => {
      if (!engine || destroyed) return;
      const nowState = engine.state.turnState;
      if (nowState === 'ready_to_spin') {
        if (cp.coins >= 20) {
          engine.buyItem('crown');
          soundEngine.playCoin(true);
          updateScoreboard();
        }
        triggerSpin(4);
      } else if (nowState === 'market') {
        if (cp.coins >= 20) engine.buyItem('crown');
        else if (cp.coins >= 6 && !cp.shield) engine.buyItem('shield');
        engine.finishTurn();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      } else if (nowState === 'result_action') {
        if (cp.coins >= 20) engine.buyItem('crown');
        engine.finishTurn();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      }
    }, 850);
  }

  function updateHeader(): void {
    if (!engine) return;
    if (roundBadgeEl) {
      roundBadgeEl.textContent = `Ronda ${engine.state.round}/${engine.state.totalRounds}`;
    }
    if (phaseBadgeEl) {
      const fever = engine.isFeverRound;
      phaseBadgeEl.textContent = fever ? '🔥 Fiebre x2' : `🏦 Bote: ${engine.state.jackpotCoins} 🪙`;
      phaseBadgeEl.className = `board-phase-badge ${fever ? 'phase-recta_final' : 'phase-nudo'}`;
    }
    if (bannerEl) {
      if (engine.state.feverBanner) {
        bannerEl.textContent = engine.state.feverBanner;
        bannerEl.style.display = 'block';
      } else {
        bannerEl.style.display = 'none';
      }
    }
  }

  function updateScoreboard(): void {
    if (!engine || !scoreStripEl) return;
    const activeId = engine.currentPlayer.player.id;
    scoreStripEl.innerHTML = engine.state.players
      .map(
        (wp) => `
        <div class="board-player-pill ${wp.player.id === activeId ? 'is-active' : ''}" style="--p-color:${wp.player.color}">
          <span class="bp-avatar">${wp.player.avatar}</span>
          <div class="bp-info">
            <span class="bp-name">${escapeHtml(wp.player.name)}${wp.player.isBot ? ' 🤖' : ''}</span>
            <span class="bp-stats">👑${wp.crowns} · 🪙${wp.coins}${wp.multiplier > 1 ? ` · ✖️${wp.multiplier}` : ''}${wp.shield ? ' · 🛡️' : ''}${wp.extraSpins > 0 ? ` · 🎡${wp.extraSpins}` : ''}</span>
          </div>
        </div>`
      )
      .join('');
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
    const isCrownDuel = engine.state.pendingMinigame.isCrownDuel;
    clearTimers();
    onStartMinigame(engine, picked, isCrownDuel);
  }

  function updatePanel(): void {
    if (!engine || !panelEl) return;
    const st = engine.state;
    const cp = engine.currentPlayer;
    const isBot = Boolean(cp.player.isBot);

    if (st.turnState === 'ready_to_spin') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-turn-avatar" style="background:${cp.player.color}">${cp.player.avatar}</span>
          <div>
            <div class="bp-turn-title">Turno de ${escapeHtml(cp.player.name)}${isBot ? ' (Bot)' : ''}</div>
            <div class="bp-turn-sub">
              ${
                isBot
                  ? 'Bot Isla se prepara para girar la rueda...'
                  : 'Pulsa el botón o desliza la rueda con el dedo para lanzarla.'
              }
              ${cp.multiplier > 1 ? ` · <strong>Multiplicador x${cp.multiplier} activo</strong>` : ''}
            </div>
          </div>
        </div>
        <div class="bp-actions">
          ${
            isBot
              ? `<span class="notice-pill">🤖 Girando automáticamente...</span>`
              : `
                <button type="button" class="sketch-btn btn-hero-play" id="w-spin-btn">
                  🎡 ¡Girar la Rueda!
                </button>
                ${
                  cp.coins >= 20
                    ? `<button type="button" class="btn-primary" id="w-forge-crown">👑 Forjar Corona (20 🪙)</button>`
                    : ''
                }
                <button type="button" class="btn-secondary" id="w-open-market">🛒 Bazar (🪙 ${cp.coins})</button>
              `
          }
        </div>
      `;

      panelEl.querySelector('#w-spin-btn')?.addEventListener('click', () => triggerSpin(5));
      panelEl.querySelector('#w-forge-crown')?.addEventListener('click', () => {
        if (!engine) return;
        const res = engine.buyItem('crown');
        if (res.ok) soundEngine.playWin();
        updateScoreboard();
        updatePanel();
      });
      panelEl.querySelector('#w-open-market')?.addEventListener('click', () => {
        if (!engine) return;
        marketMsg = 'Puedes comprar antes de girar tu turno.';
        engine.state.turnState = 'market';
        // Marcamos que vino antes de girar guardando lastWedgeIndex = null
        engine.state.lastWedgeIndex = null;
        updatePanel();
      });
      return;
    }

    if (st.turnState === 'spinning') {
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-turn-avatar" style="background:${cp.player.color}">${cp.player.avatar}</span>
          <div>
            <div class="bp-turn-title">🎡 ¡La Rueda de la Fortuna está girando!</div>
            <div class="bp-turn-sub">Bote acumulado en el centro: <strong>${st.jackpotCoins} 🪙</strong></div>
          </div>
        </div>
      `;
      return;
    }

    if (st.turnState === 'result_action') {
      const ev = st.lastEvent;
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">${ev?.icon ?? '🎡'}</span>
          <div>
            <div class="bp-turn-title">${escapeHtml(ev?.title ?? 'Resultado')}</div>
            <div class="bp-turn-sub">${escapeHtml(ev?.detail ?? '')}</div>
          </div>
        </div>
        <div class="bp-actions">
          ${
            !isBot && cp.coins >= 20
              ? `<button type="button" class="btn-primary" id="w-post-crown">👑 Forjar Corona (20 🪙)</button>`
              : ''
          }
          <button type="button" class="sketch-btn btn-hero-play" id="w-next-turn" ${isBot ? 'disabled' : ''}>
            ${cp.extraSpins > 0 ? '🎡 Usar Giro Extra →' : 'Siguiente turno →'}
          </button>
        </div>
      `;
      panelEl.querySelector('#w-post-crown')?.addEventListener('click', () => {
        if (!engine) return;
        const res = engine.buyItem('crown');
        if (res.ok) soundEngine.playWin();
        updateScoreboard();
        updatePanel();
      });
      panelEl.querySelector('#w-next-turn')?.addEventListener('click', () => {
        if (!engine) return;
        soundEngine.playTap(1);
        engine.finishTurn();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'market') {
      const cameBeforeSpin = st.lastWedgeIndex === null;
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">🛒</span>
          <div>
            <div class="bp-turn-title">Mercadillo de la Fortuna — ${escapeHtml(cp.player.name)} (🪙 ${cp.coins})</div>
            <div class="bp-turn-sub">${escapeHtml(marketMsg || 'Canjea tus monedas por Coronas o ventajas.')}</div>
          </div>
        </div>
        <div class="shop-grid">
          ${WHEEL_MARKET_ITEMS.map((item) => {
            const canBuy = cp.coins >= item.cost && !isBot && !(item.id === 'shield' && cp.shield);
            return `
              <button type="button" class="shop-item-btn ${canBuy ? '' : 'disabled'}" data-witem="${item.id}" ${canBuy ? '' : 'disabled'}>
                <span class="shop-icon">${item.icon}</span>
                <strong>${item.name}</strong>
                <span class="shop-desc">${item.description}</span>
                <span class="shop-cost">🪙 ${item.cost}</span>
              </button>`;
          }).join('')}
        </div>
        <div class="bp-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="w-market-close" ${isBot ? 'disabled' : ''}>
            ${cameBeforeSpin ? '← Volver a girar la Rueda' : 'Continuar partida →'}
          </button>
        </div>
      `;

      panelEl.querySelectorAll('[data-witem]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!engine) return;
          const id = (btn as HTMLElement).dataset.witem as (typeof WHEEL_MARKET_ITEMS)[number]['id'];
          const res = engine.buyItem(id);
          marketMsg = res.message;
          if (res.ok) soundEngine.playCoin(true);
          else soundEngine.playError();
          updateScoreboard();
          updatePanel();
        });
      });

      panelEl.querySelector('#w-market-close')?.addEventListener('click', () => {
        if (!engine) return;
        marketMsg = '';
        if (cameBeforeSpin) {
          engine.state.turnState = 'ready_to_spin';
        } else {
          engine.finishTurn();
        }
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
          <span class="bp-event-icon">${pm.isCrownDuel ? '👑' : '🎮'}</span>
          <div>
            <div class="bp-turn-title">${escapeHtml(pm.reason)}</div>
            <div class="bp-turn-sub">
              ${
                pm.isCrownDuel
                  ? '¡El 1.º gana +1 CORONA directa + 8 🪙 (multiplicables)! · 2.º: +5 🪙'
                  : '1.º: +10 🪙 (x2/x3 si tienes multiplicador) · 2.º: +5 🪙 · Último: −2 🪙 al Bote'
              }
            </div>
          </div>
        </div>
        <div class="bp-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="w-play-mg">
            🎮 ¡Jugar Minijuego!
          </button>
          <button type="button" class="btn-secondary" id="w-skip-mg">Saltar</button>
        </div>
      `;
      panelEl.querySelector('#w-play-mg')?.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.playCountdown(true);
        launchPendingMinigame();
      });
      panelEl.querySelector('#w-skip-mg')?.addEventListener('click', () => {
        if (!engine) return;
        engine.skipPendingMinigame();
        updateScoreboard();
        updatePanel();
        maybeScheduleBotAction();
      });
      return;
    }

    if (st.turnState === 'finished') {
      const standings = engine.getStandings();
      const medal = (i: number) => (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '4.º');
      panelEl.innerHTML = `
        <div class="bp-turn-head">
          <span class="bp-event-icon">🏆</span>
          <div>
            <div class="bp-turn-title">¡Fin de la Rueda! Campeón: ${escapeHtml(standings[0].player.name)}</div>
            <div class="bp-turn-sub">Clasificación final por Coronas → Monedas → Minijuegos ganados.</div>
          </div>
        </div>
        <div class="results-list" style="margin-top:8px">
          ${standings
            .map(
              (wp, i) => `
              <div class="result-row ${i === 0 ? 'rank-1' : ''}">
                <div class="result-left">
                  <span class="result-medal">${medal(i)}</span>
                  <div>
                    <div class="result-name">${wp.player.avatar} ${escapeHtml(wp.player.name)}${wp.player.isBot ? ' 🤖' : ''}</div>
                    <div class="result-metric">Minijuegos ganados: ${wp.minigamesWon}</div>
                  </div>
                </div>
                <span class="result-reward">👑 ${wp.crowns} · 🪙 ${wp.coins}</span>
              </div>`
            )
            .join('')}
        </div>
        <div class="bp-actions" style="margin-top:10px">
          <button type="button" class="btn-secondary" id="w-fin-home">🏠 Menú Principal</button>
          <button type="button" class="sketch-btn btn-hero-play" id="w-fin-replay">↻ Jugar Otra Vez</button>
        </div>
      `;
      panelEl.querySelector('#w-fin-home')?.addEventListener('click', () => {
        destroy();
        onBackToHome();
      });
      panelEl.querySelector('#w-fin-replay')?.addEventListener('click', () => {
        engine = null;
        renderSetup();
      });
    }
  }

  function attachSwipeToSpin(canvas: HTMLCanvasElement): void {
    let downY: number | null = null;
    let downX: number | null = null;

    const startGesture = (x: number, y: number) => {
      if (!engine || engine.state.turnState !== 'ready_to_spin' || engine.currentPlayer.player.isBot) {
        return;
      }
      downX = x;
      downY = y;
    };

    const endGesture = (x: number, y: number) => {
      if (downX === null || downY === null) return;
      const dist = Math.hypot(x - downX, y - downY);
      downX = null;
      downY = null;
      if (dist > 18) {
        const extraRevs = dist > 160 ? 7 : dist > 80 ? 6 : 5;
        triggerSpin(extraRevs);
      }
    };

    canvas.addEventListener('mousedown', (e) => startGesture(e.clientX, e.clientY));
    window.addEventListener('mouseup', (e) => endGesture(e.clientX, e.clientY));
    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) {
          startGesture(e.touches[0].clientX, e.touches[0].clientY);
        }
      },
      { passive: true }
    );
    canvas.addEventListener(
      'touchend',
      (e) => {
        if (e.changedTouches.length > 0) {
          endGesture(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        }
      },
      { passive: true }
    );
  }

  function renderWheelStage(): void {
    if (!engine) return;
    clearTimers();

    const shell = document.createElement('section');
    shell.className = 'board-shell wheel-shell';
    shell.innerHTML = `
      <header class="stage-hud board-hud">
        <div class="hud-left">
          <button type="button" class="icon-btn" id="wheel-home">← Menú</button>
          <span class="board-round-badge" id="wheel-round"></span>
          <span class="board-phase-badge" id="wheel-phase"></span>
        </div>
        <div class="hud-right">
          <button type="button" class="icon-btn" id="wheel-mute">${soundEngine.isMuted() ? '🔇' : '🔊'}</button>
        </div>
      </header>
      <div class="board-banner" id="wheel-banner" style="display:none"></div>
      <div class="board-scoreboard" id="wheel-scoreboard"></div>
      <div class="board-canvas-wrap">
        <canvas id="wheel-canvas" class="board-canvas"></canvas>
      </div>
      <footer class="board-action-panel" id="wheel-panel"></footer>
    `;

    root.innerHTML = '';
    root.appendChild(shell);

    canvasEl = shell.querySelector('#wheel-canvas') as HTMLCanvasElement;
    scoreStripEl = shell.querySelector('#wheel-scoreboard') as HTMLElement;
    panelEl = shell.querySelector('#wheel-panel') as HTMLElement;
    roundBadgeEl = shell.querySelector('#wheel-round') as HTMLElement;
    phaseBadgeEl = shell.querySelector('#wheel-phase') as HTMLElement;
    bannerEl = shell.querySelector('#wheel-banner') as HTMLElement;

    attachSwipeToSpin(canvasEl);

    shell.querySelector('#wheel-home')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    shell.querySelector('#wheel-mute')?.addEventListener('click', (e) => {
      soundEngine.unlock();
      onToggleMute();
      (e.currentTarget as HTMLButtonElement).textContent = soundEngine.isMuted() ? '🔇' : '🔊';
    });

    updateScoreboard();
    updatePanel();

    const loop = (now: number) => {
      if (destroyed || !engine || !canvasEl) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameNow) / 1000));
      lastFrameNow = now;
      animTime += dt;
      particles.update(dt);

      // Amortiguación elástica de la lengüeta
      clapperKick *= Math.pow(0.0015, dt);

      if (isAnimatingSpin) {
        spinElapsed += dt;
        const t = Math.min(1, spinElapsed / spinDuration);
        // Curva quintic ease-out para frenada realista de ruleta
        const eased = 1 - Math.pow(1 - t, 4.2);
        wheelAngle = spinStartAngle + (spinTargetAngle - spinStartAngle) * eased;

        const curWedge = getWedgeAtPointer(wheelAngle);
        if (curWedge !== lastTickWedge) {
          lastTickWedge = curWedge;
          clapperKick = -0.46;
          soundEngine.playTap(1);
        }

        if (t >= 1) {
          wheelAngle = spinTargetAngle;
          onSpinAnimationFinished();
        }
      }

      const { ctx, width, height } = syncCanvasSize(canvasEl);
      if (ctx) {
        drawFortuneWheel(ctx, width, height, {
          state: engine.state,
          wheelAngle,
          clapperKick,
          time: animTime,
          particles,
        });
      }

      rafId = requestAnimationFrame(loop);
    };

    lastFrameNow = performance.now();
    rafId = requestAnimationFrame(loop);
    maybeScheduleBotAction();
  }

  function destroy(): void {
    destroyed = true;
    clearTimers();
  }

  if (engine) {
    renderWheelStage();
  } else {
    renderSetup();
  }

  return { destroy };
}

export function applyWheelMinigameResults(
  engine: FortuneWheelEngine,
  results: MinigameResult[],
  isCrownDuel: boolean
): void {
  engine.applyMinigameResults(results, isCrownDuel);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
