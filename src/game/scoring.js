// Rocket Builder scoring: what a finished stack is worth.
//
// A rocket scores only if it has an operational thruster that can move (net thrust 1 or more,
// dry mass 23 or less), an operational robonaut and an operational refinery. A robonaut with a
// thrust triangle may be the thruster too. Scoring tries every thruster, robonaut and refinery
// combination in the stack and keeps the best.

import {DEFAULT_SETTINGS, bestChain, stackStatus, dryMass, forEachChain, cardRadHard, prospecting} from '../stack/rules.js'
import {POSITIONS, positionOfDryMass, stripDryMass} from '../stack/fuelStrip.js'

/** @typedef {import('../stack/rules.js').StackCard} StackCard */
/** @typedef {import('../stack/rules.js').Settings} Settings */

/** Turns each player gets. */
export const TURNS = 12
/** Burns the fuel score is measured over. */
export const BURNS = 3

/** Every points value, in one place so they are easy to tune. */
export const SCORING = {
  /** By dry mass, lower is better: the weight class of the empty rocket. */
  dryMass: [
    {max: 1, points: 6, label: 'wisp'},
    {max: 4, points: 5, label: 'probe'},
    {max: 8, points: 3, label: 'scout'},
    {max: 16, points: 1, label: 'transport'},
    {max: 23, points: 0, label: 'tug'},
  ],
  /** By fuel tanks loaded to make BURNS burns, lower is better. */
  fuelTanks: [
    {max: 0, points: 6},
    {max: 3, points: 4},
    {max: 8, points: 2},
    {max: Infinity, points: 0},
  ],
  /** Lowest rad-hard in the stack is at least 6 minus net thrust. */
  radHard: 2,
  /** Net thrust above 5, or above 8 (instead). */
  thrustAbove5: 2,
  thrustAbove8: 4,
  /** The thruster still works after the robonaut, refinery and their generators and reactors leave. */
  industrialize: 3,
  /** An operational card that lets the stack enter aerobrakes safely. */
  parachute: 2,
  /** Robonaut and refinery share a spectral type. */
  spectral: 2,
  /** The thruster works in the Neptune zone, so it does not depend on solar power. */
  outerPlanets: 2,
  /** Robonaut ISRU (with the stack's smelters) of 1 or less, or 4 or more. */
  goodProspector: 2,
  goodProspectorMax: 1,
  poorProspector: -1,
  poorProspectorMin: 4,
  /** Per turn left unused by launching early. */
  earlyLaunchPerTurn: 1,
}

/** @typedef {{label: string, points: number, detail: string}} ScoreLine */
/**
 * @typedef {{
 *   valid: boolean, reason: string|null, total: number, lines: ScoreLine[],
 *   thruster: string|null, robonaut: string|null, refinery: string|null
 * }} RocketScore
 */

/**
 * Fuel tanks to load so the rocket can make `burns` burns, walking the fuel strip up from its dry
 * mass (F1–F3). Tanks are whole, so the wet mass is rounded up to a whole number. Null when the
 * fuel would take the rocket past the top of the strip.
 * @param {number} dryMassRaw @param {number} fuelPerBurn @param {number} [burns]
 * @returns {number|null}
 */
export function tanksForBurns(dryMassRaw, fuelPerBurn, burns = BURNS) {
  const steps = Math.ceil(burns * fuelPerBurn - 1e-9)
  if (steps <= 0) return 0
  const target = positionOfDryMass(dryMassRaw) + steps
  if (target >= POSITIONS.length) return null
  return Math.ceil(POSITIONS[target].mass - 1e-9) - stripDryMass(dryMassRaw)
}

/** @template {{max: number, points: number}} T @param {T[]} table @param {number} value @returns {T} */
const band = (table, value) => /** @type {T} */ (table.find(b => value <= b.max) ?? table[table.length - 1])

/**
 * Whether the thruster still works after industrializing: the robonaut, the refinery and the
 * generators and reactors in their support chains are decommissioned; radiators stay (J2d lets the
 * robonaut and refinery ignore Therms). When the robonaut or refinery could be supported more than
 * one way, chains that keep clear of the thruster's own chain are tried first.
 * @param {StackCard[]} stack @param {string} thrusterUid @param {string} robonautUid @param {string} refineryUid
 * @param {Settings} settings
 */
export function fliesAfterIndustrializing(stack, thrusterUid, robonautUid, refineryUid, settings = DEFAULT_SETTINGS) {
  if (thrusterUid === robonautUid || thrusterUid === refineryUid) return false
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const thrusterChain = new Set(bestChain(thrusterUid, stack, settings)?.chain?.members ?? [])

  /** Non-radiator supports of each way to support `uid`, without cards that cannot support industry. @param {string} uid */
  const supportSets = (uid) => {
    /** @type {Map<string, string[]>} */
    const sets = new Map()
    forEachChain(uid, stack, ch => {
      const cards = ch.members.map(m => /** @type {StackCard} */ (byUid.get(m)))
      if (cards.some(sc => sc.card.effects.noIndustrialize)) return
      const removed = cards.filter(sc => sc.uid !== uid && !sc.card.radiator).map(sc => sc.uid).sort()
      sets.set(removed.join(' '), removed)
    }, 2000)
    const overlap = (/** @type {string[]} */ s) => s.filter(u => thrusterChain.has(u)).length
    return [...sets.values()].sort((a, b) => overlap(a) - overlap(b))
  }

  for (const rob of supportSets(robonautUid)) {
    for (const ref of supportSets(refineryUid)) {
      const gone = new Set([robonautUid, refineryUid, ...rob, ...ref])
      if (gone.has(thrusterUid)) continue
      const rest = stack.filter(sc => !gone.has(sc.uid))
      const r = bestChain(thrusterUid, rest, settings)
      if (r?.ok && r.triangle && r.triangle.net >= 1 && dryMass(rest, 0).canMove) return true
    }
  }
  return false
}

