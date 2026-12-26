import { ensureCanvas } from './canvasUtils';
import { InputManager } from './input';
import type {
  MinigameHudState,
  MinigamePlugin,
  MinigameResult,
  PlayerContext,
} from './types';

export interface RunnerHooks {
  onComplete: (results: MinigameResult[]) => void;
  onHudUpdate: (hud: MinigameHudState) => void;
}

/**
 * Orquestador del ciclo de vida de un MinigamePlugin.
 * Conecta Canvas, InputManager, ResizeObserver y bucle requestAnimationFrame.
 */
export class MinigameRunner {
  private readonly input = new InputManager();
  private activePlugin: MinigamePlugin | null = null;
  private rafId: number | null = null;
  private lastTime = 0;
  private stopped = true;
  private completed = false;
  private resizeObserver: ResizeObserver | null = null;

  start(
    plugin: MinigamePlugin,
    players: PlayerContext[],
    container: HTMLElement,
    hooks: RunnerHooks
  ): void {
    this.stop();
    this.activePlugin = plugin;
    this.stopped = false;
    this.completed = false;

    container.innerHTML = '';
    const isDomPlugin = plugin.metadata.category === 'gogogo';
    container.classList.toggle('is-dom', isDomPlugin);
    const target: HTMLElement | HTMLCanvasElement = isDomPlugin
      ? container
      : ensureCanvas(container);

    const finalize = (results: MinigameResult[]) => {
      if (this.completed || this.stopped) return;
      this.completed = true;
      this.stopLoop();
      this.input.detach();
      hooks.onComplete(results);
    };

    plugin.start(players, target, {
      onHudUpdate: (hud) => {
        if (!this.stopped) hooks.onHudUpdate(hud);
      },
      onComplete: (results) => {
        finalize(results);
      },
    });

    if (!isDomPlugin) {
      this.input.attach(container, (ev) => {
        if (this.stopped || this.completed || !this.activePlugin) return;
        this.activePlugin.handleInput(ev);
      });
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.stopped && !this.completed && this.activePlugin) {
          this.activePlugin.tick(0);
        }
      });
      this.resizeObserver.observe(container);
    }

    this.lastTime = performance.now();
    const loop = (now: number) => {
      if (this.stopped || this.completed || !this.activePlugin) return;
      const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.activePlugin.tick(dt);
      if (!this.stopped && !this.completed) {
        this.rafId = requestAnimationFrame(loop);
      }
    };
    this.rafId = requestAnimationFrame(loop);
  }

  forceFinish(): MinigameResult[] | null {
    if (!this.activePlugin) return null;
    const results = this.activePlugin.finish();
    this.stop();
    return results;
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  stop(): void {
    this.stopped = true;
    this.stopLoop();
    this.input.detach();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.activePlugin) {
      try {
        this.activePlugin.destroy?.();
      } catch {
        // Garantizar desmontaje seguro
      }
      this.activePlugin = null;
    }
  }
}
