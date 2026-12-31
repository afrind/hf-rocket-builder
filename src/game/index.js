// Rocket Builder: a pass-and-play card game for 1 to 4 players. Draw patent cards, boost them into
// a stack, and launch the best working rocket within 12 turns (with the aqua option, whenever you
// are ready). Rules are in game.js, points in scoring.js.

import React from 'react'
import ReactDOM from 'react-dom'
import '../stack/stack.css'
import './game.css'
import {plural} from '../stack/rules.js'
import {CardFace, TriangleBadge} from '../stack/cardFace.js'
import {Icon} from '../stack/icons.js'
import {
  DECKS, DECK_LABEL, HAND_LIMIT, BOOST_MASS_LIMIT, boostMass, newGame, take, boost, discard, decommission, launch, inspire, endTurn, turnsToSpare, mustBoost, isFinished, cardsLeft,
  cardById, stackCards, turnsUnused, topCard, previewTake, roundsComplete, budgetCut, owesBudgetCut,
  AQUA_START, AQUA_SALE, aquaIncome, takeCost, income, sell, fullHandChoices, affordsSupports, supportDecks, cycleRound, spareText, boostProblem,
  EVENT_ROUNDS, INSPIRATION_CHANCE, BUDGET_CUTS_ROUNDS, BUDGET_CUTS_CHANCE, PAD_EXPLOSION_CHANCE,
} from './game.js'
import {scoreRocket, rocketParts, rocketStatus, SCORING, TURNS, BURNS} from './scoring.js'

const e = React.createElement

/** @typedef {import('./game.js').GameState} GameState */
/** @typedef {import('./game.js').Player} Player */
/** @typedef {import('./game.js').GameEvent} GameEvent */
/** @typedef {import('./game.js').GameOptions} GameOptions */
/** @typedef {import('./scoring.js').RocketScore} RocketScore */
/** @typedef {ReturnType<typeof rocketParts>} RocketParts */

const SAVE_KEY = 'rocket-builder-game'

/** @type {Record<import('./game.js').EventKind, string>} */
const EVENT_ICON = {inspiration: '💡', budgetCuts: '💸', padExplosion: '💥', none: '🎲'}

/** @returns {GameState|null} */
function loadGame() {
  try {
    const saved = window.localStorage.getItem(SAVE_KEY)
    if (!saved) return null
    /** @type {GameState} */
    const game = JSON.parse(saved)
    // Games saved by earlier versions. Options first: roundsComplete reads them.
    if (!game.options) game.options = {randomEvents: false, aqua: false}
    if (game.options.aqua === undefined) game.options.aqua = false
    for (const p of game.players) p.aqua ??= 0
    // Events start rolling from the next round.
    const legacy = /** @type {GameState & {inspirations?: number[]}} */ (game)
    if (game.roundsDone === undefined) game.roundsDone = roundsComplete(game)
    if (!game.events) {
      game.events = (legacy.inspirations ?? []).map(round => ({round, kind: /** @type {const} */ ('inspiration'),
        text: `After round ${round}, inspiration struck: every deck's top card went to the bottom`}))
      delete legacy.inspirations
    }
    // Discard piles: their cards go to the bottom of their decks.
    const piles = /** @type {GameState & {discards?: Record<string, string[]>}} */ (game)
    for (const [deck, cards] of Object.entries(piles.discards ?? {})) game.decks[/** @type {import('./game.js').Deck} */ (deck)].push(...cards)
    delete piles.discards
    if (game.acted === undefined) game.acted = false
    return game
  } catch {
    return null
  }
}

/** A turn's number, "3 of 12", or with the aqua option and its open-ended game just "14". @param {GameState} game @param {number} turn */
const turnNumber = (game, turn) => game.options.aqua ? `${turn}` : `${turn} of ${TURNS}`

/** "+2", "0" or "−1", with a true minus sign. @param {number} n */
const pointsText = (n) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'

/** @param {GameState} game @param {Player} p */
const scoreOf = (game, p) => scoreRocket(stackCards(p), {turnsUnused: turnsUnused(p), aqua: game.options.aqua ? p.aqua : undefined})

/** The most drops drawn for a player's aqua; the count says the rest. */
const AQUA_DROPS = 12

/** A player's aqua: a drop for each, and the count. @param {{aqua: number}} props */
function AquaDrops({aqua}) {
  return e('span', {className: 'Aqua', title: `${aqua} aqua`},
    Array.from({length: Math.min(aqua, AQUA_DROPS)}, (_, i) => e(Icon, {key: i, name: 'drop'})),
    e('span', {className: 'Aqua-count'}, `${aqua > AQUA_DROPS ? '… ' : ''}${aqua} aqua`))
}

