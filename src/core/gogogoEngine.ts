import { soundEngine } from './audio';
import {
  rankResults,
  type InputEventContext,
  type MinigameCallbacks,
  type MinigameMetadata,
  type MinigamePlugin,
  type MinigameResult,
  type PlayerContext,
} from './types';

export type GogogoTool =
  | 'timer'
  | 'stopwatch'
  | 'secret_prompt'
  | 'beacon'
  | 'random_color'
  | 'random_letter';

export type GogogoScoring = 'winner_pick' | 'points_counter';

export interface GogogoGeneratorConfig {
  title: string;
  buttonLabel: string;
  items: string[];
}

export interface GogogoChallenge {
  id: string;
  name: string;
  tag: string;
  icon: string;
  accentColor: string;
  duration: number;
  materials: string[];
  description: string;
  rules: string[];
  winCondition: string;
  tool: GogogoTool;
  scoring: GogogoScoring;
  prompts?: string[];
  generator?: GogogoGeneratorConfig;
}

function shuffleIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const COLORS = [
  { name: 'Rojo', hex: '#ef4444' },
  { name: 'Azul', hex: '#3b82f6' },
  { name: 'Verde', hex: '#22c55e' },
  { name: 'Amarillo', hex: '#fbbf24' },
  { name: 'Naranja', hex: '#f97316' },
  { name: 'Morado', hex: '#a855f7' },
  { name: 'Rosa', hex: '#ec4899' },
  { name: 'Blanco', hex: '#fffdf7' },
  { name: 'Negro', hex: '#1e293b' },
  { name: 'Marrón', hex: '#92400e' },
];

const LETTERS = 'ABCDEFGHIJLMNOPQRSTUV';

/** Rotación global para que el papel de Árbitro vaya cambiando entre jugadores. */
let globalRefereeCursor = 0;

function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  if (mins > 0) {
    return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
  }
  return `${rem.toFixed(1)}s`;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Motor de Árbitro / Administrador para retos Gogogo (vida real, fuera del dispositivo).
 * Renderiza un panel DOM estilo cuaderno dibujado a mano con reglas, herramientas
 * interactivas (temporizador, cronómetro, pistas secretas, baliza sonora, sorteos)
 * y marcador controlado por el administrador.
 */
