// Card faces: a patent card side drawn with its support, Therm, thrust and stat badges.
// Shared by the stack builder and Rocket Builder.

import React from 'react'
import {SUBTYPE_LABEL} from './rules.js'
import {Icon} from './icons.js'

const e = React.createElement

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').RadiatorFace} RadiatorFace */

/** @param {string} sym */
export const subtypeTitle = (sym) => SUBTYPE_LABEL[sym] ?? sym

/** @param {string[]} syms */
const anyOf = (syms) => syms.map(subtypeTitle).join(' or ')

/**
 * Generator or reactor icons in the deck's colour: filled for what a card provides, outlined
 * for what it needs. Several icons mean any one of them.
 * @param {{kind: 'generator'|'reactor', syms: string[], needs?: boolean}} props
 */
function SupportBadge({kind, syms, needs = false}) {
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
function ThermBadge({value, needs = false, title}) {
  return e('span', {className: `Badge Badge--radiator ${needs ? 'Badge--needs' : 'Badge--provides'}`, title},
    e(Icon, {name: 'therm'}), value)
}

/** @param {{icon: 'mass'|'rad', value: number, title: string}} props */
function Stat({icon, value, title}) {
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


/** @param {number} n */
export const signed = (n) => n > 0 ? `+${n}` : String(n)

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
      t && e('span', {
        className: `Thrust Thrust--${t.fuelType}`,
        title: `Thrust ${t.base}, fuel consumption ${t.fuel} (${t.fuelType})` +
          (t.push ? '; ▶ pushable by a Powersat (+1 thrust)' : '') +
          (t.afterburn === null ? '' : `; afterburn: spend ${t.afterburn} fuel step${t.afterburn === 1 ? '' : 's'} for +1 thrust`),
      },
        t.base, t.push ? e('span', {className: 'Thrust-push'}, '▶') : e('span', null, '•'), fracText(t.fuel),
        t.afterburn !== null && e('span', {className: 'Thrust-afterburn'}, e(Icon, {name: 'flame'}), t.afterburn)),
      t && t.bonusPivots > 0 && e('span', {className: 'Trait Trait--pivot', title: 'Bonus pivot'}, e(Icon, {name: 'pivot'})),
      card.solar && e('span', {className: 'Trait Trait--solar', title: 'Solar-powered: thrust modified by heliocentric zone; does not work in the Neptune zone'}, e(Icon, {name: 'sun'})),
      card.airEater && e('span', {className: 'Trait Trait--airEater', title: 'Air-eater: can refuel on aerobrakes'}, e(Icon, {name: 'airEater'})),
      m && e('span', {
        className: 'Mod',
        title: `Movement modifier: ${signed(m.thrust)} thrust, fuel consumption ${m.fuel === '1/1' ? 'unchanged' : `×${m.fuel}`}`,
      }, e(Icon, {name: 'wrench'}), e('span', null, signed(m.thrust)),
        m.fuel !== '1/1' && e('span', null, '•'), m.fuel !== '1/1' && e('span', null, fracText(m.fuel))),
    ),
    showAbility && card.ability && e('div', {className: 'CardFace-ability'}, card.ability),
    showOtherOrientation && other && e('div', {className: 'CardFace-other', title: `Stats with the ${heavy ? 'light' : 'heavy'} side up`},
      `${heavy ? 'Light' : 'Heavy'} side`, e(FaceStats, {face: other})),
  )
}
