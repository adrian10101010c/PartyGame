import { BOT_PLAYER, type PlayerContext } from './types';

/**
 * Organiza 1–4 jugadores en mangas de duelo de 2 participantes.
 * - 1J: [[J1, Bot Isla]]
 * - 2J: [[J1, J2]]
 * - 3J: [[J1, J2], [J3, Bot Isla]]
 * - 4J: [[J1, J2], [J3, J4]]
 */
export function buildDuelHeats(players: PlayerContext[]): Array<[PlayerContext, PlayerContext]> {
  if (players.length === 0) {
    return [[BOT_PLAYER, { ...BOT_PLAYER, id: 'bot-isla-2', name: 'Bot Coral' }]];
  }
  if (players.length === 1) {
    return [[players[0], BOT_PLAYER]];
  }
  const heats: Array<[PlayerContext, PlayerContext]> = [];
  for (let i = 0; i < players.length; i += 2) {
    const p1 = players[i];
    const p2 = players[i + 1] ?? BOT_PLAYER;
    heats.push([p1, p2]);
  }
  return heats;
}
