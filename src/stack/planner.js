// Links from the stack explorer to the mission planner, which reads a rocket's stats from the
// link's hash (vehicleFromHash in afrind/hf-mission-planner's src/index.js).

import {parseFrac} from './fraction.js'

export const MISSION_PLANNER = 'https://afrind.github.io/hf-mission-planner/'

/** @typedef {import('./rules.js').TriangleResult} TriangleResult */
/** @typedef {import('./rules.js').FuelRow} FuelRow */

/**
 * The mission planner link for flying a thruster with one row of its fuel table loaded: the row's
 * net thrust, the thruster's fuel steps per burn, the row's most fuel steps as the fuel capacity, a
 * free pivot if it has a bonus pivot, and the robonaut's ISRU when there is one (the planner takes
 * 0 to 4). Thrust only rises as fuel burns, so the plan holds for the whole trip. Null when the
 * rocket cannot move, or when the row holds no fuel for a thruster that burns some: the planner
 * reads a capacity of 0 as no limit.
 * @param {TriangleResult} tri @param {FuelRow} row @param {number|null} isru
 * @returns {string|null}
 */
export function plannerLink(tri, row, isru) {
  if (row.net < 1 || (row.toSteps === 0 && tri.fuelValue > 0)) return null
  const {n, d} = parseFrac(tri.fuel)
  const params = new URLSearchParams({
    thrust: String(row.net), fuel: `${n}/${d}`, steps: String(row.toSteps), pivot: tri.bonusPivots > 0 ? '1' : '0',
  })
  if (isru !== null) params.set('isru', String(Math.max(0, Math.min(4, isru))))
  return `${MISSION_PLANNER}#${params}`
}
