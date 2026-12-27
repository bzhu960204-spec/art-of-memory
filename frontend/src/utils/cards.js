import { shuffle } from './random'

// Card keys match the backend (com.memory.service.CardCodes): suit letter + rank, e.g. "SA", "H10".
// Suits are ordered ♠ ♥ ♣ ♦, which is also the tens digit of the default number of a card (♠A → 11).
export const SUITS = [
  { letter: 'S', symbol: '♠', name: '黑桃', red: false },
  { letter: 'H', symbol: '♥', name: '红桃', red: true },
  { letter: 'C', symbol: '♣', name: '梅花', red: false },
  { letter: 'D', symbol: '♦', name: '方块', red: true },
]
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K']

const SUIT_BY_LETTER = Object.fromEntries(SUITS.map(s => [s.letter, s]))

export const CARD_KEYS = SUITS.flatMap(s => RANKS.map(r => s.letter + r))
const CARD_KEY_SET = new Set(CARD_KEYS)

/** { key, suit, rank, symbol, red } of a card key. */
export function cardOf(key) {
  const suit = SUIT_BY_LETTER[key[0]]
  return { key, suit: suit.letter, rank: key.slice(1), symbol: suit.symbol, red: suit.red }
}

/** "♠A" */
export function cardLabel(key) {
  return SUIT_BY_LETTER[key[0]].symbol + key.slice(1)
}

/**
 * Normalises a user-written card such as "♠A", "sa", "黑桃A", "H10" or "♥T" to its key; null when not a card.
 */
export function normalizeCardKey(raw) {
  let text = String(raw ?? '').trim().toUpperCase()
  for (const s of SUITS) {
    text = text.replace(s.symbol, s.letter).replace(s.name, s.letter)
  }
  text = text.replace('♤', 'S').replace('♡', 'H').replace('♧', 'C').replace('♢', 'D')
  text = text.replace(/^([SHCD])(T|1)$/, (_, s, r) => s + (r === 'T' ? '10' : 'A'))
  return CARD_KEY_SET.has(text) ? text : null
}

/**
 * Deals `count` cards for memorization. Up to 52 cards come from one shuffled deck;
 * more cards are whole decks, each shuffled on its own (marathon cards).
 * @returns {string[][]} one array of card keys per deck
 */
export function dealDecks(count, random = Math.random) {
  const decks = []
  for (let left = count; left > 0; left -= CARD_KEYS.length) {
    decks.push(shuffle(CARD_KEYS, random).slice(0, Math.min(left, CARD_KEYS.length)))
  }
  return decks
}
