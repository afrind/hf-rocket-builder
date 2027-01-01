// Rocket Builder scoring: what a finished stack is worth.
//
// A rocket scores only if it has an operational thruster that can move (net thrust 1 or more,
// dry mass 23 or less), an operational robonaut and an operational refinery. A robonaut with a
// thrust triangle may be the thruster too. A refinery is only used to industrialize, which does not
// need Therms (J2d, J4b), so it works without cooling (see rocketStatus). Scoring tries every thruster,
// robonaut and refinery combination in the stack and keeps the best.

import {DEFAULT_SETTINGS, bestChain, stackStatus, dryMass, forEachChain, cardRadHard, cardMass, prospecting, plural} from '../stack/rules.js'
import {POSITIONS, MAX_WET_MASS, positionOfDryMass, stripDryMass} from '../stack/fuelStrip.js'

/** @typedef {import('../stack/rules.js').StackCard} StackCard */
/** @typedef {import('../stack/rules.js').Settings} Settings */
/** @typedef {import('../stack/rules.js').TriangleFace} TriangleFace */
/** The thruster to show, with the triangle to draw. @typedef {{uid: string, name: string, triangle: TriangleFace, operational: boolean}} ThrusterPart */
/** The robonaut to show: how it prospects, and its ISRU after smelters. @typedef {{uid: string, name: string, platforms: string[], isru: number, operational: boolean}} RobonautPart */
/** The stack's dry mass, its weight class, and whether it is light enough to move. @typedef {{mass: number, weightClass: string, canMove: boolean}} DryMassPart */

/** Turns each player gets, without the aqua option. The dial and its event rolls go round every TURNS rounds. */
export const TURNS = 12
/**
 * With the aqua option there is no turn limit. Instead each turn short of this par scores a point
 * at launch, and each turn past it costs one. The par allows for gathering aqua and for fueling
 * after launch, which costs turns too (see fuelingPerTurn): in simulated games with bank sales and
 * random events, a typical rocket was fueled around turn 16.
 */
export const AQUA_PAR = 16
/** The par for launching: TURNS, or AQUA_PAR with the aqua option. @param {{aqua?: boolean}} options */
export const parOf = (options) => options.aqua ? AQUA_PAR : TURNS
/** Burns the fuel score is measured over. */
export const BURNS = 3

/** Every points value, in one place so they are easy to tune. */
export const SCORING = {
  /**
   * By dry mass, lower is better: the weight class of the empty rocket. Transport is split at 11,
   * where the fuel strip drops to one step per tank.
   */
  dryMass: [
    {max: 1, points: 6, label: 'wisp'},
    {max: 4, points: 5, label: 'probe'},
    {max: 8, points: 3, label: 'scout'},
    {max: 10, points: 1, label: 'transport'},
    {max: 16, points: 0, label: 'transport'},
    {max: 23, points: 0, label: 'tug'},
  ],
  /**
   * By the thruster's fuel number a burn, its steady-state use, lower is better. Each step past the
   * last band costs fuelUsePenalty.
   */
  fuelUse: [
    {max: 1, points: 3},
    {max: 2, points: 2},
    {max: 3, points: 1},
    {max: 4, points: 0},
  ],
  fuelUsePenalty: 1,
  /**
   * The tanks a turn of fueling fills after launch, to load the fuel for BURNS burns. Each turn of
   * it costs earlyLaunchPerTurn, as a late launch does: 2 tanks a turn, as aqua income gives, or
   * 1.5 with bank sales, about what taking cards and selling them to the bank brings.
   */
  fuelingPerTurn: 2,
  fuelingPerTurnWithSales: 1.5,
  /** By net thrust, higher is better: a ladder, so each step up counts. The last band is open. */
  thrust: [
    {max: 2, points: -1},
    {max: 4, points: 0},
    {max: 6, points: 2},
    {max: 8, points: 3},
    {max: Infinity, points: 4},
  ],
  /** Lowest rad-hard in the stack is at least 6 minus net thrust. */
  radHard: 2,
  /** The thruster burns dirt, which is easier to come by than water. */
  dirtFuel: 1,
  /** A thruster, such as a sail, still works after the robonaut, refinery and their generators and reactors leave. */
  industrialize: 2,
  /** An operational card that lets the stack enter aerobrakes safely. */
  parachute: 2,
  /** A solar sail in the stack. */
  sail: 2,
  /** Robonaut and refinery share a spectral type. */
  spectral: 2,
  /** The robonaut prospects as a raygun or a buggy, not a missile. */
  raygunOrBuggy: 1,
  /** The thruster works in the Neptune zone, so it does not depend on solar power. */
  outerPlanets: 1,
  /** Robonaut ISRU (after the stack's smelters) scores this minus the ISRU: 0 scores +3, 4 scores −1. */
  prospectingBase: 3,
  /** Per turn short of par at launch (see parOf); with the aqua option, each turn past par costs as much. */
  earlyLaunchPerTurn: 1,
}

