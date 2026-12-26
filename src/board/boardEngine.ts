// ============================================================
// Fase 2+ — Motor del Gran Archipiélago "Isla de Aventura"
// 64 casillas, 4 bifurcaciones, Corona Errante, Cañones,
// Portales Tiki, Altares del Tótem y Tienda ampliada.
// ============================================================

import {
  BOT_PLAYER,
  type BoardNodeType,
  type MinigameResult,
  type PlayerContext,
} from '../core/types';
import {
  ISLA_AVENTURA_NODES,
  WANDERING_CROWN_SPOTS,
  getBoardNode,
  getPairedPortalId,
} from './islaAventuraMap';

export type GamePhase = 'apertura' | 'nudo' | 'recta_final';
export type BoardTurnState =
  | 'rolling'
  | 'moving'
  | 'choosing_fork'
  | 'crown_chest'
  | 'tile_action'
  | 'shop'
  | 'minigame_prompt'
  | 'round_summary'
  | 'finished';

export type DiceMode = 'normal' | 'bonus_plus2' | 'bonus_pick' | 'golden';
export type MinigamePoolMode = 'mario_party' | 'mixed' | 'gogogo';

export interface BoardPlayerState {
  player: PlayerContext;
  nodeId: number;
  coins: number;
  crowns: number;
  bonusDice: number;
  goldenDice: number;
  minigamesWon: number;
}

export interface ShopItem {
  id: 'crown' | 'golden_dice' | 'bonus_pack' | 'steal' | 'shortcut' | 'warp_crown';
  icon: string;
  name: string;
  cost: number;
  description: string;
}

export const SHOP_ITEMS: ShopItem[] = [
  {
    id: 'crown',
    icon: '👑',
    name: 'Corona Real',
    cost: 20,
    description: '+1 Corona directa en tu marcador',
  },
  {
    id: 'golden_dice',
    icon: '🌟',
    name: 'Dado Dorado',
    cost: 7,
    description: 'Tira de 2 a 12 para recorrer el archipiélago',
  },
  {
    id: 'bonus_pack',
    icon: '🎲',
    name: 'Par de Dados Bonus',
    cost: 6,
    description: '+2 Dados Bonus (+3 fijo o elegir 1–3)',
  },
  {
    id: 'steal',
    icon: '🏴‍☠️',
    name: 'Saqueo Pirata',
    cost: 9,
    description: 'Roba hasta 6 monedas al rival más rico',
  },
  {
    id: 'shortcut',
    icon: '🚀',
    name: 'Pólvora Exprés',
    cost: 6,
    description: 'Salta +6 casillas hacia delante ahora',
  },
  {
    id: 'warp_crown',
    icon: '🧭',
    name: 'Brújula del Tesoro',
    cost: 12,
    description: 'Viaja a 3 casillas del Cofre de Corona Errante',
  },
];

export interface BoardEventLog {
  icon: string;
  title: string;
  detail: string;
}

export interface PendingMinigameTrigger {
  isSpecial: boolean;
  reason: string;
  isEndOfRound: boolean;
}

export interface BoardConfig {
  totalRounds: number;
  minigameMode: MinigamePoolMode;
}

export interface BoardState {
  players: BoardPlayerState[];
  round: number;
  totalRounds: number;
  minigameMode: MinigamePoolMode;
  turnIndex: number;
  turnState: BoardTurnState;
  stepsRemaining: number;
  lastRoll: number;
  lastRollMode: DiceMode;
  forkOptions: number[];
  lastEvent: BoardEventLog | null;
  pendingMinigame: PendingMinigameTrigger | null;
  contingencyTriggered: boolean;
  phaseBanner: string | null;
  /** Casilla donde se encuentra actualmente el Cofre de la Corona Errante (15 🪙). */
  wanderingCrownNodeId: number;
  /** Precio actual del Cofre de la Corona Errante. */
  wanderingCrownCost: number;
  /** Evita ofrecer el mismo cofre dos veces en el mismo turno. */
  crownOfferedThisTurn: boolean;
}

export function getPhaseForRound(round: number, totalRounds: number): GamePhase {
  if (round > Math.max(1, totalRounds - 3)) return 'recta_final';
  if (round <= Math.min(5, Math.ceil(totalRounds * 0.4))) return 'apertura';
  return 'nudo';
}

export function getPhaseLabel(phase: GamePhase): string {
  if (phase === 'apertura') return 'Apertura';
  if (phase === 'nudo') return 'Nudo';
  return 'Recta Final x2';
}

