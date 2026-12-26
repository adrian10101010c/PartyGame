import { soundEngine } from '../core/audio';
import {
  DEFAULT_PLAYERS,
  type MinigameStats,
  type SavedPlayersConfig,
} from '../core/storage';
import type { MinigameCategory } from '../core/types';

export interface HomeViewProps {
  totalGames: number;
  gogogoCount: number;
  marioPartyCount: number;
  playersConfig: SavedPlayersConfig;
  stats: Record<string, MinigameStats>;
  onOpenFreeMode: (initialFilter?: MinigameCategory | 'all') => void;
  onOpenBoardMode: () => void;
  onOpenWheelMode: () => void;
  onQuickPlayRandom: () => void;
  onPlayersConfigChange: (config: SavedPlayersConfig) => void;
  onToggleMute: () => void;
}

interface ModePreview {
  icon: string;
  title: string;
  phase: string;
  description: string;
  bullets: string[];
  accent: string;
}

const FUTURE_MODES: Record<string, ModePreview> = {
  aventura: {
    icon: '🗺️',
    title: 'Isla de Aventura',
    phase: 'Fase 2 · Tablero Principal',
    description:
      'Recorre un tablero cerrado de ~30 casillas dibujadas en un único encuadre de pantalla, con 12 a 18 rondas llenas de Coronas, eventos y minijuegos.',
    bullets: [
      'Ruta de Seguridad: trayecto corto con premios moderados y bajo riesgo.',
      'Ruta de Aventura: tramo más largo con multiplicadores elevados y tienda de Coronas.',
      'Recta Final (últimas 3 rondas): premios x2 y ayudas para remontadas épicas.',
    ],
    accent: '#bae6fd',
  },
  rueda: {
    icon: '🎡',
    title: 'Rueda de la Suerte',
    phase: 'Fase 3 · Modo Rápido',
    description:
      'Alternativa ágil al tablero que reutiliza los minijuegos y sustituye el movimiento por una gran ruleta de recompensas, multiplicadores y eventos.',
    bullets: [
      'Partidas más cortas ideales para cualquier reunión.',
      'Multiplicadores x2/x3 y cartas globales sorpresa.',
      '¡Mismos controles táctiles y de escritorio!',
    ],
    accent: '#fecaca',
  },
  copa: {
    icon: '🏆',
    title: 'Copa por Rondas',
    phase: 'Fase 3 · Torneo Directo',
    description:
      'Competición pura de minijuegos al mejor de 5, 7 o 10 rondas para coronar al campeón con más puntos acumulados.',
    bullets: [
      'Elige retos Gogogo (vida real), Mario Party (en pantalla) o mezclados.',
      'Tabla de clasificación tras cada desafío.',
      '¡Sin eliminaciones prematuras!',
    ],
    accent: '#ede9fe',
  },
};

