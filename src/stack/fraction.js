// Exact rational arithmetic for fuel consumption ("1/2" × "1/4" = "1/8").

/** @typedef {{n: number, d: number}} Frac */

/** @param {number} a @param {number} b @returns {number} */
function gcd(a, b) {
  a = Math.abs(a); b = Math.abs(b)
  while (b) [a, b] = [b, a % b]
  return a || 1
}

/** @param {number} n @param {number} [d] @returns {Frac} */
export function frac(n, d = 1) {
  if (d < 0) { n = -n; d = -d }
  const g = gcd(n, d)
  return {n: n / g, d: d / g}
}

/** @param {string} s e.g. "2", "1/2", or "1 1/2" as fracToString writes it @returns {Frac} */
export function parseFrac(s) {
  const m = /^\s*(?:(\d+)\s+)?(\d+)\s*(?:\/\s*(\d+))?\s*$/.exec(s)
  if (!m) throw new Error(`not a fraction: ${s}`)
  const d = m[3] ? Number(m[3]) : 1
  return frac(Number(m[1] ?? 0) * d + Number(m[2]), d)
}

/** @param {Frac} a @param {Frac} b @returns {Frac} */
export function mul(a, b) {
  return frac(a.n * b.n, a.d * b.d)
}

/** @param {Frac} a @returns {number} */
export function toNumber(a) {
  return a.n / a.d
}

/** @param {Frac} a @returns {string} */
export function fracToString(a) {
  if (a.d === 1) return String(a.n)
  const whole = Math.floor(a.n / a.d)
  return whole > 0 ? `${whole} ${a.n - whole * a.d}/${a.d}` : `${a.n}/${a.d}`
}