export function createGogogoPlugin(challenge: GogogoChallenge): MinigamePlugin {
  const metadata: MinigameMetadata = {
    id: challenge.id,
    name: challenge.name,
    category: 'gogogo',
    tag: challenge.tag,
    playersLabel: 'Árbitro + 2–4J',
    minPlayers: 1,
    maxPlayers: 4,
    description: challenge.description,
    controlsTouch: 'El administrador gestiona reloj, pistas y ganador',
    controlsKeyboard: 'Juego físico fuera del dispositivo',
    icon: challenge.icon,
    accentColor: challenge.accentColor,
  };

  let rootEl: HTMLElement | null = null;
  let players: PlayerContext[] = [];
  let refereeId: string | null = null;
  let callbacks: MinigameCallbacks = {};
  let finished = false;
  let hudAccum = 0;

  // Estado reloj / cronómetro
  let running = false;
  let timerRemaining = challenge.duration;
  let stopwatchElapsed = 0;
  let lastBeepSec = -1;

  // Estado pista secreta (mazo barajado sin repeticiones)
  let promptOrder: number[] = [];
  let promptCursor = 0;
  let promptVisible = false;

  // Estado generador del árbitro (preguntas / ideas sin repeticiones)
  let genOrder: number[] = [];
  let genCursor = 0;

  // Estado color / letra aleatoria
  let colorIdx = 0;
  let letterIdx = 0;

  // Estado baliza sonora (Esconde el móvil)
  let beaconPhase: 'idle' | 'hiding' | 'active' | 'found' = 'idle';
  let beaconHideLeft = 10;
  let beaconPingAccum = 0;

  // Estado marcador
  let placements: Array<string | null> = [null, null, null]; // [1º, 2º, 3º]
  let points = new Map<string, number>();

  // Referencias DOM
  let clockEl: HTMLElement | null = null;
  let toggleClockBtn: HTMLButtonElement | null = null;
  let promptBoxEl: HTMLElement | null = null;
  let togglePromptBtn: HTMLButtonElement | null = null;
  let genBoxEl: HTMLElement | null = null;
  let genCountEl: HTMLElement | null = null;
  let drawValueEl: HTMLElement | null = null;
  let beaconStatusEl: HTMLElement | null = null;
  let beaconActionBtn: HTMLButtonElement | null = null;
  let beaconFoundBtn: HTMLButtonElement | null = null;
  let playersAreaEl: HTMLElement | null = null;
  let refereeBannerEl: HTMLElement | null = null;

  /** Jugadores humanos disponibles para arbitrar. */
  function getHumanPlayers(): PlayerContext[] {
    return players.filter((p) => !p.isBot);
  }

  /**
   * Con 3 o más jugadores humanos, el árbitro NO compite (ej. con 3J juegan 2).
   * Con 1–2 jugadores todos compiten y uno simplemente sostiene el móvil.
   */
  function refereeSitsOut(): boolean {
    return getHumanPlayers().length >= 3 && refereeId !== null;
  }

  function getReferee(): PlayerContext | null {
    if (!refereeId) return null;
    return players.find((p) => p.id === refereeId) ?? null;
  }

  function getCompetitors(): PlayerContext[] {
    if (!refereeSitsOut()) return players;
    return players.filter((p) => p.id !== refereeId);
  }

  function renderRefereeBanner(): void {
    if (!refereeBannerEl) return;
    const ref = getReferee();
    if (!ref) {
      refereeBannerEl.hidden = true;
      return;
    }
    refereeBannerEl.hidden = false;
    const competitors = getCompetitors();
    const sitsOut = refereeSitsOut();
    const compNames = competitors.map((c) => `${c.avatar} ${escapeHtml(c.name)}`).join(' vs ');
    refereeBannerEl.style.setProperty('--ref-color', ref.color);
    refereeBannerEl.innerHTML = `
      <div class="gg-ref-main">
        <span class="gg-ref-avatar">${ref.avatar}</span>
        <div>
          <div class="gg-ref-title">
            🧑‍⚖️ ${sitsOut ? 'Árbitro de esta ronda' : 'Lleva el móvil (Árbitro)'}:
            <strong>${escapeHtml(ref.name)}</strong>
          </div>
          <div class="gg-ref-sub">
            ${
              sitsOut
                ? `No compite en este reto · Juegan ${competitors.length}: ${compNames}`
                : `Con ${players.length} jugadores compiten todos (${compNames})`
            }
          </div>
        </div>
      </div>
      ${
        getHumanPlayers().length >= 2
          ? `<button type="button" class="btn-secondary gg-ref-swap" id="gg-swap-ref">🔄 Cambiar árbitro</button>`
          : ''
      }
    `;

    refereeBannerEl.querySelector('#gg-swap-ref')?.addEventListener('click', () => {
      soundEngine.unlock();
      const humans = getHumanPlayers();
      if (humans.length < 2) return;
      const curIdx = humans.findIndex((h) => h.id === refereeId);
      const next = humans[(curIdx + 1) % humans.length];
      refereeId = next.id;
      // Limpiar al nuevo árbitro de placements si no compite
      if (refereeSitsOut()) {
        placements = placements.map((id) => (id === refereeId ? null : id));
      }
      soundEngine.playTap(2);
      renderRefereeBanner();
      renderPlayersArea();
      emitHud();
    });
  }

  function emitHud(): void {
    const isStopwatch = challenge.tool === 'stopwatch';
    const timeRemaining = isStopwatch
      ? Math.max(0, challenge.duration - stopwatchElapsed)
      : timerRemaining;

    const competitors = getCompetitors();
    const ref = getReferee();
    const scores = competitors.map((p) => {
      if (challenge.scoring === 'points_counter') {
        return {
          playerId: p.id,
          name: p.name,
          color: p.color,
          value: `${points.get(p.id) ?? 0} pts`,
        };
      }
      const pos = placements.indexOf(p.id);
      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        value: pos === 0 ? '🥇 1.º' : pos === 1 ? '🥈 2.º' : pos === 2 ? '🥉 3.º' : '—',
      };
    });

    callbacks.onHudUpdate?.({
      timeRemaining,
      totalDuration: challenge.duration,
      statusText: ref ? `🧑‍⚖️ Árbitro: ${ref.name}` : '📣 Árbitro Gogogo',
      scores,
    });
  }

  function updateClockDom(): void {
    if (clockEl) {
      clockEl.textContent =
        challenge.tool === 'stopwatch'
          ? formatTime(stopwatchElapsed)
          : formatTime(timerRemaining);
    }
    if (toggleClockBtn) {
      toggleClockBtn.textContent = running ? '⏸ Pausar' : '▶ Iniciar';
    }
  }

  function updatePromptDom(): void {
    if (!promptBoxEl) return;
    const prompts = challenge.prompts ?? ['¡Improvisa un reto sorpresa para los jugadores!'];
    const idx = promptOrder[promptCursor % promptOrder.length] ?? 0;
    const current = prompts[idx % prompts.length];
    if (promptVisible) {
      promptBoxEl.textContent = current;
      promptBoxEl.classList.remove('is-hidden');
    } else {
      promptBoxEl.textContent = '🙈 Pista oculta — pulsa "Mostrar"';
      promptBoxEl.classList.add('is-hidden');
    }
    if (togglePromptBtn) {
      togglePromptBtn.textContent = promptVisible ? '🙈 Ocultar pista' : '👁️ Mostrar pista';
    }
  }

  function updateGeneratorDom(): void {
    if (!challenge.generator || !genBoxEl) return;
    const items = challenge.generator.items;
    if (items.length === 0) return;
    const idx = genOrder[genCursor % genOrder.length] ?? 0;
    genBoxEl.textContent = items[idx];
    if (genCountEl) {
      genCountEl.textContent = `${genCursor + 1} / ${items.length}`;
    }
  }

  function updateDrawDom(): void {
    if (!drawValueEl) return;
    if (challenge.tool === 'random_color') {
      const c = COLORS[colorIdx % COLORS.length];
      drawValueEl.innerHTML = `<span class="color-swatch" style="background:${c.hex}"></span><span>${c.name}</span>`;
    } else if (challenge.tool === 'random_letter') {
      const ch = LETTERS[letterIdx % LETTERS.length];
      drawValueEl.innerHTML = `<span class="letter-stamp">${ch}</span>`;
    }
  }

  function updateBeaconDom(): void {
    if (!beaconStatusEl || !beaconActionBtn || !beaconFoundBtn) return;
    if (beaconPhase === 'idle') {
      beaconStatusEl.textContent = 'Pulsa para iniciar 10s de tiempo para esconder el móvil.';
      beaconActionBtn.textContent = '🔊 Activar baliza (10s)';
      beaconActionBtn.disabled = false;
      beaconFoundBtn.hidden = true;
    } else if (beaconPhase === 'hiding') {
      beaconStatusEl.textContent = `🏃 ¡Escóndelo rápido! La baliza sonará en ${Math.ceil(beaconHideLeft)}s...`;
      beaconActionBtn.textContent = '⏳ Escondiendo...';
      beaconActionBtn.disabled = true;
      beaconFoundBtn.hidden = false;
    } else if (beaconPhase === 'active') {
      beaconStatusEl.textContent = '📡 ¡Baliza activa! Emite un pitido cada 2,5s para encontrarlo.';
      beaconActionBtn.textContent = '🔊 Pitar ahora';
      beaconActionBtn.disabled = false;
      beaconFoundBtn.hidden = false;
    } else {
      beaconStatusEl.textContent = '🎉 ¡Encontrado! Marca al ganador en el panel de resultados.';
      beaconActionBtn.textContent = '🔁 Volver a activar';
      beaconActionBtn.disabled = false;
      beaconFoundBtn.hidden = true;
    }
  }

  function togglePlacement(playerId: string): void {
    const existing = placements.indexOf(playerId);
    if (existing >= 0) {
      placements[existing] = null;
    } else {
      const empty = placements.indexOf(null);
      if (empty >= 0) {
        placements[empty] = playerId;
      } else {
        placements[0] = playerId;
      }
    }
    soundEngine.playTap(2);
    renderPlayersArea();
    emitHud();
  }

  function changePoints(playerId: string, delta: number): void {
    const next = Math.max(0, (points.get(playerId) ?? 0) + delta);
    points.set(playerId, next);
    soundEngine.playTap(delta > 0 ? 3 : -1);
    renderPlayersArea();
    emitHud();
  }

  function renderPlayersArea(): void {
    if (!playersAreaEl) return;
    const competitors = getCompetitors();
    if (challenge.scoring === 'points_counter') {
      playersAreaEl.innerHTML = competitors
        .map(
          (p) => `
          <div class="referee-player-row" style="--pcolor:${p.color}">
            <div class="referee-pinfo">
              <span class="referee-pavatar">${p.avatar}</span>
              <span class="referee-pname">${escapeHtml(p.name)}</span>
            </div>
            <div class="counter-controls">
              <button type="button" class="counter-btn" data-dec="${p.id}" aria-label="Restar punto a ${escapeHtml(p.name)}">−</button>
              <span class="counter-val">${points.get(p.id) ?? 0}</span>
              <button type="button" class="counter-btn is-plus" data-inc="${p.id}" aria-label="Sumar punto a ${escapeHtml(p.name)}">+</button>
            </div>
          </div>`
        )
        .join('');

      playersAreaEl.querySelectorAll('[data-dec]').forEach((btn) => {
        btn.addEventListener('click', () => changePoints((btn as HTMLElement).dataset.dec!, -1));
      });
      playersAreaEl.querySelectorAll('[data-inc]').forEach((btn) => {
        btn.addEventListener('click', () => changePoints((btn as HTMLElement).dataset.inc!, 1));
      });
    } else {
      const labels = ['🥇 1.º', '🥈 2.º', '🥉 3.º'];
      playersAreaEl.innerHTML = competitors
        .map((p) => {
          const pos = placements.indexOf(p.id);
          const badge = pos >= 0 ? `<span class="place-badge">${labels[pos]}</span>` : '<span class="place-badge is-empty">Sin puesto</span>';
          return `
            <button type="button" class="referee-player-btn ${pos >= 0 ? 'is-picked' : ''}" data-pick="${p.id}" style="--pcolor:${p.color}">
              <span class="referee-pinfo">
                <span class="referee-pavatar">${p.avatar}</span>
                <span class="referee-pname">${escapeHtml(p.name)}</span>
              </span>
              ${badge}
            </button>`;
        })
        .join('');

      playersAreaEl.querySelectorAll('[data-pick]').forEach((btn) => {
        btn.addEventListener('click', () => togglePlacement((btn as HTMLElement).dataset.pick!));
      });
    }
  }

  function buildResults(): MinigameResult[] {
    const competitors = getCompetitors();
    const ref = refereeSitsOut() ? getReferee() : null;

    let ranked: MinigameResult[];
    if (challenge.scoring === 'points_counter') {
      ranked = rankResults(
        competitors.map((p) => {
          const sc = points.get(p.id) ?? 0;
          return {
            playerId: p.id,
            playerName: p.name,
            score: sc,
            metricLabel: `${sc} pt${sc === 1 ? '' : 's'}`,
            isBot: p.isBot,
          };
        })
      );
    } else {
      const baseScores = [100, 60, 30];
      ranked = rankResults(
        competitors.map((p, idx) => {
          const pos = placements.indexOf(p.id);
          const score = pos >= 0 ? baseScores[pos] : Math.max(0, 10 - idx);
          const label =
            pos === 0
              ? '🥇 Ganador del reto'
              : pos === 1
              ? '🥈 Segundo puesto'
              : pos === 2
              ? '🥉 Tercer puesto'
              : 'Participante';
          return {
            playerId: p.id,
            playerName: p.name,
            score,
            metricLabel: label,
            isBot: p.isBot,
          };
        })
      );
    }

    if (ref) {
      const nextRank =
        ranked.length > 0 ? Math.max(...ranked.map((r) => r.rank)) + 1 : 1;
      ranked.push({
        playerId: ref.id,
        playerName: ref.name,
        score: 0,
        rank: nextRank,
        metricLabel: '🧑‍⚖️ Árbitro (no compite)',
        isBot: ref.isBot,
        isReferee: true,
      });
    }
    return ranked;
  }

  function confirmResults(): void {
    if (finished) return;
    finished = true;
    running = false;
    beaconPhase = 'found';
    soundEngine.playWin();
    callbacks.onComplete?.(buildResults());
  }

  function renderPanel(): void {
    if (!rootEl) return;

    const materialsHtml = challenge.materials
      .map((mat) => `<span class="material-chip">${escapeHtml(mat)}</span>`)
      .join('');

    const rulesHtml = challenge.rules
      .map((rule) => `<li>${escapeHtml(rule)}</li>`)
      .join('');

    let toolHtml = '';
    if (challenge.tool === 'secret_prompt') {
      toolHtml = `
        <div class="gogogo-card tape">
          <h3>🃏 Tarjeta secreta</h3>
          <div class="secret-card is-hidden" id="gg-prompt-box"></div>
          <div class="gogogo-btn-row">
            <button type="button" class="btn-secondary" id="gg-toggle-prompt">👁️ Mostrar pista</button>
            <button type="button" class="btn-secondary" id="gg-next-prompt">🔀 Otra pista</button>
          </div>
          <div class="gogogo-clock-inline">
            <span class="gogogo-clock" id="gg-clock">${formatTime(timerRemaining)}</span>
            <div class="gogogo-btn-row">
              <button type="button" class="btn-primary" id="gg-toggle-clock">▶ Iniciar</button>
              <button type="button" class="btn-secondary" id="gg-reset-clock">↺</button>
            </div>
          </div>
        </div>
      `;
    } else if (challenge.tool === 'beacon') {
      toolHtml = `
        <div class="gogogo-card tape">
          <h3>📡 Baliza sonora</h3>
          <div class="beacon-box">
            <p id="gg-beacon-status"></p>
            <div class="gogogo-btn-row">
              <button type="button" class="btn-primary" id="gg-beacon-start">🔊 Activar baliza (10s)</button>
              <button type="button" class="btn-secondary" id="gg-beacon-found" hidden>🎉 ¡Encontrado!</button>
            </div>
          </div>
          <div class="gogogo-clock-inline">
            <span class="gogogo-clock" id="gg-clock">${formatTime(timerRemaining)}</span>
            <div class="gogogo-btn-row">
              <button type="button" class="btn-secondary" id="gg-toggle-clock">▶ Iniciar reloj</button>
              <button type="button" class="btn-secondary" id="gg-reset-clock">↺</button>
            </div>
          </div>
        </div>
      `;
    } else if (challenge.tool === 'random_color' || challenge.tool === 'random_letter') {
      toolHtml = `
        <div class="gogogo-card tape">
          <h3>${challenge.tool === 'random_color' ? '🎨 Color sorteado' : '🔤 Letra sorteada'}</h3>
          <div class="draw-result" id="gg-draw-val"></div>
          <div class="gogogo-btn-row">
            <button type="button" class="btn-secondary" id="gg-reroll">🎲 Sortear otro</button>
          </div>
          <div class="gogogo-clock-inline">
            <span class="gogogo-clock" id="gg-clock">${formatTime(timerRemaining)}</span>
            <div class="gogogo-btn-row">
              <button type="button" class="btn-primary" id="gg-toggle-clock">▶ Iniciar</button>
              <button type="button" class="btn-secondary" id="gg-reset-clock">↺</button>
            </div>
          </div>
        </div>
      `;
    } else {
      toolHtml = `
        <div class="gogogo-card tape">
          <h3>${challenge.tool === 'stopwatch' ? '⏱️ Cronómetro libre' : '⏳ Temporizador'}</h3>
          <div class="gogogo-clock is-large" id="gg-clock">${
            challenge.tool === 'stopwatch' ? formatTime(stopwatchElapsed) : formatTime(timerRemaining)
          }</div>
          <div class="gogogo-btn-row">
            <button type="button" class="btn-primary" id="gg-toggle-clock">▶ Iniciar</button>
            <button type="button" class="btn-secondary" id="gg-reset-clock">↺ Reiniciar</button>
            ${
              challenge.tool === 'timer'
                ? `<button type="button" class="btn-secondary" id="gg-minus15">−15s</button>
                   <button type="button" class="btn-secondary" id="gg-plus15">+15s</button>`
                : ''
            }
          </div>
        </div>
      `;
    }

    const generatorHtml = challenge.generator
      ? `
        <div class="gogogo-card gogogo-gen-card tape">
          <div class="gogogo-gen-head">
            <h3>${escapeHtml(challenge.generator.title)}</h3>
            <span class="gogogo-gen-count" id="gg-gen-count">1 / ${challenge.generator.items.length}</span>
          </div>
          <div class="gogogo-gen-box" id="gg-gen-box"></div>
          <div class="gogogo-btn-row">
            <button type="button" class="btn-primary gogogo-gen-btn" id="gg-generate">
              ${escapeHtml(challenge.generator.buttonLabel)}
            </button>
          </div>
        </div>
      `
      : '';

    const panel = document.createElement('div');
    panel.className = 'gogogo-panel';
    panel.style.setProperty('--accent', challenge.accentColor);
    panel.innerHTML = `
      <div class="gg-referee-banner tape" id="gg-referee-banner"></div>

      <div class="gogogo-header-card tape">
        <div class="gogogo-title-row">
          <span class="gogogo-icon">${challenge.icon}</span>
          <div>
            <span class="badge badge-gogogo">📣 Gogogo · Vida Real</span>
            <h2 class="gogogo-title">${escapeHtml(challenge.name)}</h2>
          </div>
        </div>
        <p class="gogogo-desc">${escapeHtml(challenge.description)}</p>
        <div class="gogogo-materials">
          <strong>🧰 Materiales:</strong> ${materialsHtml}
        </div>
        <ol class="gogogo-rules">${rulesHtml}</ol>
        <div class="gogogo-win"><strong>🏆 Gana:</strong> ${escapeHtml(challenge.winCondition)}</div>
      </div>

      ${generatorHtml}

      <div class="gogogo-grid">
        ${toolHtml}
        <div class="gogogo-card tape">
          <h3>${challenge.scoring === 'points_counter' ? '🧮 Marcador del Árbitro' : '🏅 Elige el Podio'}</h3>
          <p class="gogogo-hint">${
            challenge.scoring === 'points_counter'
              ? 'Suma o resta puntos a cada jugador según acierte o supere el reto.'
              : 'Pulsa en orden al 1.º, 2.º y 3.º jugador según el resultado real.'
          }</p>
          <div class="referee-players" id="gg-players"></div>
          <div class="gogogo-confirm-row">
            <button type="button" class="btn-primary gogogo-finish-btn" id="gg-finish">
              🏆 ${challenge.scoring === 'points_counter' ? 'Finalizar y ver podio' : 'Confirmar ganador'}
            </button>
          </div>
        </div>
      </div>
    `;

    rootEl.innerHTML = '';
    rootEl.appendChild(panel);

    clockEl = panel.querySelector('#gg-clock');
    toggleClockBtn = panel.querySelector('#gg-toggle-clock');
    promptBoxEl = panel.querySelector('#gg-prompt-box');
    togglePromptBtn = panel.querySelector('#gg-toggle-prompt');
    genBoxEl = panel.querySelector('#gg-gen-box');
    genCountEl = panel.querySelector('#gg-gen-count');
    drawValueEl = panel.querySelector('#gg-draw-val');
    beaconStatusEl = panel.querySelector('#gg-beacon-status');
    beaconActionBtn = panel.querySelector('#gg-beacon-start');
    beaconFoundBtn = panel.querySelector('#gg-beacon-found');
    playersAreaEl = panel.querySelector('#gg-players');
    refereeBannerEl = panel.querySelector('#gg-referee-banner');

    toggleClockBtn?.addEventListener('click', () => {
      soundEngine.unlock();
      running = !running;
      lastBeepSec = -1;
      soundEngine.playTap(running ? 2 : -1);
      updateClockDom();
    });

    panel.querySelector('#gg-reset-clock')?.addEventListener('click', () => {
      running = false;
      timerRemaining = challenge.duration;
      stopwatchElapsed = 0;
      lastBeepSec = -1;
      updateClockDom();
      emitHud();
    });

    panel.querySelector('#gg-minus15')?.addEventListener('click', () => {
      timerRemaining = Math.max(5, timerRemaining - 15);
      updateClockDom();
      emitHud();
    });

    panel.querySelector('#gg-plus15')?.addEventListener('click', () => {
      timerRemaining += 15;
      updateClockDom();
      emitHud();
    });

    togglePromptBtn?.addEventListener('click', () => {
      soundEngine.unlock();
      promptVisible = !promptVisible;
      soundEngine.playTap(promptVisible ? 3 : -1);
      updatePromptDom();
    });

    panel.querySelector('#gg-next-prompt')?.addEventListener('click', () => {
      soundEngine.unlock();
      const len = challenge.prompts?.length ?? 1;
      promptCursor += 1;
      if (promptCursor >= promptOrder.length) {
        promptOrder = shuffleIndices(len);
        promptCursor = 0;
      }
      promptVisible = false;
      soundEngine.playCoin(false);
      updatePromptDom();
    });

    panel.querySelector('#gg-generate')?.addEventListener('click', () => {
      if (!challenge.generator) return;
      soundEngine.unlock();
      const len = challenge.generator.items.length;
      if (len === 0) return;
      genCursor += 1;
      if (genCursor >= genOrder.length) {
        const lastIdx = genOrder[genOrder.length - 1];
        genOrder = shuffleIndices(len);
        if (len > 1 && genOrder[0] === lastIdx) {
          [genOrder[0], genOrder[1]] = [genOrder[1], genOrder[0]];
        }
        genCursor = 0;
      }
      soundEngine.playCoin(false);
      updateGeneratorDom();
    });

    panel.querySelector('#gg-reroll')?.addEventListener('click', () => {
      soundEngine.unlock();
      if (challenge.tool === 'random_color') {
        colorIdx = (colorIdx + 1 + Math.floor(Math.random() * (COLORS.length - 1))) % COLORS.length;
      } else {
        letterIdx = (letterIdx + 1 + Math.floor(Math.random() * (LETTERS.length - 1))) % LETTERS.length;
      }
      soundEngine.playCoin(true);
      updateDrawDom();
    });

    beaconActionBtn?.addEventListener('click', () => {
      soundEngine.unlock();
      if (beaconPhase === 'idle' || beaconPhase === 'found') {
        beaconPhase = 'hiding';
        beaconHideLeft = 10;
        beaconPingAccum = 0;
        soundEngine.playCountdown(false);
        updateBeaconDom();
      } else if (beaconPhase === 'active') {
        soundEngine.playCoin(true);
      }
    });

    beaconFoundBtn?.addEventListener('click', () => {
      beaconPhase = 'found';
      running = false;
      soundEngine.playSuccess();
      updateBeaconDom();
      updateClockDom();
    });

    panel.querySelector('#gg-finish')?.addEventListener('click', () => {
      soundEngine.unlock();
      confirmResults();
    });

    updateClockDom();
    updatePromptDom();
    updateGeneratorDom();
    updateDrawDom();
    updateBeaconDom();
    renderRefereeBanner();
    renderPlayersArea();
  }

  return {
    id: challenge.id,
    name: challenge.name,
    duration: challenge.duration,
    metadata,

    start(pList: PlayerContext[], container: HTMLElement | HTMLCanvasElement, cb?: MinigameCallbacks) {
      rootEl = container;
      players = pList.length > 0 ? pList : [];
      const humans = players.filter((p) => !p.isBot);
      if (humans.length >= 2) {
        refereeId = humans[globalRefereeCursor % humans.length].id;
        globalRefereeCursor += 1;
      } else {
        refereeId = humans[0]?.id ?? null;
      }
      callbacks = cb ?? {};
      finished = false;
      running = false;
      timerRemaining = challenge.duration;
      stopwatchElapsed = 0;
      lastBeepSec = -1;
      promptOrder = shuffleIndices(Math.max(1, challenge.prompts?.length ?? 1));
      promptCursor = 0;
      promptVisible = false;
      genOrder = shuffleIndices(Math.max(1, challenge.generator?.items.length ?? 1));
      genCursor = 0;
      colorIdx = Math.floor(Math.random() * COLORS.length);
      letterIdx = Math.floor(Math.random() * LETTERS.length);
      beaconPhase = 'idle';
      beaconHideLeft = 10;
      beaconPingAccum = 0;
      placements = [null, null, null];
      points = new Map(players.map((p) => [p.id, 0]));
      hudAccum = 0;

      renderPanel();
      emitHud();
    },

    handleInput(_event: InputEventContext) {
      // Los controles nativos HTML del Panel de Árbitro manejan la interacción directamente.
    },

    tick(dt: number) {
      if (finished) return;

      if (running) {
        if (challenge.tool === 'stopwatch') {
          stopwatchElapsed += dt;
        } else {
          timerRemaining -= dt;
          const whole = Math.ceil(timerRemaining);
          if (whole > 0 && whole <= 5 && whole !== lastBeepSec) {
            lastBeepSec = whole;
            soundEngine.playCountdown(false);
          }
          if (timerRemaining <= 0) {
            timerRemaining = 0;
            running = false;
            soundEngine.playExplosion();
          }
        }
        updateClockDom();
      }

      if (beaconPhase === 'hiding') {
        beaconHideLeft -= dt;
        if (beaconHideLeft <= 0) {
          beaconPhase = 'active';
          beaconPingAccum = 0;
          soundEngine.playCoin(true);
        }
        updateBeaconDom();
      } else if (beaconPhase === 'active') {
        beaconPingAccum += dt;
        if (beaconPingAccum >= 2.5) {
          beaconPingAccum = 0;
          soundEngine.playCoin(true);
        }
      }

      hudAccum += dt;
      if (hudAccum >= 0.15) {
        hudAccum = 0;
        emitHud();
      }
    },

    finish(): MinigameResult[] {
      finished = true;
      running = false;
      beaconPhase = 'found';
      return buildResults();
    },

    destroy() {
      finished = true;
      running = false;
      beaconPhase = 'idle';
      if (rootEl) {
        rootEl.innerHTML = '';
        rootEl = null;
      }
    },
  };
}
