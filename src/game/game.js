// Rocket Builder game state: decks, hands, stacks and turns. Every action takes a state and
// returns a new one, or throws an Error saying why the action is not allowed.
//
// Rules: the white side of each patent card is shuffled into its deck, and the top card of every
// deck is face up. On a turn a player either
// takes the top card of a chosen deck, plus the top card of each support deck that card lists, or
// boosts one or more cards from hand into their stack. A player who starts a turn with 4 or more
// cards in hand must boost. Radiators are boosted light or heavy side up and stay that way. Cards
// can be discarded from hand or stack at any time. A player may launch instead of taking a turn,
// which ends their game and scores the turns they did not use. The game ends when every player
// has launched or taken 12 turns.

import cardData from '../stack/cards.json' with {type: 'json'}
import {TURNS} from './scoring.js'

/** @typedef {import('../stack/rules.js').Card} Card */
/** @typedef {import('../stack/rules.js').Deck} Deck */
/** @typedef {import('../stack/rules.js').StackCard} StackCard */
/** A boosted card: which card, and for a radiator whether it is heavy side up. @typedef {{uid: string, id: string, heavy: boolean}} StackEntry */
/** @typedef {{name: string, hand: string[], stack: StackEntry[], turnsTaken: number, launched: boolean}} Player */
/**
 * @typedef {{
 *   players: Player[], decks: Record<Deck, string[]>, discards: Record<Deck, string[]>,
 *   current: number, over: boolean, rng: number, nextUid: number, log: string[]
 * }} GameState
 */

export const HAND_LIMIT = 4
/** @type {Deck[]} */
export const DECKS = ['thruster', 'robonaut', 'refinery', 'reactor', 'generator', 'radiator']
/** @type {Record<Deck, string>} */
export const DECK_LABEL = {thruster: 'Thrusters', robonaut: 'Robonauts', refinery: 'Refineries', reactor: 'Reactors', generator: 'Generators', radiator: 'Radiators'}

const CARDS = /** @type {Card[]} */ (/** @type {unknown} */ (cardData.cards)).filter(c => c.side === 'white')
const BY_ID = new Map(CARDS.map(c => [c.id, c]))

/** @param {string} id */
export function cardById(id) {
  const card = BY_ID.get(id)
  if (!card) throw new Error(`unknown card ${id}`)
  return card
}

/** A player's stack in the shape the rules engine takes. @param {Player} player @returns {StackCard[]} */
export const stackCards = (player) => player.stack.map(en => ({uid: en.uid, card: cardById(en.id), heavy: en.heavy}))

/** Mulberry32: a small seeded generator, so a game can be saved and replayed. @param {number} seed @returns {[number, number]} */
function random(seed) {
  const next = (seed + 0x6D2B79F5) | 0
  let t = next
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next]
}

