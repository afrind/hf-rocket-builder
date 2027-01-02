// Support chains and thrust triangles for High Frontier 4 All patent cards
// (core rules B2, H2–H3, J1–J5). Pure functions: no DOM, no React.

import {parseFrac, mul, fracToString, toNumber} from './fraction.js'
import {weightClassAt, stripDryMass, MAX_DRY_MASS, wetSteps} from './fuelStrip.js'

/** @typedef {'thruster'|'robonaut'|'refinery'|'reactor'|'generator'|'radiator'} Deck */
/** @typedef {'⟛'|'e'} GenType */
/** @typedef {'X'|'∿'|'💣'} ReactorType */
/** @typedef {'generator'|'reactor'} SupportKind */
/** @typedef {{base: number, fuel: string, fuelType: 'water'|'dirt', bonusPivots: number, afterburn: number|null, push: boolean}} ThrustTriangle */
/** @typedef {{mass: number, radHard: number, therms: number}} RadiatorFace */
/**
 * Abilities that change what this tool computes (set per card by scripts/build-cards.mjs).
 * @typedef {{
 *   noIndustrialize?: boolean, selfCooling?: boolean,
 *   decommissionBelowRadHard?: number, pushedThrust?: number, pushedIsru?: number, heavyOneUse?: boolean,
 *   isruModifier?: number, aerostatIsruModifier?: number,
 *   sizeRollModifier?: {value: number, spectral?: string, platform?: string},
 *   reroll?: boolean, aerobrakeBurnup?: boolean, aerobrakeSafe?: boolean, beltImmune?: boolean
 * }} Effects
 */
/**
 * One side of a patent card.
 * @typedef {{
 *   id: string, cardId: string, deck: Deck, side: 'white'|'black', spectral: string, name: string,
 *   mass: number, radHard: number, thrust: ThrustTriangle|null, solar: boolean, airEater: boolean,
 *   isru: {value: number, platforms: string[]}|null,
 *   provides: {generator: GenType[], reactor: ReactorType[]},
 *   requires: {generator: GenType[], reactor: ReactorType[], therms: number},
 *   modifier: {thrust: number, fuel: string}|null,
 *   radiator: {light: RadiatorFace, heavy: RadiatorFace}|null,
 *   ability: string|null, effects: Effects
 * }} Card
 */
/** A card in the stack. `heavy` is a radiator's orientation. @typedef {{uid: string, card: Card, heavy?: boolean}} StackCard */
/** @typedef {{zone: string, powersat: boolean, afterburn: boolean, cargoFTs: number}} Settings */
/** `from` needs a support of `kind`, and `to` provides it as `subtype`. @typedef {{from: string, to: string, kind: SupportKind, subtype: string}} Link */
/** @typedef {{members: string[], links: Link[]}} Chain */
/** @typedef {{label: string, value: number}} ThrustLine */
/**
 * One row of a thruster's fuel table: loads from `fromSteps` to `toSteps` fuel steps share a weight
 * class and net thrust. `burns` is the burns those loads give, from the least to the most; null when
 * the thruster uses no fuel.
 * @typedef {{fromSteps: number, toSteps: number, maxWetMass: string, weightClass: string, net: number, netAfterburn: number|null,
 *   burns: {from: number, to: number}|null}} FuelRow
 */
/**
 * @typedef {{
 *   base: number, net: number, lines: ThrustLine[], thrustBeforeClass: number,
 *   fuel: string, fuelValue: number, fuelLines: {label: string, value: string}[],
 *   fuelType: 'water'|'dirt', bonusPivots: number, afterburn: number|null, afterburnUsed: boolean,
 *   push: boolean, pushed: boolean, solar: boolean,
 *   dryMass: number, weightClass: string, bands: FuelRow[],
 *   coastOnly: boolean, maxLandingSize: number|null, airEaterTanks: number|null
 * }} TriangleResult
 */
/** The parts of a triangle that a drawing of it shows. @typedef {Pick<TriangleResult, 'net'|'fuel'|'fuelType'|'afterburn'|'afterburnUsed'|'solar'|'push'>} TriangleFace */
/**
 * @typedef {{
 *   rootUid: string, ok: boolean, needsAfterburn: boolean, problems: string[], notes: string[],
 *   chain: Chain|null, relevant: string[],
 *   therms: {needed: number, radiators: number, afterburn: number},
 *   radHard: number|null, radHardCards: string[], radHardImmune: string[], industrializeOk: boolean|null,
 *   triangle: TriangleResult|null
 * }} RootResult
 */
/** @typedef {{supply: number, operational: Set<string>, supportUids: Set<string>}} RadiatorSupply */
/**
 * Everything worked out once per stack and settings.
 * @typedef {{
 *   stack: StackCard[], settings: Settings, byUid: Map<string, StackCard>,
 *   zone: typeof ZONES[number], neptune: boolean, radiators: RadiatorSupply,
 *   operational: (uid: string) => boolean
 * }} Context
 */
/** 'status' stops at the first working chain; 'selection' prefers chains using more selected cards; 'best' prefers fewer cards. @typedef {'status'|'selection'|'best'} Mode */

