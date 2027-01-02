// Rocket Builder: a pass-and-play card game for 1 to 4 players. Draw patent cards, boost them into
// a stack, and launch the best working rocket within 12 turns (with the aqua option, whenever you
// are ready). Rules are in game.js, points in scoring.js.

import React from 'react'
import {createRoot} from 'react-dom/client'
import '../stack/stack.css'
import './game.css'
import {plural, signed, ZONES, DEFAULT_SETTINGS} from '../stack/rules.js'
import {CardFace, StatusBadge, TriangleBadge, SupportBadge, ThermBadge, Stat, ThrustChip, ModChip, Trait} from '../stack/cardFace.js'
import {Credits} from '../stack/credits.js'
import {WEIGHT_CLASSES} from '../stack/fuelStrip.js'
import {Icon} from '../stack/icons.js'
import {
  DECKS, DECK_LABEL, HAND_LIMIT, BOOST_MASS_LIMIT, boostMass, newGame, take, boost, discard, decommission, launch, inspire, endTurn, turnsToSpare, mustBoost, isFinished, cardsLeft,
  cardById, stackCards, turnsUnused, topCard, previewTake, roundsComplete, budgetCut, owesBudgetCut,
  AQUA_START, AQUA_SALE, aquaIncome, takeCost, income, sell, fullHandChoices, affordsSupports, supportDecks, cycleRound, spareText, boostProblem,
  EVENT_ROUNDS, INSPIRATION_CHANCE, BUDGET_CUTS_ROUNDS, BUDGET_CUTS_CHANCE, PAD_EXPLOSION_CHANCE,
} from './game.js'
import {scoreRocket, rocketParts, rocketStatus, fuelingRate, SCORING, SCORE_GROUPS, TURNS, AQUA_PAR, BURNS} from './scoring.js'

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

/** Points: "+2", "0" or "−1". @param {number} n */
const pointsText = (n) => n ? signed(n) : '0'

/** @param {GameState} game @param {Player} p */
const scoreOf = (game, p) => scoreRocket(stackCards(p), {turnsUnused: turnsUnused(game, p), aqua: p.aqua, options: game.options})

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
        ` Income ${aquaIncome(withSales)} aqua per turn, ${withSales ? `and sell cards to the bank for ${AQUA_SALE} aqua` : 'without sales'}`)),
      e('button', {className: 'Primary', onClick: () => onStart(names.map((n, i) => n.trim() || `Player ${i + 1}`), {randomEvents, aqua, sales: aqua && sales})}, 'Start')),
    e(Rules, {options: {randomEvents, aqua, sales: aqua && sales}}))
}

/** The weight classes by dry mass, with their thrust bonus. */
function weightClasses() {
  /** @type {{label: string, from: number, to: number, modifier: number}[]} */
  const classes = []
  SCORING.dryMass.forEach((b, i) => {
    const last = classes[classes.length - 1]
    if (last?.label === b.label) last.to = b.max
    else classes.push({label: b.label, from: i === 0 ? 0 : SCORING.dryMass[i - 1].max + 1, to: b.max, modifier: WEIGHT_CLASSES.find(w => w.id === b.label)?.modifier ?? 0})
  })
  return classes
}

/** A thrust triangle for the card key. @param {Partial<import('../stack/rules.js').ThrustTriangle>} t @returns {import('../stack/rules.js').ThrustTriangle} */
const keyThrust = (t) => ({base: 4, fuel: '3', fuelType: 'water', bonusPivots: 0, afterburn: null, push: false, ...t})