/**
 * One line of a score. A missed bonus has `missed` set, scores 0, and says in `possible` what it
 * would have been worth and in `detail` why it was missed.
 * @typedef {{label: string, points: number, detail: string, missed?: boolean, possible?: number}} ScoreLine
 */
/**
 * `fuelingTurns` is the turns fueling takes after launch.
 * @typedef {{
 *   valid: boolean, reason: string|null, total: number, lines: ScoreLine[],
 *   thruster: string|null, robonaut: string|null, refinery: string|null, fuelingTurns: number
 * }} RocketScore
 */

/**
 * Fuel tanks to load so the rocket can make `burns` burns, walking the fuel strip up from its dry
 * mass (F1–F3). Tanks are whole, so the wet mass is rounded up to a whole number. Past the top of
 * the strip (wet mass 32) each further step counts as a tank, as on the strip above mass 11.
 * @param {number} dryMassRaw @param {number} fuelPerBurn @param {number} [burns]
 */
export function tanksForBurns(dryMassRaw, fuelPerBurn, burns = BURNS) {
  const steps = Math.ceil(burns * fuelPerBurn - 1e-9)
  if (steps <= 0) return 0
  const target = positionOfDryMass(dryMassRaw) + steps
  const top = POSITIONS.length - 1
  const wet = target <= top ? Math.ceil(POSITIONS[target].mass - 1e-9) : MAX_WET_MASS + target - top
  return wet - stripDryMass(dryMassRaw)
}

/** Points for net thrust. @param {number} net */
export const thrustPoints = (net) => band(SCORING.thrust, net).points

/** Points for the thruster's fuel number a burn. @param {number} fuel */
export function fuelUsePoints(fuel) {
  const bands = SCORING.fuelUse
  const last = bands[bands.length - 1]
  return fuel <= last.max ? band(bands, fuel).points : last.points - Math.ceil(fuel - last.max) * SCORING.fuelUsePenalty
}

/**
 * Tanks a turn of fueling fills, for a game's options.
 * @param {{aqua?: boolean, sales?: boolean}} options
 */
export const fuelingRate = ({aqua, sales}) => aqua && sales ? SCORING.fuelingPerTurnWithSales : SCORING.fuelingPerTurn

/** Turns to fill `tanks` at `rate` tanks a turn, rounded up. @param {number} tanks @param {number} rate */
export const fuelingTurns = (tanks, rate) => Math.max(0, Math.ceil(tanks / rate - 1e-9))

/** @param {number} n */
const signed = (n) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '+0'

/** "net 3: base 4, Rubbia Thin Film Fission Hohlraum +0, Transport −1". @param {import('../stack/rules.js').TriangleResult} tri */
const thrustDetail = (tri) => `net ${tri.net}: ` + tri.lines.map((l, i) =>
  i === 0 ? `base ${l.value}` : `${l.label.replace(/ weight class \(dry mass .*\)$/, '')} ${signed(l.value)}`).join(', ')

/** "A", "A and B", "A, B and C". @param {string[]} names */
export const listNames = (names) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? ''

/** Robonaut platforms, most preferred first, to choose between robonauts with the same ISRU. */
const PLATFORM_ORDER = ['buggy', 'raygun', 'missile']

/**
 * Robonauts with how they prospect and their ISRU after the stack's smelters, best first: lowest
 * ISRU, then by platform, buggy before raygun before missile.
 * @param {StackCard[]} robonauts @param {StackCard[]} stack @param {Settings} settings
 */