// --- Setup ---

/** @param {{onStart: (names: string[], options: GameOptions) => void}} props */
function Setup({onStart}) {
  const [names, setNames] = React.useState(['Player 1', 'Player 2'])
  const [randomEvents, setRandomEvents] = React.useState(false)
  const [aqua, setAqua] = React.useState(false)
  const [sales, setSales] = React.useState(false)
  /** @param {number} n */
  const setCount = (n) => setNames(Array.from({length: n}, (_, i) => names[i] ?? `Player ${i + 1}`))
  return e('main', {className: 'Game-setup'},
    e('section', {className: 'Panel'},
      e('h2', null, 'New game'),
      e('div', {className: 'Setup-count'}, 'Players ',
        [1, 2, 3, 4].map(n => e('button', {key: n, className: n === names.length ? 'is-active' : '', onClick: () => setCount(n)}, n))),
      names.map((name, i) => e('input', {
        key: i, className: 'Setup-name', value: name, 'aria-label': `Player ${i + 1} name`,
        onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setNames(names.map((n, j) => j === i ? ev.target.value : n)),
      })),
      e('label', {className: 'Setup-option'},
        e('input', {type: 'checkbox', checked: randomEvents, onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setRandomEvents(ev.target.checked)}),
        ' Random events: budget cuts and pad explosions'),
      e('label', {className: 'Setup-option'},
        e('input', {type: 'checkbox', checked: aqua, onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setAqua(ev.target.checked)}),
        ' Aqua: pay water to take and boost cards'),
      // The two aqua modes: income only, or lower income with bank sales.
      [false, true].map(withSales => e('label', {key: String(withSales), className: `Setup-option Setup-option--sub${aqua ? '' : ' is-disabled'}`},
        e('input', {type: 'radio', name: 'aqua-mode', checked: sales === withSales, disabled: !aqua, onChange: () => setSales(withSales)}),
        ` Income ${aquaIncome(withSales)} aqua a turn, ${withSales ? `and sell cards to the bank for ${AQUA_SALE} aqua` : 'without sales'}`)),
      e('button', {className: 'Primary', onClick: () => onStart(names.map((n, i) => n.trim() || `Player ${i + 1}`), {randomEvents, aqua, sales: aqua && sales})}, 'Start')),
    e(Rules))
}