/** What each part of a card means, drawn with the same chips the cards use. */
function CardKey() {
  /** @param {string} key @param {React.ReactNode} chips @param {React.ReactNode} text */
  const row = (key, chips, text) => e('tr', {key}, e('td', null, e('div', {className: 'Key-chips'}, chips)), e('td', null, text))
  /** An icon inline in the text. @param {string} name */
  const icon = (name) => e(Icon, {key: name, name})
  return e('table', {className: 'Lines Key'}, e('tbody', null,
    row('provides', [
      ...['⟛', 'e'].map(sym => e(SupportBadge, {key: sym, kind: 'generator', syms: [sym]})),
      ...['X', '∿', '💣'].map(sym => e(SupportBadge, {key: sym, kind: 'reactor', syms: [sym]})),
    ], ['Top left, filled: a support the card provides. Generators (orange): ', icon('⟛'), ' pulsed, ', icon('e'), ' electric. Reactors (purple): ',
      icon('X'), ' exotic, ', icon('∿'), ' stationary, ', icon('💣'), ' burst plasma.']),
    row('needs', e(SupportBadge, {kind: 'reactor', syms: ['∿', '💣'], needs: true}), 'Top right, outlined: a support the card needs, any one of the types shown.'),
    row('therms', [e(ThermBadge, {key: 'needs', value: 2, needs: true, title: 'Needs 2 Therms'}), e(ThermBadge, {key: 'gives', value: 2, title: 'Gives 2 Therms'})],
      'Therms of cooling. Outlined at the top right, the card needs them; filled at the top left, a radiator gives them. A radiator lists its other side under the card.'),
    row('isru', e('span', {className: 'Badge Badge--robonaut Badge--provides'}, e(Icon, {name: 'buggy'}), e('span', {className: 'Badge-value'}, 2)),
      ['A robonaut: how it prospects (', icon('missile'), ' missile, ', icon('raygun'), ' raygun or ', icon('buggy'), ' buggy) and its ISRU.']),
    row('spectral', e('span', {className: 'CardFace-spectral'}, 'S'), 'Spectral type: the kind of asteroid behind the card (C, S, M, V, D or H).'),
    row('stats', [e(Stat, {key: 'mass', icon: 'mass', value: 2, title: 'Mass'}), e(Stat, {key: 'rad', icon: 'rad', value: 4, title: 'Rad-hard'})],
      'Mass, which adds to the rocket\'s dry mass, and rad-hard.'),
    row('thrust', [e(ThrustChip, {key: 'water', thrust: keyThrust({})}), e(ThrustChip, {key: 'dirt', thrust: keyThrust({base: 5, fuel: '1/2', fuelType: 'dirt'})})],
      'Thrust • fuel per burn. Blue burns water; grey burns dirt, which is easier to come by.'),
    row('afterburn', e(ThrustChip, {thrust: keyThrust({base: 6, fuel: '5', afterburn: 1})}),
      'Afterburn: spend that many more fuel steps for +1 thrust and a Therm of cooling on that burn. A thruster that works only while afterburning does not count for scoring.'),
    row('modifier', e(ModChip, {modifier: {thrust: 2, fuel: '1/2'}}), 'Movement modifier: when the card supports the thruster, it adds to thrust and multiplies fuel use.'),
    row('solar', e(Trait, {kind: 'solar'}), `Solar-powered: its thrust falls with distance from the sun, from ${pointsText(ZONES[0].modifier ?? 0)} at ${ZONES[0].label} to ${pointsText(ZONES[ZONES.length - 2].modifier ?? 0)} at ${ZONES[ZONES.length - 2].label}, and it does not work at Neptune. This game scores it at Earth (${pointsText(ZONES.find(z => z.id === DEFAULT_SETTINGS.zone)?.modifier ?? 0)}).`),
    row('other', [e(Trait, {key: 'pivot', kind: 'pivot'}), e(Trait, {key: 'airEater', kind: 'airEater'}), e(ThrustChip, {key: 'push', thrust: keyThrust({base: 3, fuel: '1', push: true})})],
      'Bonus pivot, air-eater and ▶ Powersat push matter in the full game, not here.'),
    row('text', null, 'Card text: the abilities that change how a rocket works are applied for you. The rest are about the map and other players, and do not matter here.')))
}

/** The rules, in tabs, so each part is short. */
const RULE_TABS = /** @type {const} */ (['Turns', 'Rockets', 'Cards', 'Scoring', 'Options'])

/**
 * A small table of bands, such as dry mass ranges over their points: one row per list of cells,
 * with an optional heading cell. `kind` styles a row: muted labels, or bold points.
 * @param {{head?: string, cells: React.ReactNode[], kind?: 'label'|'points'}[]} rows
 */
const miniTable = (rows) => e('table', {className: 'Mini'}, e('tbody', null,
  rows.map((r, i) => e('tr', {key: i, className: r.kind ? `Mini-${r.kind}` : undefined},
    r.head !== undefined && e('th', null, r.head), r.cells.map((c, j) => e('td', {key: j}, c))))))

/**
 * How to play, in tabs so each part is short. The turn and scoring rules follow the options being
 * picked for the game.
 * @param {{options: GameOptions}} props
 */