/** @type {{id: string, label: string, modifier: number|null}[]} Heliocentric zones and their solar thrust modifier (B7g, H3c). */
export const ZONES = [
  {id: 'mercury', label: 'Mercury', modifier: 2},
  {id: 'venus', label: 'Venus', modifier: 1},
  {id: 'earth', label: 'Earth', modifier: 0},
  {id: 'mars', label: 'Mars', modifier: -1},
  {id: 'ceres', label: 'Ceres', modifier: -2},
  {id: 'jupiter', label: 'Jupiter', modifier: -3},
  {id: 'saturn', label: 'Saturn', modifier: -4},
  {id: 'uranus', label: 'Uranus', modifier: -5},
  {id: 'neptune', label: 'Neptune', modifier: null},
]

/** @type {Record<string, string>} */
export const SUBTYPE_LABEL = {
  '⟛': 'pulsed generator',
  'e': 'electric generator',
  'X': 'exotic reactor',
  '∿': 'stationary reactor',
  '💣': 'burst plasma reactor',
}

/** @type {Settings} */
export const DEFAULT_SETTINGS = {zone: 'earth', powersat: false, afterburn: false, cargoFTs: 0}

/** How many support chains to try for one card before giving up (reported in the result). */
export const CHAIN_LIMIT = 200000

const ACTIVATABLE = new Set(['thruster', 'robonaut', 'refinery'])
const PROSPECT_EFFECTS = /** @type {(keyof Effects)[]} */ (['isruModifier', 'aerostatIsruModifier', 'sizeRollModifier', 'reroll', 'pushedIsru'])

/** @param {StackCard} sc @returns {RadiatorFace} */
function face(sc) {
  const r = sc.card.radiator
  return r ? r[sc.heavy ? 'heavy' : 'light'] : {mass: sc.card.mass, radHard: sc.card.radHard, therms: 0}
}

/** @param {StackCard} sc */
export const cardMass = (sc) => face(sc).mass
/** @param {StackCard} sc */
export const cardRadHard = (sc) => face(sc).radHard
/** @param {StackCard} sc */
export const radiatorTherms = (sc) => face(sc).therms

/** @param {StackCard[]} cards */
const thermsOf = (cards) => cards.reduce((s, sc) => s + sc.card.requires.therms, 0)

/** @param {StackCard[]} cards */
const names = (cards) => cards.map(sc => sc.card.name).join(', ')

/** "1 Therm", "2 Therms". @param {number} n @param {string} word */
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "+2", "+0" or "−1", with a true minus sign. @param {number} n */
export const signed = (n) => n < 0 ? `−${-n}` : `+${n}`

/** Whether a card can be in a chain that industrializes (J2d): not Magnetoshell, nor solar at Neptune (J3a). @param {Card} card @param {boolean} neptune */
const supportsIndustry = (card, neptune) => !card.effects.noIndustrialize && !(neptune && card.solar)

/**
 * The lowest rad-hard among `cards` that a belt or flare roll can hit (H10), and the cards that have
 * it. Cards immune to those rolls (the sails, beltImmune) are left out, and listed in `immune`;
 * `radHard` is null when every card is immune.
 * @param {StackCard[]} cards
 * @returns {{radHard: number|null, lowest: StackCard[], immune: StackCard[]}}
 */
export function beltRadHard(cards) {
  const exposed = cards.filter(sc => !sc.card.effects.beltImmune)
  const radHard = exposed.length ? Math.min(...exposed.map(cardRadHard)) : null
  return {radHard, lowest: exposed.filter(sc => cardRadHard(sc) === radHard), immune: cards.filter(sc => sc.card.effects.beltImmune)}
}

/** "an e generator", "a ⟛ generator", "an X or 💣 reactor". @param {string} what */
const article = (what) => /^[eX]/.test(what) ? `an ${what}` : `a ${what}`

/** @param {StackCard[]} stack @param {number} cargoFTs */
export function dryMass(stack, cargoFTs) {
  const raw = stack.reduce((sum, sc) => sum + cardMass(sc), 0) + Math.max(0, Math.floor(cargoFTs))
  const strip = stripDryMass(raw)
  return {raw, strip, canMove: strip <= MAX_DRY_MASS, weightClass: weightClassAt(strip)}
}

/** @param {StackCard} sc @returns {{uid: string, kind: SupportKind, subtypes: string[]}[]} */
function requirementsOf(sc) {
  /** @type {SupportKind[]} */
  const kinds = ['generator', 'reactor']
  return kinds.filter(kind => sc.card.requires[kind].length).map(kind => ({uid: sc.uid, kind, subtypes: sc.card.requires[kind]}))
}

/** @param {Card} card @param {SupportKind} kind @param {string[]} subtypes */
const providesOneOf = (card, kind, subtypes) => /** @type {string[]} */ (card.provides[kind]).find(t => subtypes.includes(t))

/** @param {Card} card */
export function describeRequirements(card) {
  /** @type {string[]} */
  const parts = []
  if (card.requires.generator.length) parts.push(`${card.requires.generator.join(' or ')} generator`)
  if (card.requires.reactor.length) parts.push(`${card.requires.reactor.join(' or ')} reactor`)
  if (card.requires.therms) parts.push(plural(card.requires.therms, 'Therm'))
  return parts
}

/**
 * Would adding `link` close a support loop without a reactor in it?
 *
 * J1e lets a pulsed generator and a reactor support each other. This tool reads that as a case of
 * recirculating power: any loop works if it runs through a reactor, the energy source, such as
 * reactor → capacitor bank → electric generator → reactor. A loop of generators alone would be a
 * perpetual motion machine, so it is rejected. (The core decks cannot form a generator-only loop.)
 * @param {Link[]} links @param {Link} link @param {Map<string, StackCard>} byUid
 */