function Rules() {
  const s = SCORING
  return e('section', {className: 'Panel Rules'},
    e('h2', null, 'How to play'),
    e('ul', null,
      e('li', null, 'Each deck holds the white side of its patent cards, shuffled, with its top card face up.'),
      e('li', null, 'On your turn, do one thing: take the top card of any deck, plus the top card of each support deck that card lists; boost one or more cards from your hand into your stack; or seek inspiration, which moves every deck\'s top card to the bottom of its deck. Then end your turn.'),
      e('li', null, `One boost lifts at most ${BOOST_MASS_LIMIT} mass. A heavier card can go up on its own.`),
      e('li', null, `With ${HAND_LIMIT} or more cards in hand, you must boost.`),
      e('li', null, `With aqua on, you start with ${AQUA_START} aqua. Taking 1 card costs ${takeCost(1)} aqua and taking 2 or 3 costs ${takeCost(2)}; with only ${takeCost(1)} aqua you take the top card alone. `,
        `Boosting costs 1 aqua per mass, without the ${BOOST_MASS_LIMIT}-mass limit. Instead of taking, boosting or seeking inspiration, you can take ${aquaIncome(false)} aqua of income, even with a full hand. `,
        `With bank sales on, income is ${aquaIncome(true)} aqua, and you can instead sell a card from your hand to the bank for ${AQUA_SALE} aqua; it goes to the bottom of its deck. `,
        `Aqua left when you launch counts toward the fuel tanks for ${BURNS} burns. `,
        `There is no turn limit: the game ends when everyone has launched, and each turn past ${TURNS} costs ${plural(s.earlyLaunchPerTurn, 'point')} at launch. The dial and its event rolls go round again.`),
      e('li', null, `After rounds ${EVENT_ROUNDS.join(', ')}, there is a 1 in ${Math.round(1 / INSPIRATION_CHANCE)} chance that inspiration strikes on its own.`),
      e('li', null, `With random events on, the same roll can also bring budget cuts (1 in ${Math.round(1 / BUDGET_CUTS_CHANCE)}, after rounds ${BUDGET_CUTS_ROUNDS.join(' and ')} only): `,
        'each player with cards in hand returns one of their choice to the bottom of its deck at the start of their next turn. ',
        `Or a pad explosion (1 in ${Math.round(1 / PAD_EXPLOSION_CHANCE)}): the heaviest card in each building player's stack goes back to their hand.`),
      e('li', null, 'Radiators are boosted light or heavy side up, and stay that way.'),
      e('li', null, 'At any time you can discard cards from your hand to the bottom of their decks, or decommission cards from your stack back to your hand, for instance to boost a radiator again with its other side up. Decks are not reshuffled: one that runs out stays empty until a card goes back in.'),
      e('li', null, `The game ends after ${TURNS} turns each. You may launch early, before or after acting on your turn; your game ends and each unused turn scores ${s.earlyLaunchPerTurn}.`)),
    e('h3', null, 'Scoring'),
    e('p', null, 'Your rocket scores only with an operational thruster that can move, an operational robonaut and an operational refinery. A robonaut with a thrust triangle can be the thruster too. A refinery is only used to industrialize, so it and its supports need no cooling.'),
    e('table', {className: 'Lines'}, e('tbody', null,
      e('tr', null, e('td', null, 'Dry mass'), e('td', null,
        s.dryMass.map((b, i) => `${i === 0 ? 0 : s.dryMass[i - 1].max + 1}–${b.max} ${b.label}: ${pointsText(b.points)}`).join(' · '))),
      e('tr', null, e('td', null, `Fuel tanks for ${BURNS} burns, less the aqua left at launch`), e('td', null,
        `${s.fuelTanks.map((b, i) => `${i === 0 ? 0 : s.fuelTanks[i - 1].max + 1}–${b.max}: ${pointsText(b.points)}`).join(' · ')} · each tank past ${s.fuelTanks[s.fuelTanks.length - 1].max}: −${s.fuelTankPenalty}`)),
      e('tr', null, e('td', null, 'Lowest rad-hard ≥ 6 − thrust (cards immune to belt rolls do not count)'), e('td', null, `+${s.radHard}`)),
      e('tr', null, e('td', null, 'Net thrust'), e('td', null, s.thrust.map((b, i) => {
        const from = i === 0 ? 1 : s.thrust[i - 1].max + 1
        return `${b.max === Infinity ? `${from}+` : `${from}–${b.max}`}: ${pointsText(b.points)}`
      }).join(' · '))),
      e('tr', null, e('td', null, 'The thruster burns dirt'), e('td', null, `+${s.dirtFuel}`)),
      e('tr', null, e('td', null, 'Still flies after industrializing, on any thruster left (such as a sail), once the cards it does not need are decommissioned'), e('td', null, `+${s.industrialize}`)),
      e('tr', null, e('td', null, 'Operational parachute'), e('td', null, `+${s.parachute}`)),
      e('tr', null, e('td', null, 'A solar sail in the stack'), e('td', null, `+${s.sail}`)),
      e('tr', null, e('td', null, 'Robonaut and refinery share a spectral type'), e('td', null, `+${s.spectral}`)),
      e('tr', null, e('td', null, 'A raygun or buggy robonaut (not a missile)'), e('td', null, `+${s.raygunOrBuggy}`)),
      e('tr', null, e('td', null, 'Works in the Neptune zone (no solar)'), e('td', null, `+${s.outerPlanets}`)),
      e('tr', null, e('td', null, 'Robonaut ISRU (after smelters)'), e('td', null, `${s.prospectingBase} − ISRU: 0 scores +${s.prospectingBase}, 4 scores ${s.prospectingBase - 4}`)))))
}

// --- In play ---

/**
 * The dial's colours, a third of the turns each: blue from turn 11 through turn 2 (10 to 2 o'clock),
 * then yellow for turns 3 to 6 and red for turns 7 to 10.
 */
const DIAL_SEASONS = ['blue', 'yellow', 'red']
const DIAL_SEASON_SHIFT = 2
/** @param {number} turn */
const dialSeason = (turn) => DIAL_SEASONS[Math.floor((turn - 1 + DIAL_SEASON_SHIFT) % TURNS / (TURNS / DIAL_SEASONS.length))]
const DIAL = {outer: 52, inner: 24, disk: 11, eventIcon: 64}

/** A point on the dial, `turns` of the way round clockwise from the top. @param {number} turns @param {number} r */
function dialPoint(turns, r) {
  const a = turns / TURNS * 2 * Math.PI
  return [r * Math.sin(a), -r * Math.cos(a)].map(v => Math.round(v * 100) / 100)
}

/** The middle of one turn's segment, where its number and the red disk go. @param {number} turn */
const dialMid = (turn) => dialPoint(turn - 0.5, (DIAL.outer + DIAL.inner) / 2)

