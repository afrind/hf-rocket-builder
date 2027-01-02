#!/usr/bin/env node
// Converts the per-deck CSV exports of the "High Frontier 4 All Card List" sheet
// (https://docs.google.com/spreadsheets/d/1DItaALEldFCHqnehydBHAWEeCI3wNpSu1pEdZ3DSHLM)
// into src/stack/cards.json for the stack explorer.
//
// Refresh: export each core tab with
//   https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=<gid>
// into data/hf4-card-list/<deck>.csv, then run `npm run cards`.
//
// The Thrusters ("Pohon") and Robonauts tabs are in Slovak/Czech; their names
// and abilities are translated below. English names come from the sheet's
// earlier English Thrusters tab and from Andro Hsu's HF4 card list.

import fs from 'node:fs'
import path from 'node:path'

const [dataDir = 'data/hf4-card-list', outFile = 'src/stack/cards.json'] = process.argv.slice(2)

/** Minimal RFC 4180 CSV parser (quoted fields may contain commas and newlines). */
function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim()

function bool(s, where) {
  const v = clean(s).toUpperCase()
  if (v === 'TRUE') return true
  if (v === 'FALSE' || v === '') return false
  throw new Error(`${where}: expected TRUE/FALSE, got ${JSON.stringify(s)}`)
}

function num(s, where) {
  const v = clean(s)
  if (v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`${where}: expected a number, got ${JSON.stringify(s)}`)
  return n
}

/** Fractions stay strings ("1/2"); integers become "2". */
function frac(s, where) {
  const v = clean(s)
  if (v === '') return null
  if (!/^\d+(\/\d+)?$/.test(v)) throw new Error(`${where}: expected a fraction, got ${JSON.stringify(s)}`)
  return v
}

