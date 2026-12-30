// Rocket Builder: a pass-and-play card game for 1 to 4 players. Draw patent cards, boost them into
// a stack, and launch the best working rocket within 12 turns. Rules are in game.js, points in
// scoring.js.

import React from 'react'
import ReactDOM from 'react-dom'
import '../stack/stack.css'
import './game.css'
import {DEFAULT_SETTINGS, stackStatus} from '../stack/rules.js'
import {CardFace} from '../stack/cardFace.js'
import {
  DECKS, DECK_LABEL, HAND_LIMIT, newGame, take, boost, discard, launch, mustBoost, isFinished, cardsLeft,
  cardById, stackCards, turnsUnused, topCard, previewTake,
} from './game.js'
import {scoreRocket, SCORING, TURNS, BURNS} from './scoring.js'

const e = React.createElement

/** @typedef {import('./game.js').GameState} GameState */
/** @typedef {import('./game.js').Player} Player */
/** @typedef {import('./scoring.js').RocketScore} RocketScore */

const SAVE_KEY = 'rocket-builder-game'

/** @returns {GameState|null} */
function loadGame() {
  try {
    const saved = window.localStorage.getItem(SAVE_KEY)
    return saved ? JSON.parse(saved) : null
  } catch {
    return null
  }
}

/** @param {Player} p */
const scoreOf = (p) => scoreRocket(stackCards(p), {turnsUnused: turnsUnused(p)})

// --- Setup ---

/** @param {{onStart: (names: string[]) => void}} props */
function Setup({onStart}) {
  const [names, setNames] = React.useState(['Player 1', 'Player 2'])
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
      e('button', {className: 'Primary', onClick: () => onStart(names.map((n, i) => n.trim() || `Player ${i + 1}`))}, 'Start')),
    e(Rules))
}

function Rules() {
  const s = SCORING
  return e('section', {className: 'Panel Rules'},
    e('h2', null, 'How to play'),
    e('ul', null,
      e('li', null, 'Each deck holds the white side of its patent cards, shuffled, with its top card face up.'),
      e('li', null, 'On your turn, either take the top card of any deck, plus the top card of each support deck that card lists, or boost one or more cards from your hand into your stack.'),
      e('li', null, `With ${HAND_LIMIT} or more cards in hand, you must boost.`),
      e('li', null, 'Radiators are boosted light or heavy side up, and stay that way.'),
      e('li', null, 'You can discard cards from your hand or stack at any time.'),
      e('li', null, `The game ends after ${TURNS} turns each. You may launch early instead of taking a turn; your game ends and each unused turn scores ${s.earlyLaunchPerTurn}.`)),
    e('h3', null, 'Scoring'),
    e('p', null, 'Your rocket scores only with an operational thruster that can move, an operational robonaut and an operational refinery. A robonaut with a thrust triangle can be the thruster too.'),
    e('table', {className: 'Lines'}, e('tbody', null,
      e('tr', null, e('td', null, 'Dry mass'), e('td', null, s.dryMass.map(b => `${b.label} ${b.points}`).join(' · '))),
      e('tr', null, e('td', null, `Fuel tanks for ${BURNS} burns`), e('td', null, '0: 6 · 1–3: 4 · 4–8: 2 · more: 0')),
      e('tr', null, e('td', null, 'Lowest rad-hard ≥ 6 − thrust'), e('td', null, `+${s.radHard}`)),
      e('tr', null, e('td', null, 'Net thrust above 5 / above 8'), e('td', null, `+${s.thrustAbove5} / +${s.thrustAbove8}`)),
      e('tr', null, e('td', null, 'Still flies after industrializing'), e('td', null, `+${s.industrialize}`)),
      e('tr', null, e('td', null, 'Operational parachute'), e('td', null, `+${s.parachute}`)),
      e('tr', null, e('td', null, 'Robonaut and refinery share a spectral type'), e('td', null, `+${s.spectral}`)),
      e('tr', null, e('td', null, 'Works in the Neptune zone (no solar)'), e('td', null, `+${s.outerPlanets}`)),
      e('tr', null, e('td', null, `Robonaut ISRU ≤ ${s.goodProspectorMax} / ≥ ${s.poorProspectorMin}`), e('td', null, `+${s.goodProspector} / ${s.poorProspector}`)))))
}

// --- In play ---