/** The ring segment for one turn, from `turns - 1` to `turns` of the way round. @param {number} turn */
function dialWedge(turn) {
  const [x0, y0] = dialPoint(turn - 1, DIAL.outer), [x1, y1] = dialPoint(turn, DIAL.outer)
  const [x2, y2] = dialPoint(turn, DIAL.inner), [x3, y3] = dialPoint(turn - 1, DIAL.inner)
  return `M${x0} ${y0}A${DIAL.outer} ${DIAL.outer} 0 0 1 ${x1} ${y1}L${x2} ${y2}A${DIAL.inner} ${DIAL.inner} 0 0 0 ${x3} ${y3}Z`
}

/**
 * The turn track: a dial of the game's turns, coloured blue, yellow and red by thirds, with a red
 * disk on the current turn and a line after each round that rolls for an event. An event that
 * happened shows its icon at its line. With the aqua option the game can run past 12 turns; the
 * dial then goes round again, numbered 13 to 24, and so on.
 * @param {{game: GameState}} props
 */
function TurnDial({game}) {
  const now = game.over ? null : game.players[game.current].turnsTaken + 1
  /** The turns before this time round the dial: 0, 12, 24… */
  const last = Math.max(1, now ?? Math.max(...game.players.map(p => p.turnsTaken)))
  const lap = last - cycleRound(last)
  const disk = now ? dialMid(cycleRound(now)) : null
  const odds = [`inspiration 1 in ${Math.round(1 / INSPIRATION_CHANCE)}`]
  return e('svg', {className: 'TurnDial', viewBox: '-72 -72 144 144', role: 'img', 'aria-label': now ? `Turn ${turnNumber(game, now)}` : 'Game over'},
    Array.from({length: TURNS}, (_, i) => i + 1).map(pos => {
      const turn = lap + pos
      const [x, y] = dialMid(pos)
      return e('g', {key: pos, className: `TurnDial-turn TurnDial-turn--${dialSeason(pos)}${!now || turn < now ? ' is-past' : ''}`},
        e('title', null, `Turn ${turn}`),
        e('path', {d: dialWedge(pos)}),
        turn !== now && e('text', {x, y}, turn))
    }),
    EVENT_ROUNDS.map(pos => {
      const round = lap + pos
      const happened = game.events.find(ev => ev.round === round)
      const [x0, y0] = dialPoint(pos, DIAL.inner), [x1, y1] = dialPoint(pos, DIAL.outer + 6)
      const [ix, iy] = dialPoint(pos, DIAL.eventIcon)
      const rolls = game.options.randomEvents
        ? [...odds, ...BUDGET_CUTS_ROUNDS.includes(pos) ? [`budget cuts 1 in ${Math.round(1 / BUDGET_CUTS_CHANCE)}`] : [], `pad explosion 1 in ${Math.round(1 / PAD_EXPLOSION_CHANCE)}`]
        : odds
      // Games saved before empty rolls were recorded have no event for them.
      const what = happened ? happened.text : round <= game.roundsDone ? `After round ${round}, no event` : `After round ${round}, an event roll: ${rolls.join(', ')}`
      return e('g', {key: round, className: 'TurnDial-event'},
        e('title', null, what),
        e('line', {className: 'TurnDial-eventShadow', x1: x0, y1: y0, x2: x1, y2: y1}),
        e('line', {x1: x0, y1: y0, x2: x1, y2: y1}),
        happened && happened.kind !== 'none' && e('text', {className: 'TurnDial-eventIcon', x: ix, y: iy}, EVENT_ICON[happened.kind]))
    }),
    now && disk && e('g', {className: 'TurnDial-disk'},
      e('title', null, `Turn ${turnNumber(game, now)}`),
      e('circle', {cx: disk[0], cy: disk[1], r: DIAL.disk}),
      e('text', {x: disk[0], y: disk[1]}, now)),
    e('text', {className: 'TurnDial-center', x: 0, y: 0}, !now ? 'end' : game.options.aqua ? `turn ${now}` : `${now}/${TURNS}`))
}

