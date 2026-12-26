import { soundEngine } from '../core/audio';
import type { RegisteredMinigame } from '../core/registry';
import {
  DEFAULT_PLAYERS,
  type MinigameStats,
  type SavedPlayersConfig,
} from '../core/storage';
import type { MinigameCategory } from '../core/types';

export interface MenuViewProps {
  games: RegisteredMinigame[];
  playersConfig: SavedPlayersConfig;
  stats: Record<string, MinigameStats>;
  filter: MinigameCategory | 'all';
  searchQuery: string;
  onFilterChange: (filter: MinigameCategory | 'all') => void;
  onSearchChange: (query: string) => void;
  onPlayersConfigChange: (config: SavedPlayersConfig) => void;
  onSelectGame: (id: string) => void;
  onRandomGame: () => void;
  onBackToHome: () => void;
  onToggleMute: () => void;
}

export function renderMenuView(root: HTMLElement, props: MenuViewProps): void {
  const {
    games,
    playersConfig,
    stats,
    filter,
    searchQuery,
    onFilterChange,
    onSearchChange,
    onPlayersConfigChange,
    onSelectGame,
    onRandomGame,
    onBackToHome,
    onToggleMute,
  } = props;

  const gogogoCount = games.filter((g) => g.metadata.category === 'gogogo').length;
  const mpCount = games.filter((g) => g.metadata.category === 'mario_party').length;
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const q = norm(searchQuery.trim());
  const filtered = games.filter((g) => {
    if (filter !== 'all' && g.metadata.category !== filter) return false;
    if (!q) return true;
    return (
      norm(g.metadata.name).includes(q) ||
      norm(g.metadata.tag).includes(q) ||
      norm(g.metadata.description).includes(q)
    );
  });

  const shell = document.createElement('main');
  shell.className = 'menu-shell';
  const muted = soundEngine.isMuted();

  shell.innerHTML = `
    <header class="hero-header">
      <div class="brand-group">
        <div class="brand-logo" aria-hidden="true">📒</div>
        <div>
          <h1 class="brand-title">Modo Libre de Minijuegos</h1>
          <p class="brand-subtitle">Fiesta Isla · Catálogo ilustrado (${games.length} juegos)</p>
        </div>
      </div>
      <div class="header-actions">
        <button type="button" class="icon-btn" id="btn-home">← Menú Principal</button>
        <button type="button" class="icon-btn" id="btn-mute">
          ${muted ? '🔇 Silencio' : '🔊 Sonido'}
        </button>
      </div>
    </header>

    <section class="players-panel" aria-label="Configuración de jugadores">
      <div class="players-top">
        <span class="panel-label">👥 Jugadores en pantalla compartida</span>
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
      <div class="players-grid" id="players-grid"></div>
    </section>

    <div class="filter-bar">
      <div class="filter-tabs" role="tablist" aria-label="Filtrar minijuegos">
        <button type="button" class="filter-tab ${filter === 'all' ? 'active' : ''}" data-filter="all">
          Todos (${games.length})
        </button>
        <button type="button" class="filter-tab ${filter === 'gogogo' ? 'active' : ''}" data-filter="gogogo">
          📣 Gogogo · Vida Real (${gogogoCount})
        </button>
        <button type="button" class="filter-tab ${filter === 'mario_party' ? 'active' : ''}" data-filter="mario_party">
          🎮 Mario Party · Pantalla (${mpCount})
        </button>
      </div>
      <div class="filter-right">
        <input
          type="search"
          class="search-input"
          id="search-games"
          placeholder="🔍 Buscar minijuego..."
          value="${escapeAttr(searchQuery)}"
          aria-label="Buscar minijuego"
        />
        <button type="button" class="random-btn" id="btn-random">🎲 Aleatorio</button>
      </div>
    </div>

    <section class="games-grid" id="games-grid" aria-label="Catálogo de minijuegos"></section>
  `;

  // Jugadores editables
  const playersGrid = shell.querySelector('#players-grid') as HTMLElement;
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

  // Tarjetas de minijuegos
  const gamesGrid = shell.querySelector('#games-grid') as HTMLElement;
  if (filtered.length === 0) {
    gamesGrid.innerHTML = `<div class="empty-state">✏️ No encontramos minijuegos para "<strong>${escapeHtml(searchQuery)}</strong>".</div>`;
  } else {
    for (const g of filtered) {
      const m = g.metadata;
      const st = stats[m.id];
      const card = document.createElement('article');
      card.className = 'game-card tape';
      card.style.setProperty('--accent', m.accentColor);
      const catBadge =
        m.category === 'gogogo'
          ? '<span class="badge badge-gogogo">📣 Gogogo · Vida Real</span>'
          : '<span class="badge badge-mp">🎮 Mario Party · Pantalla</span>';
      const recordHtml =
        st && st.plays > 0
          ? `Récord: <strong>${escapeHtml(st.bestMetric || String(st.bestScore))}</strong>`
          : 'Sin jugar aún';

      card.innerHTML = `
        <div class="game-card-head">
          <div class="game-icon" aria-hidden="true">${m.icon}</div>
          <div class="game-badges">
            ${catBadge}
            <span class="badge badge-meta">${escapeHtml(m.playersLabel)} · ${g.duration}s</span>
          </div>
        </div>
        <div>
          <h2 class="game-title">${escapeHtml(m.name)}</h2>
          <div class="game-tag">${escapeHtml(m.tag)}</div>
        </div>
        <p class="game-desc">${escapeHtml(m.description)}</p>
        <div class="game-foot">
          <span class="record-label">${recordHtml}</span>
          <button type="button" class="play-btn" data-game-id="${m.id}">Jugar</button>
        </div>
      `;

      card.querySelector('.play-btn')?.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.playTap(2);
        onSelectGame(m.id);
      });
      gamesGrid.appendChild(card);
    }
  }

  shell.querySelector('#btn-home')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playTap(0);
    onBackToHome();
  });

  shell.querySelector('#btn-mute')?.addEventListener('click', () => {
    soundEngine.unlock();
    onToggleMute();
  });

  shell.querySelector('#btn-random')?.addEventListener('click', () => {
    soundEngine.unlock();
    soundEngine.playCoin(true);
    onRandomGame();
  });

  const searchInput = shell.querySelector('#search-games') as HTMLInputElement;
  searchInput.addEventListener('input', () => {
    onSearchChange(searchInput.value);
  });

  shell.querySelectorAll('.count-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.unlock();
      const c = Number((btn as HTMLElement).dataset.count) as 1 | 2 | 3 | 4;
      onPlayersConfigChange({ ...playersConfig, count: c });
    });
  });

  shell.querySelectorAll('.filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = (btn as HTMLElement).dataset.filter as MinigameCategory | 'all';
      onFilterChange(f);
    });
  });

  root.innerHTML = '';
  root.appendChild(shell);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, '&quot;');
}
