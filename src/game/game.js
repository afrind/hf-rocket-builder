// Rocket Builder game state: decks, hands, stacks and turns. Every action takes a state and
// returns a new one, or throws an Error saying why the action is not allowed.
//
// Rules: the white side of each patent card is shuffled into its deck, and the top card of every
// deck is face up. On a turn a player does one of three things: takes the top card of a chosen
// deck, plus the top card of each support deck that card lists; boosts cards from hand into their
// stack, up to 4 mass at once (a heavier card goes up alone); or seeks inspiration, which moves
// every deck's top card to the bottom of its deck. Then they end their turn. A player who starts a
// turn with 4 or more cards in hand must boost. After rounds 1, 3, 5, 7, 9 and 11 an event is
// rolled: a 1 in 3 chance that inspiration strikes on its own and, with the random events option, a
// 1 in 3 chance of budget cuts (after rounds 3 and 5 only) and a 1 in 6 chance of a pad explosion.
// Radiators are boosted light or heavy side up and stay that way. At any time a player may discard
// cards from hand to the bottom of their decks, or decommission cards from their stack back to
// hand. Decks are not reshuffled. A player may launch on their turn, before or after acting, which
// ends their game and scores the turns they did not use. The game ends when every player has
// launched or taken 12 turns.

import cardData from '../stack/cards.json' with {type: 'json'}
import {cardMass} from '../stack/rules.js'
import {TURNS, listNames} from './scoring.js'

/** @typedef {import('../stack/rules.js').Card} Card */
/** @typedef {import('../stack/rules.js').Deck} Deck */
/** @typedef {import('../stack/rules.js').StackCard} StackCard */
/** A boosted card: which card, and for a radiator whether it is heavy side up. @typedef {{uid: string, id: string, heavy: boolean}} StackEntry */
/**
 * `budgetCut` is set when budget cuts have hit the player and they have yet to return a card.
 * @typedef {{name: string, hand: string[], stack: StackEntry[], turnsTaken: number, launched: boolean, budgetCut?: boolean}} Player
 */
/** @typedef {'inspiration'|'budgetCuts'|'padExplosion'|'none'} EventKind */
/** What the event roll after a round brought; `none` when it brought nothing. @typedef {{round: number, kind: EventKind, text: string}} GameEvent */
/** `randomEvents` adds budget cuts and pad explosions to the event roll. @typedef {{randomEvents: boolean}} GameOptions */
/**
 * @typedef {{
 *   players: Player[], decks: Record<Deck, string[]>,
 *   current: number, over: boolean, rng: number, nextUid: number, log: string[],
 *   options: GameOptions, roundsDone: number, events: GameEvent[], acted: boolean
 * }} GameState
 * `roundsDone` is the last round every player still building has finished. `acted` is set once the
 * active player has taken, boosted or sought inspiration, until they end their turn or launch.
 */

export const HAND_LIMIT = 4
/** The most mass one boost can lift. A single card heavier than this can still go up on its own. */
export const BOOST_MASS_LIMIT = 4
/** Rounds after which an event is rolled. */
export const EVENT_ROUNDS = [1, 3, 5, 7, 9, 11]
/** The event roll, like a d6: inspiration on 1–2, budget cuts on 3–4 (after BUDGET_CUTS_ROUNDS only), a pad explosion on 5. */
export const INSPIRATION_CHANCE = 1 / 3
export const BUDGET_CUTS_CHANCE = 1 / 3
export const BUDGET_CUTS_ROUNDS = [3, 5]
export const PAD_EXPLOSION_CHANCE = 1 / 6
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

