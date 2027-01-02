// Unit tests for the stack explorer's rules engine. Run with `npm test`.
// Where possible each test reproduces a worked example from the HF4A core rules.

import {test, describe} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {POSITIONS, weightClassAt, stepsBetween, fuelBands} from '../src/stack/fuelStrip.js'
import {parseFrac, mul, fracToString} from '../src/stack/fraction.js'
import {plannerLink, MISSION_PLANNER} from '../src/stack/planner.js'
import {
  DEFAULT_SETTINGS, analyzeSelection, bestChain, dryMass, enumerateChains, forEachChain, prospecting,
  radiatorSupply, stackAbilities, stackStatus, signed, beltRadHard,
} from '../src/stack/rules.js'

/** @typedef {import('../src/stack/rules.js').Card} Card */
/** @typedef {import('../src/stack/rules.js').StackCard} StackCard */

const {cards} = JSON.parse(fs.readFileSync(new URL('../src/stack/cards.json', import.meta.url), 'utf8'))

/** @param {string} name @returns {Card} */
function card(name) {
  const c = cards.find((/** @type {Card} */ c) => c.name === name)
  if (!c) throw new Error(`no card named ${name}`)
  return c
}

/** Builds a stack from card names; `name@heavy` puts a radiator in its heavy orientation. @param {string[]} names */
function stack(...names) {
  return names.map((n, i) => {
    const [name, orientation] = n.split('@')
    return /** @type {StackCard} */ ({uid: `c${i}`, card: card(name), heavy: orientation === 'heavy'})
  })
}

/** @param {StackCard[]} s @param {string} name */
const uid = (s, name) => /** @type {StackCard} */ (s.find(sc => sc.card.name === name)).uid

/** Analyzes a selection of every card in the stack and returns the result for the named card. */
function analyzeAll(/** @type {StackCard[]} */ s, /** @type {string} */ rootName, settings = {}) {
  const res = analyzeSelection(s, new Set(s.map(sc => sc.uid)), {...DEFAULT_SETTINGS, ...settings})
  const r = res.results.find(r => r.rootUid === uid(s, rootName))
  assert.ok(r, `no result for ${rootName}`)
  return {...r, unused: res.unused}
}

/** A synthetic card for edge cases the real decks do not cover. @param {Partial<Card>} over @returns {Card} */
function fake(over) {
  return {
    id: `fake:${over.name}`, cardId: 'fake', deck: 'generator', side: 'white', spectral: 'C', name: 'Fake',
    mass: 0, radHard: 5, thrust: null, solar: false, airEater: false, isru: null,
    provides: {generator: [], reactor: []}, requires: {generator: [], reactor: [], therms: 0},
    modifier: null, radiator: null, ability: null, effects: {},
    ...over,
  }
}

describe('fractions', () => {
  test('multiply and print', () => {
    assert.equal(fracToString(mul(parseFrac('2'), parseFrac('1/4'))), '1/2')
    assert.equal(fracToString(mul(parseFrac('1/2'), parseFrac('1/4'))), '1/8')
    assert.equal(fracToString(parseFrac('5/2')), '2 1/2')
  })
})

describe('fuel strip', () => {
  test('playmat key: going from 5 to 2 uses 13 steps (3+4+6)', () => {
    assert.equal(stepsBetween(5, 2), 13)
  })

  test('F3d: dry mass 4 with 4 tanks (wet 8) holds 10 steps of fuel', () => {
    assert.equal(stepsBetween(4, 8), 10)
  })

  test('F3d: two burns of a 12•8 thruster lower the wet mass 16 steps from 19 to 7', () => {
    assert.equal(stepsBetween(19, 7), 16)
  })

  test('strip runs from 1 to 32', () => {
    assert.equal(POSITIONS[0].mass, 1)
    assert.equal(POSITIONS[POSITIONS.length - 1].mass, 32)
    assert.equal(POSITIONS.find(p => Math.abs(p.mass - 4 - 1 / 3) < 1e-9)?.label, '4 1/3')
  })

  test('weight class bands match the playmat and H3b', () => {
    assert.equal(weightClassAt(1 + 8 / 9).id, 'wisp')
    assert.equal(weightClassAt(2).id, 'probe')
    assert.equal(weightClassAt(4 + 1 / 3).id, 'probe')
    assert.equal(weightClassAt(4 + 2 / 3).id, 'scout')
    assert.equal(weightClassAt(8).id, 'scout') // H3b: wet mass 8 is scout
    assert.equal(weightClassAt(8.5).id, 'transport') // H3b: wet mass 8½ is transport
    assert.equal(weightClassAt(16).id, 'transport')
    assert.equal(weightClassAt(17).id, 'tug')
  })

  test('fuel bands from dry mass 5: 7 steps of scout before transport', () => {
    const bands = fuelBands(5)
    assert.deepEqual(bands.map(b => [b.weightClass.id, b.fromSteps, b.toSteps]), [
      ['scout', 0, 7], ['transport', 8, 18], ['tug', 19, 34],
    ])
    assert.equal(bands[0].maxWetMass, '8')
  })
})

