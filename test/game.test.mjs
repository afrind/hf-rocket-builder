// Unit tests for Rocket Builder: turns, decks and scoring. Run with `npm test`.

import {test, describe} from 'node:test'
import assert from 'node:assert/strict'

import {
  DECKS, newGame, take, boost, discard, launch, mustBoost, cardsLeft, supportDecks, cardById, turnsUnused, topCard, previewTake,
} from '../src/game/game.js'
import {scoreRocket, tanksForBurns, fliesAfterIndustrializing, SCORING} from '../src/game/scoring.js'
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

describe('turns', () => {
  test('taking a card also draws one card from each support deck it lists, then passes the turn', () => {
    const g = stackDeck(newGame(['Ann', 'Bo'], 1), 'Dumbo', 'Pebble Bed Fission')
    const next = take(g, 'thruster')
    assert.deepEqual(next.players[0].hand, [id('Dumbo'), id('Pebble Bed Fission')])
    assert.equal(next.players[0].turnsTaken, 1)
    assert.equal(next.current, 1)
    assert.equal(g.players[0].hand.length, 0, 'the old state is unchanged')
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

  test('discarding does not use a turn; it goes to the discard pile', () => {
    let g = newGame(['Ann'], 1)
    g.players[0].hand = [id('Dumbo')]
    g = discard(g, 0, {hand: 0})
    assert.deepEqual(g.discards.thruster, [id('Dumbo')])
    assert.equal(g.players[0].turnsTaken, 0)
    assert.equal(g.current, 0)
  })

  test('a deck that runs out reshuffles its discards at once, so it shows a top card again', () => {
    let g = newGame(['Ann'], 1)
    g.decks.thruster = [id('Dumbo')]
    g.discards.thruster = [id('Hall Effect')]
    g = take(g, 'thruster')
    assert.equal(topCard(g, 'thruster'), id('Hall Effect'))
    assert.equal(g.discards.thruster.length, 0)
    assert.equal(cardsLeft(g, 'thruster'), 1)
  })

  test('every deck shows its top card, and the preview lists what taking it gives', () => {
    const g = stackDeck(newGame(['Ann'], 1), 'Dumbo', 'Pebble Bed Fission', 'Bubble Membrane')
    assert.equal(topCard(g, 'thruster'), id('Dumbo'))
    assert.deepEqual(previewTake(g, 'thruster'), [id('Dumbo'), id('Pebble Bed Fission')])
    assert.deepEqual(previewTake(g, 'reactor'), [id('Pebble Bed Fission'), id('Bubble Membrane')])
    assert.deepEqual(take(g, 'thruster').players[0].hand, previewTake(g, 'thruster'))
  })

  test('a card that needs a support from its own deck gets the card under it', () => {
    const g = stackDeck(newGame(['Ann'], 1), 'Marx Capacitor Bank', 'Radioisotope Stirling')
    assert.deepEqual(previewTake(g, 'generator'), [id('Marx Capacitor Bank'), id('Radioisotope Stirling')])
  })

  test('the game ends after 12 turns each', () => {
    let g = newGame(['Ann'], 3)
    for (let i = 0; i < 12; i++) {
      assert.equal(g.over, false)
      g = mustBoost(g.players[0]) ? boost(g, [{index: 0}]) : take(g, 'refinery')
    }
    assert.equal(g.over, true)
    assert.throws(() => take(g, 'refinery'), /over/)
  })

  test('launching ends a player\'s game and scores the unused turns; the others play on', () => {
    let g = newGame(['Ann', 'Bo'], 3)
    g = take(g, 'refinery')
    g = take(g, 'refinery')
    g = launch(g)
    assert.equal(turnsUnused(g.players[0]), 11)
    assert.equal(g.current, 1)
    g = take(g, 'refinery')
    assert.equal(g.current, 1, 'Bo keeps playing after Ann launches')
    g = launch(g)
    assert.equal(g.over, true)
  })
})

describe('scoring', () => {
  test('fuel tanks for 3 burns walk the fuel strip up from dry mass', () => {
    assert.equal(tanksForBurns(0, 2), 1, 'dry mass 0 counts as 1; 6 of the 9 steps to mass 2')
    assert.equal(tanksForBurns(3, 0.5), 1, '1½ steps round up to 2, short of mass 4')
    assert.equal(tanksForBurns(13, 5), 15, 'one step per mass above 11')
    assert.equal(tanksForBurns(0, 0), 0, 'sails burn no fuel')
    assert.equal(tanksForBurns(20, 5), null, 'past the top of the strip')
  })

  test('a rocket without a robonaut or refinery scores nothing', () => {
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill'))
    assert.equal(s.valid, false)
    assert.match(s.reason ?? '', /refinery/)
  })

  test('a working rocket scores its dry mass, fuel and bonuses', () => {
    // Dry mass 5 (scout). Plug nozzle 4 + Cermet 3 = net 7; 3 burns of 3 fuel need 4 tanks.
    // Lowest rad-hard 5 ≥ 6 − 7; no solar, so it works at Neptune. Nuclear Drill (as thruster:
    // net 8, 6 tanks) scores the same, so the plug nozzle, found first, is kept.
    const s = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'))
    assert.equal(s.valid, true)
    assert.deepEqual(s.lines.map(l => [l.label, l.points]), [
      ['Dry mass', 3], ['Fuel for 3 burns', 2], ['Rad-hard', 2], ['Thrust above 5', 2], ['Outer-planet ready', 2],
    ])
    assert.equal(s.total, 11)
  })

  test('the rocket flies after industrializing only if the robonaut can use a reactor the thruster does not', () => {
    const shared = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding')
    assert.equal(fliesAfterIndustrializing(shared, 'r0', 'r2', 'r3'), false, 'the only ∿ reactor leaves with the drill')
    const spare = rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Pebble Bed Fission', 'Bubble Membrane')
    assert.equal(fliesAfterIndustrializing(spare, 'r0', 'r2', 'r3'), true, 'the drill takes one reactor and leaves the other')
    assert.ok(scoreRocket(spare).lines.some(l => l.label === 'Flies after industrializing' && l.points === SCORING.industrialize))
  })

  test('a thrusting robonaut cannot fly after it is industrialized', () => {
    const s = rocket('Nuclear Drill', 'Cermet NERVA Fission', 'CVD Molding')
    assert.equal(fliesAfterIndustrializing(s, 'r0', 'r0', 'r2'), false)
  })

  test('same spectral type, a poor prospector, a parachute and an early launch', () => {
    const same = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Tungsten Resistojet', 'CVD Molding', 'Radioisotope Stirling'))
    assert.ok(same.lines.some(l => l.label === 'Same spectral type'), JSON.stringify(same.lines))
    const poor = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Rock Splitter', 'CVD Molding', 'Radioisotope Stirling'))
    assert.ok(poor.lines.some(l => l.label === 'Poor prospector' && l.points === -1), JSON.stringify(poor.lines))
    const chute = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding', 'Magnetoshell Plasma Parachute'))
    assert.ok(chute.lines.some(l => l.label === 'Parachute'), JSON.stringify(chute.lines))
    const early = scoreRocket(rocket('Monoatomic Plug Nozzle', 'Cermet NERVA Fission', 'Nuclear Drill', 'CVD Molding'), {turnsUnused: 3})
    assert.equal(early.total, 14)
  })
})
