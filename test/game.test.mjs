// Unit tests for Rocket Builder: turns, decks and scoring. Run with `npm test`.

import {test, describe} from 'node:test'
import assert from 'node:assert/strict'

import {
  DECKS, EVENT_ROUNDS, newGame, take, boost, boostMass, discard, decommission, launch, inspire, endTurn, turnsToSpare, spareText, budgetCut, owesBudgetCut, mustBoost, cardsLeft, supportDecks, cardById, turnsUnused, topCard, previewTake,
  income, sell, AQUA_START, isFinished,
} from '../src/game/game.js'
import {scoreRocket, rocketParts, rocketStatus, tanksForBurns, fuelUsePoints, fuelingRate, fuelingTurns, thrustPoints, fliesAfterIndustrializing, parOf, SCORING, SCORE_GROUPS} from '../src/game/scoring.js'
import {stackStatus, DEFAULT_SETTINGS} from '../src/stack/rules.js'
import cardData from '../src/stack/cards.json' with {type: 'json'}

/** @typedef {import('../src/stack/rules.js').StackCard} StackCard */
/** @typedef {import('../src/game/game.js').GameState} GameState */
/** @typedef {import('../src/game/game.js').Deck} Deck */

/** The white side's card id for a name. @param {string} name */
function id(name) {
  const c = cardData.cards.find(c => c.name === name && c.side === 'white')
  if (!c) throw new Error(`no white card named ${name}`)
  return c.id
}

/** Puts the named cards on top of their decks, first name on top. @param {GameState} state @param {...string} names */
function stackDeck(state, ...names) {
  for (const name of [...names].reverse()) {
    const cid = id(name)
    const deck = /** @type {Deck} */ (cardById(cid).deck)
    state.decks[deck] = [cid, ...state.decks[deck].filter(x => x !== cid)]
  }
  return state
}

/** Game options for scoring an aqua game, with and without bank sales. */
const AQUA = {aqua: true}
const SALES = {aqua: true, sales: true}

/** A rocket from card names; `name@heavy` turns a radiator heavy side up. @param {...string} names @returns {StackCard[]} */
function rocket(...names) {
  return names.map((n, i) => {
    const [name, side] = n.split('@')
    return {uid: `r${i}`, card: cardById(id(name)), heavy: side === 'heavy'}
  })
}

describe('decks', () => {
  test('each deck holds the white sides of its cards, shuffled by the seed', () => {
    const g = newGame(['Ann'], 7)
    assert.deepEqual(Object.fromEntries(DECKS.map(d => [d, g.decks[d].length])),
      {thruster: 12, robonaut: 12, refinery: 12, reactor: 12, generator: 17, radiator: 12})
    assert.ok(DECKS.every(d => g.decks[d].every(cid => cardById(cid).side === 'white' && cardById(cid).deck === d)))
    assert.deepEqual(newGame(['Ann'], 7).decks, g.decks)
    assert.notDeepEqual(newGame(['Ann'], 8).decks.thruster, g.decks.thruster)
  })

  test('a card sends you to one support deck per kind of support it needs', () => {
    assert.deepEqual(supportDecks(cardById(id('Dumbo'))), ['reactor'])
    assert.deepEqual(supportDecks(cardById(id('Pebble Bed Fission'))), ['radiator'])
    assert.deepEqual(supportDecks(cardById(id('Blackbody-Pumped Laser'))), ['reactor', 'radiator'])
    assert.deepEqual(supportDecks(cardById(id('Photon Heliogyro'))), [])
  })
})

/**
 * One whole turn for the active player: boost the first card in hand when forced to, otherwise take
 * from `deck`; then end the turn.
 * @param {GameState} g @param {Deck} [deck]
 */
const playTurn = (g, deck = 'refinery') => endTurn(mustBoost(g.players[g.current]) ? boost(g, [{index: 0}]) : take(g, deck))