function rankRobonauts(robonauts, stack, settings) {
  const ranked = robonauts.map(sc => {
    const prospects = prospecting(sc.uid, stack, settings) ?? []
    const platforms = prospects.map(p => p.platform)
    return {sc, platforms, isru: Math.min(...prospects.map(p => p.isru)), platformRank: Math.min(...platforms.map(p => PLATFORM_ORDER.indexOf(p)))}
  })
  return ranked.sort((a, b) => a.isru - b.isru || a.platformRank - b.platformRank)
}

/**
 * Calls `visit` with the members of each support chain for `uid` that can support industry: chains
 * with a card that cannot (Magnetoshell) are skipped (J2d). Stops early when `visit` returns true.
 * Returns the cards that kept chains out.
 * @param {string} uid @param {StackCard[]} stack @param {(members: string[]) => boolean|void} visit
 */
function forEachIndustryChain(uid, stack, visit) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const banned = new Set()
  forEachChain(uid, stack, ch => {
    const bad = ch.members.filter(m => byUid.get(m)?.card.effects.noIndustrialize)
    for (const m of bad) banned.add(m)
    return bad.length ? false : visit(ch.members)
  }, 2000)
  return [...banned]
}

/**
 * Each card's status in Rocket Builder: the rules engine's (J3), except for refineries. A refinery
 * is only used here to industrialize, which does not need Therms (J2d, J4b), so a refinery whose
 * supports are all in the stack works without cooling, and so do the supports it uses. Thrusters,
 * robonauts (which prospect, J4b) and card abilities still need their Therms. Pass the engine's
 * `stackStatus` for the stack if it is already worked out.
 * @param {StackCard[]} stack @param {Settings} [settings] @param {ReturnType<typeof stackStatus>} [engineStatus]
 */
export function rocketStatus(stack, settings = DEFAULT_SETTINGS, engineStatus = stackStatus(stack, settings)) {
  const status = new Map(engineStatus)
  const works = (/** @type {string} */ uid) => status.get(uid)?.status === 'ok'
  for (const ref of stack.filter(sc => sc.card.deck === 'refinery' && !works(sc.uid))) {
    // Of the chains that can support industry, the one that leaves the fewest cards short.
    /** @type {string[]|null} */
    let best = null
    forEachIndustryChain(ref.uid, stack, members => {
      const short = members.filter(uid => !works(uid))
      if (!best || short.length < best.length) best = short
      return short.length === 1
    })
    for (const uid of best ?? []) {
      status.set(uid, {status: 'ok', reason: uid === ref.uid
        ? 'Needs no cooling: a refinery only industrializes, which ignores Therms (J2d)'
        : `Works for ${ref.card.name}, which needs no cooling (J2d)`})
    }
  }
  return status
}

/** @template {{max: number, points: number}} T @param {T[]} table @param {number} value @returns {T} */
const band = (table, value) => /** @type {T} */ (table.find(b => value <= b.max) ?? table[table.length - 1])

/**
 * The lightest rocket a thruster can fly from `pool`: each card with mass is decommissioned (E7),
 * heaviest first, if the thruster still works without it and its net thrust does not drop, until
 * none can go. A dead thruster, its old supports and spare radiators go; a support that adds thrust
 * stays. Returns the thruster's result in what is kept, and the cards shed.
 * @param {string} thrusterUid @param {StackCard[]} pool @param {Settings} settings
 */
function lightestFlight(thrusterUid, pool, settings) {
  let keep = pool
  let result = bestChain(thrusterUid, keep, settings)
  /** @type {string[]} */
  const shed = []
  if (!result?.ok || !result.triangle) return {result, shed}
  const candidates = pool.filter(sc => sc.uid !== thrusterUid && cardMass(sc) > 0).sort((a, b) => cardMass(b) - cardMass(a))
  for (let changed = true; changed;) {
    changed = false
    for (const sc of candidates.filter(c => keep.includes(c))) {
      const without = keep.filter(c => c !== sc)
      const r = bestChain(thrusterUid, without, settings)
      if (!r?.ok || !r.triangle || r.triangle.net < /** @type {number} */ (result.triangle?.net)) continue
      keep = without
      result = r
      shed.push(sc.uid)
      changed = true
    }
  }
  return {result, shed}
}