function fuelType(s, where) {
  const v = clean(s).toLowerCase()
  if (v === 'water' || v === 'voda') return 'water'
  if (v === 'dirt' || v === 'regolit') return 'dirt'
  throw new Error(`${where}: unknown fuel type ${JSON.stringify(s)}`)
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function load(deck, headerRows, expectHeader) {
  const rows = parseCsv(fs.readFileSync(path.join(dataDir, `${deck}.csv`), 'utf8'))
  const header = rows.slice(0, headerRows).map(r => r.map(clean))
  for (const [col, text] of Object.entries(expectHeader)) {
    const found = header.some(r => (r[+col] ?? '').includes(text))
    if (!found) throw new Error(`${deck}.csv: column ${col} header should mention ${JSON.stringify(text)}; the sheet layout changed`)
  }
  const data = rows.slice(headerRows).filter(r => clean(r[0]) !== '')
  if (data.length % 2 !== 0) throw new Error(`${deck}.csv: expected white/black row pairs, got ${data.length} rows`)
  return data
}

/** Pairs rows into white/black sides; the black side inherits the white side's spectral type. */
function sides(deck, data, build) {
  const out = []
  data.forEach((r, i) => {
    const side = i % 2 === 0 ? 'white' : 'black'
    const cardIndex = Math.floor(i / 2)
    const spectral = clean(data[cardIndex * 2][1])
    const where = `${deck}.csv row ${i + 1} (${clean(r[0])})`
    const card = build(r, where)
    out.push({
      id: `${deck}:${slug(card.name)}`,
      cardId: `${deck}-${String(cardIndex + 1).padStart(2, '0')}`,
      deck, side, spectral,
      ...card,
    })
  })
  return out
}

const GEN = {pulsed: '⟛', electric: 'e'}
const pick = (pairs) => pairs.filter(([, on]) => on).map(([k]) => k)

const THRUSTER_EN = {
  'Abalativní deska': ['Ablative Plate'],
  'Abalativní tryska': ['Ablative Nozzle'],
  'Lavalova dýza': ['De Laval Nozzle'],
  'Magnetická tryska': ['Magnetic Nozzle'],
  'Dumbo': ['Dumbo'],
  'Timberwind': ['Timberwind'],
  'Halluv motor': ['Hall Effect'],
  'Iontový motor': ['Ion Drive'],
  'Elektromagnetický katapult': ['Mass Driver'],
  'Postupná MPD vlna': ['MPD T-wave'],
  'Metastabilné hélium': ['Metastable Helium'],
  'Mikroštepení lithia 6Li': ['n-6Li Microfission'],
  'Tryska s usměrňovačem': ['Monoatomic Plug Nozzle'],
  'Vírové udržení': ['Vortex Confined Nozzle'],
  'Segmentová sluneční plachetnice': ['Photon Heliogyro', 'Aerobrake decommission. Immune to Flare & Belt Rolls.'],
  'Elektrická plachetnice': ['Electric Sail', 'Aerobrake decommission. Immune to Flare & Belt Rolls.'],
  'Čtvercová sluneční plachetnice': ['Photon Kite Sail', 'Aerobrake decommission. Immune to Flare & Belt Rolls.'],
  'Magnetická plachetnice': ['Mag Sail', 'Aerobrake decommission. Each Radiation Belt entered = Bonus Burn.'],
  'VASIMR': ['Ponderomotive VASIMR'],
  'Pulzní plazmoid': ['Pulsed Plasmoid'],
  'Pulzní buzení': ['Pulsed Inductive'],
  'DS4G': ['Dual-Stage 4-Grid'],
  'Solární mura': ['Re Solar Moth'],
  'Borovodíková fúze': ['Colliding Beam H-B Fusion'],
}

const ROBONAUT_EN = {
  'Laser buzený absolutně černým tělesem': ['Blackbody-Pumped Laser'],
  'Štepný aerosolový laser': ['Fissile Aerosol Laser'],
  'Fúzny Z-pinch horák': ['Cat Fusion Z-pinch Torch'],
  'Inerciální H-B fúze': ['H-B Cat Inertial'],
  'Setrvačníkový těžebný bagr': ['Flywheel Tractor'],
  'Elektroforézový písečný červ': ['Electrophoretic Sandworm'],
  'Laser na volných elektronech': ['Free Electron Laser'],
  'Elektrónový paprsek v brázdovém poly': ['Wakefield e-Beam'],
  'Kuckuv komár': ['Kuck Mosquito'],
  'Ablační laser': ['Ablative Laser'],
  'Mikrovlnný elektrotermální motor': ['MET Steamer'],
  'Nanobot': ['Nanobot'],
  'Neutrální paprsek': ['Neutral Beam'],
  'Inerciální D-D fúze': ['D-D Fusion Inertial'],
  'Jaderný vrták': ['Nuclear Drill'],
  'Spirálové elektromagnetické delo': ['Helical Railgun'],
  'Fázově uzamčený diodový laser': ['Phase-Locked Diode Laser'],
  'Lorentzovou silou pohánená mikrosonda': ['Lorentz-Propelled Microprobe', 'NANITES: One re-roll if fail 1 or more size rolls.'],
  'Štípačka kamení': ['Rock Splitter'],
  'MagBeam': ['MagBeam', '-1 ISRU, +3 thrust if pushed by Powersat.'],
  'Solárně buzný MHD excimerový laser': ['Solar-Pumped MHD Exciplex Laser'],
  'Kvantový kakádový laser': ['Quantum Cascade Laser'],
  'Wolframový resistojet': ['Tungsten Resistojet'],
  'Obloukový elektrotermální motor': ['MITEE Arcjet'],
}

function translate(table, raw, where) {
  const entry = table[clean(raw)]
  if (!entry) throw new Error(`${where}: no English name for ${JSON.stringify(clean(raw))}; add it to the translation table`)
  return {name: entry[0], ability: entry[1] ?? null}
}

const empty = () => ({generator: [], reactor: []})

const thrusters = sides('thruster', load('thrusters', 3, {4: 'Ťah', 5: 'paliva', 7: 'Bonusov', 8: 'Prídavné', 9: 'Postrčiteľnosť', 10: 'napájanie', 11: '⟛', 12: 'e Generator', 13: 'X', 14: '∿', 15: '💣', 16: 'Therm'}), (r, w) => {
  const {name, ability} = translate(THRUSTER_EN, r[0], w)
  return {
    name, mass: num(r[2], w), radHard: num(r[3], w),
    thrust: {base: num(r[4], w), fuel: frac(r[5], w), fuelType: fuelType(r[6], w), bonusPivots: num(r[7], w) ?? 0, afterburn: num(r[8], w), push: bool(r[9], w)},
    solar: bool(r[10], w), airEater: false, isru: null,
    provides: empty(),
    requires: {generator: pick([[GEN.pulsed, bool(r[11], w)], [GEN.electric, bool(r[12], w)]]), reactor: pick([['X', bool(r[13], w)], ['∿', bool(r[14], w)], ['💣', bool(r[15], w)]]), therms: num(r[16], w) ?? 0},
    modifier: null, radiator: null, ability,
  }
})

const robonauts = sides('robonaut', load('robonauts', 3, {4: 'Ťah', 7: 'Prídavné', 8: 'Postrčiteľnosť', 10: 'ISRU', 11: 'Missile', 12: 'Raygun', 13: 'Buggy', 14: '⟛', 15: 'e Generator', 16: 'X', 17: '∿', 18: '💣', 19: 'Therms'}), (r, w) => {
  const {name, ability} = translate(ROBONAUT_EN, r[0], w)
  const base = num(r[4], w)
  return {
    name, mass: num(r[2], w), radHard: num(r[3], w),
    thrust: base === null ? null : {base, fuel: frac(r[5], w), fuelType: fuelType(r[6], w), bonusPivots: 0, afterburn: num(r[7], w), push: bool(r[8], w)},
    solar: bool(r[9], w), airEater: false,
    isru: {value: num(r[10], w), platforms: pick([['missile', bool(r[11], w)], ['raygun', bool(r[12], w)], ['buggy', bool(r[13], w)]])},
    provides: empty(),
    requires: {generator: pick([[GEN.pulsed, bool(r[14], w)], [GEN.electric, bool(r[15], w)]]), reactor: pick([['X', bool(r[16], w)], ['∿', bool(r[17], w)], ['💣', bool(r[18], w)]]), therms: num(r[19], w) ?? 0},
    modifier: null, radiator: null, ability,
  }
})

const refineries = sides('refinery', load('refineries', 2, {4: 'Air', 5: 'e Generator', 6: 'X Reactor', 7: '∿', 8: '💣', 9: 'Ability'}), (r, w) => ({
  name: clean(r[0]), mass: num(r[2], w), radHard: num(r[3], w),
  thrust: null, solar: false, airEater: bool(r[4], w), isru: null,
  provides: empty(),
  requires: {generator: pick([[GEN.electric, bool(r[5], w)]]), reactor: pick([['X', bool(r[6], w)], ['∿', bool(r[7], w)], ['💣', bool(r[8], w)]]), therms: 0},
  modifier: null, radiator: null, ability: clean(r[9]) || null,
}))

const modifier = (t, f, w) => {
  const thrust = num(t, w), fuel = frac(f, w)
  if (thrust === null && fuel === null) return null
  return {thrust: thrust ?? 0, fuel: fuel ?? '1/1'}
}

const reactors = sides('reactor', load('reactors', 2, {4: 'X', 5: '∿', 6: '💣', 7: 'Thrust', 8: 'Fuel', 9: 'Air', 10: '⟛ Generator', 11: 'X Reactor', 12: 'Therms', 13: 'Ability'}), (r, w) => ({
  name: clean(r[0]), mass: num(r[2], w), radHard: num(r[3], w),
  thrust: null, solar: false, airEater: bool(r[9], w), isru: null,
  provides: {generator: [], reactor: pick([['X', bool(r[4], w)], ['∿', bool(r[5], w)], ['💣', bool(r[6], w)]])},
  requires: {generator: pick([[GEN.pulsed, bool(r[10], w)]]), reactor: pick([['X', bool(r[11], w)]]), therms: num(r[12], w) ?? 0},
  modifier: modifier(r[7], r[8], w), radiator: null, ability: clean(r[13]) || null,
}))

const radiators = sides('radiator', load('radiators', 2, {2: 'Mass', 4: 'Therms', 5: 'Mass', 7: 'Therms', 8: 'e Generator', 9: 'Ability'}), (r, w) => {
  const light = {mass: num(r[2], w), radHard: num(r[3], w), therms: num(r[4], w)}
  const heavy = {mass: num(r[5], w), radHard: num(r[6], w), therms: num(r[7], w)}
  return {
    name: clean(r[0]), mass: light.mass, radHard: light.radHard,
    thrust: null, solar: false, airEater: false, isru: null,
    provides: empty(),
    requires: {generator: pick([[GEN.electric, bool(r[8], w)]]), reactor: [], therms: 0},
    modifier: null, radiator: {light, heavy}, ability: clean(r[9]) || null,
  }
})

const generators = sides('generator', load('generators', 2, {4: '⟛', 5: 'e', 6: 'Thrust', 7: 'Fuel', 8: 'Air', 9: 'Solar', 10: 'e Generator', 11: 'X Reactor', 12: '∿', 13: '💣', 14: 'Therms', 15: 'Ability'}), (r, w) => ({
  name: clean(r[0]), mass: num(r[2], w), radHard: num(r[3], w),
  thrust: null, solar: bool(r[9], w), airEater: bool(r[8], w), isru: null,
  provides: {generator: pick([[GEN.pulsed, bool(r[4], w)], [GEN.electric, bool(r[5], w)]]), reactor: []},
  requires: {generator: pick([[GEN.electric, bool(r[10], w)]]), reactor: pick([['X', bool(r[11], w)], ['∿', bool(r[12], w)], ['💣', bool(r[13], w)]]), therms: num(r[14], w) ?? 0},
  modifier: modifier(r[6], r[7], w), radiator: null, ability: clean(r[15]) || null,
}))

// Abilities that change what the stack explorer computes. Every card's ability text is shown in the
// stack whether or not it is listed here.
const EFFECTS = {
  'Magnetoshell Plasma Parachute': {noIndustrialize: true, aerobrakeSafe: true},
  'Granular Rainbow Corral': {aerobrakeSafe: true},
  'Magnetocaloric Refrigerator': {selfCooling: true},
  'Project Valkyrie': {decommissionBelowRadHard: 4},
  'MagBeam': {pushedThrust: 3, pushedIsru: -1},
  'Li Heatsink Fountain': {heavyOneUse: true},
  'Thermochemical Heatsink Fountain': {heavyOneUse: true},
  'Von Neumann Santa Claus Machine': {isruModifier: -1},
  'Mini-Mag RF Paul Trap': {aerostatIsruModifier: -2},
  'Ultracold Neutrons': {aerostatIsruModifier: -2},
  'Carbonyl Volatilization': {sizeRollModifier: {value: -3, spectral: 'S'}},
  'Impact Mold Sinter': {sizeRollModifier: {value: -1}},
  'Laser-Heated Pedestal Growth': {sizeRollModifier: {value: -1, platform: 'raygun'}},
  'Biophytolytic Algal Farm': {sizeRollModifier: {value: -2, spectral: 'D'}},
  'Lorentz-Propelled Microprobe': {reroll: true},
  // Sails burn up in an aerobrake hazard whether or not they are activated (H6b). All but the Mag
  // Sail are immune to belt rolls (H10) and flares (K2d).
  'Photon Heliogyro': {aerobrakeBurnup: true, beltImmune: true},
  'Electric Sail': {aerobrakeBurnup: true, beltImmune: true},
  'Photon Kite Sail': {aerobrakeBurnup: true, beltImmune: true},
  'Mag Sail': {aerobrakeBurnup: true},
}
// rules.js splits this sentence off the sail Ability, so it must lead the text.
const BURNUP_TEXT = 'Aerobrake decommission.'
// The Ability text of the cards flagged beltImmune.
const BELT_IMMUNE_TEXT = 'Immune to Flare & Belt Rolls.'

const cards = [...thrusters, ...robonauts, ...refineries, ...reactors, ...generators, ...radiators]
  .map(c => ({...c, effects: EFFECTS[c.name] ?? {}}))
const ids = new Set()
for (const c of cards) {
  if (ids.has(c.id)) throw new Error(`duplicate card id ${c.id}`)
  ids.add(c.id)
}
for (const c of cards) {
  if (c.thrust && (c.thrust.base === null || c.thrust.fuel === null)) throw new Error(`${c.id}: a thrust triangle needs both base thrust and fuel consumption`)
}
for (const name of Object.keys(EFFECTS)) {
  if (!cards.some(c => c.name === name)) throw new Error(`EFFECTS names ${JSON.stringify(name)}, which is not in the card list`)
}
for (const c of cards) {
  if (c.effects.aerobrakeBurnup && !c.ability?.startsWith(BURNUP_TEXT)) throw new Error(`${c.id}: a sail Ability should start with ${JSON.stringify(BURNUP_TEXT)}`)
  if (!!c.effects.beltImmune !== !!c.ability?.includes(BELT_IMMUNE_TEXT)) throw new Error(`${c.id}: flag beltImmune exactly when the Ability says ${JSON.stringify(BELT_IMMUNE_TEXT)}`)
}

const out = {
  source: 'High Frontier 4 All Card List (Google Sheet 1DItaALEldFCHqnehydBHAWEeCI3wNpSu1pEdZ3DSHLM)',
  cards,
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n')
const counts = {}
for (const c of cards) counts[c.deck] = (counts[c.deck] ?? 0) + 1
console.log(`wrote ${cards.length} card sides to ${outFile}:`, counts)