export class BoardEngine {
  public state: BoardState;
  private rng: () => number;

  constructor(
    inputPlayers: PlayerContext[],
    config: BoardConfig = { totalRounds: 12, minigameMode: 'mario_party' },
    rng: () => number = Math.random
  ) {
    this.rng = rng;
    const basePlayers =
      inputPlayers.length === 1
        ? [inputPlayers[0], { ...BOT_PLAYER }]
        : [...inputPlayers];

    const firstSpot =
      WANDERING_CROWN_SPOTS[Math.floor(this.rng() * WANDERING_CROWN_SPOTS.length)] ?? 21;

    this.state = {
      players: basePlayers.map((player) => ({
        player,
        nodeId: 0,
        coins: 12,
        crowns: 0,
        bonusDice: 0,
        goldenDice: 0,
        minigamesWon: 0,
      })),
      round: 1,
      totalRounds: Math.max(4, Math.min(30, config.totalRounds)),
      minigameMode: config.minigameMode,
      turnIndex: 0,
      turnState: 'rolling',
      stepsRemaining: 0,
      lastRoll: 0,
      lastRollMode: 'normal',
      forkOptions: [],
      lastEvent: null,
      pendingMinigame: null,
      contingencyTriggered: false,
      phaseBanner: null,
      wanderingCrownNodeId: firstSpot,
      wanderingCrownCost: 15,
      crownOfferedThisTurn: false,
    };
  }

  get currentPlayer(): BoardPlayerState {
    return this.state.players[this.state.turnIndex];
  }

  get currentPhase(): GamePhase {
    return getPhaseForRound(this.state.round, this.state.totalRounds);
  }

  get isDoublePrizes(): boolean {
    return this.currentPhase === 'recta_final';
  }

  private randInt(min: number, max: number): number {
    return min + Math.floor(this.rng() * (max - min + 1));
  }

  private relocateWanderingCrown(): void {
    const candidates = WANDERING_CROWN_SPOTS.filter(
      (id) => id !== this.state.wanderingCrownNodeId
    );
    const next =
      candidates[Math.floor(this.rng() * candidates.length)] ?? WANDERING_CROWN_SPOTS[0];
    this.state.wanderingCrownNodeId = next;
  }

  /**
   * Lanza el dado del jugador actual (ajustado al Gran Archipiélago de 64 casillas):
   * - normal: 1..8 (para recorrer con agilidad el mapa grande)
   * - bonus_plus2: suma +3 a un dado normal (4..11) y gasta 1 Bonus Dice
   * - bonus_pick: elige exactamente 1, 2 o 3 y gasta 1 Bonus Dice (precisión táctica)
   * - golden: 2..12 y gasta 1 Dado Dorado
   */
  rollDice(mode: DiceMode = 'normal', pickValue?: 1 | 2 | 3): number {
    if (this.state.turnState !== 'rolling') return 0;
    const cp = this.currentPlayer;
    let value = 1;

    if (mode === 'bonus_plus2' && cp.bonusDice > 0) {
      cp.bonusDice -= 1;
      value = this.randInt(1, 8) + 3;
      this.state.lastRollMode = 'bonus_plus2';
    } else if (mode === 'bonus_pick' && cp.bonusDice > 0) {
      cp.bonusDice -= 1;
      value = pickValue ? Math.max(1, Math.min(3, pickValue)) : 3;
      this.state.lastRollMode = 'bonus_pick';
    } else if (mode === 'golden' && cp.goldenDice > 0) {
      cp.goldenDice -= 1;
      value = this.randInt(2, 12);
      this.state.lastRollMode = 'golden';
    } else {
      value = this.randInt(1, 8);
      this.state.lastRollMode = 'normal';
    }

    this.state.lastRoll = value;
    this.state.stepsRemaining = value;
    this.state.turnState = 'moving';
    this.state.lastEvent = null;
    this.state.phaseBanner = null;
    this.state.crownOfferedThisTurn = false;
    return value;
  }