/**
 * Whether the rocket still flies after industrializing (I7), with a sentence saying why: the
 * robonaut, the refinery and the generators and reactors in their support chains are
 * decommissioned; radiators stay (I7g lets the robonaut and refinery ignore Therms). What is left
 * flies if any thruster in it works with net thrust 1 or more once every card it does not need is
 * decommissioned too (see lightestFlight): the scoring thruster `thrusterUid` first, then any other,
 * such as a solar sail.
 * When the robonaut or refinery could be supported more than one way, chains that keep clear of the
 * thruster's own chain are tried first. When nothing flies, the sentence describes the scoring
 * thruster the first way tried, for example "Without Tungsten Resistojet, Foamglass Sintering and
 * Radioisotope Stirling, Magnetocaloric Refrigerator stops working too, and Monoatomic Plug Nozzle
 * works only while afterburning".
 * @param {StackCard[]} stack @param {string} thrusterUid @param {string} robonautUid @param {string} refineryUid
 * @param {Settings} settings
 * @returns {{flies: boolean, detail: string}}
 */
export function fliesAfterIndustrializing(stack, thrusterUid, robonautUid, refineryUid, settings = DEFAULT_SETTINGS) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const name = (/** @type {string} */ uid) => byUid.get(uid)?.card.name ?? uid
  const names = (/** @type {string[]} */ uids) => listNames(uids.map(name))
  const thruster = name(thrusterUid)
  const staysBehind = thrusterUid === robonautUid || thrusterUid === refineryUid
  const role = thrusterUid === robonautUid ? 'robonaut' : 'refinery'
  // Thrusters that might fly on, the scoring thruster first.
  const thrusters = stack.filter(sc => sc.card.thrust && sc.uid !== robonautUid && sc.uid !== refineryUid)
    .sort((a, b) => Number(b.uid === thrusterUid) - Number(a.uid === thrusterUid))
  const thrusterChain = new Set(bestChain(thrusterUid, stack, settings)?.chain?.members ?? [])

  /**
   * The non-radiator supports of each way to support `uid` for industry, fewest shared with the
   * thruster first, and the cards that kept other ways out because they cannot support industry.
   * @param {string} uid
   */
  const supportSets = (uid) => {
    /** @type {Map<string, string[]>} */
    const sets = new Map()
    const banned = forEachIndustryChain(uid, stack, members => {
      const removed = members.filter(m => m !== uid && !byUid.get(m)?.card.radiator).sort()
      sets.set(removed.join(' '), removed)
    })
    const overlap = (/** @type {string[]} */ s) => s.filter(u => thrusterChain.has(u)).length
    return {sets: [...sets.values()].sort((a, b) => overlap(a) - overlap(b)), banned}
  }
  const rob = supportSets(robonautUid)
  const ref = supportSets(refineryUid)
  for (const [uid, {sets, banned}] of /** @type {const} */ ([[robonautUid, rob], [refineryUid, ref]])) {
    if (!sets.length) return {flies: false, detail: `${name(uid)} cannot industrialize: ${names(banned)} cannot support industry`}
  }

  const before = stackStatus(stack, settings)
  let firstMiss = ''
  for (const robSupports of rob.sets) {
    for (const refSupports of ref.sets) {
      const gone = [...new Set([robonautUid, refineryUid, ...robSupports, ...refSupports])]
      const left = stack.filter(sc => !gone.includes(sc.uid))
      /** What became of the scoring thruster, said before naming another that flies. */
      let fate = staysBehind ? `${thruster} stays behind as the ${role}` : gone.includes(thrusterUid) ? `${thruster} leaves with the factory` : ''
      for (const t of thrusters.filter(sc => left.includes(sc))) {
        const {result: f, shed} = lightestFlight(t.uid, left, settings)
        const net = f?.ok && f.triangle ? f.triangle.net : null
        if (net === null || net < 1) {
          if (t.uid === thrusterUid) fate = `${thruster} ${net !== null ? 'can only coast' : f?.needsAfterburn ? 'works only while afterburning' : 'stops working'}`
          continue
        }
        const flight = `without ${names(gone)} (net thrust ${net})${shed.length ? `, with ${names(shed)} decommissioned too` : ''}`
        return {flies: true, detail: t.uid === thrusterUid
          ? `${thruster} still works ${flight}`
          : `${fate ? `${fate}, but ` : ''}${t.card.name} still flies ${flight}`}
      }
      if (firstMiss) continue
      if (staysBehind) {
        const others = thrusters.filter(sc => !gone.includes(sc.uid)).map(sc => sc.card.name)
        firstMiss = `${thruster} is also the ${role}, so it stays behind` +
          (others.length ? `, and ${listNames(others)} cannot fly without ${names(gone.filter(u => u !== thrusterUid))}` : '')
        continue
      }
      const r = bestChain(thrusterUid, left, settings)
      const after = stackStatus(left, settings)
      const stopped = left.filter(sc => sc.uid !== thrusterUid && before.get(sc.uid)?.status === 'ok' && after.get(sc.uid)?.status === 'no').map(sc => sc.uid)
      const reason = r?.problems[0]
      const problem = reason?.startsWith(`${thruster} `) ? `it ${reason.slice(thruster.length + 1)}` : reason
      const outcome = !r ? `${thruster} leaves with the factory`
        : r.needsAfterburn ? `${thruster} works only while afterburning`
        : r.ok ? `${thruster} can only coast (net thrust ${r.triangle?.net ?? 0})`
        : `${thruster} stops working${problem ? `: ${problem}` : ''}`
      firstMiss = `Without ${names(gone)}, ${stopped.length ? `${names(stopped)} ${stopped.length === 1 ? 'stops' : 'stop'} working too, and ` : ''}${outcome}`
    }
  }
  return {flies: false, detail: firstMiss}
}