function makesBadLoop(links, link, byUid) {
  const isReactor = (/** @type {string} */ uid) => /** @type {StackCard} */ (byUid.get(uid)).card.deck === 'reactor'
  if (isReactor(link.from) || isReactor(link.to)) return false
  // Every loop through `link` contains a reactor unless link.to reaches link.from avoiding reactors.
  const todo = [link.to]
  const seen = new Set(todo)
  while (todo.length) {
    const node = /** @type {string} */ (todo.pop())
    if (node === link.from) return true
    for (const l of links) {
      if (l.from === node && !seen.has(l.to) && !isReactor(l.to)) { seen.add(l.to); todo.push(l.to) }
    }
  }
  return false
}

/**
 * Calls `visit` with every way to satisfy `rootUid`'s support requirements (and its supports'
 * requirements, J1c) using cards from `pool`. Each requirement gets exactly one support (J1b); one
 * support may serve several cards (J1b). Stops early when `visit` returns true. Therms and solar
 * power are checked by the caller.
 * @param {string} rootUid @param {StackCard[]} pool @param {(chain: Chain) => boolean|void} visit
 * @param {number} [limit]
 */
export function forEachChain(rootUid, pool, visit, limit = CHAIN_LIMIT) {
  const byUid = new Map(pool.map(sc => [sc.uid, sc]))
  const root = byUid.get(rootUid)
  let count = 0
  let stop = false
  let truncated = false
  /** @param {Set<string>} members @param {Link[]} links @param {{uid: string, kind: SupportKind, subtypes: string[]}[]} queue */
  const search = (members, links, queue) => {
    if (stop) return
    if (!queue.length) {
      if (count >= limit) { truncated = true; stop = true; return }
      count++
      if (visit({members: [...members], links})) stop = true
      return
    }
    const [req, ...rest] = queue
    for (const sc of pool) {
      if (stop) return
      if (sc.uid === req.uid) continue
      const subtype = providesOneOf(sc.card, req.kind, req.subtypes)
      if (!subtype) continue
      /** @type {Link} */
      const link = {from: req.uid, to: sc.uid, kind: req.kind, subtype}
      if (members.has(sc.uid)) {
        if (!makesBadLoop(links, link, byUid)) search(members, [...links, link], rest)
      } else {
        search(new Set([...members, sc.uid]), [...links, link], [...rest, ...requirementsOf(sc)])
      }
    }
  }
  if (root) search(new Set([rootUid]), [], requirementsOf(root))
  return {count, truncated}
}

/** All chains, for tests and small pools. @param {string} rootUid @param {StackCard[]} pool @param {number} [limit] */
export function enumerateChains(rootUid, pool, limit = CHAIN_LIMIT) {
  /** @type {Chain[]} */
  const out = []
  forEachChain(rootUid, pool, ch => { out.push(ch) }, limit)
  return out
}

/** @param {string} uid @param {StackCard[]} pool */
const hasChain = (uid, pool) => forEachChain(uid, pool, () => true).count > 0

/**
 * Why `uid` has no support chain in `pool`, naming any missing support and whether the stack has one.
 * @param {string} uid @param {StackCard[]} pool @param {StackCard[]} stack @param {Set<string>} [visited]
 * @returns {string[]}
 */
function diagnose(uid, pool, stack, visited = new Set()) {
  const sc = pool.find(s => s.uid === uid)
  if (!sc) return []
  if (visited.has(uid)) return [`${sc.card.name} closes a support loop without a reactor, which cannot work`]
  const seen = new Set([...visited, uid])
  for (const req of requirementsOf(sc)) {
    const what = `${req.subtypes.join(' or ')} ${req.kind}`
    const candidates = pool.filter(p => p.uid !== uid && providesOneOf(p.card, req.kind, req.subtypes))
    if (!candidates.length) {
      const inStack = stack.filter(p => p.uid !== uid && !pool.includes(p) && providesOneOf(p.card, req.kind, req.subtypes))
      const hint = inStack.length ? ` (the stack has ${names(inStack)})` : ''
      return [`${sc.card.name} needs ${article(what)}${pool === stack ? ', and the stack does not have one' : ''}${hint}`]
    }
    if (!candidates.some(c => hasChain(c.uid, pool))) {
      return [`${sc.card.name} needs ${article(what)}, but ${names(candidates)} cannot be supported:`,
        ...candidates.flatMap(c => diagnose(c.uid, pool, stack, seen).map(s => `  ${s}`))]
    }
  }
  return [`${sc.card.name}: these supports would have to power each other in a loop without a reactor, which cannot work`]
}

/**
 * Radiator Therms available to the stack (J4). A radiator that needs a support counts only if some
 * support chain for it works: no solar card at Neptune, and its Therms covered. A self-cooling
 * radiator (Magnetocaloric Refrigerator) may cool its own supports (J4b).
 * @param {StackCard[]} stack @param {boolean} neptune @returns {RadiatorSupply}
 */