function buildIslandSvg(): string {
  return `
    <svg class="home-svg-scene" viewBox="0 0 420 265" role="img" aria-label="Ilustración dibujada a mano de Fiesta Isla">
      <ellipse cx="90" cy="60" rx="110" ry="50" fill="#bae6fd" opacity="0.7" />
      <ellipse cx="320" cy="70" rx="120" ry="55" fill="#fef3c7" opacity="0.75" />

      <g class="svg-sun">
        <circle cx="332" cy="62" r="28" fill="#fbbf24" stroke="#1e293b" stroke-width="3.2" />
        <path d="M332 18 L332 28 M332 96 L332 106 M288 62 L298 62 M366 62 L376 62 M301 31 L308 38 M356 86 L363 93 M363 31 L356 38 M308 86 L301 93"
          stroke="#1e293b" stroke-width="3" stroke-linecap="round" />
        <circle cx="323" cy="58" r="2.6" fill="#1e293b" />
        <circle cx="341" cy="58" r="2.6" fill="#1e293b" />
        <path d="M322 69 Q332 78 342 69" fill="none" stroke="#1e293b" stroke-width="2.6" stroke-linecap="round" />
      </g>

      <g class="svg-cloud">
        <path d="M52 72 Q52 54 70 54 Q78 40 96 46 Q116 42 122 58 Q138 60 134 74 Q126 82 64 82 Q50 82 52 72 Z"
          fill="#fffdf7" stroke="#1e293b" stroke-width="2.8" stroke-linejoin="round" />
      </g>
      <g class="svg-cloud-2">
        <path d="M180 48 Q182 36 196 36 Q204 26 218 32 Q232 32 234 44 Q244 46 240 56 L186 56 Q178 56 180 48 Z"
          fill="#fffdf7" stroke="#1e293b" stroke-width="2.4" stroke-linejoin="round" />
      </g>

      <path d="M0 198 Q70 184 140 198 T280 198 T420 196 L420 265 L0 265 Z"
        fill="#38bdf8" stroke="#1e293b" stroke-width="3" />
      <path d="M22 222 Q56 212 90 222 T158 222" fill="none" stroke="#fffdf7" stroke-width="2.8" stroke-linecap="round" opacity="0.85" />
      <path d="M250 232 Q290 222 330 232 T400 232" fill="none" stroke="#fffdf7" stroke-width="2.6" stroke-linecap="round" opacity="0.8" />
      <path d="M120 248 Q165 238 210 248 T300 248" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round" opacity="0.28" />

      <path d="M125 204 Q145 148 232 146 Q320 144 352 204 Z"
        fill="#fcd34d" stroke="#1e293b" stroke-width="3.2" stroke-linejoin="round" />
      <path d="M170 188 Q232 172 308 188" fill="none" stroke="#b45309" stroke-width="2" stroke-dasharray="6 6" opacity="0.55" />

      <path d="M210 154 L236 106 L256 106 L282 154 Z" fill="#a8a29e" stroke="#1e293b" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M236 106 Q246 114 256 106" fill="#ff6b4a" stroke="#1e293b" stroke-width="2" />
      <path d="M242 98 Q234 86 246 78 Q258 72 252 62" fill="none" stroke="#64748b" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="4 4" />

      <path d="M196 172 Q178 134 186 98" fill="none" stroke="#92400e" stroke-width="9" stroke-linecap="round" />
      <path d="M196 172 Q178 134 186 98" fill="none" stroke="#1e293b" stroke-width="2.6" stroke-linecap="round" />
      <g stroke="#1e293b" stroke-width="2.5" stroke-linejoin="round">
        <path d="M186 98 Q154 80 138 106 Q162 102 186 98 Z" fill="#22c55e" />
        <path d="M186 98 Q162 66 196 64 Q194 82 186 98 Z" fill="#4ade80" />
        <path d="M186 98 Q220 74 232 104 Q208 100 186 98 Z" fill="#22c55e" />
        <path d="M186 98 Q172 114 156 126 Q178 120 186 98 Z" fill="#16a34a" />
      </g>
      <circle cx="182" cy="105" r="5" fill="#78350f" stroke="#1e293b" stroke-width="2" />
      <circle cx="192" cy="106" r="5" fill="#78350f" stroke="#1e293b" stroke-width="2" />

      <path d="M300 174 Q314 146 306 118" fill="none" stroke="#92400e" stroke-width="8" stroke-linecap="round" />
      <path d="M300 174 Q314 146 306 118" fill="none" stroke="#1e293b" stroke-width="2.4" stroke-linecap="round" />
      <g stroke="#1e293b" stroke-width="2.4" stroke-linejoin="round">
        <path d="M306 118 Q282 104 274 126 Q290 122 306 118 Z" fill="#22c55e" />
        <path d="M306 118 Q304 92 328 96 Q318 110 306 118 Z" fill="#4ade80" />
        <path d="M306 118 Q334 106 344 130 Q324 124 306 118 Z" fill="#22c55e" />
      </g>

      <g class="svg-boat">
        <path d="M72 198 L142 198 L130 214 L84 214 Z" fill="#ff6b4a" stroke="#1e293b" stroke-width="2.8" stroke-linejoin="round" />
        <path d="M107 198 L107 160" stroke="#1e293b" stroke-width="3" stroke-linecap="round" />
        <path d="M107 162 L136 190 L107 190 Z" fill="#fffdf7" stroke="#1e293b" stroke-width="2.6" stroke-linejoin="round" />
        <path d="M107 160 L92 167 L107 174 Z" fill="#fbbf24" stroke="#1e293b" stroke-width="2" stroke-linejoin="round" />
      </g>

      <rect x="256" y="168" width="28" height="20" rx="4" fill="#d97706" stroke="#1e293b" stroke-width="2.4" />
      <line x1="256" y1="177" x2="284" y2="177" stroke="#1e293b" stroke-width="2.2" />
      <circle cx="270" cy="177" r="3.5" fill="#fde047" stroke="#1e293b" stroke-width="1.8" />

      <path d="M150 56 L154 64 L162 66 L154 70 L150 78 L146 70 L138 66 L146 64 Z" fill="#fbbf24" stroke="#1e293b" stroke-width="2" />
      <path d="M276 38 L279 44 L285 46 L279 49 L276 55 L273 49 L267 46 L273 44 Z" fill="#ff6b4a" stroke="#1e293b" stroke-width="1.8" />
    </svg>
  `;
}