/**
 * The score of a finished stack, launched in a game with `options`. `turnsUnused` is the turns
 * short of par at launch (see parOf): it scores for an early launch, or with the aqua option costs
 * for a late one when negative. With the aqua option, `aqua` is the aqua the player has left, which
 * fills fuel tanks at launch.
 *
 * Fuel scores twice over: the thruster's fuel number a burn on the fuelUse table, for its
 * steady-state use, and the turns it takes to fill the tanks still to load for BURNS burns at
 * fuelingRate(options) tanks a turn, each costing as a turn past par does.
 * @param {StackCard[]} stack
 * @param {{turnsUnused?: number, aqua?: number, options?: {aqua?: boolean, sales?: boolean}}} [launch]
 * @returns {RocketScore}
 */
export function scoreRocket(stack, {turnsUnused = 0, aqua = 0, options = {}} = {}) {
  const settings = DEFAULT_SETTINGS
  /** @param {string} reason @returns {RocketScore} */
  const none = (reason) => ({valid: false, reason, total: 0, lines: [], thruster: null, robonaut: null, refinery: null, fuelingTurns: 0})
  const dm = dryMass(stack, 0)
  if (!dm.canMove) return none(`Dry mass ${dm.raw} is over 23, so the rocket cannot move`)

  const status = stackStatus(stack, settings)
  const ok = (/** @type {StackCard} */ sc) => status.get(sc.uid)?.status === 'ok'
  const thrusters = stack.filter(sc => sc.card.thrust && ok(sc))
    .map(sc => ({sc, result: /** @type {NonNullable<ReturnType<typeof bestChain>>} */ (bestChain(sc.uid, stack, settings))}))
    .filter(t => t.result.ok && t.result.triangle && t.result.triangle.net >= 1)
  const robonauts = stack.filter(sc => sc.card.deck === 'robonaut' && ok(sc))
  const working = rocketStatus(stack, settings, status)
  const refineries = stack.filter(sc => sc.card.deck === 'refinery' && working.get(sc.uid)?.status === 'ok')
  const missing = /** @type {string[]} */ ([
    !thrusters.length && 'thruster that can move',
    !robonauts.length && 'robonaut',
    !refineries.length && 'refinery',
  ].filter(Boolean))
  if (missing.length) return none(`Needs an operational ${listNames(missing)}`)

  // A belt roll (H10) is 1d6 minus net thrust, against every card's rad-hardness, except cards
  // immune to belt rolls. A valid rocket always has exposed cards: its robonaut and refinery.
  const exposed = stack.filter(sc => !sc.card.effects.beltImmune)
  const minRadHard = Math.min(...exposed.map(cardRadHard))
  const leastHard = exposed.filter(sc => cardRadHard(sc) === minRadHard).map(sc => sc.card.name)
  const immune = stack.filter(sc => sc.card.effects.beltImmune).map(sc => sc.card.name)
  const immuneNote = immune.length ? `; ${listNames(immune)} ${immune.length === 1 ? 'is' : 'are'} immune to belt rolls` : ''
  const neptune = stackStatus(stack, {...settings, zone: 'neptune'})
  const parachute = stack.find(sc => sc.card.effects.aerobrakeSafe && ok(sc))
  // The sails are the cards that burn up in an aerobrake (H6b).
  const sail = stack.find(sc => sc.card.effects.aerobrakeBurnup)
  const massBand = band(SCORING.dryMass, dm.raw)

  /** @type {RocketScore|null} */
  let best = null
  for (const t of thrusters) {
    const tri = /** @type {NonNullable<typeof t.result.triangle>} */ (t.result.triangle)
    const needed = tanksForBurns(dm.raw, tri.fuelValue)
    const tanks = Math.max(0, needed - (options.aqua ? aqua : 0))
    const fuelDetail = `${plural(needed, 'tank')}${options.aqua ? ` − ${aqua} aqua on hand = ${tanks}` : ''}` +
      `${stripDryMass(dm.raw) + needed > MAX_WET_MASS ? `, more than the ${MAX_WET_MASS} the strip holds` : ''}`
    const rate = fuelingRate(options)
    const fueling = fuelingTurns(tanks, rate)
    /** @type {ScoreLine[]} */
    const fuelLines = [
      {label: 'Fuel use', points: fuelUsePoints(tri.fuelValue), detail: `${tri.fuel} a burn`},
      {label: 'Fueling', points: fueling ? -fueling * SCORING.earlyLaunchPerTurn : 0,
        detail: `${fuelDetail}${tanks ? `, at ${rate} a turn: ${plural(fueling, 'turn')}` : ''}`},
    ]
    // Ranked, so that among rockets with the same total the better robonaut is kept.
    for (const {sc: rob, isru, platforms} of rankRobonauts(robonauts, stack, settings)) {
      for (const ref of refineries) {
        /** @type {ScoreLine[]} */
        const lines = [
          {label: 'Dry mass', points: massBand.points, detail: `${dm.raw} (${massBand.label})`},
          ...fuelLines,
          {label: 'Thrust', points: thrustPoints(tri.net), detail: thrustDetail(tri)},
          {label: 'Prospecting', points: SCORING.prospectingBase - isru, detail: `${rob.card.name}, ISRU ${isru}`},
        ]
        /** A bonus, listed whether earned or missed, so players can see what they are missing and why. */
        const bonus = (/** @type {boolean} */ earned, /** @type {string} */ label, /** @type {number} */ points,
          /** @type {string} */ earnedDetail, /** @type {string} */ missedDetail) => {
          lines.push(earned ? {label, points, detail: earnedDetail} : {label, points: 0, possible: points, detail: missedDetail, missed: true})
        }
        const net = tri.net
        const thruster = t.sc.card.name
        bonus(minRadHard >= 6 - net, 'Rad-hard', SCORING.radHard, `lowest ${minRadHard} ≥ 6 − thrust ${net}${immuneNote}`,
          `lowest ${minRadHard} (${listNames(leastHard)}) is under 6 − thrust ${net} = ${6 - net}${immuneNote}`)
        bonus(tri.fuelType === 'dirt', 'Dirt fuel', SCORING.dirtFuel, `${thruster} burns dirt`, `${thruster} burns water`)
        const industrialized = fliesAfterIndustrializing(stack, t.sc.uid, rob.uid, ref.uid, settings)
        bonus(industrialized.flies, 'Flies after industrializing', SCORING.industrialize, industrialized.detail, industrialized.detail)
        bonus(!!parachute, 'Parachute', SCORING.parachute, parachute?.card.name ?? '', 'the stack does not have an operational aerobrake-safe card')
        bonus(!!sail, 'Solar sail', SCORING.sail, sail?.card.name ?? '', 'the stack does not have a solar sail')
        bonus(rob.card.spectral === ref.card.spectral, 'Same spectral type', SCORING.spectral,
          `${rob.card.name} and ${ref.card.name} are both ${rob.card.spectral}`,
          `${rob.card.name} is ${rob.card.spectral}; ${ref.card.name} is ${ref.card.spectral}`)
        bonus(platforms.some(p => p !== 'missile'), 'Raygun or buggy', SCORING.raygunOrBuggy,
          `${rob.card.name} is a ${listNames(platforms.filter(p => p !== 'missile'))}`, `${rob.card.name} is a missile`)
        const outer = neptune.get(t.sc.uid)
        bonus(outer?.status === 'ok', 'Outer-planet ready', SCORING.outerPlanets, `${thruster} works in the Neptune zone`,
          `${thruster} does not work in the Neptune zone${outer?.reason ? `: ${outer.reason}` : ''}`)
        if (turnsUnused) {
          lines.push({label: turnsUnused > 0 ? 'Early launch' : 'Late launch', points: turnsUnused * SCORING.earlyLaunchPerTurn,
            // Without the aqua option the game ends after TURNS turns, so a launch can only be early.
            detail: !options.aqua ? `${plural(turnsUnused, 'turn')} unused`
              : `${plural(Math.abs(turnsUnused), 'turn')} ${turnsUnused > 0 ? 'short of' : 'past'} par ${parOf(options)}`})
        }
        const total = lines.reduce((sum, l) => sum + l.points, 0)
        if (!best || total > best.total) {
          best = {valid: true, reason: null, total, lines, thruster: t.sc.uid, robonaut: rob.uid, refinery: ref.uid, fuelingTurns: fueling}
        }
      }
    }
  }
  return /** @type {RocketScore} */ (best)
}