describe('turns', () => {
  test('taking a card also draws one card from each support deck it lists', () => {
    const g = stackDeck(newGame(['Ann', 'Bo'], 1), 'Dumbo', 'Pebble Bed Fission')
    const next = take(g, 'thruster')
    assert.deepEqual(next.players[0].hand, [id('Dumbo'), id('Pebble Bed Fission')])
    assert.equal(g.players[0].hand.length, 0, 'the old state is unchanged')
  })

  test('after acting, the turn stays open until the player ends it', () => {
    const g = newGame(['Ann', 'Bo'], 1)
    assert.throws(() => endTurn(g), /must act first/)
    const acted = take(g, 'thruster')
    assert.equal(acted.current, 0)
    assert.equal(acted.players[0].turnsTaken, 0)
    assert.throws(() => take(acted, 'robonaut'), /already acted/)
    assert.throws(() => inspire(acted), /already acted/)
    assert.throws(() => boost(acted, [{index: 0}]), /already acted/)
    assert.doesNotThrow(() => discard(acted, 0, {hand: 0}), 'discarding is still allowed')
    const passed = endTurn(acted)
    assert.equal(passed.players[0].turnsTaken, 1)
    assert.equal(passed.current, 1)
    assert.equal(passed.acted, false)
  })

  test('a player can launch after boosting; the boost counts as a turn used', () => {
    let g = newGame(['Ann', 'Bo'], 1)
    g.players[0].hand = [id('Dumbo')]
    assert.equal(turnsToSpare(g), 12)
    g = boost(g, [{index: 0}])
    assert.equal(turnsToSpare(g), 11)
    g = launch(g)
    assert.equal(g.players[0].turnsTaken, 1)
    assert.equal(turnsUnused(g, g.players[0]), 11)
    assert.deepEqual(g.players[0].stack.map(en => en.id), [id('Dumbo')])
    assert.equal(g.current, 1)
    assert.equal(g.acted, false, 'Bo starts a fresh turn')
    assert.match(g.log[g.log.length - 1], /Ann launched with 11 turns to spare/)
  })

  test('a card that needs no supports is drawn alone', () => {
    const next = take(stackDeck(newGame(['Ann'], 1), 'Photon Heliogyro'), 'thruster')
    assert.deepEqual(next.players[0].hand, [id('Photon Heliogyro')])
  })

  test('with 4 or more cards in hand a player must boost', () => {
    const g = newGame(['Ann'], 1)
    g.players[0].hand = [id('Dumbo'), id('Cermet NERVA Fission'), id('CVD Molding'), id('Nuclear Drill')]
    assert.ok(mustBoost(g.players[0]))
    assert.throws(() => take(g, 'thruster'), /must boost/)
    const next = boost(g, [{index: 0}, {index: 1}])
    assert.deepEqual(next.players[0].stack.map(en => en.id), [id('Dumbo'), id('Cermet NERVA Fission')])
    assert.deepEqual(next.players[0].hand, [id('CVD Molding'), id('Nuclear Drill')])
  })

  test('a radiator is boosted light or heavy side up; other cards have no orientation', () => {
    const g = newGame(['Ann'], 1)
    g.players[0].hand = [id('Bubble Membrane'), id('Dumbo')]
    const next = boost(g, [{index: 0, heavy: true}, {index: 1, heavy: true}])
    assert.deepEqual(next.players[0].stack.map(en => en.heavy), [true, false])
  })

  test('one boost lifts at most 4 mass, counting a radiator on the side picked', () => {
    const g = newGame(['Ann'], 1)
    g.players[0].hand = [id('CVD Molding'), id('Nuclear Drill'), id('Bubble Membrane'), id('Hall Effect')]
    assert.equal(boost(g, [{index: 0}, {index: 1}, {index: 2}]).players[0].stack.length, 3, '3 + 1 + 0 is 4')
    assert.equal(boostMass(g.players[0].hand, [{index: 0}, {index: 1}, {index: 2, heavy: true}]), 5)
    assert.throws(() => boost(g, [{index: 0}, {index: 1}, {index: 2, heavy: true}]), /at most 4 mass; those cards weigh 5/)
    assert.throws(() => boost(g, [{index: 0}, {index: 3}]), /weigh 5/)
  })

  test('a card heavier than 4 can go up, but only on its own', () => {
    const g = newGame(['Ann'], 1)
    g.players[0].hand = [id('Project Orion'), id('Dumbo')]
    assert.throws(() => boost(g, [{index: 0}, {index: 1}]), /weigh 6/)
    assert.deepEqual(boost(g, [{index: 0}]).players[0].stack.map(en => en.id), [id('Project Orion')])
  })

  test('discarding does not use a turn; the card goes to the bottom of its deck', () => {
    let g = newGame(['Ann'], 1)
    const before = [...g.decks.thruster]
    g.players[0].hand = [id('Dumbo')]
    g = discard(g, 0, {hand: 0})
    assert.deepEqual(g.decks.thruster, [...before, id('Dumbo')])
    assert.equal(g.players[0].turnsTaken, 0)
    assert.equal(g.current, 0)
    assert.match(g.log[g.log.length - 1], /Ann discarded Dumbo to the bottom of the thrusters deck/)
  })

  test('decommissioning a stack card returns it to hand without using a turn, ready to boost on its other side', () => {
    let g = newGame(['Ann'], 1)
    g.players[0].hand = [id('Bubble Membrane')]
    g = endTurn(boost(g, [{index: 0, heavy: false}]))
    const uid = g.players[0].stack[0].uid
    const turns = g.players[0].turnsTaken
    g = decommission(g, 0, uid)
    assert.deepEqual(g.players[0].stack, [])
    assert.deepEqual(g.players[0].hand, [id('Bubble Membrane')])
    assert.equal(g.players[0].turnsTaken, turns)
    assert.equal(Object.values(g.decks).flat().length, Object.values(newGame(['Ann'], 1).decks).flat().length, 'nothing goes back to a deck')
    g = boost(g, [{index: 0, heavy: true}])
    assert.equal(g.players[0].stack[0].heavy, true)
  })

  test('decommissioning a card that is not in the stack is refused', () => {
    assert.throws(() => decommission(newGame(['Ann'], 1), 0, 'nope'), /not in the stack/)
  })

  test('a deck that runs out stays empty until a card is discarded back into it', () => {
    let g = newGame(['Ann'], 1)
    g.decks.thruster = [id('Dumbo')]
    g = take(g, 'thruster')
    assert.equal(topCard(g, 'thruster'), null)
    assert.equal(cardsLeft(g, 'thruster'), 0)
    g = endTurn(g)
    assert.throws(() => take(g, 'thruster'), /thrusters deck is empty/)
    g = discard(g, 0, {hand: 0})
    assert.equal(topCard(g, 'thruster'), id('Dumbo'))
  })

  test('every deck shows its top card, and the preview lists what taking it gives', () => {
    const g = stackDeck(newGame(['Ann'], 1), 'Dumbo', 'Pebble Bed Fission', 'Bubble Membrane')
    assert.equal(topCard(g, 'thruster'), id('Dumbo'))
    assert.deepEqual(previewTake(g, 'thruster'), [id('Dumbo'), id('Pebble Bed Fission')])
    assert.deepEqual(previewTake(g, 'reactor'), [id('Pebble Bed Fission'), id('Bubble Membrane')])
    assert.deepEqual(take(g, 'thruster').players[0].hand, previewTake(g, 'thruster'))
  })

  test('inspiration moves every deck\'s top card to the bottom and uses the turn', () => {
    const g = newGame(['Ann', 'Bo'], 1)
    const next = endTurn(inspire(g))
    for (const d of DECKS) assert.deepEqual(next.decks[d], [...g.decks[d].slice(1), g.decks[d][0]])
    assert.equal(next.players[0].turnsTaken, 1)
    assert.equal(next.current, 1)
    const full = newGame(['Ann'], 1)
    full.players[0].hand = [id('Dumbo'), id('Cermet NERVA Fission'), id('CVD Molding'), id('Nuclear Drill')]
    assert.throws(() => inspire(full), /must boost/)
  })

  test('inspiration strikes on its own only after odd rounds, about 1 time in 3', () => {
    let struck = 0
    for (let seed = 1; seed <= 300; seed++) {
      let g = newGame(['Ann'], seed)
      for (let turn = 0; turn < 12; turn++) g = playTurn(g)
      assert.deepEqual(g.events.map(ev => ev.round), EVENT_ROUNDS, 'every roll is recorded, once')
      assert.ok(g.events.every(ev => ev.kind === 'inspiration' || ev.kind === 'none'), `seed ${seed}: ${JSON.stringify(g.events)}`)
      struck += g.events.filter(ev => ev.kind === 'inspiration').length
    }
    const rate = struck / (300 * EVENT_ROUNDS.length)
    assert.ok(rate > 0.27 && rate < 0.4, `struck ${rate.toFixed(3)} of the time`)
  })

  test('when inspiration strikes, every deck\'s top card goes to the bottom; otherwise the decks stay put', () => {
    const outcomes = new Set()
    for (let seed = 1; outcomes.size < 2; seed++) {
      const g = stackDeck(newGame(['Ann'], seed), 'CVD Molding')
      const next = endTurn(take(g, 'refinery'))
      const struck = next.events.some(ev => ev.kind === 'inspiration' && ev.round === 1)
      outcomes.add(struck)
      const cycle = (/** @type {string[]} */ d) => struck ? [...d.slice(1), d[0]] : d
      for (const d of DECKS) assert.deepEqual(next.decks[d], cycle(d === 'refinery' ? g.decks[d].slice(1) : g.decks[d]), `seed ${seed} ${d}`)
      assert.equal(next.log.some(l => /inspiration struck/.test(l)), struck)
      if (!struck) assert.deepEqual(next.events, [{round: 1, kind: 'none', text: 'After round 1, no event'}], 'an empty roll is recorded too')
    }
  })

  test('the roll waits until every player still building has finished the round', () => {
    let g = newGame(['Ann', 'Bo', 'Cy'], 5)
    g = playTurn(g)
    g = playTurn(g)
    assert.equal(g.roundsDone, 0)
    g = playTurn(g)
    assert.equal(g.roundsDone, 1)
    const h = launch(playTurn(newGame(['Ann', 'Bo'], 5)))
    assert.equal(h.roundsDone, 1, 'Bo launched, so Ann alone finishes round 1')
  })

  test('with random events, budget cuts come only after rounds 3 and 5, and pad explosions about 1 time in 6', () => {
    /** @type {Record<string, number>} */
    const count = {inspiration: 0, budgetCuts: 0, padExplosion: 0, none: 0}
    const games = 600
    for (let seed = 1; seed <= games; seed++) {
      let g = newGame(['Ann'], seed, {randomEvents: true})
      for (let turn = 0; turn < 12; turn++) {
        if (owesBudgetCut(g.players[0])) g = budgetCut(g, 0)
        g = playTurn(g)
      }
      for (const ev of g.events) count[ev.kind]++
      assert.ok(g.events.filter(ev => ev.kind === 'budgetCuts').every(ev => ev.round === 3 || ev.round === 5))
      assert.deepEqual(g.events.map(ev => ev.round), EVENT_ROUNDS, 'one event per roll, nothing rolled as none')
    }
    const rolls = games * EVENT_ROUNDS.length
    assert.ok(Math.abs(count.inspiration / rolls - 1 / 3) < 0.04, `inspiration ${count.inspiration / rolls}`)
    assert.ok(Math.abs(count.budgetCuts / (games * 2) - 1 / 3) < 0.05, `budget cuts ${count.budgetCuts / (games * 2)}`)
    assert.ok(Math.abs(count.padExplosion / rolls - 1 / 6) < 0.03, `pad explosion ${count.padExplosion / rolls}`)
  })

  test('without the option there are no budget cuts or pad explosions', () => {
    for (let seed = 1; seed <= 100; seed++) {
      let g = newGame(['Ann'], seed)
      for (let turn = 0; turn < 12; turn++) g = playTurn(g)
      assert.ok(g.events.every(ev => ev.kind === 'inspiration' || ev.kind === 'none'))
    }
  })

  /** The first seed whose round-1 event is `kind`, for a game set up by `setup`. @param {string} kind @param {(seed: number) => GameState} setup @param {(g: GameState) => GameState} finishRound */
  function firstSeedWith(kind, setup, finishRound) {
    for (let seed = 1; seed < 500; seed++) {
      const before = setup(seed)
      const after = finishRound(before)
      if (after.events.some(ev => ev.kind === kind && ev.round === 1)) return {before, after}
    }
    throw new Error(`no seed gives ${kind}`)
  }

  test('a pad explosion sends each building player\'s heaviest card back to hand, the last boosted if tied; launched players are safe', () => {
    const entry = (/** @type {string} */ name, /** @type {number} */ i) => ({uid: `x${i}`, id: id(name), heavy: false})
    const {before, after} = firstSeedWith('padExplosion', seed => {
      const g = newGame(['Ann', 'Bo', 'Cy'], seed, {randomEvents: true})
      g.players[0].stack = ['Dumbo', 'Project Orion', 'CVD Molding'].map(entry)
      g.players[1].stack = ['CVD Molding', 'Radioisotope Stirling', 'Dumbo'].map(entry)
      g.players[2].stack = ['Project Orion'].map(entry)
      g.players[2].launched = true
      return g
    }, g => playTurn(playTurn(g)))
    assert.deepEqual(after.players[0].stack.map(en => cardById(en.id).name), ['Dumbo', 'CVD Molding'])
    assert.deepEqual(after.players[1].stack.map(en => cardById(en.id).name), ['CVD Molding', 'Dumbo'], 'mass 3 tie: the later card goes')
    assert.deepEqual(after.players[2].stack, before.players[2].stack, 'Cy launched')
    assert.ok(after.players[0].hand.includes(id('Project Orion')), 'back in Ann\'s hand')
    assert.ok(after.players[1].hand.includes(id('Radioisotope Stirling')), 'back in Bo\'s hand')
    assert.match(after.events[after.events.length - 1].text, /back to hand: Ann's Project Orion; Bo's Radioisotope Stirling/)
  })

  test('budget cuts make each player with cards in hand return one before acting', () => {
    let g = newGame(['Ann'], 1, {randomEvents: true})
    g.players[0].hand = [id('Dumbo'), id('Cermet NERVA Fission')]
    g.players[0].budgetCut = true
    assert.ok(owesBudgetCut(g.players[0]))
    assert.throws(() => take(g, 'refinery'), /budget cuts/)
    assert.throws(() => boost(g, [{index: 0}]), /budget cuts/)
    assert.throws(() => inspire(g), /budget cuts/)
    g = budgetCut(g, 1)
    assert.deepEqual(g.players[0].hand, [id('Dumbo')])
    assert.equal(g.decks.reactor[g.decks.reactor.length - 1], id('Cermet NERVA Fission'), 'to the bottom of its deck')
    assert.equal(g.players[0].turnsTaken, 0, 'returning a card does not use the turn')
    assert.doesNotThrow(() => take(g, 'refinery'))
  })

  test('the budget cuts message reads right for one player or several', () => {
    const cut = (/** @type {string[]} */ names) => {
      for (let seed = 1; seed < 2000; seed++) {
        let g = newGame(names, seed, {randomEvents: true})
        for (let turn = 0; turn < 3 * names.length; turn++) {
          g = playTurn(g, 'robonaut')
        }
        const ev = g.events.find(e => e.kind === 'budgetCuts')
        if (ev) return ev.text
      }
      throw new Error('no budget cuts')
    }
    assert.match(cut(['Alan']), /budget cuts: Alan must return a card/)
    assert.match(cut(['Alan', 'Bo']), /budget cuts: Alan and Bo must each return a card/)
  })

  test('a player who owes budget cuts cannot decommission a card to pay them', () => {
    let g = newGame(['Ann'], 1)
    g.players[0].hand = [id('CVD Molding')]
    g.players[0].stack = [{uid: 's1', id: id('Nuclear Drill'), heavy: false}]
    g.players[0].budgetCut = true
    assert.throws(() => decommission(g, 0, 's1'), /must first return a card from hand to budget cuts/)
    g = budgetCut(g, 0)
    assert.deepEqual(decommission(g, 0, 's1').players[0].hand, [id('Nuclear Drill')], 'once the cut is paid, decommissioning works again')
  })

  test('launching settles budget cuts, so the player is not left owing a card', () => {
    const g = newGame(['Ann', 'Bo'], 1, {randomEvents: true})
    g.players[0].hand = [id('Dumbo')]
    g.players[0].budgetCut = true
    const after = launch(g)
    assert.equal(owesBudgetCut(after.players[0]), false)
    assert.deepEqual(after.players[0].hand, [id('Dumbo')], 'the card stays in hand')
  })

  test('budget cuts pass over players with empty hands, and discarding the last card settles it', () => {
    const g = newGame(['Ann'], 1, {randomEvents: true})
    g.players[0].hand = [id('Dumbo')]
    g.players[0].budgetCut = true
    const after = discard(g, 0, {hand: 0})
    assert.equal(owesBudgetCut(after.players[0]), false)
    assert.doesNotThrow(() => take(after, 'refinery'))
  })

  test('a card that needs a support from its own deck gets the card under it', () => {
    const g = stackDeck(newGame(['Ann'], 1), 'Marx Capacitor Bank', 'Radioisotope Stirling')
    assert.deepEqual(previewTake(g, 'generator'), [id('Marx Capacitor Bank'), id('Radioisotope Stirling')])
  })

  test('the game ends after 12 turns each', () => {
    let g = newGame(['Ann'], 3)
    for (let i = 0; i < 12; i++) {
      assert.equal(g.over, false)
      g = playTurn(g)
    }
    assert.equal(g.over, true)
    assert.throws(() => take(g, 'refinery'), /over/)
  })

  test('launching ends a player\'s game and scores the unused turns; the others play on', () => {
    let g = newGame(['Ann', 'Bo'], 3)
    g = playTurn(g)
    g = playTurn(g)
    g = launch(g)
    assert.equal(turnsUnused(g, g.players[0]), 11)
    assert.equal(g.current, 1)
    g = playTurn(g)
    assert.equal(g.current, 1, 'Bo keeps playing after Ann launches')
    g = launch(g)
    assert.equal(g.over, true)
  })
})