/** @param {{game: GameState, scores: RocketScore[]}} props */
function PlayersBar({game, scores}) {
  return e('div', {className: 'Track'}, e(TurnDial, {game}), e('div', {className: 'Players'},
    game.players.map((p, i) => e('div', {key: i, className: `Player${i === game.current && !game.over ? ' Player--current' : ''}`},
      e('div', {className: 'Player-name'}, p.name),
      e('div', {className: 'Player-turn'}, p.launched ? `Launched (${pointsText(turnsUnused(p))})` : isFinished(game, p) ? 'Done'
        : `Turn ${turnNumber(game, p.turnsTaken + 1)}`),
      e('div', {className: 'Player-counts'}, `${p.hand.length} in hand · ${p.stack.length} in stack`),
      game.options.aqua && e('div', null, e(AquaDrops, {aqua: p.aqua})),
      e('div', {className: `Player-score${scores[i].valid ? '' : ' Player-score--none'}`}, scores[i].valid ? `${scores[i].total} pts` : 'no rocket yet')))))
}

/**
 * The rocket at a glance: its dry mass, its thrust triangle, and its robonaut's ISRU and platform,
 * the last two drawn with dotted edges while that card is not operational.
 * @param {{parts: RocketParts}} props
 */
function RocketView({parts}) {
  const {dryMass, thruster, robonaut} = parts
  const notOk = ' (not operational)'
  return e('div', {className: 'RocketView'},
    e('div', {className: 'RocketView-part', title: `Dry mass ${dryMass.mass}: ${dryMass.weightClass} weight class${dryMass.canMove ? '' : '; over 23, too heavy to move'}`},
      e('span', {className: `RocketView-mass${dryMass.canMove ? '' : ' RocketView-mass--heavy'}`}, e(Icon, {name: 'mass'}), dryMass.mass),
      e('div', {className: 'RocketView-name'}, `${dryMass.weightClass} · dry mass`),
      !dryMass.canMove && e('div', {className: 'RocketView-status'}, 'too heavy to move')),
    e('div', {className: 'RocketView-part', title: thruster ? `${thruster.name}${thruster.operational ? '' : notOk}` : 'No thruster in the stack yet'},
      e(TriangleBadge, {tri: thruster?.triangle ?? null, dashed: !thruster?.operational}),
      e('div', {className: 'RocketView-name'}, thruster ? thruster.name : 'No thruster'),
      thruster && !thruster.operational && e('div', {className: 'RocketView-status'}, 'not operational')),
    e('div', {className: 'RocketView-part', title: robonaut ? `${robonaut.name}: ISRU ${robonaut.isru} after smelters, prospects as a ${robonaut.platforms.join(' or ')}${robonaut.operational ? '' : notOk}` : 'No robonaut in the stack yet'},
      e('span', {className: `Badge Badge--robonaut ${robonaut?.operational ? 'Badge--provides' : 'Badge--needs'} RocketView-isru`},
        robonaut ? [...robonaut.platforms.map(p => e(Icon, {key: p, name: p})), e('span', {key: 'isru', className: 'Badge-value'}, robonaut.isru)] : '?'),
      e('div', {className: 'RocketView-name'}, robonaut ? `${robonaut.name} · ${robonaut.platforms.join(' or ')}` : 'No robonaut'),
      robonaut && !robonaut.operational && e('div', {className: 'RocketView-status'}, 'not operational')))
}

/** @param {{score: RocketScore, parts: RocketParts, title: string}} props */
function ScoreCard({score, parts, title}) {
  return e('section', {className: 'Panel ScoreCard'},
    e('h2', null, title, e('span', {className: 'ScoreCard-total'}, score.valid ? `${score.total} pts` : '0 pts')),
    e(RocketView, {parts}),
    !score.valid && e('p', {className: 'Status Status--no'}, score.reason),
    score.valid && e('table', {className: 'Lines'}, e('tbody', null,
      score.lines.map((l, i) => e('tr', {key: i, className: l.missed ? 'missed' : '', title: l.missed ? `Missed: worth +${l.possible}` : undefined},
        e('td', null, l.label), e('td', {className: 'ScoreCard-detail'}, l.detail),
        e('td', {className: 'num'}, pointsText(l.missed ? l.possible ?? 0 : l.points)))),
      e('tr', {className: 'total'}, e('td', null, 'Total'), e('td', null), e('td', {className: 'num'}, score.total)))))
}

/**
 * `undo` is null when there is nothing this turn to undo.
 * @param {{game: GameState, act: (f: (g: GameState) => GameState, undoable?: boolean) => void, undo: (() => void)|null, score: RocketScore, parts: RocketParts}} props
 */