/** @param {{game: GameState, scores: RocketScore[]}} props */
function PlayersBar({game, scores}) {
  return e('div', {className: 'Players'},
    game.players.map((p, i) => e('div', {key: i, className: `Player${i === game.current && !game.over ? ' Player--current' : ''}`},
      e('div', {className: 'Player-name'}, p.name),
      e('div', {className: 'Player-turn'}, p.launched ? `Launched (+${turnsUnused(p)})` : isFinished(p) ? 'Done' : `Turn ${p.turnsTaken + 1} of ${TURNS}`),
      e('div', {className: 'Player-counts'}, `${p.hand.length} in hand · ${p.stack.length} in stack`),
      e('div', {className: `Player-score${scores[i].valid ? '' : ' Player-score--none'}`}, scores[i].valid ? `${scores[i].total} pts` : 'no rocket yet'))))
}

/** @param {{score: RocketScore, title: string}} props */
function ScoreCard({score, title}) {
  return e('section', {className: 'Panel ScoreCard'},
    e('h2', null, title, e('span', {className: 'ScoreCard-total'}, score.valid ? `${score.total} pts` : '0 pts')),
    !score.valid && e('p', {className: 'Status Status--no'}, score.reason),
    score.valid && e('table', {className: 'Lines'}, e('tbody', null,
      score.lines.map((l, i) => e('tr', {key: i},
        e('td', null, l.label), e('td', {className: 'ScoreCard-detail'}, l.detail), e('td', {className: 'num'}, l.points > 0 ? `+${l.points}` : String(l.points)))),
      e('tr', {className: 'total'}, e('td', null, 'Total'), e('td', null), e('td', {className: 'num'}, score.total)))))
}

/**
 * @param {{game: GameState, act: (f: (g: GameState) => GameState) => void, score: RocketScore}} props
 */
function Turn({game, act, score}) {
  const me = game.players[game.current]
  /** Hand cards picked for boosting, by index, with the side up for radiators. */
  const [picked, setPicked] = React.useState(/** @type {Map<number, boolean>} */ (new Map()))
  const forced = mustBoost(me)
  const status = stackStatus(stackCards(me), DEFAULT_SETTINGS)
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

  return e('div', {className: 'Turn'},
    e('section', {className: 'Panel'},
      e('h2', null, `${me.name}: turn ${me.turnsTaken + 1} of ${TURNS}`,
        e('button', {onClick: () => act(launch), title: 'End your game now; each unused turn scores a point'}, `Launch now (+${TURNS - me.turnsTaken})`)),
      e('h3', null, 'Take a card'),
      forced && e('p', {className: 'Status Status--afterburn'}, `You have ${me.hand.length} cards in hand, so you must boost this turn.`),
      e('p', {className: 'Status-reason'}, 'Taking a card also takes the top card of each support deck it lists: generator, reactor, or radiator for Therms.'),
      e('div', {className: 'Market'},
        DECKS.map(d => {
          const top = topCard(game, d)
          const supports = previewTake(game, d).slice(1).map(cardById)
          return e('div', {key: d, className: `Market-deck Market-deck--${d}`},
            e('div', {className: 'Market-head'}, e('span', null, DECK_LABEL[d]), e('span', {className: 'Market-count'}, `${cardsLeft(game, d)} left`)),
            top ? e(CardFace, {card: cardById(top)}) : e('p', {className: 'Empty'}, 'Empty'),
            supports.length > 0 && e('div', {className: 'Market-plus', title: 'The support cards you would also take'},
              'plus ', supports.map((c, i) => e(React.Fragment, {key: c.id}, i > 0 && ', ', e('span', {className: `Market-name Market-name--${c.deck}`}, c.name)))),
            e('button', {className: 'Primary', disabled: forced || !top, onClick: () => act(g => take(g, d))}, 'Take'))
        })),
      e('h3', null, `Hand (${me.hand.length})`,
        e('button', {
          className: 'Primary', disabled: picked.size === 0,
          onClick: () => act(g => boost(g, [...picked].map(([index, heavy]) => ({index, heavy})))),
        }, `Boost ${picked.size || ''} selected`)),
      me.hand.length === 0 && e('p', {className: 'Empty'}, 'Your hand is empty.'),
      e('div', {className: 'CardList'},
        me.hand.map((cid, i) => {
          const card = cardById(cid)
          const isPicked = picked.has(i)
          return e('div', {key: `${i}-${cid}`, className: `HandCard${isPicked ? ' HandCard--picked' : ''}`},
            e('div', {className: 'Clickable', onClick: () => togglePick(i), title: 'Select to boost'}, e(CardFace, {card, heavy: !!picked.get(i)})),
            e('div', {className: 'Stack-controls'},
              e('label', null, e('input', {type: 'checkbox', checked: isPicked, onChange: () => togglePick(i)}), ' boost'),
              card.radiator && isPicked && e('span', {className: 'SidePick'},
                e('label', null, e('input', {type: 'radio', name: `side-${i}`, checked: !picked.get(i), onChange: () => setSide(i, false)}), ' light'),
                e('label', null, e('input', {type: 'radio', name: `side-${i}`, checked: !!picked.get(i), onChange: () => setSide(i, true)}), ' heavy')),
              e('span', {style: {flex: 1}}),
              e('button', {onClick: () => { setPicked(new Map()); act(g => discard(g, g.current, {hand: i})) }, title: 'Discard from hand'}, '✕')))
        }))),
    e('div', {className: 'Turn-side'},
      e(ScoreCard, {score, title: 'If the game ended now'}),
      e('section', {className: 'Panel'},
        e('h2', null, `Stack (${me.stack.length})`),
        me.stack.length === 0 && e('p', {className: 'Empty'}, 'Boost cards from your hand to build your rocket.'),
        e('div', {className: 'CardList'},
          stackCards(me).map(sc => {
            const st = status.get(sc.uid)
            return e('div', {key: sc.uid, className: 'Stack-item'},
              e(CardFace, {card: sc.card, heavy: sc.heavy, showOtherOrientation: false}),
              e('div', {className: 'Stack-controls'},
                st && e('span', {className: `Status Status--${st.status}`}, st.status === 'ok' ? '✓ operational' : st.status === 'afterburn' ? '🔥 only while afterburning' : '✗ not operational'),
                roles[sc.uid] && e('span', {className: 'Role'}, roles[sc.uid]),
                e('span', {style: {flex: 1}}),
                e('button', {onClick: () => act(g => discard(g, g.current, {stack: sc.uid})), title: 'Discard from the stack'}, '✕')),
              st && st.reason && e('div', {className: 'Status-reason'}, st.reason))
          })))))
}

