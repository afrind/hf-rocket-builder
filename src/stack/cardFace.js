// Card faces: a patent card side drawn with its support, Therm, thrust and stat badges.
// Shared by the stack explorer and Rocket Builder.

import React from 'react'
import {SUBTYPE_LABEL, signed} from './rules.js'
import {Icon} from './icons.js'

const e = React.createElement

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').RadiatorFace} RadiatorFace */
/** @typedef {import('./rules.js').TriangleFace} TriangleFace */
/** @typedef {import('./rules.js').ThrustTriangle} ThrustTriangle */
/** @typedef {NonNullable<Card['modifier']>} Modifier */

/** @param {string} sym */
export const subtypeTitle = (sym) => SUBTYPE_LABEL[sym] ?? sym

/** @param {string[]} syms */
const anyOf = (syms) => syms.map(subtypeTitle).join(' or ')

/**
 * Generator or reactor icons in the deck's colour: filled for what a card provides, outlined
 * for what it needs. Several icons mean any one of them.
 * @param {{kind: 'generator'|'reactor', syms: string[], needs?: boolean}} props
 */
export function SupportBadge({kind, syms, needs = false}) {
  return e('span', {
    className: `Badge Badge--${kind} ${needs ? 'Badge--needs' : 'Badge--provides'}`,
    title: needs ? `Needs a ${anyOf(syms)}` : `Provides a ${anyOf(syms)}`,
  }, syms.map(s => e(Icon, {key: s, name: s})))
}

/** @param {number} n */
export const therms = (n) => `${n} Therm${n === 1 ? '' : 's'}`

/**
 * Therms in the radiator colour: filled for what a radiator gives, outlined for what a card needs.
 * @param {{value: number, needs?: boolean, title: string}} props
 */
export function ThermBadge({value, needs = false, title}) {
  return e('span', {className: `Badge Badge--radiator ${needs ? 'Badge--needs' : 'Badge--provides'}`, title},
    e(Icon, {name: 'therm'}), value)
}

/** @param {{icon: 'mass'|'rad', value: number, title: string}} props */
export function Stat({icon, value, title}) {
  return e('span', {className: `Stat Stat--${icon}`, title}, e(Icon, {name: icon}), value)
}

/** One radiator orientation's Therms, mass and rad-hard, in small type. @param {{face: RadiatorFace}} props */
export function FaceStats({face}) {
  return e('span', {className: 'FaceStats'},
    e('span', {className: 'FaceStats-therm'}, e(Icon, {name: 'therm'}), face.therms),
    e('span', null, e(Icon, {name: 'mass'}), face.mass),
    e('span', null, e(Icon, {name: 'rad'}), face.radHard))
}

/** Fraction glyphs for the fractions printed on the cards. @type {Record<string, string>} */
const FRACTIONS = {'1/2': '½', '1/3': '⅓', '1/4': '¼', '1/10': '⅒'}
/** @param {string} f */
export const fracText = (f) => FRACTIONS[f] ?? f


/** @type {Record<import('./rules.js').CardStatus['status'], string>} */
const STATUS_TEXT = {ok: '✓ operational', afterburn: '🔥 only while afterburning', industry: '🏭 only for industrializing', no: '✗ not operational'}

/** A card's status in its stack (see stackStatus). @param {{status: import('./rules.js').CardStatus['status']}} props */
export const StatusBadge = ({status}) => e('span', {className: `Status Status--${status}`}, STATUS_TEXT[status])

/**
 * A thruster's printed triangle as a chip: thrust, then fuel per burn, coloured by fuel (blue water,
 * grey dirt), with ▶ between them when a Powersat can push it and the afterburn cost on a flame.
 * @param {{thrust: ThrustTriangle}} props
 */
export function ThrustChip({thrust: t}) {
  return e('span', {
    className: `Thrust Thrust--${t.fuelType}`,
    title: `Thrust ${t.base}, fuel consumption ${t.fuel} (${t.fuelType})` +
      (t.push ? '; ▶ pushable by a Powersat (+1 thrust)' : '') +
      (t.afterburn === null ? '' : `; afterburn: spend ${t.afterburn} fuel step${t.afterburn === 1 ? '' : 's'} for +1 thrust`),
  },
    t.base, t.push ? e('span', {className: 'Thrust-push'}, '▶') : e('span', null, '•'), fracText(t.fuel),
    t.afterburn !== null && e('span', {className: 'Thrust-afterburn'}, e(Icon, {name: 'flame'}), t.afterburn))
}

/** A support's movement modifier: the wrench, thrust added, and fuel use multiplied. @param {{modifier: Modifier}} props */
export function ModChip({modifier: m}) {
  return e('span', {
    className: 'Mod',
    title: `Movement modifier: ${signed(m.thrust)} thrust, fuel consumption ${m.fuel === '1/1' ? 'unchanged' : `×${m.fuel}`}`,
  }, e(Icon, {name: 'wrench'}), e('span', null, signed(m.thrust)),
    m.fuel !== '1/1' && e('span', null, '•'), m.fuel !== '1/1' && e('span', null, fracText(m.fuel)))
}

/** The trait icons a card can show beside its stats. */
const TRAITS = {
  pivot: {icon: 'pivot', title: 'Bonus pivot'},
  solar: {icon: 'sun', title: 'Solar-powered: thrust modified by heliocentric zone; does not work in the Neptune zone'},
  airEater: {icon: 'airEater', title: 'Air-eater: can refuel on aerobrakes'},
}

/** @param {{kind: keyof typeof TRAITS}} props */
export function Trait({kind}) {
  return e('span', {className: `Trait Trait--${kind}`, title: TRAITS[kind].title}, e(Icon, {name: TRAITS[kind].icon}))
}

