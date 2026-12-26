// ============================================================
// Modo "Rueda de la Fortuna" (GDD §2 — Rueda de la Suerte)
// Motor puro y determinista testable sin DOM ni Canvas.
// ============================================================

import type { MinigamePoolMode } from '../board/boardEngine';
import { BOT_PLAYER, type MinigameResult, type PlayerContext } from '../core/types';

export type WedgeKind =
  | 'crown'
  | 'coins_10'
  | 'mult_x2'
  | 'minigame_fast'
  | 'bomb'
  | 'coins_6'
  | 'steal'
  | 'jackpot'
  | 'mult_x3'
  | 'chaos'
  | 'minigame_crown'
  | 'market';

export interface FortuneWedge {
  index: number;
  kind: WedgeKind;
  icon: string;
  shortLabel: string;
  title: string;
  color: string;
  description: string;
}

export const FORTUNE_WEDGES: FortuneWedge[] = [
  {
    index: 0,
    kind: 'crown',
    icon: '👑',
    shortLabel: '¡CORONA!',
    title: '¡Corona Directa!',
    color: '#fde047',
    description: 'Ganas +1 Corona al instante.',
  },
  {
    index: 1,
    kind: 'coins_10',
    icon: '💰',
    shortLabel: '+10 🪙',
    title: 'Cofre de Oro',
    color: '#38bdf8',
    description: 'Suma +10 monedas (afectado por tu multiplicador).',
  },
  {
    index: 2,
    kind: 'mult_x2',
    icon: '✖️',
    shortLabel: 'Multi x2',
    title: 'Multiplicador x2',
    color: '#a78bfa',
    description: 'Tu próximo premio de monedas o minijuego vale el doble.',
  },
  {
    index: 3,
    kind: 'minigame_fast',
    icon: '🎮',
    shortLabel: 'Duelo',
    title: 'Duelo Exprés',
    color: '#4ade80',
    description: 'Minijuego inmediato (+10 / +5 monedas).',
  },
  {
    index: 4,
    kind: 'bomb',
    icon: '💣',
    shortLabel: '−5 al Bote',
    title: 'Coco Bomba',
    color: '#fb7185',
    description: 'Pierdes hasta 5 monedas que engordan el Bote central.',
  },
  {
    index: 5,
    kind: 'coins_6',
    icon: '🪙',
    shortLabel: '+6 🪙',
    title: 'Saco Playero',
    color: '#7dd3fc',
    description: 'Suma +6 monedas (afectado por tu multiplicador).',
  },
  {
    index: 6,
    kind: 'steal',
    icon: '🏴‍☠️',
    shortLabel: 'Robo 6🪙',
    title: 'Asalto Pirata',
    color: '#fb923c',
    description: 'Robas hasta 6 monedas al rival con más monedas.',
  },
  {
    index: 7,
    kind: 'jackpot',
    icon: '🏦',
    shortLabel: '¡BOTE!',
    title: '¡Bote de la Isla!',
    color: '#fbbf24',
    description: 'Te llevas todas las monedas acumuladas en el centro.',
  },
  {
    index: 8,
    kind: 'mult_x3',
    icon: '🔥',
    shortLabel: 'Multi x3',
    title: 'Super Multiplicador x3',
    color: '#f472b6',
    description: 'Tu próximo botín de monedas o victoria vale x3.',
  },
  {
    index: 9,
    kind: 'chaos',
    icon: '🗿',
    shortLabel: 'Caos Tiki',
    title: 'Evento Caos Tiki',
    color: '#2dd4bf',
    description: 'Carta global sorpresa que altera a toda la mesa.',
  },
  {
    index: 10,
    kind: 'minigame_crown',
    icon: '⭐',
    shortLabel: 'Duelo 👑',
    title: 'Minijuego por la Corona',
    color: '#c084fc',
    description: '¡El ganador del minijuego se lleva +1 Corona además de monedas!',
  },
  {
    index: 11,
    kind: 'market',
    icon: '🛒',
    shortLabel: 'Bazar +5🪙',
    title: 'Mercadillo de la Fortuna',
    color: '#86efac',
    description: 'Recibes +5 monedas y abres el bazar de Coronas y Escudos.',
  },
];

export type WheelTurnState =
  | 'ready_to_spin'
  | 'spinning'
  | 'result_action'
  | 'market'
  | 'minigame_prompt'
  | 'finished';