/** @param {string[]} cards @param {number} rng @returns {[string[], number]} */
function shuffle(cards, rng) {
  const out = [...cards]
  let r = rng
  for (let i = out.length - 1; i > 0; i--) {
    const [x, next] = random(r)
    r = next
    const j = Math.floor(x * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return [out, r]
}

/** @param {string[]} names 1 to 4 players @param {number} [seed] @returns {GameState} */
export function newGame(names, seed = Date.now()) {
  if (names.length < 1 || names.length > 4) throw new Error('Rocket Builder is for 1 to 4 players')
  let rng = seed | 0
  /** @type {Partial<Record<Deck, string[]>>} */
  const decks = {}
  for (const deck of DECKS) {
    const [shuffled, next] = shuffle(CARDS.filter(c => c.deck === deck).map(c => c.id), rng)
    decks[deck] = shuffled
    rng = next
  }
  return {
    players: names.map(name => /** @type {Player} */ ({name, hand: [], stack: [], turnsTaken: 0, launched: false})),
    decks: /** @type {Record<Deck, string[]>} */ (decks),
    discards: {thruster: [], robonaut: [], refinery: [], reactor: [], generator: [], radiator: []},
    current: 0, over: false, rng, nextUid: 1, log: [],
  }
}

/** @param {Player} p */
export const isFinished = (p) => p.launched || p.turnsTaken >= TURNS
/** @param {Player} p */
export const mustBoost = (p) => p.hand.length >= HAND_LIMIT
/** Turns a player did not use, scored when they launch early. @param {Player} p */
export const turnsUnused = (p) => p.launched ? TURNS - p.turnsTaken : 0

/** @param {GameState} state */
const copy = (state) => /** @type {GameState} */ (JSON.parse(JSON.stringify(state)))

/** @param {GameState} state */
function activePlayer(state) {
  if (state.over) throw new Error('The game is over')
  return state.players[state.current]
}

/** Draws the top card of a deck, shuffling its discards back in when it runs out. Mutates `state`. @param {GameState} state @param {Deck} deck */
function draw(state, deck) {
  if (!state.decks[deck].length && state.discards[deck].length) {
    const [shuffled, rng] = shuffle(state.discards[deck], state.rng)
    state.decks[deck] = shuffled
    state.discards[deck] = []
    state.rng = rng
  }
  return state.decks[deck].shift() ?? null
}

/** Shuffles each empty deck's discards back in, so every deck shows a top card while it has any. Mutates `state`. @param {GameState} state */
function refill(state) {
  for (const deck of DECKS) {
    if (state.decks[deck].length || !state.discards[deck].length) continue
    const [shuffled, rng] = shuffle(state.discards[deck], state.rng)
    state.decks[deck] = shuffled
    state.discards[deck] = []
    state.rng = rng
  }
}

/** The face-up top card of a deck, or null when it is empty. @param {GameState} state @param {Deck} deck */
export const topCard = (state, deck) => state.decks[deck][0] ?? null

/** Cards left to draw from a deck, counting its discards. @param {GameState} state @param {Deck} deck */
export const cardsLeft = (state, deck) => state.decks[deck].length + state.discards[deck].length

/** The support decks a card sends you to: one per kind of support it needs. @param {Card} card @returns {Deck[]} */
export function supportDecks(card) {
  /** @type {Deck[]} */
  const out = []
  if (card.requires.generator.length) out.push('generator')
  if (card.requires.reactor.length) out.push('reactor')
  if (card.requires.therms > 0) out.push('radiator')
  return out
}

/** Ends the active player's turn and moves to the next player still building. Mutates `state`. @param {GameState} state @param {boolean} counts */
function endTurn(state, counts) {
  if (counts) state.players[state.current].turnsTaken++
  const n = state.players.length
  for (let i = 1; i <= n; i++) {
    const next = (state.current + i) % n
    if (!isFinished(state.players[next])) {
      state.current = next
      return
    }
  }
  state.over = true
}

/** Draws a take from `deck`: its top card, then the top card of each support deck that card lists. Mutates `state`. @param {GameState} state @param {Deck} deck */
function drawTake(state, deck) {
  const main = draw(state, deck)
  if (!main) throw new Error(`The ${DECK_LABEL[deck].toLowerCase()} deck is empty`)
  const cards = [main]
  for (const support of supportDecks(cardById(main))) {
    const card = draw(state, support)
    if (card) cards.push(card)
  }
  return cards
}

/**
 * The cards taking from `deck` would give, first the deck's top card and then its supports. A card
 * that needs a support from its own deck gets the card under it.
 * @param {GameState} state @param {Deck} deck @returns {string[]}
 */
export function previewTake(state, deck) {
  return topCard(state, deck) ? drawTake(copy(state), deck) : []
}

/**
 * Takes the top card of `deck`, then the top card of each support deck that card lists.
 * @param {GameState} state @param {Deck} deck @returns {GameState}
 */
export function take(state, deck) {
  const player = activePlayer(state)
  if (mustBoost(player)) throw new Error(`${player.name} has ${player.hand.length} cards in hand and must boost`)
  const next = copy(state)
  const me = next.players[next.current]
  const [main, ...supports] = drawTake(next, deck)
  me.hand.push(main, ...supports)
  next.log.push(`${me.name} took ${cardById(main).name}${supports.length ? `, plus ${supports.map(id => cardById(id).name).join(' and ')}` : ''}`)
  refill(next)
  endTurn(next, true)
  return next
}

/**
 * Boosts cards from hand into the stack. Each pick names a card in hand by its index; a radiator
 * also says which side is up.
 * @param {GameState} state @param {{index: number, heavy?: boolean}[]} picks @returns {GameState}
 */
export function boost(state, picks) {
  const player = activePlayer(state)
  if (!picks.length) throw new Error('Pick at least one card to boost')
  const indexes = new Set(picks.map(p => p.index))
  if (indexes.size !== picks.length || picks.some(p => p.index < 0 || p.index >= player.hand.length)) throw new Error('Those cards are not all in hand')
  const next = copy(state)
  const me = next.players[next.current]
  for (const pick of picks) {
    const id = me.hand[pick.index]
    me.stack.push({uid: `s${next.nextUid++}`, id, heavy: !!cardById(id).radiator && !!pick.heavy})
  }
  me.hand = me.hand.filter((_, i) => !indexes.has(i))
  next.log.push(`${me.name} boosted ${picks.map(p => cardById(player.hand[p.index]).name).join(', ')}`)
  endTurn(next, true)
  return next
}

/**
 * Discards a card from a player's hand (by index) or stack (by uid). This does not use a turn.
 * @param {GameState} state @param {number} playerIndex @param {{hand: number}|{stack: string}} which @returns {GameState}
 */
export function discard(state, playerIndex, which) {
  const next = copy(state)
  const me = next.players[playerIndex]
  if (!me) throw new Error('No such player')
  /** @type {string|undefined} */
  let id
  if ('hand' in which) {
    id = me.hand[which.hand]
    if (id === undefined) throw new Error('That card is not in hand')
    me.hand.splice(which.hand, 1)
    next.log.push(`${me.name} discarded ${cardById(id).name} from hand`)
  } else {
    const i = me.stack.findIndex(en => en.uid === which.stack)
    if (i < 0) throw new Error('That card is not in the stack')
    id = me.stack[i].id
    me.stack.splice(i, 1)
    next.log.push(`${me.name} discarded ${cardById(id).name} from their stack`)
  }
  next.discards[cardById(id).deck].push(id)
  refill(next)
  return next
}

/** The active player launches: their game ends, and the turns they did not use score. @param {GameState} state @returns {GameState} */
export function launch(state) {
  activePlayer(state)
  const next = copy(state)
  const me = next.players[next.current]
  me.launched = true
  next.log.push(`${me.name} launched with ${TURNS - me.turnsTaken} turn${TURNS - me.turnsTaken === 1 ? '' : 's'} to spare`)
  endTurn(next, false)
  return next
}
