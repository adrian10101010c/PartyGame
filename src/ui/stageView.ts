import { soundEngine } from '../core/audio';
import type { RegisteredMinigame } from '../core/registry';
import { MinigameRunner } from '../core/runner';
import { recordMinigameResult } from '../core/storage';
import type { MinigameHudState, MinigameResult, PlayerContext } from '../core/types';

export interface StageViewController {
  destroy(): void;
}

export interface StageViewProps {
  entry: RegisteredMinigame;
  players: PlayerContext[];
  onBackToMenu: () => void;
  onBackToHome: () => void;
  onNextGame: () => void;
  onToggleMute: () => void;
  /** Si se indica, al terminar el minijuego se vuelve al tablero con los resultados. */
  onCompleteBoard?: (results: MinigameResult[]) => void;
}

export function mountStageView(root: HTMLElement, props: StageViewProps): StageViewController {
  const { entry, players, onBackToMenu, onBackToHome, onNextGame, onToggleMute, onCompleteBoard } = props;
  const m = entry.metadata;
  const runner = new MinigameRunner();
  let countdownTimer: number | null = null;
  let destroyed = false;

  const shell = document.createElement('section');
  shell.className = 'stage-shell';
  shell.innerHTML = `
    <header class="stage-hud">
      <div class="hud-left">
        <button type="button" class="icon-btn" id="hud-back">${onCompleteBoard ? '← Tablero' : '← Catálogo'}</button>
        <span class="hud-title">${m.icon} ${escapeHtml(m.name)}</span>
      </div>
      <div class="hud-center">
        <div class="hud-timer-row">
          <span id="hud-time">${entry.duration.toFixed(1)}s</span>
        </div>
        <div class="hud-progress"><div class="hud-progress-fill" id="hud-bar" style="width:100%"></div></div>
      </div>
      <div class="hud-right">
        <div class="hud-scores" id="hud-scores"></div>
        <button type="button" class="icon-btn" id="hud-restart" title="Reiniciar">↻</button>
        <button type="button" class="icon-btn" id="hud-mute" title="Sonido">
          ${soundEngine.isMuted() ? '🔇' : '🔊'}
        </button>
      </div>
    </header>
    <div class="stage-canvas-wrap" id="stage-canvas-wrap"></div>
  `;

  root.innerHTML = '';
  root.appendChild(shell);

  const canvasWrap = shell.querySelector('#stage-canvas-wrap') as HTMLElement;
  const timeEl = shell.querySelector('#hud-time') as HTMLElement;
  const barEl = shell.querySelector('#hud-bar') as HTMLElement;
  const scoresEl = shell.querySelector('#hud-scores') as HTMLElement;
  const muteBtn = shell.querySelector('#hud-mute') as HTMLButtonElement;

  let activeOverlay: HTMLElement | null = null;

  function clearOverlay(): void {
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
  }

  function clearCountdown(): void {
    if (countdownTimer !== null) {
      window.clearTimeout(countdownTimer);
      countdownTimer = null;
    }
  }

  function updateHud(hud: MinigameHudState): void {
    const pct =
      hud.totalDuration > 0
        ? Math.min(100, Math.max(0, (hud.timeRemaining / hud.totalDuration) * 100))
        : 0;
    timeEl.textContent = `${Math.max(0, hud.timeRemaining).toFixed(1)}s`;
    barEl.style.width = `${pct}%`;

    if (hud.scores) {
      scoresEl.innerHTML = hud.scores
        .slice(0, 4)
        .map(
          (s) =>
            `<span class="hud-score-pill" style="--pill-color:${s.color}">${escapeHtml(
              s.name
            )}: ${escapeHtml(s.value)}</span>`
        )
        .join('');
    }
  }

  function showPreGameOverlay(): void {
    clearCountdown();
    runner.stop();
    clearOverlay();

    const isGogogo = m.category === 'gogogo';
    const needsBot =
      !isGogogo &&
      players.length === 1 &&
      m.playersLabel.toLowerCase().includes('2j simultáneo');
    const usesHeats =
      !isGogogo &&
      players.length >= 3 &&
      m.playersLabel.toLowerCase().includes('2j');

    const overlay = document.createElement('div');
    overlay.className = 'stage-overlay';
    overlay.innerHTML = `
      <div class="overlay-card tape" style="--accent:${m.accentColor}">
        <div class="overlay-icon" aria-hidden="true">${m.icon}</div>
        <h2 class="overlay-title">${escapeHtml(m.name)}</h2>
        <p class="overlay-sub">${escapeHtml(m.description)}</p>
        <div class="controls-box">
          ${
            isGogogo
              ? `<div class="control-row"><span>📣</span><span><strong>Dinámica:</strong> El reto ocurre fuera del dispositivo.</span></div>
                 <div class="control-row"><span>🧑‍⚖️</span><span><strong>Administrador:</strong> Controla reloj, pistas y ganador desde esta pantalla.</span></div>`
              : `<div class="control-row"><span>📱</span><span><strong>Táctil:</strong> ${escapeHtml(m.controlsTouch)}</span></div>
                 <div class="control-row"><span>⌨️</span><span><strong>Teclado:</strong> ${escapeHtml(m.controlsKeyboard)}</span></div>`
          }
        </div>
        ${
          isGogogo
            ? '<div class="notice-pill">📣 Reto Gogogo (Vida Real): un jugador actúa como Administrador con el dispositivo</div>'
            : needsBot
            ? '<div class="notice-pill">🤖 Modo 1J: te enfrentarás a Bot Isla</div>'
            : usesHeats
            ? '<div class="notice-pill">👥 3–4J: se jugará por mangas de 2</div>'
            : ''
        }
        <div class="overlay-players">
          ${players
            .map(
              (p) =>
                `<span class="mini-player-pill" style="--pill-color:${p.color}">${p.avatar} ${escapeHtml(p.name)}</span>`
            )
            .join('')}
        </div>
        <div class="overlay-actions">
          <button type="button" class="btn-secondary" id="pre-home">🏠 Inicio</button>
          <button type="button" class="btn-secondary" id="pre-menu">← Catálogo</button>
          <button type="button" class="btn-primary" id="pre-start">${isGogogo ? '📣 Abrir Panel de Árbitro' : '¡Jugar!'}</button>
        </div>
      </div>
    `;

    overlay.querySelector('#pre-home')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    overlay.querySelector('#pre-menu')?.addEventListener('click', () => {
      destroy();
      onBackToMenu();
    });
    overlay.querySelector('#pre-start')?.addEventListener('click', () => {
      soundEngine.unlock();
      if (isGogogo) {
        clearOverlay();
        startPlugin();
      } else {
        startCountdownAndRun();
      }
    });

    shell.appendChild(overlay);
    activeOverlay = overlay;
  }

  function startCountdownAndRun(): void {
    clearCountdown();
    runner.stop();
    clearOverlay();

    const overlay = document.createElement('div');
    overlay.className = 'stage-overlay';
    const label = document.createElement('div');
    label.className = 'countdown-text';
    overlay.appendChild(label);
    shell.appendChild(overlay);
    activeOverlay = overlay;

    const steps = ['3', '2', '1', '¡YA!'];
    let idx = 0;

    const nextStep = () => {
      if (destroyed) return;
      if (idx >= steps.length) {
        clearOverlay();
        startPlugin();
        return;
      }
      label.textContent = steps[idx];
      label.style.animation = 'none';
      void label.offsetWidth;
      label.style.animation = 'popIn 0.32s ease';
      soundEngine.playCountdown(idx === steps.length - 1);
      const delay = idx === steps.length - 1 ? 360 : 420;
      idx += 1;
      countdownTimer = window.setTimeout(nextStep, delay);
    };

    nextStep();
  }

  function startPlugin(): void {
    const plugin = entry.create();
    runner.start(plugin, players, canvasWrap, {
      onHudUpdate: updateHud,
      onComplete: (results) => {
        if (destroyed) return;
        const topHuman = results.find((r) => !r.isBot) ?? results[0];
        if (topHuman) {
          recordMinigameResult(m.id, topHuman.score, topHuman.metricLabel);
        }
        showResultsOverlay(results);
      },
    });
  }

  function showResultsOverlay(results: MinigameResult[]): void {
    clearOverlay();
    const overlay = document.createElement('div');
    overlay.className = 'stage-overlay';

    const medal = (r: MinigameResult) =>
      r.isReferee ? '🧑‍⚖️' : r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : '4.º';
    const rewardPreview = (r: MinigameResult) =>
      r.isReferee
        ? 'Árbitro (neutro)'
        : r.rank === 1
        ? '+10 🪙 + 🎲 Bonus'
        : r.rank === 2
        ? '+5 🪙'
        : '−1 casilla / −1 🪙';

    overlay.innerHTML = `
      <div class="overlay-card tape" style="--accent:#fbbf24">
        <div class="overlay-icon" aria-hidden="true">🏆</div>
        <h2 class="overlay-title">¡Resultados!</h2>
        <p class="overlay-sub">${escapeHtml(m.name)} · Recompensas de tablero</p>
        <div class="results-list">
          ${results
            .map(
              (r) => `
              <div class="result-row ${r.rank === 1 && !r.isReferee ? 'rank-1' : ''}">
                <div class="result-left">
                  <span class="result-medal">${medal(r)}</span>
                  <div>
                    <div class="result-name">${escapeHtml(r.playerName)}${r.isBot ? ' 🤖' : ''}</div>
                    <div class="result-metric">${escapeHtml(r.metricLabel)}</div>
                  </div>
                </div>
                <span class="result-reward">${rewardPreview(r)}</span>
              </div>`
            )
            .join('')}
        </div>
        <div class="overlay-actions">
          ${
            onCompleteBoard
              ? `<button type="button" class="btn-primary" id="res-board">🎲 Aplicar premios y volver al Tablero</button>`
              : `<button type="button" class="btn-secondary" id="res-home">🏠 Inicio</button>
                 <button type="button" class="btn-secondary" id="res-menu">← Catálogo</button>
                 <button type="button" class="btn-secondary" id="res-next">Siguiente →</button>
                 <button type="button" class="btn-primary" id="res-retry">↻ Revancha</button>`
          }
        </div>
      </div>
    `;

    overlay.querySelector('#res-board')?.addEventListener('click', () => {
      destroy();
      onCompleteBoard?.(results);
    });

    overlay.querySelector('#res-home')?.addEventListener('click', () => {
      destroy();
      onBackToHome();
    });
    overlay.querySelector('#res-menu')?.addEventListener('click', () => {
      destroy();
      onBackToMenu();
    });
    overlay.querySelector('#res-next')?.addEventListener('click', () => {
      destroy();
      onNextGame();
    });
    overlay.querySelector('#res-retry')?.addEventListener('click', () => {
      soundEngine.unlock();
      if (m.category === 'gogogo') {
        clearOverlay();
        startPlugin();
      } else {
        startCountdownAndRun();
      }
    });

    shell.appendChild(overlay);
    activeOverlay = overlay;
  }

  shell.querySelector('#hud-back')?.addEventListener('click', () => {
    destroy();
    onBackToMenu();
  });
  shell.querySelector('#hud-restart')?.addEventListener('click', () => {
    soundEngine.unlock();
    if (m.category === 'gogogo') {
      clearOverlay();
      startPlugin();
    } else {
      startCountdownAndRun();
    }
  });
  muteBtn.addEventListener('click', () => {
    soundEngine.unlock();
    onToggleMute();
    muteBtn.textContent = soundEngine.isMuted() ? '🔇' : '🔊';
  });

  showPreGameOverlay();

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    clearCountdown();
    runner.stop();
    clearOverlay();
  }

  return { destroy };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