export interface WheelPlayerState {
  player: PlayerContext;
  coins: number;
  crowns: number;
  multiplier: 1 | 2 | 3;
  shield: boolean;
  extraSpins: number;
  minigamesWon: number;
}

export interface WheelMarketItem {
  id: 'crown' | 'shield' | 'mult_x2' | 'extra_spin';
  icon: string;
  name: string;
  cost: number;
  description: string;
}

export const WHEEL_MARKET_ITEMS: WheelMarketItem[] = [
  {
    id: 'crown',
    icon: '👑',
    name: 'Forjar Corona',
    cost: 20,
    description: '+1 Corona directa para la victoria',
  },
  {
    id: 'shield',
    icon: '🛡️',
    name: 'Escudo Tiki',
    cost: 6,
    description: 'Bloquea la próxima bomba o robo pirata',
  },
  {
    id: 'mult_x2',
    icon: '✖️',
    name: 'Amuleto x2',
    cost: 7,
    description: 'Activa multiplicador x2 para tu próximo premio',
  },
  {
    id: 'extra_spin',
    icon: '🎡',
    name: 'Giro Extra',
    cost: 8,
    description: 'Vuelve a tirar la rueda inmediatamente después',
  },
];

export interface WheelEventLog {
  icon: string;
  title: string;
  detail: string;
}

export interface PendingWheelMinigame {
  isCrownDuel: boolean;
  reason: string;
  isEndOfRound: boolean;
}

export interface FortuneWheelConfig {
  totalRounds: number;
  minigameMode: MinigamePoolMode;
}

export interface FortuneWheelState {
  players: WheelPlayerState[];
  round: number;
  totalRounds: number;
  minigameMode: MinigamePoolMode;
  turnIndex: number;
  turnState: WheelTurnState;
  jackpotCoins: number;
  plannedWedgeIndex: number;
  lastWedgeIndex: number | null;
  lastEvent: WheelEventLog | null;
  pendingMinigame: PendingWheelMinigame | null;
  feverActive: boolean;
  feverBanner: string | null;
}

export class FortuneWheelEngine {
  public state: FortuneWheelState;
  private rng: () => number;

  constructor(
    inputPlayers: PlayerContext[],
    config: FortuneWheelConfig = { totalRounds: 8, minigameMode: 'mario_party' },
    rng: () => number = Math.random
  ) {
    this.rng = rng;
    const basePlayers =
      inputPlayers.length === 1
        ? [inputPlayers[0], { ...BOT_PLAYER }]
        : [...inputPlayers];

    this.state = {
      players: basePlayers.map((player) => ({
        player,
        coins: 10,
        crowns: 0,
        multiplier: 1,
        shield: false,
        extraSpins: 0,
        minigamesWon: 0,
      })),
      round: 1,
      totalRounds: Math.max(3, Math.min(20, config.totalRounds)),
      minigameMode: config.minigameMode,
      turnIndex: 0,
      turnState: 'ready_to_spin',
      jackpotCoins: 12,
      plannedWedgeIndex: 0,
      lastWedgeIndex: null,
      lastEvent: null,
      pendingMinigame: null,
      feverActive: false,
      feverBanner: null,
    };
  }

  get currentPlayer(): WheelPlayerState {
    return this.state.players[this.state.turnIndex];
  }

  get isFeverRound(): boolean {
    return this.state.round > Math.max(1, this.state.totalRounds - 2);
  }

  /** Inicia el giro eligiendo el gajo destino (0..11). */
  startSpin(forcedWedgeIndex?: number): number {
    if (this.state.turnState !== 'ready_to_spin') return this.state.plannedWedgeIndex;
    const idx =
      forcedWedgeIndex !== undefined
        ? ((forcedWedgeIndex % FORTUNE_WEDGES.length) + FORTUNE_WEDGES.length) %
          FORTUNE_WEDGES.length
        : Math.floor(this.rng() * FORTUNE_WEDGES.length);
    this.state.plannedWedgeIndex = idx;
    this.state.turnState = 'spinning';
    this.state.lastEvent = null;
    return idx;
  }

  private awardCoinsWithMultiplier(player: WheelPlayerState, baseCoins: number): {
    total: number;
    usedMult: number;
  } {
    const feverMult = this.isFeverRound ? 2 : 1;
    const usedMult = player.multiplier;
    const total = baseCoins * feverMult * usedMult;
    player.coins += total;
    player.multiplier = 1;
    return { total, usedMult: feverMult * usedMult };
  }