  /**
   * Avanza 1 casilla. Se pausa si encuentra:
   * - el Cofre de la Corona Errante (`crown_chest`, si tiene monedas suficientes)
   * - una bifurcación (`choosing_fork`)
   */
  stepForward(): 'moved' | 'fork' | 'crown_chest' | 'landed' | 'idle' {
    if (this.state.turnState !== 'moving') return 'idle';
    const cp = this.currentPlayer;

    if (this.state.stepsRemaining <= 0) {
      this.resolveCurrentTile();
      return 'landed';
    }

    const node = getBoardNode(cp.nodeId);
    if (node.next.length > 1) {
      this.state.forkOptions = [...node.next];
      this.state.turnState = 'choosing_fork';
      return 'fork';
    }

    cp.nodeId = node.next[0];
    this.state.stepsRemaining -= 1;

    // Bono de vuelta completa al pasar por el Muelle Tiki (nodo 0)
    if (cp.nodeId === 0) {
      cp.coins += 5;
    }

    // Comprobar si acaba de alcanzar el Cofre de la Corona Errante
    if (
      cp.nodeId === this.state.wanderingCrownNodeId &&
      !this.state.crownOfferedThisTurn &&
      cp.coins >= this.state.wanderingCrownCost
    ) {
      this.state.crownOfferedThisTurn = true;
      this.state.turnState = 'crown_chest';
      return 'crown_chest';
    }

    if (this.state.stepsRemaining === 0) {
      this.resolveCurrentTile();
      return 'landed';
    }

    return 'moved';
  }

  chooseFork(nextNodeId: number): boolean {
    if (this.state.turnState !== 'choosing_fork') return false;
    if (!this.state.forkOptions.includes(nextNodeId)) return false;

    const cp = this.currentPlayer;
    cp.nodeId = nextNodeId;
    this.state.forkOptions = [];
    this.state.stepsRemaining = Math.max(0, this.state.stepsRemaining - 1);

    if (
      cp.nodeId === this.state.wanderingCrownNodeId &&
      !this.state.crownOfferedThisTurn &&
      cp.coins >= this.state.wanderingCrownCost
    ) {
      this.state.crownOfferedThisTurn = true;
      this.state.turnState = 'crown_chest';
      return true;
    }

    if (this.state.stepsRemaining === 0) {
      this.resolveCurrentTile();
    } else {
      this.state.turnState = 'moving';
    }
    return true;
  }

  /** Decide si abrir el Cofre de la Corona Errante (15 🪙 → +1 Corona) al pasar por él. */
  resolveWanderingCrown(buy: boolean): BoardEventLog | null {
    if (this.state.turnState !== 'crown_chest') return null;
    const cp = this.currentPlayer;
    let ev: BoardEventLog | null = null;

    if (buy && cp.coins >= this.state.wanderingCrownCost) {
      cp.coins -= this.state.wanderingCrownCost;
      cp.crowns += 1;
      this.relocateWanderingCrown();
      const newSpot = getBoardNode(this.state.wanderingCrownNodeId);
      ev = {
        icon: '👑',
        title: `¡${cp.player.name} reclama la Corona Errante!`,
        detail: `El próximo Cofre Dorado ha volado hasta la casilla #${newSpot.id + 1}.`,
      };
      this.state.lastEvent = ev;
    }

    if (this.state.stepsRemaining > 0) {
      this.state.turnState = 'moving';
    } else {
      this.resolveCurrentTile();
    }
    return ev;
  }

  /** Retrocede N casillas recorriendo el grafo hacia atrás (primer predecesor). */
  movePlayerBack(player: BoardPlayerState, steps: number): void {
    const total = ISLA_AVENTURA_NODES.length;
    for (let s = 0; s < steps; s++) {
      let prevId = 0;
      for (let i = 0; i < total; i++) {
        if (getBoardNode(i).next.includes(player.nodeId)) {
          prevId = i;
          break;
        }
      }
      player.nodeId = prevId;
    }
  }

  /** Busca un nodo situado `backSteps` antes de `targetId`. */
  private findPredecessor(targetId: number, backSteps: number): number {
    let cur = targetId;
    const total = ISLA_AVENTURA_NODES.length;
    for (let s = 0; s < backSteps; s++) {
      for (let i = 0; i < total; i++) {
        if (getBoardNode(i).next.includes(cur)) {
          cur = i;
          break;
        }
      }
    }
    return cur;
  }