export function renderHomeView(root: HTMLElement, props: HomeViewProps): void {
  const {
    totalGames,
    gogogoCount,
    marioPartyCount,
    playersConfig,
    stats,
    onOpenFreeMode,
    onOpenBoardMode,
    onOpenWheelMode,
    onQuickPlayRandom,
    onPlayersConfigChange,
    onToggleMute,
  } = props;

  const discovered = Object.values(stats).filter((s) => s.plays > 0).length;
  const muted = soundEngine.isMuted();

  const shell = document.createElement('main');
  shell.className = 'home-shell';
  shell.innerHTML = `
    <div class="home-topbar">
      <span class="progress-sticker">📒 Cuaderno: ${discovered} / ${totalGames} minijuegos probados</span>
      <button type="button" class="icon-btn" id="home-mute">
        ${muted ? '🔇 Silencio' : '🔊 Sonido'}
      </button>
    </div>

    <section class="home-hero tape">
      <div>
        <span class="home-badge">✏️ Dibujo a Mano · ${gogogoCount} Gogogo + ${marioPartyCount} Mario Party</span>
        <h1 class="home-title">Fiesta Isla</h1>
        <p class="home-lead">
          Retos físicos <strong>Gogogo</strong> en el mundo real con árbitro, y minijuegos digitales
          <strong>Mario Party</strong> en pantalla compartida. ¡Juega de 1 a 4 personas!
        </p>
        <div class="home-hero-actions">
          <button type="button" class="sketch-btn btn-hero-play" id="home-btn-freemode">
            📚 Ver Todos (${totalGames})
          </button>
          <button type="button" class="sketch-btn btn-hero-random" id="home-btn-random">
            🎲 Partida Rápida
          </button>
        </div>
      </div>
      <div>${buildIslandSvg()}</div>
    </section>

    <h2 class="home-section-title">🧭 Modos y Catálogos</h2>
    <section class="home-modes-grid" aria-label="Modos de juego">
      <button type="button" class="home-mode-card tape" style="--card-bg: #fef3c7" id="card-gogogo">
        <div class="home-mode-top">
          <span class="home-mode-icon">📣</span>
          <span class="home-mode-tag">${gogogoCount} Retos</span>
        </div>
        <h3>Gogogo · Vida Real</h3>
        <p>Un jugador es el Administrador. Juegos fuera del móvil: aviones, puntería, búsqueda, mímica y más.</p>
      </button>

      <button type="button" class="home-mode-card tape" style="--card-bg: #bae6fd" id="card-marioparty">
        <div class="home-mode-top">
          <span class="home-mode-icon">🎮</span>
          <span class="home-mode-tag">${marioPartyCount} Juegos</span>
        </div>
        <h3>Mario Party · Pantalla</h3>
        <p>Minijuegos digitales rápidos y tácticos directamente en Canvas 2D táctil o teclado.</p>
      </button>

      <button type="button" class="home-mode-card tape" style="--card-bg: #dcfce7" id="card-aventura">
        <div class="home-mode-top">
          <span class="home-mode-icon">🗺️</span>
          <span class="home-mode-tag">64 Casillas</span>
        </div>
        <h3>Isla de Aventura</h3>
        <p>Gran Archipiélago de 5 islas con Corona Errante, Cañones Pirata, Portales Tiki y 4 bifurcaciones.</p>
      </button>

      <button type="button" class="home-mode-card tape" style="--card-bg: #fecaca" id="card-rueda">
        <div class="home-mode-top">
          <span class="home-mode-icon">🎡</span>
          <span class="home-mode-tag">¡Nuevo!</span>
        </div>
        <h3>Rueda de la Fortuna</h3>
        <p>Gira la ruleta de 12 gajos con Bote central, Coronas directas, multiplicadores x2/x3 y duelos.</p>
      </button>

      <button type="button" class="home-mode-card" style="--card-bg: #ede9fe" data-preview="copa">
        <div class="home-mode-top">
          <span class="home-mode-icon">🏆</span>
          <span class="home-mode-tag">Fase 3</span>
        </div>
        <h3>Copa por Rondas</h3>
        <p>Torneo puro de minijuegos al mejor de 5, 7 o 10 rondas con podio final.</p>
      </button>
    </section>

    <section class="players-panel tape" aria-label="Configuración de jugadores">
      <div class="players-top">
        <span class="panel-label">👥 ¿Quién juega hoy? (1 a 4 jugadores)</span>
        <div class="count-toggle" role="group" aria-label="Número de jugadores">
          ${([1, 2, 3, 4] as const)
            .map(
              (n) =>
                `<button type="button" class="count-btn ${
                  playersConfig.count === n ? 'active' : ''
                }" data-count="${n}">${n}J</button>`
            )
            .join('')}
        </div>
      </div>
      <div class="players-grid" id="home-players-grid"></div>
    </section>
  `;

  const playersGrid = shell.querySelector('#home-players-grid') as HTMLElement;
  for (let i = 0; i < playersConfig.count; i++) {
    const def = DEFAULT_PLAYERS[i];
    const chip = document.createElement('div');
    chip.className = 'player-chip';
    chip.style.setProperty('--chip-color', def.color);
    chip.innerHTML = `
      <span class="player-avatar" aria-hidden="true">${def.avatar}</span>
      <input
        type="text"
        class="player-name-input"
        maxlength="14"
        value="${escapeAttr(playersConfig.names[i])}"
        aria-label="Nombre del jugador ${i + 1}"
      />
    `;
    const input = chip.querySelector('input') as HTMLInputElement;
    input.addEventListener('change', () => {
      const names = [...playersConfig.names] as [string, string, string, string];
      names[i] = input.value.trim() || def.name;
      onPlayersConfigChange({ ...playersConfig, names });
    });
    playersGrid.appendChild(chip);
  }

  function showPreviewModal(key: string): void {
    const mode = FUTURE_MODES[key];
    if (!mode) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="overlay-card tape" style="background: ${mode.accent}">
        <div class="overlay-icon" aria-hidden="true">${mode.icon}</div>
        <h2 class="overlay-title">${mode.title}</h2>
        <span class="notice-pill">${mode.phase}</span>
        <p class="overlay-sub">${mode.description}</p>
        <div class="controls-box">
          ${mode.bullets.map((b) => `<div class="control-row"><span>✏️</span><span>${b}</span></div>`).join('')}
        </div>
        <div class="overlay-actions">
          <button type="button" class="btn-secondary" id="modal-close">Cerrar</button>
          <button type="button" class="btn-primary" id="modal-freemode">Ver Catálogo</button>
        </div>
      </div>
    `;
    backdrop.querySelector('#modal-close')?.addEventListener('click', () => backdrop.remove());
    backdrop.querySelector('#modal-freemode')?.addEventListener('click', () => {
      backdrop.remove();
      onOpenFreeMode('all');
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.remove();
    });
    document.body.appendChild(backdrop);
  }

  shell.querySelector('#home-mute')?.addEventListener('click', () => {
    soundEngine.unlock();
    onToggleMute();
  });

  shell.querySelector('#home-btn-freemode')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playTap(2);
    onOpenFreeMode('all');
  });

  shell.querySelector('#card-gogogo')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playTap(2);
    onOpenFreeMode('gogogo');
  });

  shell.querySelector('#card-marioparty')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playTap(2);
    onOpenFreeMode('mario_party');
  });

  shell.querySelector('#card-aventura')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playCoin(true);
    onOpenBoardMode();
  });

  shell.querySelector('#card-rueda')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playCoin(true);
    onOpenWheelMode();
  });

  shell.querySelector('#home-btn-random')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playCoin(true);
    onQuickPlayRandom();
  });

  shell.querySelectorAll('[data-preview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.playTap(1);
      showPreviewModal((btn as HTMLElement).dataset.preview ?? '');
    });
  });

  shell.querySelectorAll('.count-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.unlock();
      const c = Number((btn as HTMLElement).dataset.count) as 1 | 2 | 3 | 4;
      onPlayersConfigChange({ ...playersConfig, count: c });
    });
  });

  root.innerHTML = '';
  root.appendChild(shell);
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
