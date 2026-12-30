// The playmat Fuel Strip (core rules B4, F1–F3): the positions a Wet Mass Chit can
// occupy, and the weight class band each position falls in.
//
// Fuel steps between whole masses, read off the playmat: 1→2 is 9 steps, 2→3 is 6,
// 3→4 is 4, 4→5 and 5→6 are 3, 6→11 are 2 each, and 11→32 are 1 each.
// Band edges, also from the playmat: wisp below 2, probe 2 to 4⅓, scout 4⅔ to 8,
// transport 8½ to 16, tug 17 to 32. Rule H3b confirms 8 is scout and 8½ is transport.

export const MAX_DRY_MASS = 23
export const MAX_WET_MASS = 32

/** @typedef {'wisp'|'probe'|'scout'|'transport'|'tug'} WeightClass */

/** @type {{id: WeightClass, label: string, modifier: number}[]} */
export const WEIGHT_CLASSES = [
  {id: 'wisp', label: 'Wisp', modifier: 2},
  {id: 'probe', label: 'Probe', modifier: 1},
  {id: 'scout', label: 'Scout', modifier: 0},
  {id: 'transport', label: 'Transport', modifier: -1},
  {id: 'tug', label: 'Tug', modifier: -2},
]

/** Steps from each whole mass to the next one. */
const STEPS_FROM = /** @type {Record<number, number>} */ ({1: 9, 2: 6, 3: 4, 4: 3, 5: 3, 6: 2, 7: 2, 8: 2, 9: 2, 10: 2})

/** @typedef {{mass: number, label: string}} StripPosition */

/** @type {StripPosition[]} Every Wet Mass Chit position, lightest first. */
export const POSITIONS = (() => {
  /** @type {StripPosition[]} */
  const out = []
  for (let m = 1; m < MAX_WET_MASS; m++) {
    const steps = STEPS_FROM[m] ?? 1
    for (let k = 0; k < steps; k++) {
      out.push({mass: m + k / steps, label: k === 0 ? String(m) : `${m} ${simplify(k, steps)}`})
    }
  }
  out.push({mass: MAX_WET_MASS, label: String(MAX_WET_MASS)})
  return out
})()

/** @param {number} a @param {number} b */
function simplify(a, b) {
  let x = a, y = b
  while (y) [x, y] = [y, x % y]
  return `${a / x}/${b / x}`
}

/** @param {number} mass @returns {typeof WEIGHT_CLASSES[number]} */
export function weightClassAt(mass) {
  if (mass < 2) return WEIGHT_CLASSES[0]
  if (mass < 4.5) return WEIGHT_CLASSES[1]
  if (mass <= 8) return WEIGHT_CLASSES[2]
  if (mass <= 16) return WEIGHT_CLASSES[3]
  return WEIGHT_CLASSES[4]
}

/** Dry Mass as the Fuel Strip uses it: a dry mass of 0 counts as 1 (F2a). @param {number} dryMass */
export function stripDryMass(dryMass) {
  return Math.max(1, dryMass)
}

/** Fuel steps along the strip between two positions. @param {number} fromMass @param {number} toMass */
export function stepsBetween(fromMass, toMass) {
  const index = (/** @type {number} */ m) => {
    const i = POSITIONS.findIndex(p => Math.abs(p.mass - m) < 1e-9)
    if (i < 0) throw new Error(`mass ${m} is not a fuel strip position`)
    return i
  }
  return Math.abs(index(toMass) - index(fromMass))
}

/** @param {number} dryMass a whole number @returns {number} index into POSITIONS */
export function positionOfDryMass(dryMass) {
  const m = stripDryMass(dryMass)
  const i = POSITIONS.findIndex(p => p.mass === m)
  if (i < 0) throw new Error(`dry mass ${dryMass} is off the fuel strip`)
  return i
}

/**
 * Every Wet Mass position from the dry mass up to the maximum wet mass, by fuel steps loaded.
 * @param {number} dryMass
 * @returns {{steps: number, label: string, weightClass: typeof WEIGHT_CLASSES[number]}[]}
 */
export function wetSteps(dryMass) {
  if (stripDryMass(dryMass) > MAX_DRY_MASS) return []
  const start = positionOfDryMass(dryMass)
  return POSITIONS.slice(start).map((p, steps) => ({steps, label: p.label, weightClass: weightClassAt(p.mass)}))
}

/**
 * The weight class bands a rocket passes through as it is fuelled up from its dry mass.
 * @param {number} dryMass
 * @returns {{weightClass: typeof WEIGHT_CLASSES[number], fromSteps: number, toSteps: number, maxWetMass: string}[]}
 */
export function fuelBands(dryMass) {
  /** @type {{weightClass: typeof WEIGHT_CLASSES[number], fromSteps: number, toSteps: number, maxWetMass: string}[]} */
  const bands = []
  for (const p of wetSteps(dryMass)) {
    const last = bands[bands.length - 1]
    if (last && last.weightClass.id === p.weightClass.id) {
      last.toSteps = p.steps
      last.maxWetMass = p.label
    } else {
      bands.push({weightClass: p.weightClass, fromSteps: p.steps, toSteps: p.steps, maxWetMass: p.label})
    }
  }
  return bands
}