/**
 * The score of a finished stack.
 * @param {StackCard[]} stack @param {{turnsUnused?: number}} [options]
 * @returns {RocketScore}
 */
export function scoreRocket(stack, {turnsUnused = 0} = {}) {
  const settings = DEFAULT_SETTINGS
  /** @param {string} reason @returns {RocketScore} */
  const none = (reason) => ({valid: false, reason, total: 0, lines: [], thruster: null, robonaut: null, refinery: null})
  const dm = dryMass(stack, 0)
  if (!dm.canMove) return none(`Dry mass ${dm.raw} is over 23, so the rocket cannot move`)

  const status = stackStatus(stack, settings)
  const ok = (/** @type {StackCard} */ sc) => status.get(sc.uid)?.status === 'ok'
  const thrusters = stack.filter(sc => sc.card.thrust && ok(sc))
    .map(sc => ({sc, result: /** @type {NonNullable<ReturnType<typeof bestChain>>} */ (bestChain(sc.uid, stack, settings))}))
    .filter(t => t.result.ok && t.result.triangle && t.result.triangle.net >= 1)
  const robonauts = stack.filter(sc => sc.card.deck === 'robonaut' && ok(sc))
  const refineries = stack.filter(sc => sc.card.deck === 'refinery' && ok(sc))
  const missing = /** @type {string[]} */ ([
    !thrusters.length && 'thruster that can move',
    !robonauts.length && 'robonaut',
    !refineries.length && 'refinery',
  ].filter(Boolean))
  if (missing.length) return none(`Needs an operational ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]}`)

  const minRadHard = Math.min(...stack.map(cardRadHard))
  const neptune = stackStatus(stack, {...settings, zone: 'neptune'})
  const parachute = stack.find(sc => sc.card.effects.aerobrakeSafe && ok(sc))
  const massBand = band(SCORING.dryMass, dm.raw)

  /** @type {RocketScore|null} */
  let best = null
  for (const t of thrusters) {
    const tri = /** @type {NonNullable<typeof t.result.triangle>} */ (t.result.triangle)
    const tanks = tanksForBurns(dm.raw, tri.fuelValue)
    for (const rob of robonauts) {
      const isru = Math.min(...(prospecting(rob.uid, stack, settings) ?? []).map(p => p.isru))
      for (const ref of refineries) {
        /** @type {ScoreLine[]} */
        const lines = [
          {label: 'Dry mass', points: massBand.points, detail: `${dm.raw} (${massBand.label})`},
          {label: `Fuel for ${BURNS} burns`, points: tanks === null ? 0 : band(SCORING.fuelTanks, tanks).points,
            detail: tanks === null ? 'more than the tanks can hold' : `${tanks} tank${tanks === 1 ? '' : 's'}`},
        ]
        const add = (/** @type {boolean} */ when, /** @type {string} */ label, /** @type {number} */ points, /** @type {string} */ detail) => {
          if (when) lines.push({label, points, detail})
        }
        const net = tri.net
        add(minRadHard >= 6 - net, 'Rad-hard', SCORING.radHard, `lowest ${minRadHard} ≥ 6 − thrust ${net}`)
        add(net > 8, 'Thrust above 8', SCORING.thrustAbove8, `net ${net}`)
        add(net > 5 && net <= 8, 'Thrust above 5', SCORING.thrustAbove5, `net ${net}`)
        add(fliesAfterIndustrializing(stack, t.sc.uid, rob.uid, ref.uid, settings), 'Flies after industrializing', SCORING.industrialize,
          `${t.sc.card.name} still works without ${rob.card.name}, ${ref.card.name} and their supports`)
        add(!!parachute, 'Parachute', SCORING.parachute, parachute?.card.name ?? '')
        add(rob.card.spectral === ref.card.spectral, 'Same spectral type', SCORING.spectral, `${rob.card.name} and ${ref.card.name} are both ${rob.card.spectral}`)
        add(neptune.get(t.sc.uid)?.status === 'ok', 'Outer-planet ready', SCORING.outerPlanets, `${t.sc.card.name} works in the Neptune zone`)
        add(isru <= SCORING.goodProspectorMax, 'Good prospector', SCORING.goodProspector, `ISRU ${isru}`)
        add(isru >= SCORING.poorProspectorMin, 'Poor prospector', SCORING.poorProspector, `ISRU ${isru}`)
        add(turnsUnused > 0, 'Early launch', turnsUnused * SCORING.earlyLaunchPerTurn, `${turnsUnused} turn${turnsUnused === 1 ? '' : 's'} unused`)
        const total = lines.reduce((sum, l) => sum + l.points, 0)
        if (!best || total > best.total) {
          best = {valid: true, reason: null, total, lines, thruster: t.sc.uid, robonaut: rob.uid, refinery: ref.uid}
        }
      }
    }
  }
  return /** @type {RocketScore} */ (best)
}