function Turn({game, act, undo, score, parts}) {
  const me = game.players[game.current]
  /** Hand cards picked for boosting, by index, with the side up for radiators. */
  const [picked, setPicked] = React.useState(/** @type {Map<number, boolean>} */ (new Map()))
  const acted = game.acted
  const aqua = game.options.aqua
  const cutting = owesBudgetCut(me)
  const forced = mustBoost(me)
  const spare = turnsToSpare(game)
  const launchButton = e('button', {
    onClick: () => act(launch), title: `End your game now; each unused turn scores a point${aqua ? `, and each turn past ${TURNS} costs one` : ''}`,
  }, `Launch now (${pointsText(spare)})`)
  const endTurnButton = e('button', {className: 'Primary', onClick: () => act(endTurn)}, 'End turn')
  const status = React.useMemo(() => rocketStatus(stackCards(me)), [me])
  /** @type {Record<string, string>} */
  const roles = {}
  if (score.thruster) roles[score.thruster] = 'thruster'
  if (score.robonaut) roles[score.robonaut] = roles[score.robonaut] ? 'thruster + robonaut' : 'robonaut'
  if (score.refinery) roles[score.refinery] = 'refinery'

  /** @param {number} i */
  const togglePick = (i) => {
    const next = new Map(picked)
    if (next.has(i)) next.delete(i)
    else next.set(i, false)
    setPicked(next)
  }
  /** @param {number} i @param {boolean} heavy */
  const setSide = (i, heavy) => setPicked(new Map(picked).set(i, heavy))
  const picks = [...picked].map(([index, heavy]) => ({index, heavy}))
  const mass = boostMass(me.hand, picks)
  const cannotBoost = boostProblem(game, picks)

  return e('div', {className: 'Turn'},
    e('section', {className: 'Panel'},
      e('h2', null, `${me.name}: turn ${turnNumber(game, me.turnsTaken + 1)}`,
        e('span', {className: 'Turn-actions'},
          e('button', {disabled: !undo, onClick: undo ?? undefined, title: 'Take back your last boost, decommission or discard this turn'}, '↶ Undo'),
          acted && endTurnButton, launchButton)),
      aqua && e('div', {className: 'Turn-aqua'}, e(AquaDrops, {aqua: me.aqua}),
        e('span', {className: 'Status-reason'}, `Take 1 card: ${takeCost(1)} · with supports: ${takeCost(2)} · boost: 1 per mass · income: +${aquaIncome(game.options.sales)}` +
          (game.options.sales ? ` · sell a card: +${AQUA_SALE}` : ''))),
      acted && e('p', {className: 'Status Status--ok'}, `Done for this turn. End your turn, or launch now ${spareText(spare)}.`),
      e('h3', null, 'Take a card',
        e('span', {className: 'Turn-actions'},
          aqua && e('button', {
            disabled: acted || cutting, onClick: () => act(income),
            title: `Use your turn to take ${aquaIncome(game.options.sales)} aqua of income; you can do this with a full hand`,
          }, `💧 Income +${aquaIncome(game.options.sales)}`),
          e('button', {
            disabled: acted || forced || cutting, onClick: () => act(inspire),
            title: 'Use your turn to move every deck\'s top card to the bottom of its deck',
          }, '💡 Inspiration'))),
      cutting && e('p', {className: 'Status Status--no'}, '💸 Budget cuts: return a card from your hand to the bottom of its deck before you act.'),
      !acted && !cutting && forced && e('p', {className: 'Status Status--afterburn'},
        `You have ${me.hand.length} cards in hand, so you must boost${fullHandChoices(game.options)} this turn.`),
      e('p', {className: 'Status-reason'}, 'Taking a card also takes the top card of each support deck it lists: generator, reactor, or radiator for Therms.'),
      e('div', {className: 'Market'},
        DECKS.map(d => {
          const top = topCard(game, d)
          const [, ...supportIds] = previewTake(game, d)
          const supports = supportIds.map(cardById)
          const cost = takeCost(1 + supports.length)
          // With 1 aqua, a card that lists supports comes alone.
          const alone = top && me.aqua >= takeCost(1) && !affordsSupports(game) && supportDecks(cardById(top)).length > 0
          return e('div', {key: d, className: `Market-deck Market-deck--${d}`},
            e('div', {className: 'Market-head'}, e('span', null, DECK_LABEL[d]), e('span', {className: 'Market-count'}, `${cardsLeft(game, d)} left`)),
            top ? e(CardFace, {card: cardById(top)}) : e('p', {className: 'Empty'}, 'Empty'),
            supports.length > 0 && e('div', {className: 'Market-plus', title: 'The support cards you would also take'},
              'plus ', supports.map((c, i) => e(React.Fragment, {key: c.id}, i > 0 && ', ', e('span', {className: `Market-name Market-name--${c.deck}`}, c.name)))),
            alone && e('div', {className: 'Market-plus'}, `Its supports cost ${takeCost(2)} aqua, so you would take this card alone.`),
            e('button', {
              className: 'Primary', disabled: acted || forced || cutting || !top || (aqua && me.aqua < cost), onClick: () => act(g => take(g, d)),
            }, aqua && top ? `Take · ${cost} aqua` : 'Take'))
        })),
      e('h3', null, `Hand (${me.hand.length})`,
        acted ? endTurnButton : e('button', {
          className: 'Primary', disabled: picked.size === 0 || !!cannotBoost,
          onClick: () => act(g => boost(g, picks), true),
          title: aqua ? 'Boosting costs 1 aqua per mass' : `One boost lifts at most ${BOOST_MASS_LIMIT} mass; a heavier card can go up on its own`,
        }, !picked.size ? 'Boost selected' : aqua ? `Boost ${picked.size} selected · ${mass} aqua` : `Boost ${picked.size} selected · mass ${mass} of ${BOOST_MASS_LIMIT}`)),
      cannotBoost && e('p', {className: 'Status Status--no'}, `${cannotBoost}.`),
      me.hand.length === 0 && e('p', {className: 'Empty'}, 'Your hand is empty.'),
      e('div', {className: 'CardGrid'},
        me.hand.map((cid, i) => {
          const card = cardById(cid)
          const isPicked = picked.has(i)
          return e('div', {key: `${i}-${cid}`, className: `HandCard${isPicked ? ' HandCard--picked' : ''}`},
            acted || cutting
              ? e(CardFace, {card})
              : e('div', {className: 'Clickable', onClick: () => togglePick(i), title: 'Select to boost'}, e(CardFace, {card, heavy: !!picked.get(i)})),
            e('div', {className: 'Stack-controls'},
              cutting
                ? e('button', {className: 'Primary', onClick: () => act(g => budgetCut(g, i)), title: 'Budget cuts: return this card to the bottom of its deck'}, 'Return to deck')
                : !acted && e('label', null, e('input', {type: 'checkbox', checked: isPicked, onChange: () => togglePick(i)}), ' boost'),
              e('span', {style: {flex: 1}}),
              game.options.sales && !acted && !cutting && e('button', {
                onClick: () => act(g => sell(g, i)), title: `Sell to the bank for ${AQUA_SALE} aqua: this uses your turn, and the card goes to the bottom of its deck`,
              }, `Sell +${AQUA_SALE}`),
              e('button', {onClick: () => act(g => discard(g, g.current, {hand: i}), true), title: 'Discard from hand'}, '✕')),
            card.radiator && isPicked && e('div', {className: 'SidePick'},
              e('label', null, e('input', {type: 'radio', name: `side-${i}`, checked: !picked.get(i), onChange: () => setSide(i, false)}), ' light side'),
              e('label', null, e('input', {type: 'radio', name: `side-${i}`, checked: !!picked.get(i), onChange: () => setSide(i, true)}), ' heavy side')))
        }))),
    e('div', {className: 'Turn-side'},
      e(ScoreCard, {score, parts, title: 'If the game ended now'}),
      e('section', {className: 'Panel'},
        e('h2', null, `Stack (${me.stack.length})`),
        me.stack.length === 0 && e('p', {className: 'Empty'}, 'Boost cards from your hand to build your rocket.'),
        e('div', {className: 'CardGrid CardGrid--fit'},
          stackCards(me).map(sc => {
            const st = status.get(sc.uid)
            return e('div', {key: sc.uid, className: 'Stack-item'},
              e(CardFace, {card: sc.card, heavy: sc.heavy}),
              e('div', {className: 'Stack-controls'},
                st && e('span', {className: `Status Status--${st.status}`}, st.status === 'ok' ? '✓ operational' : st.status === 'afterburn' ? '🔥 only while afterburning' : '✗ not operational'),
                roles[sc.uid] && e('span', {className: 'Role'}, roles[sc.uid]),
                e('span', {style: {flex: 1}}),
                e('button', {
                  disabled: cutting, onClick: () => act(g => decommission(g, g.current, sc.uid), true), 'aria-label': `Return ${sc.card.name} to hand`,
                  title: cutting ? 'Return a card from your hand to budget cuts first' : 'Decommission: return this card to your hand',
                }, '↩')),
              st && st.reason && e('div', {className: 'Status-reason'}, st.reason))
          })))))
}