function computeRadiatorSupply(stack, neptune) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const radiators = stack.filter(sc => sc.card.radiator)
  const needsSupport = (/** @type {StackCard} */ sc) => requirementsOf(sc).length > 0
  const operational = new Set(radiators.filter(sc => !needsSupport(sc)).map(sc => sc.uid))
  let supply = radiators.filter(sc => operational.has(sc.uid)).reduce((s, sc) => s + radiatorTherms(sc), 0)
  /** @type {Set<string>} */
  const supportUids = new Set()
  for (const sc of radiators.filter(needsSupport)) {
    const own = sc.card.effects.selfCooling ? radiatorTherms(sc) : 0
    /** @type {Chain|null} */
    let found = null
    forEachChain(sc.uid, stack, ch => {
      const members = ch.members.map(uid => /** @type {StackCard} */ (byUid.get(uid)))
      if (neptune && members.some(m => m.card.solar)) return false
      if (thermsOf(members) > supply + own) return false
      found = ch
      return true
    })
    if (found) {
      operational.add(sc.uid)
      supply += radiatorTherms(sc)
      for (const uid of /** @type {Chain} */ (found).members) if (uid !== sc.uid) supportUids.add(uid)
    }
  }
  return {supply, operational, supportUids}
}

/** @type {WeakMap<StackCard[], Map<string, Context>>} */
const contexts = new WeakMap()

/** The analysis context for a stack and settings, cached while the same stack array is in use. @param {StackCard[]} stack @param {Settings} settings @returns {Context} */
function context(stack, settings) {
  const key = JSON.stringify(settings)
  let perStack = contexts.get(stack)
  if (!perStack) { perStack = new Map(); contexts.set(stack, perStack) }
  let ctx = perStack.get(key)
  if (!ctx) {
    const zone = ZONES.find(z => z.id === settings.zone) ?? ZONES[2]
    const neptune = zone.modifier === null
    /** @type {Map<string, boolean>} */
    const memo = new Map()
    /** @type {Context} */
    const c = {
      stack, settings, zone, neptune,
      byUid: new Map(stack.map(sc => [sc.uid, sc])),
      radiators: computeRadiatorSupply(stack, neptune),
      operational: (uid) => {
        const known = memo.get(uid)
        if (known !== undefined) return known
        const sc = c.byUid.get(uid)
        const ok = !!sc && (sc.card.radiator ? c.radiators.operational.has(uid) : analyzeRoot(sc, stack, c, 'status').ok)
        memo.set(uid, ok)
        return ok
      },
    }
    ctx = c
    perStack.set(key, ctx)
  }
  return ctx
}

/** Radiator supply for a stack and settings (cached). @param {StackCard[]} stack @param {Settings} [settings] */
export function radiatorSupply(stack, settings = DEFAULT_SETTINGS) {
  return context(stack, settings).radiators
}

/**
 * Supports whose movement modifiers apply (J5): in the chain, and needed by the activated card or by a
 * support that itself applies. Supports needed only for reactors do not count (J5d).
 * @param {string} rootUid @param {Chain} chain @param {Map<string, StackCard>} byUid
 */
function modifyingSupports(rootUid, chain, byUid) {
  const applies = new Set()
  const queue = [rootUid]
  while (queue.length) {
    const uid = /** @type {string} */ (queue.shift())
    if (uid !== rootUid && /** @type {StackCard} */ (byUid.get(uid)).card.deck === 'reactor') continue
    for (const l of chain.links) {
      if (l.from === uid && l.to !== rootUid && !applies.has(l.to)) { applies.add(l.to); queue.push(l.to) }
    }
  }
  return chain.members.filter(uid => applies.has(uid))
}

/**
 * Checks one support chain for `root` (operational status, J3) and works out its thrust triangle.
 * @param {StackCard} root @param {Chain} chain @param {Context} ctx @param {boolean} afterburn
 * @returns {RootResult}
 */