  /** Resuelve el gajo donde se detuvo la rueda. */
  completeSpin(wedgeIndex = this.state.plannedWedgeIndex): WheelEventLog {
    const idx =
      ((wedgeIndex % FORTUNE_WEDGES.length) + FORTUNE_WEDGES.length) %
      FORTUNE_WEDGES.length;
    const wedge = FORTUNE_WEDGES[idx];
    const cp = this.currentPlayer;
    this.state.lastWedgeIndex = idx;
    let ev: WheelEventLog;

    switch (wedge.kind) {
      case 'crown': {
        cp.crowns += 1;
        ev = {
          icon: '👑',
          title: `¡CORONA DIRECTA para ${cp.player.name}!`,
          detail: `La rueda se detuvo en el gajo dorado. Ahora suma ${cp.crowns} 👑.`,
        };
        this.state.turnState = 'result_action';
        break;
      }
      case 'coins_10':
      case 'coins_6': {
        const base = wedge.kind === 'coins_10' ? 10 : 6;
        const { total, usedMult } = this.awardCoinsWithMultiplier(cp, base);
        ev = {
          icon: wedge.icon,
          title: `¡+${total} monedas!${usedMult > 1 ? ` (x${usedMult})` : ''}`,
          detail: `${cp.player.name} embolsa el tesoro de la ruleta.`,
        };
        this.state.turnState = 'result_action';
        break;
      }
      case 'mult_x2':
      case 'mult_x3': {
        const m: 2 | 3 = wedge.kind === 'mult_x3' ? 3 : 2;
        cp.multiplier = m;
        cp.coins += 2;
        ev = {
          icon: wedge.icon,
          title: `¡Multiplicador x${m} activado! (+2 🪙)`,
          detail: `El próximo premio de monedas o victoria en minijuego de ${cp.player.name} valdrá x${m}.`,
        };
        this.state.turnState = 'result_action';
        break;
      }
      case 'bomb': {
        if (cp.shield) {
          cp.shield = false;
          ev = {
            icon: '🛡️',
            title: '¡Escudo Tiki salvador!',
            detail: `${cp.player.name} bloquea el Coco Bomba sin perder ni una moneda.`,
          };
        } else {
          const lost = Math.min(5, cp.coins);
          cp.coins -= lost;
          this.state.jackpotCoins += lost + 2;
          ev = {
            icon: '💣',
            title: `¡BUM! −${lost} monedas al Bote`,
            detail: `El Bote de la Isla sube hasta ${this.state.jackpotCoins} 🪙.`,
          };
        }
        this.state.turnState = 'result_action';
        break;
      }
      case 'steal': {
        const rivals = this.state.players
          .filter((p) => p.player.id !== cp.player.id)
          .sort((a, b) => b.coins - a.coins);
        const target = rivals[0];
        if (!target || target.coins === 0) {
          cp.coins += 4;
          ev = {
            icon: '🏴‍☠️',
            title: 'Cofre de consolación (+4 🪙)',
            detail: 'Ningún rival tenía monedas que robar.',
          };
        } else if (target.shield) {
          target.shield = false;
          cp.coins += 2;
          ev = {
            icon: '🛡️',
            title: `¡${target.player.name} bloqueó el robo con Escudo!`,
            detail: `${cp.player.name} solo rescata +2 🪙 de la playa.`,
          };
        } else {
          const stolen = Math.min(6, target.coins);
          target.coins -= stolen;
          cp.coins += stolen;
          ev = {
            icon: '🏴‍☠️',
            title: `¡Robo Pirata de ${stolen} 🪙!`,
            detail: `${cp.player.name} saquea las monedas de ${target.player.name}.`,
          };
        }
        this.state.turnState = 'result_action';
        break;
      }
      case 'jackpot': {
        const basePot = this.state.jackpotCoins;
        const mult = cp.multiplier;
        const won = basePot * mult;
        cp.coins += won;
        cp.multiplier = 1;
        this.state.jackpotCoins = 10;
        ev = {
          icon: '🏦',
          title: `¡BOTE DE LA ISLA! +${won} 🪙${mult > 1 ? ` (x${mult})` : ''}`,
          detail: `${cp.player.name} vacía la banca central. El nuevo Bote arranca en 10 🪙.`,
        };
        this.state.turnState = 'result_action';
        break;
      }
      case 'chaos': {
        const r = this.rng();
        if (r < 0.34) {
          this.state.players.forEach((p) => {
            p.coins += 5;
          });
          ev = {
            icon: '🌴',
            title: '¡Lluvia Tropical! +5 🪙 a TODOS',
            detail: 'El Tótem reparte monedas doradas a toda la mesa.',
          };
        } else if (r < 0.67) {
          const total = this.state.players.reduce((acc, p) => acc + p.coins, 0);
          const each = Math.floor(total / this.state.players.length);
          const rem = total - each * this.state.players.length;
          this.state.players.forEach((p) => {
            p.coins = each;
          });
          this.state.jackpotCoins += rem + 3;
          ev = {
            icon: '⚖️',
            title: `¡Reparto Tiki! Todos quedan con ${each} 🪙`,
            detail: 'Las fortunas se igualan y las sobras van al Bote.',
          };
        } else {
          cp.extraSpins += 1;
          cp.multiplier = cp.multiplier === 3 ? 3 : 2;
          ev = {
            icon: '🌪️',
            title: '¡Viento de la Fortuna! Giro Extra + x2',
            detail: `${cp.player.name} gana un Giro Extra inmediato con multiplicador x${cp.multiplier}.`,
          };
        }
        this.state.turnState = 'result_action';
        break;
      }
      case 'minigame_fast': {
        ev = {
          icon: '🎮',
          title: '¡Duelo Exprés Activado!',
          detail: 'Todos compiten por +10 🪙 (multiplicables por tu x2/x3).',
        };
        this.state.pendingMinigame = {
          isCrownDuel: false,
          reason: 'Gajo de Duelo Exprés',
          isEndOfRound: false,
        };
        this.state.turnState = 'minigame_prompt';
        break;
      }
      case 'minigame_crown': {
        ev = {
          icon: '⭐',
          title: '¡Duelo por la Corona!',
          detail: '¡El 1.º puesto de este minijuego gana +1 CORONA y +8 🪙!',
        };
        this.state.pendingMinigame = {
          isCrownDuel: true,
          reason: '¡Minijuego Especial por 1 Corona!',
          isEndOfRound: false,
        };
        this.state.turnState = 'minigame_prompt';
        break;
      }
      case 'market': {
        const gain = this.isFeverRound ? 10 : 5;
        cp.coins += gain;
        ev = {
          icon: '🛒',
          title: `¡Mercadillo de la Fortuna! (+${gain} 🪙)`,
          detail: `${cp.player.name} puede canjear Coronas, Escudos o Giros Extra.`,
        };
        this.state.turnState = 'market';
        break;
      }
    }

    this.state.lastEvent = ev;
    return ev;
  }