/** @param {{game: GameState, scores: RocketScore[], parts: RocketParts[]}} props */
function Results({game, scores, parts}) {
  const order = game.players.map((p, i) => i).sort((a, b) => scores[b].total - scores[a].total)
  const best = scores[order[0]].total
  return e('div', {className: 'Results'},
    order.map(i => e('div', {key: i, className: 'Results-player'},
      e(ScoreCard, {score: scores[i], parts: parts[i], title: `${best > 0 && scores[i].total === best ? '🏆 ' : ''}${game.players[i].name}`}),
      e('div', {className: 'CardList'},
        stackCards(game.players[i]).map(sc => e(CardFace, {key: sc.uid, card: sc.card, heavy: sc.heavy, showAbility: false, showOtherOrientation: false}))))))
}

function App() {
  const [game, setGame] = React.useState(loadGame)
  const [revealed, setRevealed] = React.useState(false)
  /** The states before each undoable action since the last final one, latest last. */
  const [history, setHistory] = React.useState(/** @type {GameState[]} */ ([]))
  const [error, setError] = React.useState(/** @type {string|null} */ (null))
  /** The events the last action set off, shown in a banner until the next action. */
  const [banner, setBanner] = React.useState(/** @type {GameEvent[]} */ ([]))

  React.useEffect(() => {
    if (game) window.localStorage.setItem(SAVE_KEY, JSON.stringify(game))
    else window.localStorage.removeItem(SAVE_KEY)
  }, [game])

  const scores = React.useMemo(() => game ? game.players.map(p => scoreOf(game, p)) : [], [game])
  const parts = React.useMemo(() => game ? game.players.map((p, i) => rocketParts(stackCards(p), scores[i])) : [], [game, scores])

  /**
   * Applies an action. When the turn passes to someone else, covers the hand until they are ready;
   * when the action finished a round and set off events, shows them in the banner until the next
   * action. Only boosting, decommissioning and discarding are `undoable`: any other action, such as
   * taking, seeking inspiration, income or a sale, is final, and undo cannot reach back past it, so
   * nobody can take a card or seek inspiration just to see what turns up.
   * @param {(g: GameState) => GameState} f @param {boolean} [undoable]
   */
  const act = (f, undoable = false) => {
    if (!game) return
    try {
      const next = f(game)
      setError(null)
      setBanner(next.events.slice(game.events.length))
      if (next.current !== game.current || next.over) setRevealed(false)
      setHistory(undoable ? [...history, game] : [])
      setGame(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const undo = () => {
    setGame(history[history.length - 1])
    setHistory(history.slice(0, -1))
    setError(null)
    setBanner([])
  }

  const header = e('header', {className: 'App-header'},
    e('h1', null, 'Rocket Builder'),
    e('span', {className: 'muted'}, game?.options.aqua ? 'Build the best working rocket, and launch when you are ready.' : `Build the best working rocket in ${TURNS} turns.`),
    e('a', {href: './stack.html'}, 'Stack builder'),
    game && e('button', {onClick: () => { if (window.confirm('Abandon this game and start a new one?')) { setGame(null); setRevealed(false); setBanner([]); setHistory([]) } }}, 'New game'))

  if (!game) return e('div', null, header, e(Setup, {onStart: (names, options) => { setGame(newGame(names, Date.now(), options)); setRevealed(names.length === 1) }}))

  const me = game.players[game.current]
  return e('div', null, header,
    e('main', {className: 'Game-main'},
      banner.length > 0 && e('div', {className: `Banner Banner--${banner[banner.length - 1].kind}`, role: 'status'},
        e('div', null, banner.map((ev, k) => e('div', {key: k, className: 'Banner-text'}, `${EVENT_ICON[ev.kind]} ${ev.text}`))),
        e('button', {onClick: () => setBanner([]), 'aria-label': 'Dismiss'}, '✕')),
      e(PlayersBar, {game, scores}),
      error && e('p', {className: 'Status Status--no'}, error),
      game.over
        ? e(Results, {game, scores, parts})
        : revealed || game.players.length === 1
          // Keyed by the log, so every action and undo starts the turn's view afresh: picks made
          // before an action could point at different cards after it.
          ? e(Turn, {key: `${game.current}-${me.turnsTaken}-${game.log.length}`, game, act, undo: history.length ? undo : null, score: scores[game.current], parts: parts[game.current]})
          : e('section', {className: 'Panel Cover'},
            e('h2', null, `${me.name}'s turn`),
            e('p', null, 'Pass the device, then show your hand.'),
            e('button', {className: 'Primary', onClick: () => setRevealed(true)}, `Start ${me.name}'s turn`)),
      game.log.length > 0 && e('section', {className: 'Panel Log'},
        e('h3', null, 'Log'),
        e('ol', {reversed: true}, game.log.slice(-8).reverse().map((line, i) => e('li', {key: i}, line))))))
}

ReactDOM.render(e(App), document.getElementById('main'))