describe('aqua', () => {
  /** A one-player game with the aqua option and the named cards in hand. @param {...string} hand */
  const aquaGame = (...hand) => {
    const g = newGame(['Ann'], 1, {randomEvents: false, aqua: true})
    g.players[0].hand = hand.map(id)
    return g
  }

  test('with the aqua option players start with 6 aqua; without it, none', () => {
    assert.equal(AQUA_START, 6)
    assert.deepEqual(newGame(['Ann', 'Bo'], 1, {randomEvents: false, aqua: true}).players.map(p => p.aqua), [6, 6])
    assert.deepEqual(newGame(['Ann', 'Bo'], 1).players.map(p => p.aqua), [0, 0])
  })

  test('a take costs 1 aqua for a lone card and 2 for a card with supports', () => {
    const lone = take(stackDeck(aquaGame(), 'Photon Heliogyro'), 'thruster')
    assert.equal(lone.players[0].aqua, 5)
    assert.match(lone.log[lone.log.length - 1], /took Photon Heliogyro \(1 aqua\)$/)
    assert.equal(take(stackDeck(aquaGame(), 'Dumbo'), 'thruster').players[0].aqua, 4, 'a card and one support')
    const three = take(stackDeck(aquaGame(), 'Blackbody-Pumped Laser'), 'robonaut')
    assert.equal(three.players[0].hand.length, 3)
    assert.equal(three.players[0].aqua, 4, 'a card and two supports')
  })

  test('with 1 aqua a card with supports comes alone; with none, a take is refused', () => {
    const g = stackDeck(aquaGame(), 'Dumbo')
    g.players[0].aqua = 1
    const reactor = topCard(g, 'reactor')
    assert.deepEqual(previewTake(g, 'thruster'), [id('Dumbo')])
    const next = take(g, 'thruster')
    assert.deepEqual(next.players[0].hand, [id('Dumbo')])
    assert.equal(next.players[0].aqua, 0)
    assert.equal(topCard(next, 'reactor'), reactor, 'the support stays in its deck')
    assert.throws(() => take(next, 'thruster'), /already acted/)
    g.players[0].aqua = 0
    assert.throws(() => take(g, 'thruster'), /Taking 1 card costs 1 aqua; Ann has 0/)
  })

  test('a boost costs 1 aqua per mass, without the 4-mass limit', () => {
    const g = aquaGame('CVD Molding', 'Nuclear Drill', 'Bubble Membrane', 'Project Orion')
    const picks = [{index: 0}, {index: 1}, {index: 2, heavy: true}]
    assert.equal(boostMass(g.players[0].hand, picks), 5)
    const next = boost(g, picks)
    assert.equal(next.players[0].stack.length, 3)
    assert.equal(next.players[0].aqua, 1)
    assert.match(next.log[next.log.length - 1], /Bubble Membrane \(5 aqua\)$/)
    assert.throws(() => boost(g, [{index: 3}, {index: 1}]), /Boosting mass 7 costs 7 aqua; Ann has 6/)
    g.players[0].aqua = 0
    assert.equal(boost(g, [{index: 2}]).players[0].stack.length, 1, 'a light radiator side weighs 0 and goes up free')
  })

  test('income brings 2 aqua and uses the turn, even with a full hand', () => {
    const g = aquaGame('CVD Molding', 'Nuclear Drill', 'Bubble Membrane', 'Project Orion')
    assert.throws(() => take(g, 'thruster'), /must boost or take income/)
    const next = income(g)
    assert.equal(next.players[0].aqua, 8)
    assert.equal(next.acted, true)
    assert.match(next.log[next.log.length - 1], /Ann took 2 aqua of income \(now 8\)$/)
    assert.throws(() => income(next), /already acted/)
    assert.equal(endTurn(next).players[0].turnsTaken, 1)
    assert.throws(() => income(newGame(['Ann'], 1)), /does not use aqua/)
    assert.throws(() => sell(g, 0), /does not have bank sales/)
  })

  test('with bank sales, income is 1 aqua, and selling a card brings 3 and sends it to the bottom of its deck', () => {
    const g = newGame(['Ann'], 1, {randomEvents: false, aqua: true, sales: true})
    g.players[0].hand = ['CVD Molding', 'Nuclear Drill', 'Bubble Membrane', 'Project Orion'].map(id)
    assert.equal(income(g).players[0].aqua, 7)
    assert.throws(() => take(g, 'thruster'), /must boost, sell a card or take income/)
    const sold = sell(g, 1)
    assert.equal(sold.players[0].aqua, 9)
    assert.deepEqual(sold.players[0].hand, ['CVD Molding', 'Bubble Membrane', 'Project Orion'].map(id))
    assert.equal(sold.decks.robonaut[sold.decks.robonaut.length - 1], id('Nuclear Drill'))
    assert.equal(sold.acted, true)
    assert.match(sold.log[sold.log.length - 1], /^Ann sold Nuclear Drill to the bank for 3 aqua \(now 9\); it went to the bottom of the robonauts deck$/)
    assert.throws(() => sell(sold, 0), /already acted/)
    assert.throws(() => sell(g, 9), /not in hand/)
  })

  test('without a turn limit, the game runs past par 16, and its event rolls go round every 12 rounds', () => {
    assert.equal(parOf({aqua: false}), 12)
    assert.equal(parOf({aqua: true}), 16)
    let g = newGame(['Ann'], 3, {randomEvents: false, aqua: true})
    for (let i = 0; i < 14; i++) g = endTurn(income(g))
    assert.equal(g.over, false)
    assert.equal(isFinished(g, g.players[0]), false)
    assert.equal(g.players[0].turnsTaken, 14)
    assert.deepEqual(g.events.map(ev => ev.round), [...EVENT_ROUNDS, 13], 'round 13 rolls like round 1')
    assert.equal(turnsToSpare(g), 2)
    for (let i = 0; i < 4; i++) g = endTurn(income(g))
    assert.equal(turnsToSpare(g), -2)
    g = launch(g)
    assert.equal(g.over, true)
    assert.equal(turnsUnused(g, g.players[0]), -2)
    assert.match(g.log[g.log.length - 1], /Ann launched 2 turns past par$/)
    assert.deepEqual([3, 0, -1].map(n => spareText(n, {randomEvents: false, aqua: true})), ['3 turns short of par', 'on par', '1 turn past par'])
    assert.equal(spareText(3, {randomEvents: false, aqua: false}), 'with 3 turns to spare')
  })

  test('at launch, each turn short of par 16 scores a point and each turn past it costs one', () => {
    const stack = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding')
    const launchLine = (/** @type {number} */ turnsUnused) => scoreRocket(stack, {turnsUnused, options: AQUA}).lines
      .filter(l => /launch/.test(l.label)).map(l => [l.label, l.points, l.detail])
    assert.deepEqual(launchLine(-3), [['Late launch', -3, '3 turns past par 16']])
    assert.deepEqual(launchLine(2), [['Early launch', 2, '2 turns short of par 16']])
    assert.equal(scoreRocket(stack, {turnsUnused: -3, options: AQUA}).total, 8 - 3)
  })

  test('aqua left at launch fills fuel tanks, so fueling takes less time', () => {
    // The example rocket from the scoring tests needs 4 tanks, 2 turns of fueling at 2 per turn.
    const stack = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding')
    const fueling = (/** @type {number|undefined} */ aqua) => {
      const line = scoreRocket(stack, aqua === undefined ? {} : {aqua, options: AQUA}).lines.find(l => l.label === 'Fueling')
      return [line?.points, line?.detail]
    }
    assert.deepEqual(fueling(undefined), [-2, '4 tanks, at 2 per turn: 2 turns'])
    assert.deepEqual(fueling(0), [-2, '4 tanks − 0 aqua on hand = 4, at 2 per turn: 2 turns'])
    assert.deepEqual(fueling(3), [-1, '4 tanks − 3 aqua on hand = 1, at 2 per turn: 1 turn'])
    assert.deepEqual(fueling(9), [0, '4 tanks − 9 aqua on hand = 0'])
  })
})