function evaluate(root, chain, ctx, afterburn) {
  const {byUid, stack, settings, zone, radiators} = ctx
  const members = chain.members.map(uid => /** @type {StackCard} */ (byUid.get(uid)))
  /** @type {string[]} */
  const problems = []
  /** @type {string[]} */
  const notes = []
  let otherProblem = false
  const thrust = root.card.thrust
  const needed = thermsOf(members)
  const canAfterburn = !!thrust && thrust.afterburn !== null
  const afterburnTherm = canAfterburn && afterburn ? 1 : 0

  // Project Valkyrie decommissions low rad-hard cards when the thruster activates (J1c), radiators included.
  let supply = radiators.supply
  const valkyries = thrust ? members.filter(sc => sc.card.effects.decommissionBelowRadHard !== undefined) : []
  if (valkyries.length) {
    const limit = Math.max(...valkyries.map(sc => /** @type {number} */ (sc.card.effects.decommissionBelowRadHard)))
    const victims = stack.filter(sc => cardRadHard(sc) < limit)
    const inChain = victims.filter(sc => chain.members.includes(sc.uid))
    const others = victims.filter(sc => !chain.members.includes(sc.uid))
    if (inChain.length) {
      otherProblem = true
      problems.push(`Activating ${names(valkyries)} decommissions ${names(inChain)} (rad-hard below ${limit}), which this chain needs`)
    }
    if (others.length) {
      notes.push(`Activating ${names(valkyries)} decommissions ${names(others)} in this stack (rad-hard below ${limit}), and any Humans below rad-hard ${limit}`)
      supply = computeRadiatorSupply(stack.filter(sc => !victims.includes(sc)), ctx.neptune).supply
    }
  }

  const thermShort = needed > supply + afterburnTherm
  const thermProblem = problems.length
  if (thermShort) {
    problems.push(`The chain needs ${plural(needed, 'Therm')} of cooling; ` +
      (supply < radiators.supply ? `after ${names(valkyries)} decommissions radiators, ` : '') +
      `the stack's radiators give ${supply}` + (afterburnTherm ? ' plus 1 from afterburn' : ''))
  }

  const pushed = !!thrust && thrust.push && settings.powersat
  const solarCards = members.filter(sc => sc.card.solar)
  if (ctx.neptune && solarCards.length && !pushed) {
    otherProblem = true
    problems.push(`${names(solarCards)} ${solarCards.length === 1 ? 'is' : 'are'} solar-powered and ${solarCards.length === 1 ? 'does' : 'do'} not work in the Neptune zone without a Powersat push (J3a)`)
  }

  const oneUse = stack.filter(sc => sc.heavy && sc.card.effects.heavyOneUse && radiators.operational.has(sc.uid))
  if (needed > 0 && oneUse.length) {
    notes.push(`${names(oneUse)} ${oneUse.length === 1 ? 'turns' : 'turn'} to the light orientation after the first use, which lowers the stack's Therms`)
  }

  const relevant = modifyingSupports(root.uid, chain, byUid)
  const relevantCards = relevant.map(uid => /** @type {StackCard} */ (byUid.get(uid)))
  const ignored = members.filter(sc => sc.uid !== root.uid && !relevant.includes(sc.uid) && (sc.card.modifier || sc.card.solar))
  if (thrust && ignored.length) {
    notes.push(`${names(ignored)} only ${ignored.length === 1 ? 'supports' : 'support'} reactors here, so ${ignored.length === 1 ? 'its' : 'their'} movement modifiers do not apply (J5d)`)
  }

  /** @type {TriangleResult|null} */
  let triangle = null
  if (thrust) {
    const dm = dryMass(stack, settings.cargoFTs)
    /** @type {ThrustLine[]} */
    const lines = [{label: 'Base thrust', value: thrust.base}]
    const solar = root.card.solar || relevantCards.some(sc => sc.card.solar)
    if (solar) {
      if (zone.modifier !== null) lines.push({label: `Solar power, ${zone.label} zone`, value: zone.modifier})
      else if (pushed) lines.push({label: 'Solar power, Neptune zone with push', value: -6})
    }
    if (pushed) lines.push({label: 'Powersat push', value: 1})
    if (pushed && root.card.effects.pushedThrust) lines.push({label: `${root.card.name} ability (pushed)`, value: root.card.effects.pushedThrust})
    for (const sc of relevantCards) {
      if (sc.card.modifier && sc.card.modifier.thrust !== 0) lines.push({label: sc.card.name, value: sc.card.modifier.thrust})
    }
    const thrustBeforeClass = lines.reduce((s, l) => s + l.value, 0)
    if (afterburnTherm) {
      // The weight class is read after the afterburn fuel is spent (H3b): with just enough fuel to
      // afterburn, that is the dry mass.
      lines.splice(1, 0, {label: `Afterburn (spend ${plural(/** @type {number} */ (thrust.afterburn), 'fuel step')}; weight class read after spending, H3b)`, value: 1})
    }
    lines.push({label: `${dm.weightClass.label} weight class (dry mass ${dm.strip})`, value: dm.weightClass.modifier})
    const net = thrustBeforeClass + afterburnTherm + dm.weightClass.modifier

    let fuel = parseFrac(thrust.fuel)
    const fuelLines = [{label: 'Base fuel consumption', value: thrust.fuel}]
    for (const sc of relevantCards) {
      if (sc.card.modifier && sc.card.modifier.fuel !== '1/1') {
        fuel = mul(fuel, parseFrac(sc.card.modifier.fuel))
        fuelLines.push({label: sc.card.name, value: `× ${sc.card.modifier.fuel}`})
      }
    }

    triangle = {
      base: thrust.base, net, lines, thrustBeforeClass,
      fuel: fracToString(fuel), fuelValue: toNumber(fuel), fuelLines,
      fuelType: thrust.fuelType, bonusPivots: thrust.bonusPivots, afterburn: thrust.afterburn, afterburnUsed: afterburnTherm === 1,
      push: thrust.push, pushed, solar,
      dryMass: dm.strip, weightClass: dm.weightClass.label, bands: [],
      coastOnly: net <= 0,
      maxLandingSize: net > 0 ? net - 1 : null,
      airEaterTanks: null,
    }
    if (!dm.canMove) {
      otherProblem = true
      problems.push(`Dry mass ${dm.strip} is over ${MAX_DRY_MASS}; the rocket cannot move until it sheds mass (F2a)`)
    }
    if (net <= 0) notes.push('Net thrust is 0 or less: the rocket can only coast (H2b)')
  }

  // Afterburning fixes the chain only if a single missing Therm is its only problem (J4d).
  const needsAfterburn = thermShort && !otherProblem && canAfterburn && !afterburn && needed <= supply + 1
  if (needsAfterburn) problems[thermProblem] += '. Afterburning gives the missing Therm (J4d)'

  return {
    rootUid: root.uid, ok: problems.length === 0, needsAfterburn, problems, notes, chain, relevant,
    therms: {needed, radiators: supply, afterburn: afterburnTherm},
    ...activationRadHard(members, needed - afterburnTherm, ctx), industrializeOk: null, triangle,
  }
}

/**
 * The rad-hard of an activation: the weakest card it cannot do without that a belt or flare roll can
 * hit (see beltRadHard). That is every chain card, plus the radiators its Therms come from, taking
 * the most rad-hard radiators first. Afterburn Therms cannot be lost, so they are left out.
 * @param {StackCard[]} members @param {number} radiatorThermsNeeded @param {Context} ctx
 * @returns {Pick<RootResult, 'radHard'|'radHardCards'|'radHardImmune'>}
 */