/**
 * The dry mass, thruster and robonaut to show for a stack. When the rocket scores, the thruster and
 * robonaut are the ones its score uses. Otherwise they are the best in the stack so far,
 * operational ones first: the thruster with the most net thrust, and the robonaut with the lowest
 * ISRU, then buggy before raygun before missile. A thruster that does not have a support chain yet
 * shows its card's own triangle with the stack's weight class.
 * @param {StackCard[]} stack @param {RocketScore} score
 * @returns {{dryMass: DryMassPart, thruster: ThrusterPart|null, robonaut: RobonautPart|null}}
 */
export function rocketParts(stack, score) {
  const settings = DEFAULT_SETTINGS
  const status = stackStatus(stack, settings)
  const dm = dryMass(stack, settings.cargoFTs)
  const weightClass = dm.weightClass.modifier
  /** Sorts by each key in turn, larger first. @template T @param {T[]} items @param {(t: T) => number[]} key */
  const best = (items, key) => [...items].sort((a, b) => {
    const ka = key(a), kb = key(b)
    const i = ka.findIndex((v, j) => v !== kb[j])
    return i < 0 ? 0 : kb[i] - ka[i]
  })[0] ?? null

  const thrusters = stack.filter(sc => sc.card.thrust).map(sc => {
    const r = /** @type {NonNullable<ReturnType<typeof bestChain>>} */ (bestChain(sc.uid, stack, settings))
    const t = /** @type {NonNullable<typeof sc.card.thrust>} */ (sc.card.thrust)
    /** @type {TriangleFace} */
    const triangle = r.triangle ?? {
      net: t.base + weightClass, fuel: t.fuel, fuelType: t.fuelType, afterburn: t.afterburn, afterburnUsed: false, solar: sc.card.solar, push: t.push,
    }
    return {sc, r, part: {uid: sc.uid, name: sc.card.name, triangle, operational: r.ok}}
  })
  const thruster = best(thrusters, ({sc, r}) => [
    sc.uid === score.thruster ? 1 : 0, r.ok && (r.triangle?.net ?? 0) >= 1 ? 1 : 0, r.ok ? 1 : 0, r.needsAfterburn ? 1 : 0,
    r.triangle ? 1 : 0, r.triangle?.net ?? 0, -(r.triangle?.fuelValue ?? 0),
  ])

  const robonauts = rankRobonauts(stack.filter(sc => sc.card.deck === 'robonaut' && sc.card.isru), stack, settings)
  const robonautOk = (/** @type {{sc: StackCard}} */ r) => status.get(r.sc.uid)?.status === 'ok'
  const robonaut = robonauts.find(r => r.sc.uid === score.robonaut) ?? robonauts.find(robonautOk) ?? robonauts[0]

  return {
    dryMass: {mass: dm.raw, weightClass: dm.weightClass.label, canMove: dm.canMove},
    thruster: thruster?.part ?? null,
    robonaut: robonaut ? {uid: robonaut.sc.uid, name: robonaut.sc.card.name, platforms: robonaut.platforms, isru: robonaut.isru, operational: robonautOk(robonaut)} : null,
  }
}