  resolveCurrentTile(): BoardEventLog {
    const cp = this.currentPlayer;
    const node = getBoardNode(cp.nodeId);
    const mult = this.isDoublePrizes ? 2 : 1;
    const type: BoardNodeType = node.type;
    let event: BoardEventLog;

    if (type === 'blue') {
      const base = this.randInt(3, 6);
      const gain = base * mult;
      cp.coins += gain;
      event = {
        icon: '🪙',
        title: `¡+${gain} monedas!${mult === 2 ? ' (x2 Recta Final)' : ''}`,
        detail: `${cp.player.name} desentierra un cofre playero.`,
      };
      this.state.turnState = 'tile_action';
    } else if (type === 'red') {
      if (cp.coins >= 3 && this.rng() < 0.65) {
        const loss = 3 * (this.isDoublePrizes ? 2 : 1);
        const actual = Math.min(cp.coins, loss);
        cp.coins -= actual;
        event = {
          icon: '🌋',
          title: `−${actual} monedas`,
          detail: `Un géiser volcánico chamusca el bolsillo de ${cp.player.name}.`,
        };
      } else {
        this.movePlayerBack(cp, 2);
        event = {
          icon: '💨',
          title: '−2 casillas',
          detail: `${cp.player.name} resbala por las rocas mojadas.`,
        };
      }
      this.state.turnState = 'tile_action';
    } else if (type === 'cannon') {
      const jump = 6;
      for (let i = 0; i < jump; i++) {
        cp.nodeId = getBoardNode(cp.nodeId).next[0];
      }
      cp.coins += 3 * mult;
      event = {
        icon: '🚀',
        title: `¡Cañonazo Pirata! +${jump} casillas`,
        detail: `${cp.player.name} sale disparado por los aires hasta la casilla #${cp.nodeId + 1} (+${3 * mult} 🪙).`,
      };
      this.state.turnState = 'tile_action';
    } else if (type === 'portal') {
      const destId = getPairedPortalId(cp.nodeId);
      cp.nodeId = destId;
      cp.coins += 4 * mult;
      event = {
        icon: '🌀',
        title: '¡Teletransporte Tiki!',
        detail: `${cp.player.name} cruza el vórtice hasta la casilla #${destId + 1} y recibe +${4 * mult} 🪙.`,
      };
      this.state.turnState = 'tile_action';
    } else if (type === 'shrine') {
      const roll = this.rng();
      if (roll < 0.28) {
        cp.coins += 8 * mult;
        this.state.players.forEach((p) => {
          if (p.player.id !== cp.player.id) p.coins += 3;
        });
        event = {
          icon: '🗿',
          title: `¡Lluvia de Cocos de Oro! (+${8 * mult} 🪙)`,
          detail: `El Tótem bendice a ${cp.player.name} y reparte +3 🪙 al resto.`,
        };
      } else if (roll < 0.56) {
        let tribute = 0;
        this.state.players.forEach((p) => {
          if (p.player.id !== cp.player.id && p.coins > 0) {
            const take = Math.min(2, p.coins);
            p.coins -= take;
            tribute += take;
          }
        });
        cp.coins += tribute + 2;
        event = {
          icon: '🏺',
          title: `¡Tributo de la Tribu! +${tribute + 2} 🪙`,
          detail: `Cada rival entrega monedas de ofrenda a ${cp.player.name}.`,
        };
      } else if (roll < 0.82) {
        cp.goldenDice += 1;
        cp.coins += 3;
        event = {
          icon: '🌟',
          title: '¡Reliquia del Tótem!',
          detail: `${cp.player.name} obtiene +1 Dado Dorado (2–12) y +3 🪙.`,
        };
      } else {
        this.relocateWanderingCrown();
        cp.bonusDice += 1;
        event = {
          icon: '🧭',
          title: '¡El Tótem mueve la Corona Errante!',
          detail: `El Cofre Dorado salta a la casilla #${this.state.wanderingCrownNodeId + 1} y ${cp.player.name} gana +1 🎲 Bonus.`,
        };
      }
      this.state.turnState = 'tile_action';
    } else if (type === 'minigame_fast') {
      event = {
        icon: '🎮',
        title: '¡Minijuego Rápido!',
        detail: `${cp.player.name} activa un duelo exprés (+10/+5 monedas).`,
      };
      this.state.pendingMinigame = {
        isSpecial: false,
        reason: 'Casilla de Minijuego Rápido',
        isEndOfRound: false,
      };
      this.state.turnState = 'minigame_prompt';
    } else if (type === 'minigame_special') {
      event = {
        icon: '⭐',
        title: '¡Minijuego Especial!',
        detail: 'El ganador roba 4 monedas al último y gana +1 Dado Bonus.',
      };
      this.state.pendingMinigame = {
        isSpecial: true,
        reason: 'Casilla Especial de Robo',
        isEndOfRound: false,
      };
      this.state.turnState = 'minigame_prompt';
    } else if (type === 'shop') {
      event = {
        icon: '👑',
        title: node.label ? `¡${node.label}!` : '¡Tienda de la Corona!',
        detail: `${cp.player.name} puede forjar Coronas o comprar artefactos.`,
      };
      this.state.turnState = 'shop';
    } else {
      // event
      const roll = this.rng();
      if (roll < 0.32) {
        cp.coins += 7 * mult;
        event = {
          icon: '🥥',
          title: `¡Tesoro Enterrado! +${7 * mult} 🪙`,
          detail: `${cp.player.name} encuentra una X marcada en la arena.`,
        };
      } else if (roll < 0.62) {
        cp.bonusDice += 1;
        cp.coins += 2;
        event = {
          icon: '🎲',
          title: '¡Dado Bonus en una Botella!',
          detail: `${cp.player.name} gana +1 Dado Bonus y +2 🪙.`,
        };
      } else if (roll < 0.85) {
        cp.goldenDice += 1;
        event = {
          icon: '🌟',
          title: '¡Dado Dorado del Capitán!',
          detail: `${cp.player.name} podrá tirar entre 2 y 12.`,
        };
      } else {
        cp.coins += 4;
        for (let i = 0; i < 3; i++) {
          cp.nodeId = getBoardNode(cp.nodeId).next[0];
        }
        event = {
          icon: '🌊',
          title: '¡Ola Surfera +3 casillas!',
          detail: `${cp.player.name} avanza 3 casillas extra y gana +4 🪙.`,
        };
      }
      this.state.turnState = 'tile_action';
    }

    this.state.lastEvent = event;
    return event;
  }