  /** Permite abrir el Bazar voluntariamente antes de girar si quieres canjear una Corona. */
  buyItem(itemId: WheelMarketItem['id']): { ok: boolean; message: string } {
    if (
      this.state.turnState !== 'market' &&
      this.state.turnState !== 'ready_to_spin' &&
      this.state.turnState !== 'result_action'
    ) {
      return { ok: false, message: 'No puedes comprar en este momento.' };
    }
    const item = WHEEL_MARKET_ITEMS.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Artículo no válido.' };

    const cp = this.currentPlayer;
    if (cp.coins < item.cost) {
      return { ok: false, message: `Necesitas ${item.cost - cp.coins} 🪙 más.` };
    }

    if (item.id === 'shield' && cp.shield) {
      return { ok: false, message: 'Ya tienes un Escudo Tiki activo.' };
    }

    cp.coins -= item.cost;
    if (item.id === 'crown') {
      cp.crowns += 1;
      return { ok: true, message: `¡${cp.player.name} forjó una Corona! (👑 ${cp.crowns})` };
    }
    if (item.id === 'shield') {
      cp.shield = true;
      return { ok: true, message: '¡Escudo Tiki equipado!' };
    }
    if (item.id === 'mult_x2') {
      cp.multiplier = cp.multiplier === 3 ? 3 : 2;
      return { ok: true, message: `¡Multiplicador x${cp.multiplier} listo!` };
    }
    cp.extraSpins += 1;
    return { ok: true, message: '¡Giro Extra añadido!' };
  }

