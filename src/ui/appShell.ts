import { soundEngine } from '../core/audio';
import {
  getActivePlayers,
  loadAllStats,
  loadPlayersConfig,
  savePlayersConfig,
  type SavedPlayersConfig,
} from '../core/storage';
import type { MinigameCategory } from '../core/types';
import { minigameRegistry } from '../minigames';
import type { BoardEngine, MinigamePoolMode } from '../board/boardEngine';
import type { FortuneWheelEngine } from '../wheel/fortuneWheelEngine';
import { applyBoardMinigameResults, mountBoardView, type BoardViewController } from './boardView';
import {
  applyWheelMinigameResults,
  mountFortuneWheelView,
  type FortuneWheelViewController,
} from './fortuneWheelView';
import { renderHomeView } from './homeView';
import { renderMenuView } from './menuView';
import { mountStageView, type StageViewController } from './stageView';

export function mountApp(root: HTMLElement): void {
  let playersConfig: SavedPlayersConfig = loadPlayersConfig();
  let filter: MinigameCategory | 'all' = 'all';
  let searchQuery = '';
  let activeStage: StageViewController | null = null;
  let activeBoard: BoardViewController | null = null;
  let activeWheel: FortuneWheelViewController | null = null;
  let savedBoardEngine: BoardEngine | null = null;
  let savedWheelEngine: FortuneWheelEngine | null = null;
  let currentGameId: string | null = null;

  function clearActiveViews(): void {
    activeStage?.destroy();
    activeStage = null;
    activeBoard?.destroy();
    activeBoard = null;
    activeWheel?.destroy();
    activeWheel = null;
    currentGameId = null;
  }

  function pickMinigameForBoard(mode: MinigamePoolMode) {
    const pool =
      mode === 'mixed'
        ? minigameRegistry.getAll()
        : minigameRegistry.getByCategory(mode);
    if (pool.length === 0) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function showHome(): void {
    clearActiveViews();
    savedBoardEngine = null;
    savedWheelEngine = null;
    renderHomeView(root, {
      totalGames: minigameRegistry.getAll().length,
      gogogoCount: minigameRegistry.getByCategory('gogogo').length,
      marioPartyCount: minigameRegistry.getByCategory('mario_party').length,
      playersConfig,
      stats: loadAllStats(),
      onOpenFreeMode: (initialFilter) => {
        if (initialFilter) filter = initialFilter;
        showMenu();
      },
      onOpenBoardMode: () => {
        savedBoardEngine = null;
        showBoard();
      },
      onOpenWheelMode: () => {
        savedWheelEngine = null;
        showWheel();
      },
      onQuickPlayRandom: () => {
        const all = minigameRegistry.getAll();
        if (all.length === 0) return;
        const pick = all[Math.floor(Math.random() * all.length)];
        openGame(pick.metadata.id);
      },
      onPlayersConfigChange: (next) => {
        playersConfig = next;
        savePlayersConfig(next);
        showHome();
      },
      onToggleMute: () => {
        soundEngine.toggleMute();
        showHome();
      },
    });
  }

  function showBoard(existing?: BoardEngine | null): void {
    clearActiveViews();
    const players = getActivePlayers(playersConfig);
    activeBoard = mountBoardView(root, {
      players,
      existingEngine: existing ?? savedBoardEngine,
      pickMinigame: pickMinigameForBoard,
      onStartMinigame: (engine, entry, isSpecial) => {
        savedBoardEngine = engine;
        clearActiveViews();
        const boardPlayers = engine.state.players.map((bp) => bp.player);
        activeStage = mountStageView(root, {
          entry,
          players: boardPlayers,
          onBackToMenu: () => showBoard(engine),
          onBackToHome: () => showHome(),
          onNextGame: () => showBoard(engine),
          onToggleMute: () => {
            soundEngine.toggleMute();
          },
          onCompleteBoard: (results) => {
            applyBoardMinigameResults(engine, results, isSpecial);
            showBoard(engine);
          },
        });
      },
      onBackToHome: () => showHome(),
      onToggleMute: () => {
        soundEngine.toggleMute();
      },
    });
  }

  function showWheel(existing?: FortuneWheelEngine | null): void {
    clearActiveViews();
    const players = getActivePlayers(playersConfig);
    activeWheel = mountFortuneWheelView(root, {
      players,
      existingEngine: existing ?? savedWheelEngine,
      pickMinigame: pickMinigameForBoard,
      onStartMinigame: (engine, entry, isCrownDuel) => {
        savedWheelEngine = engine;
        clearActiveViews();
        const wheelPlayers = engine.state.players.map((wp) => wp.player);
        activeStage = mountStageView(root, {
          entry,
          players: wheelPlayers,
          onBackToMenu: () => showWheel(engine),
          onBackToHome: () => showHome(),
          onNextGame: () => showWheel(engine),
          onToggleMute: () => {
            soundEngine.toggleMute();
          },
          onCompleteBoard: (results) => {
            applyWheelMinigameResults(engine, results, isCrownDuel);
            showWheel(engine);
          },
        });
      },
      onBackToHome: () => showHome(),
      onToggleMute: () => {
        soundEngine.toggleMute();
      },
    });
  }

  function showMenu(): void {
    clearActiveViews();
    renderMenuView(root, {
      games: minigameRegistry.getAll(),
      playersConfig,
      stats: loadAllStats(),
      filter,
      searchQuery,
      onFilterChange: (next) => {
        filter = next;
        showMenu();
      },
      onSearchChange: (q) => {
        searchQuery = q;
        showMenu();
        // Mantener foco y cursor en el buscador
        const input = root.querySelector('#search-games') as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.setSelectionRange(q.length, q.length);
        }
      },
      onPlayersConfigChange: (next) => {
        playersConfig = next;
        savePlayersConfig(next);
        showMenu();
      },
      onSelectGame: (id) => openGame(id),
      onRandomGame: () => {
        const pool = minigameRegistry.getByCategory(filter);
        if (pool.length === 0) return;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        openGame(pick.metadata.id);
      },
      onBackToHome: () => showHome(),
      onToggleMute: () => {
        soundEngine.toggleMute();
        showMenu();
      },
    });
  }

  function openGame(id: string): void {
    const entry = minigameRegistry.getById(id);
    if (!entry) return;

    clearActiveViews();
    currentGameId = id;
    const players = getActivePlayers(playersConfig);

    activeStage = mountStageView(root, {
      entry,
      players,
      onBackToMenu: () => showMenu(),
      onBackToHome: () => showHome(),
      onNextGame: () => {
        const all = minigameRegistry.getAll();
        const idx = all.findIndex((g) => g.metadata.id === currentGameId);
        const next = all[(idx + 1) % all.length];
        if (next) openGame(next.metadata.id);
      },
      onToggleMute: () => {
        soundEngine.toggleMute();
      },
    });
  }

  showHome();
}