function activationRadHard(members, radiatorThermsNeeded, ctx) {
  const needed = [...members]
  if (radiatorThermsNeeded > 0) {
    const pool = ctx.stack.filter(sc => ctx.radiators.operational.has(sc.uid)).sort((a, b) => cardRadHard(b) - cardRadHard(a))
    let sum = 0
    for (const sc of pool) {
      if (sum >= radiatorThermsNeeded) break
      needed.push(sc)
      sum += radiatorTherms(sc)
    }
  }
  const {radHard, lowest, immune} = beltRadHard(needed)
  return {radHard, radHardCards: lowest.map(sc => sc.uid), radHardImmune: immune.map(sc => sc.uid)}
}

/**
 * Net thrust by fuel loaded, with and without afterburning. When afterburning, the weight class is
 * read after the afterburn fuel is spent (H3b), so that column runs `afterburn` steps behind. Each
 * row also counts the burns its fuel gives: the steps over the fuel use per burn, rounded down. With
 * fractional fuel use that is the most, since each move rounds its fuel up (H5b).
 * @param {TriangleResult} tri @param {number} dryMassRaw @returns {FuelRow[]}
 */
function fuelTable(tri, dryMassRaw) {
  const steps = wetSteps(dryMassRaw)
  const cost = tri.afterburn
  const use = parseFrac(tri.fuel)
  /** @param {number} s */
  const burnsFor = (s) => Math.floor(s * use.d / use.n)
  /** @type {FuelRow[]} */
  const rows = []
  for (const p of steps) {
    const net = tri.thrustBeforeClass + p.weightClass.modifier
    const netAfterburn = cost === null || p.steps < cost ? null : tri.thrustBeforeClass + 1 + steps[p.steps - cost].weightClass.modifier
    const last = rows[rows.length - 1]
    if (last && last.net === net && last.netAfterburn === netAfterburn && last.weightClass === p.weightClass.label) {
      last.toSteps = p.steps
      last.maxWetMass = p.label
      if (last.burns) last.burns.to = burnsFor(p.steps)
    } else {
      const burns = use.n === 0 ? null : {from: burnsFor(p.steps), to: burnsFor(p.steps)}
      rows.push({fromSteps: p.steps, toSteps: p.steps, maxWetMass: p.label, weightClass: p.weightClass.label, net, netAfterburn, burns})
    }
  }
  return rows
}

/** Sort key: best result first. @param {RootResult} a @param {RootResult} b @param {Mode} mode */
function compareResults(a, b, mode) {
  const size = (/** @type {RootResult} */ r) => r.chain ? r.chain.members.length : 0
  const key = (/** @type {RootResult} */ r) => [
    r.ok ? 1 : 0,
    r.needsAfterburn ? 1 : 0,
    mode === 'selection' ? size(r) : 0,
    r.triangle ? r.triangle.net : 0,
    r.triangle ? -r.triangle.fuelValue : 0,
    mode === 'best' ? -size(r) : 0,
  ]
  const ka = key(a), kb = key(b)
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i]
  return 0
}

/** @param {StackCard} root @param {Context} ctx @returns {RootResult} */
function radiatorResult(root, ctx) {
  const ok = ctx.radiators.operational.has(root.uid)
  const problems = ok ? [] : hasChain(root.uid, ctx.stack)
    ? [`${root.card.name}'s supports do not work here: they need more Therms, or use solar power in the Neptune zone`]
    : diagnose(root.uid, ctx.stack, ctx.stack)
  return {
    rootUid: root.uid, ok, needsAfterburn: false, problems,
    notes: [`Gives ${plural(radiatorTherms(root), 'Therm')} in its ${root.heavy ? 'heavy' : 'light'} orientation`],
    chain: null, relevant: [], therms: {needed: 0, radiators: ctx.radiators.supply, afterburn: 0},
    ...activationRadHard([root], 0, ctx), industrializeOk: null, triangle: null,
  }
}

/**
 * The best support chain for `root` from `pool`, by `mode`.
 * @param {StackCard} root @param {StackCard[]} pool @param {Context} ctx @param {Mode} mode
 * @param {boolean} [afterburn] defaults to the settings, except in 'status' mode (no afterburn)
 * @returns {RootResult}
 */