  buyShopItem(itemId: ShopItem['id']): { ok: boolean; message: string } {
    if (this.state.turnState !== 'shop') {
      return { ok: false, message: 'No estás en la tienda.' };
    }
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Objeto desconocido.' };

    const cp = this.currentPlayer;
    if (cp.coins < item.cost) {
      return { ok: false, message: `Te faltan ${item.cost - cp.coins} monedas.` };
    }

    cp.coins -= item.cost;

    if (item.id === 'crown') {
      cp.crowns += 1;
      this.state.lastEvent = {
        icon: '👑',
        title: `¡${cp.player.name} compra una Corona!`,
        detail: `Ahora tiene ${cp.crowns} Corona${cp.crowns === 1 ? '' : 's'}.`,
      };
      return { ok: true, message: '¡Corona adquirida!' };
    }
    if (item.id === 'golden_dice') {
      cp.goldenDice += 1;
      this.state.lastEvent = {
        icon: '🌟',
        title: 'Dado Dorado comprado',
        detail: `${cp.player.name} guarda un Dado Dorado (2–12).`,
      };
      return { ok: true, message: '¡Dado Dorado añadido!' };
    }
    if (item.id === 'bonus_pack') {
      cp.bonusDice += 2;
      this.state.lastEvent = {
        icon: '🎲',
        title: '+2 Dados Bonus comprados',
        detail: `${cp.player.name} tiene ahora ${cp.bonusDice} Dados Bonus.`,
      };
      return { ok: true, message: '¡+2 Dados Bonus añadidos!' };
    }
    if (item.id === 'steal') {
      const others = this.state.players.filter((p) => p.player.id !== cp.player.id);
      others.sort((a, b) => b.coins - a.coins);
      const victim = others[0];
      const stolen = victim ? Math.min(6, victim.coins) : 0;
      if (victim && stolen > 0) {
        victim.coins -= stolen;
        cp.coins += stolen;
      }
      this.state.lastEvent = {
        icon: '🏴‍☠️',
        title: `¡Saqueo de ${stolen} monedas!`,
        detail: victim
          ? `${cp.player.name} le roba ${stolen} 🪙 a ${victim.player.name}.`
          : 'No había nadie a quien robar.',
      };
      return { ok: true, message: `¡Robaste ${stolen} monedas!` };
    }
    if (item.id === 'warp_crown') {
      const dest = this.findPredecessor(this.state.wanderingCrownNodeId, 3);
      cp.nodeId = dest;
      this.state.lastEvent = {
        icon: '🧭',
        title: '¡Brújula del Tesoro activada!',
        detail: `${cp.player.name} viaja a la casilla #${dest + 1}, muy cerca de la Corona Errante.`,
      };
      return { ok: true, message: '¡Viajaste cerca de la Corona!' };
    }
    // shortcut
    for (let i = 0; i < 6; i++) {
      cp.nodeId = getBoardNode(cp.nodeId).next[0];
    }
    this.state.lastEvent = {
      icon: '🚀',
      title: '¡Salto de +6 casillas!',
      detail: `${cp.player.name} vuela hasta la casilla #${cp.nodeId + 1}.`,
    };
    return { ok: true, message: '¡Avanzaste 6 casillas!' };
  }

