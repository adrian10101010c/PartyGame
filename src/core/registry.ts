import type { MinigameCategory, MinigameMetadata, MinigamePlugin } from './types';

export type MinigameFactory = () => MinigamePlugin;

export interface RegisteredMinigame {
  readonly metadata: MinigameMetadata;
  readonly duration: number;
  readonly create: MinigameFactory;
}

export class MinigameRegistry {
  private readonly entries: RegisteredMinigame[] = [];
  private readonly byId = new Map<string, RegisteredMinigame>();

  register(factory: MinigameFactory): this {
    const sample = factory();
    if (this.byId.has(sample.id)) {
      throw new Error(`Minijuego duplicado en el registro: ${sample.id}`);
    }
    const entry: RegisteredMinigame = {
      metadata: sample.metadata,
      duration: sample.duration,
      create: factory,
    };
    this.entries.push(entry);
    this.byId.set(sample.id, entry);
    return this;
  }

  getAll(): RegisteredMinigame[] {
    return [...this.entries];
  }

  getByCategory(category: MinigameCategory | 'all'): RegisteredMinigame[] {
    if (category === 'all') return this.getAll();
    return this.entries.filter((e) => e.metadata.category === category);
  }

  getById(id: string): RegisteredMinigame | undefined {
    return this.byId.get(id);
  }

  createInstance(id: string): MinigamePlugin | null {
    return this.byId.get(id)?.create() ?? null;
  }
}