describe('dry mass', () => {
  test('F2 example: hall effect (2) + cascade photovoltaic (3) puts both chits on 5', () => {
    assert.equal(dryMass(stack('Hall Effect', 'Cascade Photovoltaic'), 0).strip, 5)
  })

  test('dry mass 0 counts as 1, cargo FTs add mass, and radiators use their orientation', () => {
    assert.equal(dryMass(stack('Dumbo'), 0).strip, 1)
    assert.equal(dryMass(stack('Dumbo'), 3).strip, 3)
    assert.equal(dryMass(stack('Bubble Membrane@heavy'), 0).raw, 1)
  })

  test('over 23 cannot move', () => {
    assert.equal(dryMass(stack('Hall Effect'), 22).canMove, false)
  })
})

describe('support chains', () => {
  test('H3e: hall effect (3) with a radioisotope stirling (-2) has net thrust 1', () => {
    const r = analyzeAll(stack('Hall Effect', 'Radioisotope Stirling'), 'Hall Effect')
    assert.equal(r.ok, true)
    assert.equal(r.triangle?.dryMass, 5) // scout, +0
    assert.equal(r.triangle?.net, 1)
    assert.equal(r.triangle?.fuel, '2')
  })

  test('H3c: mass driver on a flywheel compulsator is 6 at Mercury, 2 at Ceres, and stops at Neptune', () => {
    const s = stack('Mass Driver', 'Flywheel Compulsator')
    assert.equal(analyzeAll(s, 'Mass Driver', {zone: 'mercury'}).triangle?.net, 6)
    assert.equal(analyzeAll(s, 'Mass Driver', {zone: 'ceres'}).triangle?.net, 2)
    const neptune = analyzeAll(s, 'Mass Driver', {zone: 'neptune'})
    assert.equal(neptune.ok, false)
    assert.match(neptune.problems.join(), /Neptune/)
  })

  test('missing support is reported, naming the stack card that could provide it', () => {
    const s = stack('Hall Effect', 'Cascade Photovoltaic')
    const res = analyzeSelection(s, new Set([uid(s, 'Hall Effect')]), DEFAULT_SETTINGS)
    assert.equal(res.results[0].ok, false)
    assert.match(res.results[0].problems[0], /needs an e generator.*Cascade Photovoltaic/)
  })

  test('the activated card cannot support itself, and a missing reactor is reported', () => {
    const r = analyzeAll(stack('Ablative Plate'), 'Ablative Plate')
    assert.equal(r.ok, false)
    assert.match(r.problems[0], /X or 💣 reactor/)
  })

  test('J1b: a second generator for the same requirement is not used', () => {
    const r = analyzeAll(stack('Hall Effect', 'Cascade Photovoltaic', 'Solar Stirling'), 'Hall Effect')
    assert.equal(r.ok, true)
    assert.equal(r.unused.length, 1)
  })

  test('H3a: pebble bed fission needs a Therm; with no radiator, only afterburning makes the plug nozzle operational', () => {
    const s = stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission')
    const off = analyzeAll(s, 'Monoatomic Plug Nozzle')
    assert.equal(off.ok, false)
    assert.equal(off.needsAfterburn, true)
    const on = analyzeAll(s, 'Monoatomic Plug Nozzle', {afterburn: true})
    assert.equal(on.ok, true)
    // base 4 + afterburn 1 + pebble bed 4 + wisp (dry mass 1) 2
    assert.equal(on.triangle?.net, 11)
    assert.equal(stackStatus(s, DEFAULT_SETTINGS).get(uid(s, 'Monoatomic Plug Nozzle'))?.status, 'afterburn')
  })

  test('radiators supply the Therms', () => {
    const r = analyzeAll(stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Bubble Membrane'), 'Monoatomic Plug Nozzle')
    assert.equal(r.ok, true)
    assert.deepEqual(r.therms, {needed: 1, radiators: 1, afterburn: 0})
  })

  test('J1c/J5d: valkyrie supports the ablative plate; the X reactor that only supports valkyrie does not modify thrust', () => {
    const s = stack('Ablative Plate', 'Project Valkyrie', 'Lyman Alpha Trap', 'Dielectric X-Ray Window@heavy')
    const r = analyzeAll(s, 'Ablative Plate')
    assert.equal(r.ok, true)
    const lines = r.triangle?.lines.map(l => l.label) ?? []
    assert.ok(lines.includes('Project Valkyrie'))
    assert.ok(!lines.includes('Lyman Alpha Trap'))
    assert.ok(r.notes.some(n => /Lyman Alpha Trap only supports reactors/.test(n)))
    assert.equal(r.triangle?.fuel, '1/2') // 2 × 1/4
  })

  test('best chain picks the higher-thrust support', () => {
    const s = stack('Ablative Plate', 'Project Valkyrie', 'Lyman Alpha Trap', 'Dielectric X-Ray Window@heavy')
    const best = bestChain(uid(s, 'Ablative Plate'), s, DEFAULT_SETTINGS)
    assert.ok(best?.chain?.members.includes(uid(s, 'Project Valkyrie')))
  })

  test('J1e: D-T gun fusion and the MHD open-cycle generator support each other', () => {
    const s = stack('Ablative Plate', 'D-T Gun Fusion', 'MHD Open-Cycle')
    const r = analyzeAll(s, 'Ablative Plate')
    assert.equal(r.ok, true)
    const lines = r.triangle?.lines.map(l => l.label) ?? []
    // The generator only supports the reactor here, so its +1 does not apply (J5d).
    assert.ok(lines.includes('D-T Gun Fusion'))
    assert.ok(!lines.includes('MHD Open-Cycle'))
  })

  test('J1e: when the pulsed generator also powers the thruster, its +1 applies', () => {
    const s = stack('Hall Effect', 'D-T Gun Fusion', 'MHD Open-Cycle')
    const r = analyzeAll(s, 'Hall Effect')
    assert.equal(r.ok, true)
    const lines = r.triangle?.lines.map(l => l.label) ?? []
    assert.ok(lines.includes('MHD Open-Cycle'))
    assert.ok(lines.includes('D-T Gun Fusion'))
  })

  test('a 3-card loop through a reactor works', () => {
    // D-T gun fusion fires from the Marx bank (⟛), which the Ericsson engine charges (e),
    // which runs off the D-T gun fusion (💣). Ericsson needs 1 Therm.
    const s = stack('Ablative Plate', 'D-T Gun Fusion', 'Marx Capacitor Bank', 'Ericsson Engine', 'Bubble Membrane')
    const r = analyzeAll(s, 'Ablative Plate')
    assert.equal(r.ok, true)
    assert.ok(!r.notes.some(n => /loop/.test(n)), r.notes.join('\n'))
  })

  test('support loops without a reactor are rejected', () => {
    const a = fake({name: 'A', provides: {generator: ['e'], reactor: []}, requires: {generator: ['⟛'], reactor: [], therms: 0}})
    const b = fake({name: 'B', provides: {generator: ['⟛'], reactor: []}, requires: {generator: ['e'], reactor: [], therms: 0}})
    const t = fake({name: 'T', deck: 'thruster', requires: {generator: ['e'], reactor: [], therms: 0}})
    const s = [{uid: 't', card: t}, {uid: 'a', card: a}, {uid: 'b', card: b}]
    assert.equal(enumerateChains('t', s).length, 0)
  })

  test('robonauts with thrust triangles get one', () => {
    const r = analyzeAll(stack('Kuck Mosquito', 'D-D Fusion Magneto-Inertial'), 'Kuck Mosquito')
    assert.equal(r.ok, true)
    assert.equal(r.triangle?.base, 10)
  })

  test('MagBeam gets +3 thrust and -1 ISRU when pushed', () => {
    const s = stack('MagBeam')
    const r = analyzeAll(s, 'MagBeam', {powersat: true})
    // base 4 + solar Earth 0 + push 1 + ability 3 + wisp (dry mass 1) 2
    assert.equal(r.triangle?.net, 10)
    assert.equal(prospecting(uid(s, 'MagBeam'), s, {...DEFAULT_SETTINGS, powersat: true})?.[0].isru, 2)
  })

  test('air-eater refuel is 5 minus fuel consumption, dropping fractions', () => {
    const r = analyzeAll(stack('Ion Drive', 'Optoelectric Nuclear Battery', 'Tin Droplet'), 'Ion Drive')
    assert.equal(r.ok, true)
    assert.equal(r.triangle?.fuel, '1/2')
    assert.equal(r.triangle?.airEaterTanks, 5)
  })
})

describe('review regressions', () => {
  test('a radiator powered by a solar generator stops working at Neptune', () => {
    const s = stack('Monoatomic Plug Nozzle', 'Supercritical Water Fission', 'Magnetocaloric Refrigerator', 'Cascade Photovoltaic')
    assert.equal(analyzeAll(s, 'Monoatomic Plug Nozzle').ok, true)
    const neptune = analyzeAll(s, 'Monoatomic Plug Nozzle', {zone: 'neptune'})
    assert.equal(neptune.ok, false)
    assert.equal(radiatorSupply(s, {...DEFAULT_SETTINGS, zone: 'neptune'}).supply, 0)
  })

  test('valkyrie decommissioning the radiators leaves the chain without Therms', () => {
    // Kuck Mosquito needs 💣, so it must use valkyrie (Positronium Bottle gives only X/∿). The chain
    // needs 4 Therms: valkyrie 3 + positronium 1. Marangoni Flow (heavy) and Bubble Membrane give
    // exactly 4, but both are below rad-hard 4, so valkyrie decommissions them as it activates.
    const s = stack('Kuck Mosquito', 'Project Valkyrie', 'Positronium Bottle', 'Marangoni Flow@heavy', 'Bubble Membrane')
    assert.equal(radiatorSupply(s, DEFAULT_SETTINGS).supply, 4)
    const r = analyzeAll(s, 'Kuck Mosquito')
    assert.equal(r.ok, false)
    assert.match(r.problems.join(), /after Project Valkyrie decommissions radiators, the stack's radiators give 0/)
  })

  test('a reactor-less support loop gets an explanation, not a stack overflow', () => {
    const a = fake({name: 'A', provides: {generator: ['e'], reactor: []}, requires: {generator: ['⟛'], reactor: [], therms: 0}})
    const b = fake({name: 'B', provides: {generator: ['⟛'], reactor: []}, requires: {generator: ['e'], reactor: [], therms: 0}})
    const t = fake({name: 'T', deck: 'thruster', requires: {generator: ['e'], reactor: [], therms: 0}})
    const s = [{uid: 't', card: t}, {uid: 'a', card: a}, {uid: 'b', card: b}]
    assert.equal(stackStatus(s, DEFAULT_SETTINGS).get('t')?.status, 'no')
    assert.match(analyzeSelection(s, new Set(['t', 'a', 'b']), DEFAULT_SETTINGS).results[0].problems.join('\n'), /loop without a reactor/)
  })

  test('afterburning is not suggested when another problem remains', () => {
    const s = stack('Ion Drive', 'Solar Stirling')
    assert.equal(stackStatus(s, {...DEFAULT_SETTINGS, zone: 'neptune'}).get(uid(s, 'Ion Drive'))?.status, 'no')
    assert.equal(stackStatus(s, DEFAULT_SETTINGS).get(uid(s, 'Ion Drive'))?.status, 'afterburn')
  })

  test('a support that powers a radiator is not reported unused', () => {
    const r = analyzeAll(stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Magnetocaloric Refrigerator', 'Cascade Photovoltaic'), 'Monoatomic Plug Nozzle')
    assert.equal(r.ok, true)
    assert.deepEqual(r.unused, [])
  })

  test('H3b: with afterburn, the weight class is read after the afterburn fuel is spent', () => {
    // Dumbo (6, afterburn 1) + Cermet NERVA (+3), dry mass 5. At 8 steps (wet 8½, transport) an
    // afterburn spends 1 step first, back to wet 8, scout.
    const r = analyzeAll(stack('Dumbo', 'Cermet NERVA Fission', 'Dielectric X-Ray Window'), 'Dumbo')
    const at = (/** @type {number} */ steps) => r.triangle?.bands.find(b => b.fromSteps <= steps && steps <= b.toSteps)
    assert.deepEqual([at(0)?.net, at(0)?.netAfterburn], [9, null])
    assert.deepEqual([at(8)?.weightClass, at(8)?.net, at(8)?.netAfterburn], ['Transport', 8, 10])
    assert.deepEqual([at(9)?.net, at(9)?.netAfterburn], [8, 9])
  })

  test('fractional cargo is rounded down to whole FTs', () => {
    assert.equal(dryMass(stack('Hall Effect', 'Cascade Photovoltaic'), 0.5).raw, 5)
    assert.doesNotThrow(() => stackStatus(stack('Hall Effect', 'Cascade Photovoltaic'), {...DEFAULT_SETTINGS, cargoFTs: 0.5}))
  })

  test('a pushed MagBeam lowers the ISRU of whichever card prospects', () => {
    const s = stack('Rock Splitter', 'Cascade Photovoltaic', 'MagBeam')
    assert.equal(prospecting(uid(s, 'Rock Splitter'), s, {...DEFAULT_SETTINGS, powersat: true})?.[0].isru, 3)
    assert.equal(prospecting(uid(s, 'Rock Splitter'), s, DEFAULT_SETTINGS)?.[0].isru, 4)
  })

  test('a reactor cooled only by an afterburning thruster is marked afterburn, not unsupported', () => {
    const s = stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission')
    const st = stackStatus(s, DEFAULT_SETTINGS).get(uid(s, 'Pebble Bed Fission'))
    assert.equal(st?.status, 'afterburn')
    assert.match(st?.reason ?? '', /Monoatomic Plug Nozzle afterburns/)
  })

  test('J2d: a refinery short only of Therms can industrialize, and so can the supports it uses', () => {
    // Brayton Turbine and Metallic Hydrogen need 4 Therms, and the stack has no radiator.
    const s = stack('Atomic Layer Deposition', 'Brayton Turbine', 'Metallic Hydrogen')
    const st = stackStatus(s, DEFAULT_SETTINGS)
    assert.deepEqual(s.map(sc => st.get(sc.uid)?.status), ['industry', 'industry', 'industry'])
    assert.match(st.get(uid(s, 'Metallic Hydrogen'))?.reason ?? '', /while Atomic Layer Deposition industrializes/)
  })

  test('J3a: industrializing does not excuse a solar support in the Neptune zone', () => {
    const s = stack('Atomic Layer Deposition', 'Solar Stirling')
    assert.equal(stackStatus(s, DEFAULT_SETTINGS).get(uid(s, 'Atomic Layer Deposition'))?.status, 'industry')
    assert.equal(stackStatus(s, {...DEFAULT_SETTINGS, zone: 'neptune'}).get(uid(s, 'Atomic Layer Deposition'))?.status, 'no')
  })

  test('H10: sails are immune to flare and belt rolls, so rad-hard leaves them out', () => {
    const alone = bestChain('c0', stack('Photon Kite Sail'), DEFAULT_SETTINGS)
    assert.deepEqual([alone?.radHard, alone?.radHardCards, alone?.radHardImmune], [null, [], ['c0']])
    // Photon Kite Sail (rad-hard 0) is immune; Cascade Photovoltaic (rad-hard 1) is not.
    const belt = beltRadHard(stack('Hall Effect', 'Cascade Photovoltaic', 'Photon Kite Sail'))
    assert.deepEqual([belt.radHard, belt.lowest.map(sc => sc.card.name), belt.immune.map(sc => sc.card.name)],
      [1, ['Cascade Photovoltaic'], ['Photon Kite Sail']])
  })

  test('signed numbers use a true minus sign', () => {
    assert.deepEqual([2, 0, -3].map(signed), ['+2', '+0', '−3'])
  })

  test('parseFrac reads the mixed numbers fracToString writes', () => {
    assert.deepEqual(parseFrac('1 1/2'), {n: 3, d: 2})
    assert.equal(fracToString(parseFrac('1 1/2')), '1 1/2')
  })

  test('a fuel-table row flies in the mission planner with its thrust, fuel use and most fuel steps', () => {
    const s = stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Bubble Membrane')
    const tri = /** @type {import('../src/stack/rules.js').TriangleResult} */ (bestChain(uid(s, 'Monoatomic Plug Nozzle'), s, DEFAULT_SETTINGS)?.triangle)
    // The first row that holds fuel: a dry row alone has none to fly on.
    const row = /** @type {import('../src/stack/rules.js').FuelRow} */ (tri.bands.find(b => b.toSteps > 0))
    const link = /** @type {string} */ (plannerLink(tri, row, 3))
    assert.ok(link.startsWith(`${MISSION_PLANNER}#`))
    assert.deepEqual(Object.fromEntries(new URLSearchParams(new URL(link).hash.slice(1))),
      {thrust: String(row.net), fuel: '3/1', steps: String(row.toSteps), pivot: '0', isru: '3'})
    assert.equal(new URL(/** @type {string} */ (plannerLink(tri, row, null))).hash.includes('isru'), false)
    assert.equal(plannerLink(tri, {...row, net: 0}, null), null, 'a rocket that cannot move does not fly')
    assert.equal(plannerLink(tri, {...row, toSteps: 0}, null), null, 'the planner reads 0 steps as no limit')
  })

  test('each fuel row counts its burns: steps over fuel use per burn, rounded down', () => {
    const bands = (/** @type {string[]} */ ...names) => {
      const s = stack(...names)
      return /** @type {import('../src/stack/rules.js').TriangleResult} */ (bestChain(s[0].uid, s, DEFAULT_SETTINGS)?.triangle).bands
    }
    // Monoatomic Plug Nozzle uses 3 steps per burn: its 1–8 step row gives 0 to 2 burns.
    const plug = bands('Monoatomic Plug Nozzle', 'Pebble Bed Fission', 'Bubble Membrane')
    assert.deepEqual(plug[1], {...plug[1], fromSteps: 1, toSteps: 8, burns: {from: 0, to: 2}})
    assert.ok(plug.every(b => b.burns?.from === Math.floor(b.fromSteps / 3) && b.burns?.to === Math.floor(b.toSteps / 3)), JSON.stringify(plug))
    // Ion Drive uses half a step per burn: each step gives 2 burns.
    const ion = bands('Ion Drive', 'Cascade Photovoltaic')
    assert.ok(ion.every(b => b.burns?.from === 2 * b.fromSteps && b.burns?.to === 2 * b.toSteps), JSON.stringify(ion))
    // A sail uses no fuel.
    assert.ok(bands('Photon Kite Sail').every(b => b.burns === null))
  })

  test('over 23 dry mass is not ok', () => {
    assert.equal(analyzeAll(stack('Hall Effect', 'Cascade Photovoltaic'), 'Hall Effect', {cargoFTs: 20}).ok, false)
  })

  test('the chain search reports when it stops early', () => {
    const s = stack('Hall Effect', 'Cascade Photovoltaic', 'Solar Stirling')
    assert.deepEqual(forEachChain(uid(s, 'Hall Effect'), s, () => false, 1), {count: 1, truncated: true})
    assert.deepEqual(forEachChain(uid(s, 'Hall Effect'), s, () => false), {count: 2, truncated: false})
  })

  test('the best chain is the true best on a large stack, and it is fast', () => {
    // The 5000-chain cap used to stop at net 5 here; the best chain (12,310 to search) gives net 6.
    const s = stack('Mass Driver', 'Brayton Turbine', 'In-Core Thermionic', 'Rankine Multiphase', 'MHD Open-Cycle',
      'AMTEC Thermoelectric', 'Ericsson Engine', 'Marx Capacitor Bank', 'Casimir Battery', 'D-T Gun Fusion',
      'Macron Blowpipe Fusion', 'H-6Li Fusor', 'Pulsed NTR Fission', 'Antimatter GDM', 'Triggered Decay Nuclear Battery')
    const start = performance.now()
    assert.equal(bestChain(uid(s, 'Mass Driver'), s, DEFAULT_SETTINGS)?.triangle?.net, 6)
    stackStatus(s, DEFAULT_SETTINGS)
    analyzeSelection(s, new Set(s.map(sc => sc.uid)), DEFAULT_SETTINGS)
    assert.ok(performance.now() - start < 2000, `took ${performance.now() - start} ms`)
  })
})

describe('rad-hard of an activation', () => {
  test('includes the radiator whose Therms the chain needs', () => {
    // In-Core Thermionic needs 2 Therms; the heavy Bubble Membrane (rad-hard 0) is the only source.
    const s = stack('Mass Driver', 'D-T Gun Fusion', 'In-Core Thermionic', 'Bubble Membrane@heavy')
    const r = analyzeAll(s, 'Mass Driver')
    assert.equal(r.ok, true)
    assert.equal(r.radHard, 0)
    assert.deepEqual(r.radHardCards, [uid(s, 'Bubble Membrane')])
  })

  test('leaves out a spare radiator when a more rad-hard one covers the Therms', () => {
    const s = stack('Mass Driver', 'D-T Gun Fusion', 'In-Core Thermionic', 'Bubble Membrane@heavy', 'Dielectric X-Ray Window')
    const r = analyzeAll(s, 'Mass Driver')
    assert.equal(r.radHard, 6)
    assert.deepEqual(r.radHardCards, [uid(s, 'In-Core Thermionic')])
  })

  test('afterburn Therms need no radiator', () => {
    const s = stack('Monoatomic Plug Nozzle', 'Pebble Bed Fission')
    const r = analyzeAll(s, 'Monoatomic Plug Nozzle', {afterburn: true})
    assert.equal(r.radHard, 6)
  })
})

describe('card abilities', () => {
  test('magnetocaloric refrigerator cools its own supports', () => {
    const s = stack('Magnetocaloric Refrigerator', 'AMTEC Thermoelectric', 'Cermet NERVA Fission')
    const supply = radiatorSupply(s, DEFAULT_SETTINGS)
    assert.ok(supply.operational.has(uid(s, 'Magnetocaloric Refrigerator')))
    assert.equal(supply.supply, 3)
  })

  test('other radiators that need cooled supports do not cool them themselves', () => {
    const r = fake({name: 'R', deck: 'radiator', radiator: {light: {mass: 0, radHard: 1, therms: 3}, heavy: {mass: 1, radHard: 1, therms: 4}}, requires: {generator: ['e'], reactor: [], therms: 0}})
    const g = fake({name: 'G', provides: {generator: ['e'], reactor: []}, requires: {generator: [], reactor: [], therms: 1}})
    assert.equal(radiatorSupply([{uid: 'r', card: r}, {uid: 'g', card: g}], DEFAULT_SETTINGS).supply, 0)
  })

  test('magnetoshell plasma parachute cannot support industrializing', () => {
    const only = stack('Flywheel Tractor', 'Magnetoshell Plasma Parachute')
    const r1 = analyzeAll(only, 'Flywheel Tractor')
    assert.equal(r1.ok, true)
    assert.equal(r1.industrializeOk, false)
    const both = stack('Flywheel Tractor', 'Magnetoshell Plasma Parachute', 'Cascade Photovoltaic')
    assert.equal(bestChain(uid(both, 'Flywheel Tractor'), both, DEFAULT_SETTINGS)?.industrializeOk, true)
  })

  test('project valkyrie decommissions low rad-hard cards when activated', () => {
    const s = stack('Ablative Plate', 'Project Valkyrie', 'Lyman Alpha Trap', 'Dielectric X-Ray Window@heavy', 'Photon Kite Sail')
    const r = analyzeAll(s, 'Ablative Plate')
    assert.ok(r.notes.some(n => /decommissions Photon Kite Sail/.test(n)))
  })

  test('valkyrie fails the chain if it would decommission a card the chain needs', () => {
    // De Laval needs ∿ or 💣, so it must go through valkyrie (💣), whose X reactor has rad-hard 2.
    const s = stack('De Laval Nozzle', 'Project Valkyrie', 'Mini-Mag RF Paul Trap', 'Dielectric X-Ray Window@heavy')
    const r = analyzeAll(s, 'De Laval Nozzle')
    assert.equal(r.ok, false)
    assert.match(r.problems.join(), /decommissions Mini-Mag RF Paul Trap/)
  })

  test('a valid chain that avoids valkyrie wins, and valkyrie is reported unused', () => {
    // Penning Trap (X/💣, rad-hard 3) can power the ablative plate directly.
    const s = stack('Ablative Plate', 'Project Valkyrie', 'Penning Trap', 'Dielectric X-Ray Window@heavy')
    const r = analyzeAll(s, 'Ablative Plate')
    assert.equal(r.ok, true)
    assert.deepEqual(r.unused, [uid(s, 'Project Valkyrie')])
  })

  test('prospecting: smelters lower ISRU, refineries modify size rolls, buggies re-roll', () => {
    const s = stack('Rock Splitter', 'Cascade Photovoltaic', 'Von Neumann Santa Claus Machine', 'Impact Mold Sinter', 'Carbonyl Volatilization')
    const [buggy] = /** @type {import('../src/stack/rules.js').ProspectPlatform[]} */ (prospecting(uid(s, 'Rock Splitter'), s, DEFAULT_SETTINGS))
    assert.equal(buggy.platform, 'buggy')
    assert.equal(buggy.isru, 3) // 4 - 1
    assert.deepEqual(buggy.sizeRoll.map(m => [m.value, m.condition]), [[-1, null], [-3, 'on S sites']])
    assert.equal(buggy.rerolls.length, 1)
  })

  test('raygun-only size roll modifier needs a raygun platform and an operational refinery', () => {
    const lhpg = 'Laser-Heated Pedestal Growth' // needs an e generator
    const unpowered = stack('Neutral Beam', lhpg)
    assert.equal(prospecting(uid(unpowered, 'Neutral Beam'), unpowered, DEFAULT_SETTINGS)?.[0].sizeRoll.length, 0)
    const powered = stack('Neutral Beam', lhpg, 'Cascade Photovoltaic')
    assert.equal(prospecting(uid(powered, 'Neutral Beam'), powered, DEFAULT_SETTINGS)?.[0].sizeRoll[0]?.value, -1)
    const buggy = stack('Rock Splitter', lhpg, 'Cascade Photovoltaic')
    assert.equal(prospecting(uid(buggy, 'Rock Splitter'), buggy, DEFAULT_SETTINGS)?.[0].sizeRoll.length, 0)
  })

  test('ISRU never goes below 0', () => {
    const s = stack('Quantum Cascade Laser', 'Von Neumann Santa Claus Machine')
    assert.equal(prospecting(uid(s, 'Quantum Cascade Laser'), s, DEFAULT_SETTINGS)?.[0].isru, 0)
  })

  test('abilities are listed as active only when their card is operational', () => {
    const s = stack('Laser-Heated Pedestal Growth', 'Femtochemistry')
    const abilities = stackAbilities(s, DEFAULT_SETTINGS)
    assert.deepEqual(abilities.map(a => [a.name, a.active]), [['Laser-Heated Pedestal Growth', false], ['Femtochemistry', true]])
  })

  test('sail aerobrake burnup applies even when the sail is not operational (H6b)', () => {
    const s = stack('Photon Heliogyro')
    const at = (/** @type {string} */ zone) => stackAbilities(s, {...DEFAULT_SETTINGS, zone}).map(a => [a.ability.split(':')[0], a.active])
    assert.deepEqual(at('earth'), [['Aerobrake decommission', true], ['Immune to Flare & Belt Rolls.', true]])
    // Solar cards are non-operational at Neptune unless pushed (B7g): the immunity lapses, burnup does not.
    assert.deepEqual(at('neptune'), [['Aerobrake decommission', true], ['Immune to Flare & Belt Rolls.', false]])
  })
})