function Rules({options}) {
  const [tab, setTab] = React.useState(/** @type {typeof RULE_TABS[number]} */ ('Turns'))
  const s = SCORING
  const {aqua, sales, randomEvents} = options
  /** A rule with its subject in bold. @param {string} term @param {React.ReactNode} text */
  const lead = (term, text) => e('li', null, e('b', null, term), ' ', text)
  const odds = (/** @type {number} */ chance) => `1 in ${Math.round(1 / chance)}`
  /** Each band's range: "0–1", and for an open last band "9+". @param {{max: number}[]} bands @param {number} first */
  const ranges = (bands, first) => bands.map((b, i) => {
    const from = i === 0 ? first : bands[i - 1].max + 1
    return b.max === Infinity ? `${from}+` : `${from}–${b.max}`
  })

  const turns = e('ul', null,
    e('li', null, 'Each deck holds the white sides of its patent cards, shuffled, with the top card face up.'),
    e('li', null, 'On your turn, do one of these, then end your turn:',
      e('ul', null,
        lead('Take', `the top card of a deck, plus the top card of each support deck it lists.${aqua
          ? ` It costs ${takeCost(1)} aqua for 1 card and ${takeCost(2)} for 2 or 3; with ${takeCost(1)} aqua you take the top card alone.` : ''}`),
        lead('Boost', aqua ? 'cards from your hand into your stack, paying 1 aqua per mass.'
          : `cards from your hand into your stack, up to ${BOOST_MASS_LIMIT} mass at once. A heavier card goes up alone.`),
        lead('Seek inspiration:', 'every deck\'s top card goes to the bottom.'),
        aqua && lead('Take income:', `gain ${aquaIncome(sales)} aqua.`),
        sales && lead('Sell', `a card from your hand to the bank for ${AQUA_SALE} aqua; it goes to the bottom of its deck.`))),
    e('li', null, `With ${HAND_LIMIT} or more cards in hand, you must boost${fullHandChoices(options)}.`),
    e('li', null, 'Radiators go up light or heavy side up, and stay that way.'),
    e('li', null, 'Any time, you can discard a card from your hand to the bottom of its deck, or decommission a card from your stack back to your hand. Decks are not reshuffled.'),
    e('li', null, 'Undo takes back a boost, discard or decommission during your turn.'),
    e('li', null, `After every other turn, inspiration can strike on its own (${odds(INSPIRATION_CHANCE)}).${randomEvents ? ' The same roll can bring budget cuts or a pad explosion (see Options).' : ''}`),
    aqua
      ? e('li', null, `There is no turn limit: launch when you are ready, before or after acting. Par is ${AQUA_PAR} turns: each turn short of it scores ${s.earlyLaunchPerTurn}, and each turn past it costs ${s.earlyLaunchPerTurn}.`)
      : e('li', null, `The game ends after ${TURNS} turns each. You can launch early, before or after acting; each unused turn scores ${s.earlyLaunchPerTurn}.`))

  const classes = weightClasses()
  const weight = miniTable([
    {head: 'Weight class', cells: classes.map(c => c.label), kind: 'label'},
    {head: 'Dry mass', cells: classes.map(c => `${c.from}–${c.to}`)},
    {head: 'Thrust bonus', cells: classes.map(c => pointsText(c.modifier)), kind: 'points'},
  ])

  const rockets = e('ul', null,
    lead('Your stack is your rocket.', 'Thrusters move it, a robonaut prospects for a site to claim, and a refinery turns the claim into a factory. It scores only when one of each works.'),
    lead('Supports.', 'The outlined icons at a card\'s top right are what it needs: a generator or reactor of one of the types shown, from another card in your stack. Supports can need supports of their own, and one can serve several cards.'),
    lead('Cooling.', 'A thermometer asks for that many Therms, for the card and every support under it together. Radiators cool the whole stack; the heavy side gives more Therms but weighs more.'),
    lead('Operational', 'means everything a card needs is in your stack. Your stack panel marks each card ✓ or ✗ and says what is missing. Refineries and their supports do not need cooling.'),
    lead('Thrust.', e(React.Fragment, null, 'Net thrust is the thruster\'s thrust, plus the wrench modifiers of the supports it uses, plus a bonus for the weight class of your dry mass (every card\'s mass added up). It must be 1 or more to move.', weight)),
    lead('Fuel.', 'Each burn uses the thruster\'s fuel number in fuel steps. A light rocket gets more steps per tank.'),
    lead('Prospecting.', 'A robonaut can prospect a site with at least as much water as its ISRU, so lower is better.'),
    lead('Industrializing', 'builds the factory: the robonaut, the refinery and the generators and reactors they use stay behind, and the rest flies on.'),
    lead('Rad-hard.', 'In the full game, crossing a radiation belt rolls a die minus net thrust, and each card with lower rad-hard is lost. Here it is a bonus instead: if every card\'s rad-hard is at least 6 − net thrust, the rocket would always get through.'))

  const lastUse = s.fuelUse[s.fuelUse.length - 1].max
  /** Each score line's rule and points, by its label on the score card; shown in SCORE_GROUPS order. @type {Record<string, [React.ReactNode, React.ReactNode]>} */
  const scoringRules = {
    'Dry mass': ['Dry mass', miniTable([
      {cells: s.dryMass.map(b => b.label), kind: 'label'},
      {cells: ranges(s.dryMass, 0)},
      {cells: s.dryMass.map(b => pointsText(b.points)), kind: 'points'},
    ])],
    'Net thrust': ['Net thrust', miniTable([
      {cells: ranges(s.thrust, 1)},
      {cells: s.thrust.map(b => pointsText(b.points)), kind: 'points'},
    ])],
    'Fuel use': ['Fuel use: the thruster\'s fuel number per burn, rounded up', miniTable([
      {cells: [...s.fuelUse.map((b, i) => i === 0 ? `0–${b.max}` : `${b.max}`), `${lastUse + 1}+`]},
      {cells: [...s.fuelUse.map(b => pointsText(b.points)), `−${s.fuelUsePenalty} per step`], kind: 'points'},
    ])],
    'Dirt fuel': ['Dirt fuel: the thruster burns dirt', `+${s.dirtFuel}`],
    'Outer-planet ready': ['Outer-planet ready: the thruster works at Neptune, so it is not solar-powered', `+${s.outerPlanets}`],
    'Solar sail': ['Solar sail: one in the stack', `+${s.sail}`],
    'Fueling': [`Fueling: the tanks for ${BURNS} burns${aqua ? ', less the aqua left at launch,' : ''} fill at ${fuelingRate(options)} per turn after you launch`,
      `−${s.earlyLaunchPerTurn} per turn, rounded up`],
    'Early launch': aqua
      ? [`Early or late launch: each turn short of par ${AQUA_PAR}, or past it`, `+${s.earlyLaunchPerTurn} or −${s.earlyLaunchPerTurn} per turn`]
      : [`Early launch: each of the ${TURNS} turns left unused`, `+${s.earlyLaunchPerTurn} per turn`],
    'Robonaut ISRU': ['Robonaut ISRU, after smelters', `${s.prospectingBase} − ISRU`],
    'Raygun or buggy': ['Raygun or buggy: the robonaut is not a missile', `+${s.raygunOrBuggy}`],
    'Same spectral type': ['Same spectral type: the robonaut and refinery share one', `+${s.spectral}`],
    'Flies after industrializing': ['Flies after industrializing: a thruster still works once the robonaut, refinery and their generators and reactors stay behind', `+${s.industrialize}`],
    'Rad-hard': ['Rad-hard: every card\'s rad-hard ≥ 6 − net thrust; sails are immune to belt rolls and do not count', `+${s.radHard}`],
    'Parachute': ['Parachute: an operational card that makes aerobrakes safe', `+${s.parachute}`],
  }
  const scoring = e(React.Fragment, null,
    e('p', null, 'Your rocket scores only with an operational thruster that can move, robonaut and refinery. A robonaut with a thrust triangle can be the thruster too.'),
    e('table', {className: 'Lines Rules-scoring'}, e('tbody', null,
      SCORE_GROUPS.flatMap(g => [
        e('tr', {key: g.name, className: 'head'}, e('td', {colSpan: 2}, g.name)),
        // Late launch shares the Early launch row.
        ...g.labels.filter(l => scoringRules[l]).map(l => e('tr', {key: l}, e('td', null, scoringRules[l][0]), e('td', null, scoringRules[l][1]))),
      ]))),
    e('p', null, 'The rocket is scored on whichever one thruster gives it the best total. Your score card lists every bonus, with why you missed it.'))

  const optionRules = e('ul', null,
    lead('Random events.', `The event roll can also bring budget cuts (${odds(BUDGET_CUTS_CHANCE)}, after turns ${BUDGET_CUTS_ROUNDS.join(' and ')}): each player with cards in hand returns one to the bottom of its deck. Or a pad explosion (${odds(PAD_EXPLOSION_CHANCE)}): the heaviest card in each stack goes back to hand.`),
    lead('Aqua.', `You start with ${AQUA_START} aqua. Taking 1 card costs ${takeCost(1)}, taking 2 or 3 costs ${takeCost(2)}; with ${takeCost(1)} aqua you take the top card alone. Boosting costs 1 aqua per mass, without the ${BOOST_MASS_LIMIT}-mass limit. Instead of acting you can take ${aquaIncome(false)} aqua of income, even with a full hand.`),
    lead('Aqua at launch', `fills fuel tanks for ${BURNS} burns, so fueling after launch takes less time.`),
    lead('Aqua games have no turn limit.', `The game ends when everyone has launched. Par is ${AQUA_PAR} turns rather than ${TURNS}, to allow for gathering aqua and fueling: each turn past it costs ${plural(s.earlyLaunchPerTurn, 'point')}.`),
    lead('Bank sales.', `Income drops to ${aquaIncome(true)}, and instead of acting you can sell a card from your hand for ${AQUA_SALE} aqua. Fueling after launch goes at ${fuelingRate({aqua: true, sales: true})} tanks per turn.`))

  /** @type {Record<typeof RULE_TABS[number], React.ReactNode>} */
  const body = {Turns: turns, Rockets: rockets, Cards: e(CardKey), Scoring: scoring, Options: optionRules}
  return e('section', {className: 'Panel Rules'},
    e('h2', null, 'How to play'),
    e('div', {className: 'Rules-tabs', role: 'tablist'},
      RULE_TABS.map(t => e('button', {key: t, role: 'tab', 'aria-selected': t === tab, className: t === tab ? 'is-active' : '', onClick: () => setTab(t)}, t))),
    e('p', {className: 'Rules-note'}, 'These rules follow the options you pick.'),
    e('div', {role: 'tabpanel'}, body[tab]))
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
      e('div', {className: 'Player-turn'}, p.launched ? `Launched (${pointsText(turnsUnused(game, p))})` : isFinished(game, p) ? 'Done'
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
      SCORE_GROUPS.flatMap(g => {
        const lines = score.lines.filter(l => g.labels.includes(l.label))
        return lines.length ? [
          e('tr', {key: g.name, className: 'head'}, e('td', {colSpan: 3}, g.name)),
          ...lines.map(l => e('tr', {key: l.label, className: l.missed ? 'missed' : '', title: l.missed ? `Missed: worth +${l.possible}` : undefined},
            e('td', null, l.label), e('td', {className: 'ScoreCard-detail'}, l.detail),
            e('td', {className: 'num'}, pointsText(l.missed ? l.possible ?? 0 : l.points)))),
        ] : []
      }),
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
  // The turn the tanks would be full if the player launched now.
  const fueledBy = score.valid ? me.turnsTaken + (acted ? 1 : 0) + score.fuelingTurns : null
  const launchButton = e('button', {
    onClick: () => act(launch),
    title: aqua ? `End your game now; each turn short of par ${AQUA_PAR} scores a point, and each turn past it costs one` : 'End your game now; each unused turn scores a point',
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
      fueledBy !== null && e('p', {className: 'Status-reason'}, score.fuelingTurns
        ? `⛽ Launch now and fueling takes ${plural(score.fuelingTurns, 'turn')}: fueled by turn ${fueledBy}.`
        : `⛽ Launch now and your tanks are already full for ${BURNS} burns.`),
      acted && e('p', {className: 'Status Status--ok'}, `Done for this turn. End your turn, or launch now ${spareText(spare, game.options)}.`),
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
                st && e(StatusBadge, {status: st.status}),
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
    e('span', {className: 'muted'}, 'Build the best working rocket, then launch it.'),
    e('a', {href: './stack.html'}, 'Stack explorer'),
    game && e('button', {onClick: () => { if (window.confirm('Abandon this game and start a new one?')) { setGame(null); setRevealed(false); setBanner([]); setHistory([]) } }}, 'New game'))

  if (!game) return e('div', null, header, e(Setup, {onStart: (names, options) => { setGame(newGame(names, Date.now(), options)); setRevealed(names.length === 1) }}),
    e(Credits, {what: 'Rocket Builder is an unofficial fan game.'},
      e('p', null, 'Rocket Builder\'s game, a race to build the best working rocket, and its scoring are an original design. Its decks, boosting, aqua and events are adapted from High Frontier 4 All.')))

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

createRoot(/** @type {HTMLElement} */ (document.getElementById('main'))).render(e(App))