  /** Avanza tras ver el resultado del gajo o cerrar el bazar. */
  finishTurn(): void {
    if (this.state.turnState === 'finished') return;

    const cp = this.currentPlayer;
    if (cp.extraSpins > 0) {
      cp.extraSpins -= 1;
      this.state.turnState = 'ready_to_spin';
      this.state.lastEvent = {
        icon: '🎡',
        title: `¡Giro Extra de ${cp.player.name}!`,
        detail: 'Vuelve a lanzar la Rueda de la Fortuna.',
      };
      return;
    }

    const nextIdx = this.state.turnIndex + 1;
    if (nextIdx >= this.state.players.length) {
      this.state.pendingMinigame = {
        isCrownDuel: false,
        reason: `Minijuego Fin de Ronda ${this.state.round}`,
        isEndOfRound: true,
      };
      this.state.turnState = 'minigame_prompt';
    } else {
      this.state.turnIndex = nextIdx;
      this.state.turnState = 'ready_to_spin';
    }
  }

  applyMinigameResults(results: MinigameResult[], isCrownDuel = false): WheelEventLog {
    const byId = new Map(this.state.players.map((wp) => [wp.player.id, wp]));
    const active = results.filter((r) => !r.isReferee);
    const winners = active.filter((r) => r.rank === 1);
    const seconds = active.filter((r) => r.rank === 2);
    const maxRank = Math.max(0, ...active.map((r) => r.rank));
    const losers = maxRank > 1 ? active.filter((r) => r.rank === maxRank) : [];

    winners.forEach((w) => {
      const wp = byId.get(w.playerId);
      if (wp) {
        const base = isCrownDuel ? 8 : 10;
        const mult = wp.multiplier;
        wp.coins += base * mult;
        wp.multiplier = 1;
        wp.minigamesWon += 1;
        if (isCrownDuel) wp.crowns += 1;
      }
    });

    seconds.forEach((s) => {
      const wp = byId.get(s.playerId);
      if (wp) {
        const mult = wp.multiplier;
        wp.coins += 5 * mult;
        wp.multiplier = 1;
      }
    });

    losers.forEach((l) => {
      const wp = byId.get(l.playerId);
      if (!wp) return;
      if (wp.shield) {
        wp.shield = false;
      } else {
        const drop = Math.min(2, wp.coins);
        wp.coins -= drop;
        this.state.jackpotCoins += drop + 2;
      }
    });

    const wasEndOfRound = this.state.pendingMinigame?.isEndOfRound ?? false;
    this.state.pendingMinigame = null;

    const firstWinner = winners[0] ? byId.get(winners[0].playerId) : undefined;
    const summary: WheelEventLog = {
      icon: isCrownDuel ? '👑' : '🏆',
      title: firstWinner
        ? isCrownDuel
          ? `¡${firstWinner.player.name} gana +1 CORONA y monedas!`
          : `¡${firstWinner.player.name} gana el minijuego!`
        : 'Resultados aplicados',
      detail: `El Bote de la Isla acumula ya ${this.state.jackpotCoins} 🪙.`,
    };
    this.state.lastEvent = summary;

    if (wasEndOfRound) {
      this.advanceRound();
    } else {
      this.finishTurn();
    }
    return summary;
  }

  private advanceRound(): void {
    if (this.state.round >= this.state.totalRounds) {
      this.state.turnState = 'finished';
      return;
    }

    this.state.round += 1;
    this.state.turnIndex = 0;
    this.state.turnState = 'ready_to_spin';
    this.state.jackpotCoins += 4;

    if (this.isFeverRound && !this.state.feverActive) {
      this.state.feverActive = true;
      const standings = this.getStandings();
      const last = standings[standings.length - 1];
      if (last) {
        last.coins += 6;
        last.multiplier = last.multiplier === 3 ? 3 : 2;
        this.state.feverBanner = `🔥 ¡FIEBRE DE LA FORTUNA (Últimas 2 rondas)! Monedas x2 y ${last.player.name} recibe +6 🪙 + Multi x2.`;
      } else {
        this.state.feverBanner = '🔥 ¡FIEBRE DE LA FORTUNA! Todos los gajos de monedas valen x2.';
      }
    }
  }

  skipPendingMinigame(): void {
    const wasEnd = this.state.pendingMinigame?.isEndOfRound ?? false;
    this.state.pendingMinigame = null;
    if (wasEnd) this.advanceRound();
    else this.finishTurn();
  }

  getStandings(): WheelPlayerState[] {
    return [...this.state.players].sort((a, b) => {
      if (b.crowns !== a.crowns) return b.crowns - a.crowns;
      if (b.coins !== a.coins) return b.coins - a.coins;
      return b.minigamesWon - a.minigamesWon;
    });
  }
}