function analyzeRoot(root, pool, ctx, mode, afterburn = mode === 'status' ? false : ctx.settings.afterburn) {
  if (root.card.radiator) return radiatorResult(root, ctx)
  const industrial = root.card.deck === 'robonaut' || root.card.deck === 'refinery'
  /** @type {RootResult|null} */
  let best = null
  let industryOk = false
  const {truncated} = forEachChain(root.uid, pool, ch => {
    const r = evaluate(root, ch, ctx, afterburn)
    if (!best || compareResults(r, best, mode) < 0) best = r
    // Industrializing ignores Therms (J2d) but not missing supports, Magnetoshell, or solar at Neptune.
    if (industrial && !industryOk) {
      industryOk = ch.members.every(uid => supportsIndustry(/** @type {StackCard} */ (ctx.byUid.get(uid)).card, ctx.neptune))
    }
    return mode === 'status' && r.ok
  })
  if (!best) {
    return {
      rootUid: root.uid, ok: false, needsAfterburn: false, problems: diagnose(root.uid, pool, ctx.stack), notes: [],
      chain: null, relevant: [], therms: {needed: 0, radiators: ctx.radiators.supply, afterburn: 0},
      radHard: null, radHardCards: [], radHardImmune: [], industrializeOk: industrial ? false : null, triangle: null,
    }
  }
  const result = /** @type {RootResult} */ (best)
  if (mode === 'status') return result

  if (truncated) result.notes.push(`Checked the first ${CHAIN_LIMIT.toLocaleString()} support chains only; a better chain may exist`)
  const tri = result.triangle
  if (tri) {
    tri.bands = fuelTable(tri, dryMass(ctx.stack, ctx.settings.cargoFTs).raw)
    // Air-eater refuel needs an Operational air-eater card in the stack (I5c).
    const members = result.chain ? result.chain.members : []
    const airEater = ctx.stack.some(sc => sc.card.airEater && (members.includes(sc.uid) || ctx.operational(sc.uid)))
    tri.airEaterTanks = airEater ? Math.max(0, 5 - Math.floor(tri.fuelValue)) : null
  }
  if (industrial) {
    result.industrializeOk = industryOk
    const banned = (result.chain ? result.chain.members : [])
      .map(uid => /** @type {StackCard} */ (ctx.byUid.get(uid)))
      .filter(sc => sc.card.effects.noIndustrialize)
    if (banned.length) {
      result.notes.push(industryOk
        ? `${names(banned)} cannot support industrializing; another chain from these cards can`
        : `${names(banned)} cannot support industrializing, so this card cannot industrialize with these cards`)
    }
    if (industryOk && !result.ok && result.therms.needed > result.therms.radiators) {
      result.notes.push('Industrializing ignores Therm requirements (J2d), so it can still industrialize')
    }
  }
  return result
}

/**
 * Checks the cards the player selected for activation. Each selected thruster, robonaut or refinery is
 * checked against the other selected cards; selected supports that no chain uses are reported.
 * @param {StackCard[]} stack @param {Set<string>} selected @param {Settings} settings
 */
export function analyzeSelection(stack, selected, settings) {
  const ctx = context(stack, settings)
  const pool = stack.filter(sc => selected.has(sc.uid))
  let roots = pool.filter(sc => ACTIVATABLE.has(sc.card.deck))
  if (!roots.length) {
    // Only supports selected: check the ones that no other selected card needs.
    const needed = new Set()
    for (const sc of pool) {
      forEachChain(sc.uid, pool, ch => {
        for (const uid of ch.members) if (uid !== sc.uid) needed.add(uid)
        return true
      })
    }
    roots = pool.filter(sc => !needed.has(sc.uid))
    if (!roots.length) roots = pool
  }
  const results = roots.map(root => analyzeRoot(root, pool, ctx, 'selection'))
  // Supports that power a radiator are in use even though radiators are not part of a chain.
  const used = new Set([...results.flatMap(r => r.chain ? r.chain.members : [r.rootUid]), ...ctx.radiators.supportUids])
  const unused = pool.filter(sc => !used.has(sc.uid) && !sc.card.radiator)
  return {results, unused: unused.map(sc => sc.uid), thermSupply: ctx.radiators.supply}
}

/**
 * The best support chain for `rootUid` from the whole stack: operational first, then highest net
 * thrust, lowest fuel consumption, and fewest cards.
 * @param {string} rootUid @param {StackCard[]} stack @param {Settings} settings
 */
export function bestChain(rootUid, stack, settings) {
  const root = stack.find(sc => sc.uid === rootUid)
  return root ? analyzeRoot(root, stack, context(stack, settings), 'best') : null
}

/**
 * Calls `visit` with the members of each support chain for `uid` that can support industry (see
 * supportsIndustry); the others are skipped. Stops early when `visit` returns true, or after `limit`
 * chains. Returns the cards that cannot support industry anywhere (Magnetoshell).
 * @param {string} uid @param {StackCard[]} stack @param {(members: string[]) => boolean|void} visit
 * @param {{neptune?: boolean, limit?: number}} [options]
 */
export function forEachIndustryChain(uid, stack, visit, {neptune = false, limit = CHAIN_LIMIT} = {}) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const banned = new Set()
  forEachChain(uid, stack, ch => {
    const cards = ch.members.map(m => /** @type {StackCard} */ (byUid.get(m)).card)
    ch.members.forEach((m, i) => { if (cards[i].effects.noIndustrialize) banned.add(m) })
    return cards.every(c => supportsIndustry(c, neptune)) ? visit(ch.members) : false
  }, limit)
  return [...banned]
}

/**
 * A card's status: operational (J3), operational only while a thruster afterburns, operational only
 * for industrializing, or not operational.
 * @typedef {{status: 'ok'|'afterburn'|'industry'|'no', reason: string|null}} CardStatus
 */

/**
 * Whether each card in the stack can be made Operational with the stack's cards (J3). A refinery
 * short only of Therms can still industrialize, which does not need them (J2d, I7g), and so can the
 * supports it uses: these are 'industry'.
 * @param {StackCard[]} stack @param {Settings} settings
 * @returns {Map<string, CardStatus>}
 */