/** @param {string[]} names 1 to 4 players @param {number} [seed] @param {GameOptions} [options] @returns {GameState} */
export function newGame(names, seed = Date.now(), options = {randomEvents: false}) {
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
    current: 0, over: false, rng, nextUid: 1, log: [], options, roundsDone: 0, events: [], acted: false,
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

/** The face-up top card of a deck, or null when it is empty. @param {GameState} state @param {Deck} deck */
export const topCard = (state, deck) => state.decks[deck][0] ?? null

/** Cards left to draw from a deck. Decks are not reshuffled: one that runs out stays empty until a card is put back. @param {GameState} state @param {Deck} deck */
export const cardsLeft = (state, deck) => state.decks[deck].length

/**
 * Moves a card from a player's hand to the bottom of its deck, as a discard or a budget cut does,
 * and logs it as "Ann <verb> Dumbo to the bottom of the thrusters deck".
 * @param {GameState} state @param {number} playerIndex @param {number} handIndex @param {string} verb
 * @returns {GameState}
 */
function handToDeck(state, playerIndex, handIndex, verb) {
  const next = copy(state)
  const me = next.players[playerIndex]
  if (!me) throw new Error('No such player')
  const id = me.hand[handIndex]
  if (id === undefined) throw new Error('That card is not in hand')
  me.hand.splice(handIndex, 1)
  const deck = cardById(id).deck
  next.decks[deck].push(id)
  next.log.push(`${me.name} ${verb} ${cardById(id).name} to the bottom of the ${DECK_LABEL[deck].toLowerCase()} deck`)
  return next
}

/** The support decks a card sends you to: one per kind of support it needs. @param {Card} card @returns {Deck[]} */
export function supportDecks(card) {
  /** @type {Deck[]} */
  const out = []
  if (card.requires.generator.length) out.push('generator')
  if (card.requires.reactor.length) out.push('reactor')
  if (card.requires.therms > 0) out.push('radiator')
  return out
}

/** Moves play to the next player still building, rolling for an event when a round ends. Mutates `state`. @param {GameState} state */
function passTurn(state) {
  state.acted = false
  const n = state.players.length
  for (let i = 1; i <= n; i++) {
    const next = (state.current + i) % n
    if (!isFinished(state.players[next])) {
      state.current = next
      rollEvents(state)
      return
    }
  }
  state.over = true
}

/** The last round every player still building has finished. @param {GameState} state */
export function roundsComplete(state) {
  const building = state.players.filter(p => !isFinished(p))
  return building.length ? Math.min(...building.map(p => p.turnsTaken)) : TURNS
}

/** Moves every deck's top card to the bottom of its deck. Mutates `state`. @param {GameState} state */
function cycleDecks(state) {
  for (const deck of DECKS) {
    const top = state.decks[deck].shift()
    if (top) state.decks[deck].push(top)
  }
}

/** Records an event in the event list and the log. Mutates `state`. @param {GameState} state @param {number} round @param {EventKind} kind @param {string} text */
function happened(state, round, kind, text) {
  state.events.push({round, kind, text})
  state.log.push(text)
}

/**
 * Budget cuts: every player still building who holds cards must return one of their choice to the
 * bottom of its deck at the start of their next turn (see budgetCut). Mutates `state`.
 * @param {GameState} state @param {number} round
 */
function budgetCuts(state, round) {
  const hit = state.players.filter(p => !isFinished(p) && p.hand.length)
  for (const p of hit) p.budgetCut = true
  happened(state, round, 'budgetCuts', hit.length
    ? `After round ${round}, budget cuts: ${listNames(hit.map(p => p.name))} must ${hit.length > 1 ? 'each ' : ''}return a card from hand to the bottom of its deck`
    : `After round ${round}, budget cuts, but nobody had cards in hand`)
}

/**
 * A pad explosion: the heaviest card in each building player's stack, the one boosted last if
 * several tie, is decommissioned back to their hand (E7). Players who have launched have left the
 * pad. Mutates `state`.
 * @param {GameState} state @param {number} round
 */
function padExplosion(state, round) {
  const losses = []
  for (const p of state.players) {
    if (isFinished(p) || !p.stack.length) continue
    const masses = stackCards(p).map(cardMass)
    const heaviest = Math.max(...masses)
    const i = masses.lastIndexOf(heaviest)
    const [lost] = p.stack.splice(i, 1)
    p.hand.push(lost.id)
    losses.push(`${p.name}'s ${cardById(lost.id).name}`)
  }
  happened(state, round, 'padExplosion', losses.length
    ? `After round ${round}, a pad explosion sent cards back to hand: ${losses.join('; ')}`
    : `After round ${round}, a pad explosion, but every pad was empty`)
}

/**
 * When a round finishes, rolls the event for it (EVENT_ROUNDS only). Mutates `state`.
 * @param {GameState} state
 */
function rollEvents(state) {
  const done = roundsComplete(state)
  for (let round = state.roundsDone + 1; round <= done; round++) {
    if (!EVENT_ROUNDS.includes(round)) continue
    const [x, rng] = random(state.rng)
    state.rng = rng
    const {randomEvents} = state.options
    if (x < INSPIRATION_CHANCE) {
      cycleDecks(state)
      happened(state, round, 'inspiration', `After round ${round}, inspiration struck: every deck's top card went to the bottom`)
    } else if (randomEvents && x < INSPIRATION_CHANCE + BUDGET_CUTS_CHANCE && BUDGET_CUTS_ROUNDS.includes(round)) {
      budgetCuts(state, round)
    } else if (randomEvents && x >= INSPIRATION_CHANCE + BUDGET_CUTS_CHANCE && x < INSPIRATION_CHANCE + BUDGET_CUTS_CHANCE + PAD_EXPLOSION_CHANCE) {
      padExplosion(state, round)
    } else {
      happened(state, round, 'none', `After round ${round}, no event`)
    }
  }
  state.roundsDone = Math.max(state.roundsDone, done)
}

/** Whether a player still owes a card to budget cuts. @param {Player} p */
export const owesBudgetCut = (p) => !!p.budgetCut

/** Throws unless the active player may take, boost or seek inspiration. @param {GameState} state @param {boolean} [boosting] */
function mayAct(state, boosting = false) {
  const player = activePlayer(state)
  if (state.acted) throw new Error(`${player.name} has already acted this turn; end the turn or launch`)
  if (owesBudgetCut(player)) throw new Error(`${player.name} must first return a card to budget cuts`)
  if (!boosting && mustBoost(player)) throw new Error(`${player.name} has ${player.hand.length} cards in hand and must boost`)
}

/**
 * Budget cuts: the active player returns a card from hand to the bottom of its deck. This does not
 * use a turn.
 * @param {GameState} state @param {number} handIndex @returns {GameState}
 */
export function budgetCut(state, handIndex) {
  const player = activePlayer(state)
  if (!owesBudgetCut(player)) throw new Error(`${player.name} does not owe a card to budget cuts`)
  const next = handToDeck(state, state.current, handIndex, 'returned')
  next.players[next.current].budgetCut = false
  return next
}

/** Draws a take from `deck`: its top card, then the top card of each support deck that card lists. Mutates `state`. @param {GameState} state @param {Deck} deck */
function drawTake(state, deck) {
  const main = state.decks[deck].shift()
  if (!main) throw new Error(`The ${DECK_LABEL[deck].toLowerCase()} deck is empty`)
  const cards = [main]
  for (const support of supportDecks(cardById(main))) {
    const card = state.decks[support].shift()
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
  mayAct(state)
  const next = copy(state)
  const me = next.players[next.current]
  const [main, ...supports] = drawTake(next, deck)
  me.hand.push(main, ...supports)
  next.log.push(`${me.name} took ${cardById(main).name}${supports.length ? `, plus ${supports.map(id => cardById(id).name).join(' and ')}` : ''}`)
  next.acted = true
  return next
}

/**
 * The mass a boost would lift: each picked card's mass, with radiators on the side picked.
 * @param {string[]} hand @param {{index: number, heavy?: boolean}[]} picks
 */
export const boostMass = (hand, picks) =>
  picks.reduce((sum, p) => sum + cardMass({uid: '', card: cardById(hand[p.index]), heavy: !!p.heavy}), 0)

/**
 * Boosts cards from hand into the stack. Each pick names a card in hand by its index; a radiator
 * also says which side is up. Together the cards may weigh at most BOOST_MASS_LIMIT, unless a
 * single heavier card goes up alone.
 * @param {GameState} state @param {{index: number, heavy?: boolean}[]} picks @returns {GameState}
 */
export function boost(state, picks) {
  mayAct(state, true)
  const player = activePlayer(state)
  if (!picks.length) throw new Error('Pick at least one card to boost')
  const indexes = new Set(picks.map(p => p.index))
  if (indexes.size !== picks.length || picks.some(p => p.index < 0 || p.index >= player.hand.length)) throw new Error('Those cards are not all in hand')
  const mass = boostMass(player.hand, picks)
  if (picks.length > 1 && mass > BOOST_MASS_LIMIT) throw new Error(`One boost lifts at most ${BOOST_MASS_LIMIT} mass; those cards weigh ${mass}`)
  const next = copy(state)
  const me = next.players[next.current]
  for (const pick of picks) {
    const id = me.hand[pick.index]
    me.stack.push({uid: `s${next.nextUid++}`, id, heavy: !!cardById(id).radiator && !!pick.heavy})
  }
  me.hand = me.hand.filter((_, i) => !indexes.has(i))
  next.log.push(`${me.name} boosted ${picks.map(p => cardById(player.hand[p.index]).name).join(', ')}`)
  next.acted = true
  return next
}

/**
 * Discards a card from a player's hand to the bottom of its deck. This does not use a turn.
 * @param {GameState} state @param {number} playerIndex @param {{hand: number}} which @returns {GameState}
 */
export function discard(state, playerIndex, which) {
  const next = handToDeck(state, playerIndex, which.hand, 'discarded')
  const me = next.players[playerIndex]
  // With nothing left in hand, there is nothing to give up to budget cuts.
  if (!me.hand.length) me.budgetCut = false
  return next
}

/**
 * Decommissions a card from a player's stack back to their hand (E7), for instance to boost a
 * radiator again with its other side up. This does not use a turn.
 * @param {GameState} state @param {number} playerIndex @param {string} uid @returns {GameState}
 */
export function decommission(state, playerIndex, uid) {
  const next = copy(state)
  const me = next.players[playerIndex]
  if (!me) throw new Error('No such player')
  const i = me.stack.findIndex(en => en.uid === uid)
  if (i < 0) throw new Error('That card is not in the stack')
  const [entry] = me.stack.splice(i, 1)
  me.hand.push(entry.id)
  next.log.push(`${me.name} decommissioned ${cardById(entry.id).name} back to hand`)
  return next
}

/** The active player seeks inspiration: every deck's top card goes to the bottom of its deck. @param {GameState} state @returns {GameState} */
export function inspire(state) {
  mayAct(state)
  const next = copy(state)
  cycleDecks(next)
  next.log.push(`${next.players[next.current].name} sought inspiration: every deck's top card went to the bottom`)
  next.acted = true
  return next
}

/** The active player ends their turn after taking, boosting or seeking inspiration. @param {GameState} state @returns {GameState} */
export function endTurn(state) {
  const player = activePlayer(state)
  if (!state.acted) throw new Error(`${player.name} must take, boost or seek inspiration first, or launch`)
  const next = copy(state)
  next.players[next.current].turnsTaken++
  passTurn(next)
  return next
}

/** Turns the active player would have to spare if they launched now. @param {GameState} state */
export const turnsToSpare = (state) => TURNS - state.players[state.current].turnsTaken - (state.acted ? 1 : 0)

/**
 * The active player launches, instead of acting or after it: their game ends, and the turns they
 * did not use score.
 * @param {GameState} state @returns {GameState}
 */
export function launch(state) {
  activePlayer(state)
  const spare = turnsToSpare(state)
  const next = copy(state)
  const me = next.players[next.current]
  if (next.acted) me.turnsTaken++
  me.launched = true
  me.budgetCut = false
  next.log.push(`${me.name} launched with ${spare} turn${spare === 1 ? '' : 's'} to spare`)
  passTurn(next)
  return next
}