/** @param {{game: GameState, scores: RocketScore[]}} props */
function Results({game, scores}) {
  const order = game.players.map((p, i) => i).sort((a, b) => scores[b].total - scores[a].total)
  const best = scores[order[0]].total
  return e('div', {className: 'Results'},
    order.map(i => e('div', {key: i, className: 'Results-player'},
      e(ScoreCard, {score: scores[i], title: `${best > 0 && scores[i].total === best ? '🏆 ' : ''}${game.players[i].name}`}),
      e('div', {className: 'CardList'},
        stackCards(game.players[i]).map(sc => e(CardFace, {key: sc.uid, card: sc.card, heavy: sc.heavy, showAbility: false, showOtherOrientation: false}))))))
}

function App() {
  const [game, setGame] = React.useState(loadGame)
  const [revealed, setRevealed] = React.useState(false)
  const [error, setError] = React.useState(/** @type {string|null} */ (null))

  React.useEffect(() => {
    if (game) window.localStorage.setItem(SAVE_KEY, JSON.stringify(game))
    else window.localStorage.removeItem(SAVE_KEY)
  }, [game])

  const scores = React.useMemo(() => game ? game.players.map(scoreOf) : [], [game])

  /** Applies an action; when the turn passes to someone else, covers the hand until they are ready. @param {(g: GameState) => GameState} f */
  const act = (f) => {
    if (!game) return
    try {
      const next = f(game)
      setError(null)
      if (next.current !== game.current || next.over) setRevealed(false)
      setGame(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const header = e('header', {className: 'App-header'},
    e('h1', null, 'Rocket Builder'),
    e('span', {className: 'muted'}, `Build the best working rocket in ${TURNS} turns.`),
    e('a', {href: './stack.html'}, 'Stack builder'),
    game && e('button', {onClick: () => { if (window.confirm('Abandon this game and start a new one?')) { setGame(null); setRevealed(false) } }}, 'New game'))

  if (!game) return e('div', null, header, e(Setup, {onStart: (names) => { setGame(newGame(names)); setRevealed(names.length === 1) }}))

  const me = game.players[game.current]
  return e('div', null, header,
    e('main', {className: 'Game-main'},
      e(PlayersBar, {game, scores}),
      error && e('p', {className: 'Status Status--no'}, error),
      game.over
        ? e(Results, {game, scores})
        : revealed || game.players.length === 1
          ? e(Turn, {key: `${game.current}-${me.turnsTaken}`, game, act, score: scores[game.current]})
          : e('section', {className: 'Panel Cover'},
            e('h2', null, `${me.name}'s turn`),
            e('p', null, 'Pass the device, then show your hand.'),
            e('button', {className: 'Primary', onClick: () => setRevealed(true)}, `Start ${me.name}'s turn`)),
      game.log.length > 0 && e('section', {className: 'Panel Log'},
        e('h3', null, 'Log'),
        e('ol', {reversed: true}, game.log.slice(-8).reverse().map((line, i) => e('li', {key: i}, line))))))
}

ReactDOM.render(e(App), document.getElementById('main'))