export function stackStatus(stack, settings) {
  const ctx = context(stack, settings)
  /** @type {Map<string, CardStatus>} */
  const out = new Map()
  for (const sc of stack) {
    const r = analyzeRoot(sc, stack, ctx, 'status')
    out.set(sc.uid, r.ok
      ? {status: 'ok', reason: null}
      : r.needsAfterburn
        ? {status: 'afterburn', reason: null}
        : {status: 'no', reason: r.problems[0] ?? null})
  }
  // A support cooled only by a thruster's afterburn Therm works while that thruster afterburns.
  for (const sc of stack) {
    if (out.get(sc.uid)?.status !== 'afterburn') continue
    const r = analyzeRoot(sc, stack, ctx, 'status', true)
    for (const uid of r.ok && r.chain ? r.chain.members : []) {
      if (out.get(uid)?.status === 'no') out.set(uid, {status: 'afterburn', reason: `Operational only while ${sc.card.name} afterburns`})
    }
  }
  // Of a refinery's chains that can support industry, the one that leaves the fewest cards short.
  for (const sc of stack.filter(c => c.card.deck === 'refinery' && out.get(c.uid)?.status === 'no')) {
    /** @type {string[]|null} */
    let best = null
    forEachIndustryChain(sc.uid, stack, members => {
      const short = members.filter(uid => out.get(uid)?.status !== 'ok')
      if (!best || short.length < best.length) best = short
      return short.length === 1
    }, {neptune: ctx.neptune})
    for (const uid of best ?? []) {
      if (out.get(uid)?.status !== 'no') continue
      out.set(uid, {status: 'industry', reason: uid === sc.uid
        ? 'Short of Therms, which industrializing does not need (J2d)'
        : `Operational only while ${sc.card.name} industrializes (J2d)`})
    }
  }
  return out
}

/**
 * @typedef {{
 *   platform: string, isru: number, isruLines: ThrustLine[], aerostatIsru: number|null,
 *   sizeRoll: {label: string, value: number, condition: string|null}[], rerolls: string[]
 * }} ProspectPlatform
 */

/**
 * What a card with an ISRU rating brings to a prospect operation (I6), including the Abilities of
 * operational cards in the same stack (J2e: an Ability works whether or not its card is in a chain).
 * Assaying smelters (Von Neumann, and MagBeam when pushed) modify the ISRU of the card used to
 * prospect (I6.1).
 * @param {string} rootUid @param {StackCard[]} stack @param {Settings} settings
 * @returns {ProspectPlatform[]|null}
 */
export function prospecting(rootUid, stack, settings) {
  const ctx = context(stack, settings)
  const root = ctx.byUid.get(rootUid)
  if (!root || !root.card.isru) return null
  const isruRating = root.card.isru.value
  const active = stack.filter(sc => sc.uid !== rootUid && PROSPECT_EFFECTS.some(k => sc.card.effects[k] !== undefined) && ctx.operational(sc.uid))
  const sum = (/** @type {{value: number}[]} */ ls) => ls.reduce((s, l) => s + l.value, 0)
  return root.card.isru.platforms.map(platform => {
    /** @type {ThrustLine[]} */
    const isruLines = [{label: `${root.card.name} ISRU rating`, value: isruRating}]
    for (const sc of [root, ...active]) {
      if (sc !== root && sc.card.effects.isruModifier) isruLines.push({label: sc.card.name, value: sc.card.effects.isruModifier})
      if (settings.powersat && sc.card.effects.pushedIsru) isruLines.push({label: `${sc.card.name} ability (pushed)`, value: sc.card.effects.pushedIsru})
    }
    const isru = Math.max(0, sum(isruLines))
    const aerostat = active.filter(sc => sc.card.effects.aerostatIsruModifier)
    const aerostatIsru = aerostat.length ? Math.max(0, isru + aerostat.reduce((s, sc) => s + (sc.card.effects.aerostatIsruModifier ?? 0), 0)) : null
    const sizeRoll = active.flatMap(sc => {
      const m = sc.card.effects.sizeRollModifier
      if (!m || (m.platform && m.platform !== platform)) return []
      return [{label: sc.card.name, value: m.value, condition: m.spectral ? `on ${m.spectral} sites` : null}]
    })
    /** @type {string[]} */
    const rerolls = []
    if (platform === 'buggy') rerolls.push('Buggy: one re-roll for each failed size roll (I6b)')
    for (const sc of [root, ...active]) {
      if (sc.card.effects.reroll) rerolls.push(`${sc.card.name}: one re-roll per prospect operation (I6)`)
    }
    return {platform, isru, isruLines, aerostatIsru, sizeRoll, rerolls}
  })
}

/** The sail Ability sentence that is split off and always applies (scripts/build-cards.mjs checks it leads the text). */
const BURNUP_TEXT = 'Aerobrake decommission.'

/**
 * @typedef {{key: string, uid: string, name: string, ability: string, active: boolean, always: boolean}} StackAbility
 */

/**
 * Every card in the stack with an Ability, and whether it is active (its card is Operational, J2e).
 * A sail's aerobrake burnup is listed on its own and always applies: H6b decommissions sails
 * "regardless if activated or not". This tool also applies it when the sail is not Operational,
 * since a film burns up in an atmosphere either way and the rule would otherwise be avoidable by
 * declaring the sail non-operational (J3).
 * @param {StackCard[]} stack @param {Settings} settings @returns {StackAbility[]}
 */
export function stackAbilities(stack, settings) {
  const ctx = context(stack, settings)
  return stack.flatMap(sc => {
    const {uid, card: {name, ability, effects}} = sc
    if (!ability) return []
    const active = ctx.operational(uid)
    if (!effects.aerobrakeBurnup) return [{key: uid, uid, name, ability, active, always: false}]
    const rest = ability.slice(BURNUP_TEXT.length).trim()
    return [
      {key: `${uid}:burnup`, uid, name, ability: 'Aerobrake decommission: burns up on entering an aerobrake hazard, even when not activated (H6b)', active: true, always: true},
      ...(rest ? [{key: uid, uid, name, ability: rest, active, always: false}] : []),
    ]
  })
}