  leaveShop(): void {
    if (this.state.turnState === 'shop') {
      this.finishTurn();
    }
  }

  applyMinigameResults(results: MinigameResult[], isSpecial = false): BoardEventLog {
    const byId = new Map(this.state.players.map((bp) => [bp.player.id, bp]));
    const activeResults = results.filter((r) => !r.isReferee);
    const winners = activeResults.filter((r) => r.rank === 1);
    const seconds = activeResults.filter((r) => r.rank === 2);
    const maxRank = Math.max(0, ...activeResults.map((r) => r.rank));
    const losers = maxRank > 1 ? activeResults.filter((r) => r.rank === maxRank) : [];

    winners.forEach((w) => {
      const bp = byId.get(w.playerId);
      if (bp) {
        bp.coins += 10;
        bp.bonusDice += 1;
        bp.minigamesWon += 1;
      }
    });

    seconds.forEach((s) => {
      const bp = byId.get(s.playerId);
      if (bp) bp.coins += 5;
    });

    const primaryWinner = winners[0] ? byId.get(winners[0].playerId) : undefined;

    losers.forEach((l) => {
      const bp = byId.get(l.playerId);
      if (!bp) return;
      if (bp.coins >= 1 && primaryWinner) {
        bp.coins -= 1;
        primaryWinner.coins += 1;
      } else {
        this.movePlayerBack(bp, 1);
      }
      if (isSpecial && primaryWinner && bp.coins > 0) {
        const extra = Math.min(4, bp.coins);
        bp.coins -= extra;
        primaryWinner.coins += extra;
      }
    });

    const wasEndOfRound = this.state.pendingMinigame?.isEndOfRound ?? false;
    this.state.pendingMinigame = null;

    const summary: BoardEventLog = {
      icon: isSpecial ? '⭐' : '🏆',
      title: primaryWinner
        ? `${primaryWinner.player.name} gana (+10 🪙 + 🎲 Bonus)`
        : 'Resultados aplicados',
      detail: isSpecial
        ? 'Minijuego especial: el ganador robó hasta 4 🪙 al último.'
        : '2.º puesto: +5 🪙 · Último: fricción ligera (sin perder turno).',
    };
    this.state.lastEvent = summary;

    if (wasEndOfRound) {
      this.advanceRound();
    } else {
      this.finishTurn();
    }
    return summary;
  }

  finishTurn(): void {
    if (this.state.turnState === 'finished') return;

    const nextIdx = this.state.turnIndex + 1;
    if (nextIdx >= this.state.players.length) {
      this.state.pendingMinigame = {
        isSpecial: false,
        reason: `Minijuego de la Ronda ${this.state.round}`,
        isEndOfRound: true,
      };
      this.state.turnState = 'minigame_prompt';
    } else {
      this.state.turnIndex = nextIdx;
      this.state.turnState = 'rolling';
    }
  }

  private advanceRound(): void {
    if (this.state.round >= this.state.totalRounds) {
      this.state.turnState = 'finished';
      return;
    }

    this.state.round += 1;
    this.state.turnIndex = 0;
    this.state.turnState = 'rolling';

    if (this.currentPhase === 'recta_final' && !this.state.contingencyTriggered) {
      this.state.contingencyTriggered = true;
      this.state.wanderingCrownCost = 10;
      const standings = this.getStandings();
      const last = standings[standings.length - 1];
      if (last) {
        last.coins += 8;
        last.bonusDice += 1;
        this.state.phaseBanner = `🔥 ¡RECTA FINAL x2! Corona Errante rebajada a 10 🪙 y ${last.player.name} recibe +8 🪙 y +1 🎲 Bonus.`;
      } else {
        this.state.phaseBanner = '🔥 ¡RECTA FINAL! Premios azules x2 y Corona Errante a 10 🪙.';
      }
    }
  }

  skipPendingMinigame(): void {
    const wasEnd = this.state.pendingMinigame?.isEndOfRound ?? false;
    this.state.pendingMinigame = null;
    if (wasEnd) this.advanceRound();
    else this.finishTurn();
  }

  getStandings(): BoardPlayerState[] {
    return [...this.state.players].sort((a, b) => {
      if (b.crowns !== a.crowns) return b.crowns - a.crowns;
      if (b.coins !== a.coins) return b.coins - a.coins;
      return b.minigamesWon - a.minigamesWon;
    });
  }
}