/**
 * A card side. For a radiator the stats are those of the orientation in use; the other
 * orientation is listed underneath unless the caller shows it elsewhere.
 * @param {{card: Card, heavy?: boolean, showAbility?: boolean, showOtherOrientation?: boolean}} props
 */
export function CardFace({card, heavy = false, showAbility = true, showOtherOrientation = true}) {
  const t = card.thrust
  const m = card.modifier
  const reqs = card.requires
  const inUse = card.radiator?.[heavy ? 'heavy' : 'light']
  const other = card.radiator?.[heavy ? 'light' : 'heavy']
  return e('div', {className: `CardFace CardFace--${card.deck} CardFace--${card.side}`},
    e('div', {className: 'CardFace-title'},
      card.provides.generator.length > 0 && e(SupportBadge, {kind: 'generator', syms: card.provides.generator}),
      card.provides.reactor.length > 0 && e(SupportBadge, {kind: 'reactor', syms: card.provides.reactor}),
      card.isru && e('span', {className: 'Badge Badge--robonaut Badge--provides', title: `ISRU ${card.isru.value}, prospects as a ${card.isru.platforms.join(' or ')} (I6)`},
        card.isru.platforms.map(p => e(Icon, {key: p, name: p})), e('span', {className: 'Badge-value'}, card.isru.value)),
      inUse && e(ThermBadge, {value: inUse.therms, title: `Provides ${therms(inUse.therms)}, ${heavy ? 'heavy' : 'light'} side up`}),
      e('span', {className: 'CardFace-name'}, card.name),
      e('span', {className: 'CardFace-needs'},
        reqs.generator.length > 0 && e(SupportBadge, {kind: 'generator', syms: reqs.generator, needs: true}),
        reqs.reactor.length > 0 && e(SupportBadge, {kind: 'reactor', syms: reqs.reactor, needs: true}),
        reqs.therms > 0 && e(ThermBadge, {value: reqs.therms, needs: true, title: `Needs ${therms(reqs.therms)} of cooling`}),
        e('span', {className: 'CardFace-spectral', title: `Spectral type ${card.spectral} (${card.side} side)`}, card.spectral))),
    e('div', {className: 'CardFace-row'},
      e(Stat, {icon: 'mass', value: inUse?.mass ?? card.mass, title: 'Mass'}),
      e(Stat, {icon: 'rad', value: inUse?.radHard ?? card.radHard, title: 'Rad-hard'}),
      t && e(ThrustChip, {thrust: t}),
      t && t.bonusPivots > 0 && e(Trait, {kind: 'pivot'}),
      card.solar && e(Trait, {kind: 'solar'}),
      card.airEater && e(Trait, {kind: 'airEater'}),
      m && e(ModChip, {modifier: m}),
    ),
    showAbility && card.ability && e('div', {className: 'CardFace-ability'}, card.ability),
    showOtherOrientation && other && e('div', {className: 'CardFace-other', title: `Stats with the ${heavy ? 'light' : 'heavy'} side up`},
      `${heavy ? 'Light' : 'Heavy'} side`, e(FaceStats, {face: other})),
  )
}

/**
 * A thrust triangle as the cards draw it: net thrust in the pink circle, fuel consumption in the
 * white one, afterburn on top and a ▶ when it can be pushed. `dashed` draws it outlined with a
 * dotted edge, for a thruster that is not operational. Without a triangle, it draws an empty
 * dotted outline as a place for one.
 * @param {{tri: TriangleFace|null, dashed?: boolean}} props
 */
export function TriangleBadge({tri, dashed = false}) {
  const dottedEdge = {strokeWidth: 4, strokeDasharray: '7 6', strokeLinejoin: /** @type {const} */ ('round')}
  if (!tri) {
    return e('svg', {className: 'Triangle', viewBox: '0 0 130 112', role: 'img', 'aria-label': 'No thruster'},
      e('polygon', {points: '65,6 124,107 6,107', fill: 'none', stroke: '#9a9aa6', ...dottedEdge}))
  }
  const fill = tri.fuelType === 'water' ? '#1e88e5' : '#8d8d8d'
  const fuelSize = tri.fuel.length > 2 ? 12 : 18
  return e('svg', {className: 'Triangle', viewBox: '0 0 130 112', role: 'img', 'aria-label': `Net thrust ${tri.net}, fuel consumption ${tri.fuel}${dashed ? ', not operational' : ''}`},
    dashed
      ? e('polygon', {points: '65,6 124,107 6,107', fill, fillOpacity: 0.18, stroke: fill, ...dottedEdge})
      : e('polygon', {points: '65,4 126,108 4,108', fill}),
    tri.afterburn !== null && e('g', null,
      e('circle', {cx: 65, cy: 38, r: 13, fill: tri.afterburnUsed ? '#ffd000' : '#f39200'}),
      e('text', {x: 65, y: 44, fontSize: 16, style: {fill: '#000'}}, String(tri.afterburn))),
    tri.solar && e(Icon, {name: 'sun', x: 54, y: 56, width: 22, height: 22, style: {color: '#ffd000'}}),
    e('circle', {cx: 38, cy: 86, r: 18, fill: '#e6007e'}),
    e('text', {x: 38, y: 93, fontSize: 20}, String(tri.net)),
    tri.push && e('polygon', {points: '59,90 73,97 59,104', fill: '#fff'}),
    e('circle', {cx: 92, cy: 86, r: 18, fill: '#ffffff'}),
    e('text', {x: 92, y: 86 + fuelSize / 3, fontSize: fuelSize, style: {fill}}, tri.fuel),
  )
}