describe('scoring', () => {
  test('fuel tanks for 3 burns walk the fuel strip up from dry mass', () => {
    assert.equal(tanksForBurns(0, 2), 1, 'dry mass 0 counts as 1; 6 of the 9 steps to mass 2')
    assert.equal(tanksForBurns(3, 0.5), 1, '1½ steps round up to 2, short of mass 4')
    assert.equal(tanksForBurns(13, 5), 15, 'one step per mass above 11')
    assert.equal(tanksForBurns(0, 0), 0, 'sails burn no fuel')
    assert.equal(tanksForBurns(20, 5), 15, 'past the top of the strip, a tank a step')
  })

  test('fuel use scores +3 for 0–1 per burn down to 0 for 4, then −1 per step', () => {
    assert.deepEqual([0, 1, 1.5, 2, 3, 4, 4.5, 5, 8].map(fuelUsePoints), [3, 3, 2, 2, 1, 0, -1, -1, -4])
  })

  test('fueling fills 2 tanks per turn, or 1.5 with bank sales, rounded up to whole turns', () => {
    assert.equal(fuelingRate({aqua: false}), 2)
    assert.equal(fuelingRate({aqua: true, sales: false}), 2)
    assert.equal(fuelingRate({aqua: true, sales: true}), 1.5)
    assert.deepEqual([[0, 2], [11, 2], [12, 2], [3, 1.5], [11, 1.5]].map(([t, r]) => fuelingTurns(t, r)), [0, 6, 6, 2, 8])
  })

  test('a thirsty rocket scores the same launched early or fueled up first', () => {
    const kuck = rocket('Kuck Mosquito', 'Lyman Alpha Trap', 'Supercritical Drying')
    const line = (/** @type {import('../src/game/scoring.js').RocketScore} */ s, /** @type {string} */ label) => s.lines.find(l => l.label === label)
    // Launched 7 turns short of par with 1 aqua, it needs 12 tanks: 11 more fill in 6 turns.
    const early = scoreRocket(kuck, {turnsUnused: 7, aqua: 1, options: AQUA})
    assert.equal(line(early, 'Fuel use')?.points, -4)
    assert.equal(line(early, 'Fuel use')?.detail, '8 per burn')
    assert.equal(line(early, 'Fueling')?.points, -6)
    assert.equal(line(early, 'Fueling')?.detail, '12 tanks − 1 aqua on hand = 11, at 2 per turn: 6 turns')
    assert.equal(early.fuelingTurns, 6)
    const fueled = scoreRocket(kuck, {turnsUnused: 1, aqua: 13, options: AQUA})
    assert.equal(line(fueled, 'Fueling')?.points, 0)
    assert.equal(fueled.total, early.total)
    // With bank sales fueling is slower; without aqua every tank is still to fill.
    assert.equal(scoreRocket(kuck, {turnsUnused: 7, aqua: 1, options: SALES}).total, early.total - 2)
    assert.equal(line(scoreRocket(kuck, {turnsUnused: 7}), 'Fueling')?.detail, '12 tanks, at 2 per turn: 6 turns')
  })

  test('an efficient rocket beats a thirsty one fueled by the same turn', () => {
    const kuck = scoreRocket(rocket('Kuck Mosquito', 'Lyman Alpha Trap', 'Supercritical Drying'), {turnsUnused: 1, aqua: 13, options: AQUA})
    const resistojet = scoreRocket(rocket('CVD Molding', 'Tungsten Resistojet', 'Magnetoshell Plasma Parachute'), {turnsUnused: 1, aqua: 13, options: AQUA})
    assert.ok(resistojet.total > kuck.total, `${resistojet.total} > ${kuck.total}`)
  })

  test('a rocket without a robonaut or refinery scores nothing', () => {
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill'))
    assert.equal(s.valid, false)
    assert.match(s.reason ?? '', /refinery/)
  })

  test('a working rocket scores its dry mass, fuel and bonuses', () => {
    // Dry mass 5 (scout). Plug nozzle 4 + Cermet 3 = net 7 (+3); it uses 3 fuel per burn (+1), and
    // 3 burns need 4 tanks, 2 turns of fueling (−2). Lowest rad-hard 5 ≥ 6 − 7; no solar, so it
    // works at Neptune. Nuclear Drill as the thruster (net 8, also +3, but 4 fuel per burn for 0 and
    // 6 tanks for −3) scores less, so the plug nozzle is kept.
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'))
    assert.equal(s.valid, true)
    assert.deepEqual(s.lines.filter(l => !l.missed).map(l => [l.label, l.points]), [
      ['Dry mass', 3], ['Net thrust', 3], ['Fuel use', 1], ['Outer-planet ready', 1], ['Fueling', -2], ['Robonaut ISRU', 0], ['Rad-hard', 2],
    ])
    assert.equal(s.total, 8)
  })

  test('every score line belongs to a group, and the lines come in group order', () => {
    const order = SCORE_GROUPS.flatMap(g => g.labels)
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Photon Kite Sail'), {turnsUnused: -2, aqua: 3, options: AQUA})
    const at = s.lines.map(l => order.indexOf(l.label))
    assert.ok(at.every(i => i >= 0), JSON.stringify(s.lines.map(l => l.label)))
    assert.deepEqual(at, [...at].sort((a, b) => a - b))
  })

  test('the rocket view shows the thruster and robonaut the score uses', () => {
    const stack = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding')
    const {thruster, robonaut} = rocketParts(stack, scoreRocket(stack))
    assert.deepEqual([thruster?.name, thruster?.triangle.net, thruster?.triangle.fuel, thruster?.operational], ['Monoatomic Plug Nozzle', 7, '3', true],
      'the plug nozzle, not the higher-thrust Nuclear Drill the score passed over')
    assert.deepEqual(robonaut, {uid: 'r2', name: 'Nuclear Drill', platforms: ['missile'], isru: 3, operational: true})
  })

  test('before the rocket works, the view shows the best parts so far, operational ones first', () => {
    const bare = rocket('Hall Effect', 'Rock Splitter')
    const parts = rocketParts(bare, scoreRocket(bare))
    assert.deepEqual(parts.thruster?.triangle, {net: 4, fuel: '2', fuelType: 'water', afterburn: null, afterburnUsed: false, solar: false, push: true},
      'unsupported: base 3 plus 1 for its weight class (dry mass 2)')
    assert.equal(parts.thruster?.operational, false)
    assert.deepEqual([parts.robonaut?.platforms, parts.robonaut?.isru, parts.robonaut?.operational], [['buggy'], 4, false])
    const mixed = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'Free Electron Laser')
    assert.equal(rocketParts(mixed, scoreRocket(mixed)).robonaut?.name, 'Nuclear Drill', 'operational ISRU 3 over unsupported ISRU 1')
    assert.deepEqual(rocketParts([], scoreRocket([])), {dryMass: {mass: 0, weightClass: 'Wisp', canMove: true}, thruster: null, robonaut: null})
    assert.deepEqual(rocketParts(bare, scoreRocket(bare)).dryMass, {mass: 2, weightClass: 'Probe', canMove: true})
  })

  test('dry mass 10 still scores +1; from 11, where a tank buys only one fuel step, it scores 0', () => {
    const ten = ['Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Radioisotope Stirling', 'Atomic Layer Deposition']
    assert.deepEqual(scoreRocket(rocket(...ten)).lines[0], {label: 'Dry mass', points: 1, detail: '10 (transport)'})
    assert.deepEqual(scoreRocket(rocket(...ten, 'Bubble Membrane@heavy')).lines[0], {label: 'Dry mass', points: 0, detail: '11 (transport)'})
  })

  test('cards immune to belt rolls do not count toward the lowest rad-hard', () => {
    // Photon Heliogyro is rad-hard 1, but immune to belt rolls (H10); the rest are 5 or more.
    const s = scoreRocket(rocket('Photon Heliogyro', 'Flywheel Tractor', 'CVD Molding', 'Magnetoshell Plasma Parachute'))
    assert.equal(s.thruster, 'r0')
    assert.deepEqual(s.lines.find(l => l.label === 'Rad-hard'),
      {label: 'Rad-hard', points: SCORING.radHard, detail: 'lowest 5 ≥ 6 − thrust 1; Photon Heliogyro is immune to belt rolls'})
  })

  test('thrust scores on a ladder: −1 for 1–2, 0 for 3–4, +2 for 5–6, +3 for 7–8, +4 from 9', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 15].map(thrustPoints), [-1, -1, 0, 0, 2, 2, 3, 3, 4, 4])
  })

  test('a dirt-burning thruster scores +1; a water one lists it as missed', () => {
    // Flywheel Tractor does not thrust, so Mass Driver is the thruster.
    const dirt = scoreRocket(rocket('Mass Driver', 'Flywheel Compulsator', 'Cermet NERVA Fission', 'Flywheel Tractor', 'CVD Molding'))
    assert.deepEqual(dirt.lines.find(l => l.label === 'Dirt fuel'), {label: 'Dirt fuel', points: SCORING.dirtFuel, detail: 'Mass Driver burns dirt'})
    const water = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'))
    assert.deepEqual(water.lines.find(l => l.label === 'Dirt fuel'),
      {label: 'Dirt fuel', points: 0, possible: SCORING.dirtFuel, detail: 'Monoatomic Plug Nozzle burns water', missed: true})
  })

  test('among robonauts, the lowest ISRU comes first, then buggy, raygun, missile', () => {
    // Three ISRU 3 robonauts on one generator, none sharing the refinery's spectral type. The raygun
    // and the buggy give the same total, one more than the missile; the buggy is kept, though it
    // comes last in the stack.
    const tie = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Radioisotope Stirling', 'Atomic Layer Deposition',
      'Tungsten Resistojet', 'Phase-Locked Diode Laser', 'Flywheel Tractor')
    const s = scoreRocket(tie)
    assert.equal(s.valid, true)
    assert.equal(rocketParts(tie, s).robonaut?.name, 'Flywheel Tractor')
    // Before the rocket works: unsupported robonauts are ranked the same way.
    const loose = rocket('Nuclear Drill', 'Phase-Locked Diode Laser', 'Flywheel Tractor')
    assert.equal(rocketParts(loose, scoreRocket(loose)).robonaut?.name, 'Flywheel Tractor', 'buggy before raygun before missile')
    const lower = rocket('Flywheel Tractor', 'MET Steamer')
    assert.equal(rocketParts(lower, scoreRocket(lower)).robonaut?.name, 'MET Steamer', 'a missile with ISRU 2 beats a buggy with ISRU 3')
  })

  test('a raygun or buggy robonaut scores +1; a missile lists it as missed', () => {
    const line = (/** @type {string} */ robonaut) => scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Radioisotope Stirling',
      'Atomic Layer Deposition', robonaut)).lines.find(l => l.label === 'Raygun or buggy')
    assert.deepEqual(line('Flywheel Tractor'), {label: 'Raygun or buggy', points: SCORING.raygunOrBuggy, detail: 'Flywheel Tractor is a buggy'})
    assert.deepEqual(line('Phase-Locked Diode Laser'), {label: 'Raygun or buggy', points: SCORING.raygunOrBuggy, detail: 'Phase-Locked Diode Laser is a raygun'})
    assert.deepEqual(line('Tungsten Resistojet'),
      {label: 'Raygun or buggy', points: 0, possible: SCORING.raygunOrBuggy, detail: 'Tungsten Resistojet is a missile', missed: true})
  })

  test('missed bonuses are listed with why, and score nothing', () => {
    // A game played to the end: net thrust 3, and four cards in the stack are rad-hard 2.
    const s = scoreRocket(rocket('Blackbody-Pumped Laser', 'Monoatomic Plug Nozzle', 'Metallic Hydrogen', 'Ti / K Heat Pipe',
      'Rubbia Thin Film Fission Hohlraum', 'Atomic Layer Deposition', 'Photon Tether Rectenna', 'Qu Tube@heavy'))
    const missed = Object.fromEntries(s.lines.filter(l => l.missed).map(l => [l.label, l]))
    assert.match(missed['Rad-hard'].detail, /lowest 2 \(Metallic Hydrogen, Atomic Layer Deposition, Photon Tether Rectenna and Qu Tube\) is under 6 − thrust 3 = 3/)
    const thrust = s.lines.find(l => l.label === 'Net thrust')
    assert.match(thrust?.detail ?? '', /^net 3: base 4, .*Transport −1$/)
    assert.equal(thrust?.points, 0)
    assert.equal(missed['Rad-hard'].possible, SCORING.radHard)
    assert.ok(Object.values(missed).every(l => l.points === 0))
    assert.equal(s.total, s.lines.reduce((sum, l) => sum + l.points, 0))
  })

  test('the rocket flies after industrializing only if the robonaut can use a reactor the thruster does not', () => {
    const shared = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding')
    assert.equal(fliesAfterIndustrializing(shared, 'r0', 'r2', 'r3').flies, false, 'the only ∿ reactor leaves with the drill')
    const spare = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Pebble Bed Fission', 'Bubble Membrane')
    assert.equal(fliesAfterIndustrializing(spare, 'r0', 'r2', 'r3').flies, true, 'the drill takes one reactor and leaves the other')
    assert.ok(scoreRocket(spare).lines.some(l => l.label === 'Flies after industrializing' && !l.missed && l.points === SCORING.industrialize))
  })

  test('the industrializing line names the cards that leave and what stops working', () => {
    // Radioisotope Stirling powers the robonaut and refinery, so it leaves with them; the
    // refrigerator needs it too, so Pebble Bed Fission loses its Therm.
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Tungsten Resistojet', 'Radioisotope Stirling',
      'Foamglass Sintering', 'Magnetocaloric Refrigerator'))
    const line = s.lines.find(l => l.label === 'Flies after industrializing')
    assert.equal(line?.missed, true)
    assert.equal(line?.detail, 'Without Tungsten Resistojet, Foamglass Sintering and Radioisotope Stirling, Magnetocaloric Refrigerator stops working too, '
      + 'and Monoatomic Plug Nozzle works only while afterburning')
    assert.equal(s.total, 4)
    const shared = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'))
    assert.match(shared.lines.find(l => l.label === 'Flies after industrializing')?.detail ?? '',
      /^Without Nuclear Drill, CVD Molding and Cermet NERVA Fission, Monoatomic Plug Nozzle stops working: it needs a ∿ reactor/)
    const spare = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Pebble Bed Fission', 'Bubble Membrane'))
    assert.match(spare.lines.find(l => l.label === 'Flies after industrializing')?.detail ?? '', /^Monoatomic Plug Nozzle still works without Nuclear Drill, CVD Molding and /)
  })

  test('a thrusting robonaut cannot fly after it is industrialized', () => {
    const s = rocket('Nuclear Drill', 'Cermet NERVA Fission', 'CVD Molding')
    assert.deepEqual(fliesAfterIndustrializing(s, 'r0', 'r0', 'r2'), {flies: false, detail: 'Nuclear Drill is also the robonaut, so it stays behind'})
  })

  test('another thruster left behind after industrializing, such as a sail, keeps the rocket flying', () => {
    // A reported stack: Nuclear Drill thrusts and prospects, so it stays behind. Without it, the
    // refinery and their supports, the heliogyro is left at wisp weight with net thrust 2, and it
    // does not need the radiator.
    const s = rocket('Photon Heliogyro', 'Nuclear Drill', 'Rubbia Thin Film Fission Hohlraum', 'AMTEC Thermoelectric', 'Magma Electrolysis', 'Qu Tube')
    assert.deepEqual(fliesAfterIndustrializing(s, 'r1', 'r1', 'r4'), {flies: true,
      detail: 'Nuclear Drill stays behind as the robonaut, but Photon Heliogyro still flies without Nuclear Drill, Magma Electrolysis, Rubbia Thin Film Fission Hohlraum and AMTEC Thermoelectric (net thrust 2), with Qu Tube decommissioned too'})
    const score = scoreRocket(s)
    assert.equal(score.valid, true)
    assert.ok(score.lines.some(l => l.label === 'Flies after industrializing' && !l.missed), JSON.stringify(score.lines))
  })

  test('after industrializing, the cards the flying thruster does not need are decommissioned, so they do not weigh it down', () => {
    // Hall Effect loses Cascade Photovoltaic with the robonaut and refinery. Left aboard with the
    // reactor, its mass 2 would make dry mass 5 (scout), and the sail could only coast.
    const s = rocket('Photon Kite Sail', 'Hall Effect', 'Flywheel Tractor', 'Atomic Layer Deposition', 'Cascade Photovoltaic', 'D-T Fusion Tokamak')
    assert.deepEqual(fliesAfterIndustrializing(s, 'r1', 'r2', 'r3'), {flies: true,
      detail: 'Hall Effect stops working, but Photon Kite Sail still flies without Flywheel Tractor, Atomic Layer Deposition and Cascade Photovoltaic (net thrust 2), with D-T Fusion Tokamak and Hall Effect decommissioned too'})
  })

  test('a radiator the flying thruster still needs stays aboard; a spare one is decommissioned', () => {
    // Pebble Bed Fission needs cooling: Mo / Li Heat Pipe (mass 1) gives enough, so the heavy-side Qu Tube (mass 4) goes.
    const s = rocket('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Qu Tube@heavy', 'Mo / Li Heat Pipe', 'Nuclear Drill', 'Cermet NERVA Fission', 'CVD Molding')
    assert.deepEqual(fliesAfterIndustrializing(s, 'r0', 'r4', 'r6'), {flies: true,
      detail: 'Monoatomic Plug Nozzle still works without Nuclear Drill, CVD Molding and Cermet NERVA Fission (net thrust 9), with Qu Tube decommissioned too'})
  })

  test('when the thrusting robonaut stays behind, the line names the thrusters that cannot fly without it', () => {
    // Dumbo needs Cermet, which leaves with the drill.
    const s = rocket('Nuclear Drill', 'Cermet NERVA Fission', 'CVD Molding', 'Dumbo')
    assert.deepEqual(fliesAfterIndustrializing(s, 'r0', 'r0', 'r2'),
      {flies: false, detail: 'Nuclear Drill is also the robonaut, so it stays behind, and Dumbo cannot fly without CVD Molding and Cermet NERVA Fission'})
  })

  test('a refinery needs no cooling, and nor do the supports it uses', () => {
    // Magma Electrolysis needs AMTEC, which needs a reactor: 2 Therms, and Qu Tube gives only 1.
    const s = rocket('Photon Heliogyro', 'Nuclear Drill', 'Rubbia Thin Film Fission Hohlraum', 'AMTEC Thermoelectric', 'Magma Electrolysis', 'Qu Tube')
    const engine = stackStatus(s, DEFAULT_SETTINGS)
    assert.deepEqual([engine.get('r3')?.status, engine.get('r4')?.status], ['industry', 'industry'], 'by J3 both are short of Therms')
    const game = rocketStatus(s)
    assert.deepEqual(game.get('r4'), {status: 'ok', reason: 'Short of Therms, which industrializing does not need (J2d)'})
    assert.deepEqual(game.get('r3'), {status: 'ok', reason: 'Operational only while Magma Electrolysis industrializes (J2d)'})
    assert.equal(scoreRocket(s).refinery, 'r4')
  })

  test('a refinery still needs every support in the stack', () => {
    const s = rocket('Nuclear Drill', 'Cermet NERVA Fission', 'Magma Electrolysis')
    assert.equal(rocketStatus(s).get('r2')?.status, 'no')
    assert.match(scoreRocket(s).reason ?? '', /refinery/)
  })

  test('a robonaut whose only support cannot support industry cannot industrialize, and the line says so', () => {
    // Magnetoshell Plasma Parachute is Rock Splitter's only generator, and it cannot support industry.
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Rock Splitter', 'CVD Molding', 'Magnetoshell Plasma Parachute'))
    assert.deepEqual(s.lines.find(l => l.label === 'Flies after industrializing'), {label: 'Flies after industrializing', points: 0, possible: SCORING.industrialize,
      detail: 'Rock Splitter cannot industrialize: Magnetoshell Plasma Parachute cannot support industry', missed: true})
  })

  test('same spectral type, prospecting, a parachute and an early launch', () => {
    const same = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Tungsten Resistojet', 'CVD Molding', 'Radioisotope Stirling'))
    assert.ok(same.lines.some(l => l.label === 'Same spectral type' && !l.missed), JSON.stringify(same.lines))
    const poor = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Rock Splitter', 'CVD Molding', 'Radioisotope Stirling'))
    assert.ok(poor.lines.some(l => l.label === 'Robonaut ISRU' && l.points === -1), 'Rock Splitter, ISRU 4: ' + JSON.stringify(poor.lines))
    const chute = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Magnetoshell Plasma Parachute'))
    assert.ok(chute.lines.some(l => l.label === 'Parachute' && !l.missed), JSON.stringify(chute.lines))
    const early = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'), {turnsUnused: 3})
    assert.equal(early.total, 8 + 3)
    const sail = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Photon Kite Sail'))
    assert.ok(sail.lines.some(l => l.label === 'Solar sail' && !l.missed && l.points === SCORING.sail), JSON.stringify(sail.lines))
    // The sail weighs nothing, so it adds its own bonus, and it flies on after industrializing.
    assert.match(sail.lines.find(l => l.label === 'Flies after industrializing')?.detail ?? '', /Photon Kite Sail still flies without Nuclear Drill, CVD Molding and Cermet NERVA Fission/)
    assert.equal(sail.total, 8 + SCORING.sail + SCORING.industrialize)
  })
})
