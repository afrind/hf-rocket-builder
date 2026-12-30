// Stack builder: pick patent cards into a stack, select cards to activate, and see whether
// they are supported and what thrust triangle they give.

import React from 'react'
import ReactDOM from 'react-dom'
import './stack.css'
import cardData from './cards.json'
import {
  ZONES, SUBTYPE_LABEL, DEFAULT_SETTINGS, analyzeSelection, bestChain, stackStatus, stackAbilities,
  prospecting, dryMass, radiatorSupply,
} from './rules.js'
import {MAX_DRY_MASS} from './fuelStrip.js'
import {Icon} from './icons.js'

const e = React.createElement

/** @typedef {import('./rules.js').Card} Card */
/** @typedef {import('./rules.js').RadiatorFace} RadiatorFace */
/** @typedef {import('./rules.js').Deck} Deck */
/** @typedef {import('./rules.js').StackCard} StackCard */
/** @typedef {import('./rules.js').Settings} Settings */
/** @typedef {import('./rules.js').RootResult} RootResult */
/** @typedef {import('./rules.js').ProspectPlatform} ProspectPlatform */
/** A card in the stack, as stored: which side (card id) and, for radiators, the orientation. @typedef {{uid: string, id: string, heavy: boolean}} Entry */

const CARDS = /** @type {Card[]} */ (/** @type {unknown} */ (cardData.cards))
const BY_ID = new Map(CARDS.map(c => [c.id, c]))

/** @type {{id: Deck, label: string}[]} */
const DECKS = [
  {id: 'thruster', label: 'Thrusters'},
  {id: 'robonaut', label: 'Robonauts'},
  {id: 'refinery', label: 'Refineries'},
  {id: 'reactor', label: 'Reactors'},
  {id: 'generator', label: 'Generators'},
  {id: 'radiator', label: 'Radiators'},
]

/** Physical cards as [white side, black side]. */
const PAIRS = (() => {
  /** @type {Map<string, Card[]>} */
  const byCard = new Map()
  for (const c of CARDS) byCard.set(c.cardId, [...(byCard.get(c.cardId) ?? []), c])
  return [...byCard.values()]
})()

/** @param {Card} card */
const otherSide = (card) => /** @type {Card} */ (CARDS.find(c => c.cardId === card.cardId && c.id !== card.id))

let nextUid = 1
const newUid = () => `u${nextUid++}`

// --- URL hash state, so a stack can be bookmarked or shared ---

/** @param {Entry[]} entries @param {Set<string>} selected @param {Settings} settings */
function encodeState(entries, selected, settings) {
  return encodeURIComponent(JSON.stringify({
    c: entries.map(en => en.heavy ? [en.id, 1] : [en.id]),
    s: entries.flatMap((en, i) => selected.has(en.uid) ? [i] : []),
    z: settings.zone, p: settings.powersat ? 1 : 0, a: settings.afterburn ? 1 : 0, f: settings.cargoFTs,
  }))
}

/** @param {string} hash @returns {{entries: Entry[], selected: Set<string>, settings: Settings}|null} */
function decodeState(hash) {
  if (!hash) return null
  try {
    const o = JSON.parse(decodeURIComponent(hash))
    /** @type {Entry[]} */
    const entries = (o.c ?? []).filter((/** @type {any[]} */ [id]) => BY_ID.has(id)).map((/** @type {any[]} */ [id, heavy]) => ({uid: newUid(), id, heavy: !!heavy}))
    const selected = new Set((o.s ?? []).map((/** @type {number} */ i) => entries[i]?.uid).filter(Boolean))
    const zone = ZONES.some(z => z.id === o.z) ? o.z : DEFAULT_SETTINGS.zone
    return {entries, selected, settings: {zone, powersat: !!o.p, afterburn: !!o.a, cargoFTs: Math.max(0, Math.floor(Number(o.f) || 0))}}
  } catch {
    return null
  }
}

// --- Card display ---

/** @param {string} sym */
const subtypeTitle = (sym) => SUBTYPE_LABEL[sym] ?? sym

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
const therms = (n) => `${n} Therm${n === 1 ? '' : 's'}`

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
function FaceStats({face}) {
  return e('span', {className: 'FaceStats'},
    e('span', {className: 'FaceStats-therm'}, e(Icon, {name: 'therm'}), face.therms),
    e('span', null, e(Icon, {name: 'mass'}), face.mass),
    e('span', null, e(Icon, {name: 'rad'}), face.radHard))
}

/** Fraction glyphs for the fractions printed on the cards. @type {Record<string, string>} */
const FRACTIONS = {'1/2': '½', '1/3': '⅓', '1/4': '¼', '1/10': '⅒'}
/** @param {string} f */
const fracText = (f) => FRACTIONS[f] ?? f


/** @param {number} n */
const signed = (n) => n > 0 ? `+${n}` : String(n)

/**
 * A card side. For a radiator the stats are those of the orientation in use; the other
 * orientation is listed underneath unless the caller shows it elsewhere.
 * @param {{card: Card, heavy?: boolean, showAbility?: boolean, showOtherOrientation?: boolean}} props
 */
function CardFace({card, heavy = false, showAbility = true, showOtherOrientation = true}) {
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

// --- Deck browser ---

/**
 * @param {{deck: Deck, setDeck: (d: Deck) => void, query: string, setQuery: (q: string) => void,
 *   entries: Entry[], addSide: (card: Card) => void}} props
 */
function DeckPanel({deck, setDeck, query, setQuery, entries, addSide}) {
  const q = query.trim().toLowerCase()
  const pairs = PAIRS.filter(p => p[0].deck === deck && (!q || p.some(c => c.name.toLowerCase().includes(q))))
  const inStack = new Set(entries.map(en => en.id))
  return e('section', {className: 'Panel'},
    e('h2', null, 'Patent decks', e('span', {className: 'Status-reason'}, 'click a side to add it')),
    e('div', {className: 'Deck-tabs'},
      DECKS.map(d => e('button', {
        key: d.id, className: `Deck-tab${d.id === deck ? ' Deck-tab--active' : ''}`, onClick: () => setDeck(d.id),
      }, d.label))),
    e('input', {
      className: 'Deck-search', type: 'search', placeholder: 'Search card names', value: query,
      onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setQuery(ev.target.value),
    }),
    e('div', {className: 'Deck-list'},
      pairs.map(pair => e('div', {key: pair[0].cardId, className: 'Deck-pair'},
        pair.map(card => e('div', {
          key: card.id,
          className: `Clickable${inStack.has(card.id) ? ' Deck-face--inStack' : ''}`,
          title: inStack.has(card.id) ? 'In the stack' : 'Add to the stack (replaces the other side if it is in the stack)',
          onClick: () => addSide(card),
        }, e(CardFace, {card, showAbility: true})))))),
  )
}

// --- Stack ---

/**
 * @param {{stack: StackCard[], selected: Set<string>, settings: Settings, setSettings: (s: Settings) => void,
 *   status: Map<string, {status: 'ok'|'afterburn'|'no', reason: string|null}>,
 *   toggleSelect: (uid: string) => void, flip: (uid: string) => void, toggleHeavy: (uid: string) => void,
 *   remove: (uid: string) => void, selectBest: (uid: string) => void, clearSelection: () => void, clearStack: () => void}} props
 */
function StackPanel({stack, selected, settings, setSettings, status, toggleSelect, flip, toggleHeavy, remove, selectBest, clearSelection, clearStack}) {
  const dm = dryMass(stack, settings.cargoFTs)
  const therms = radiatorSupply(stack, settings).supply
  return e('section', {className: 'Panel'},
    e('h2', null, 'Stack',
      e('span', null,
        e('button', {onClick: clearSelection, disabled: selected.size === 0}, 'Clear selection'), ' ',
        e('button', {onClick: clearStack, disabled: stack.length === 0}, 'Clear stack'))),
    e('div', {className: 'Stack-summary'},
      e('span', null, 'Dry mass ', e('span', {className: 'big'}, dm.strip)),
      e('span', null, `${dm.weightClass.label} (${signed(dm.weightClass.modifier)} thrust)`),
      e('span', {className: 'Inline-therm'}, e(Icon, {name: 'therm'}), `${therms} Therm${therms === 1 ? '' : 's'}`),
      e('label', null, 'Cargo FTs ', e('input', {
        type: 'number', min: 0, max: 30, step: 1, value: settings.cargoFTs, style: {width: 56},
        onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setSettings({...settings, cargoFTs: Math.max(0, Math.floor(Number(ev.target.value) || 0))}),
      })),
      !dm.canMove && e('span', {className: 'Status Status--no'}, `Over ${MAX_DRY_MASS}: cannot move`)),
    stack.length === 0 && e('p', {className: 'Empty'}, 'Add cards from the patent decks. Then click cards here to select what to activate: a thruster, robonaut or refinery and its supports. ⚡ selects the best chain for a card.'),
    e('div', {className: 'Stack-list'},
      stack.map(sc => {
        const st = status.get(sc.uid)
        const canActivate = sc.card.deck === 'thruster' || sc.card.deck === 'robonaut' || sc.card.deck === 'refinery'
        return e('div', {key: sc.uid, className: `Stack-item${selected.has(sc.uid) ? ' Stack-item--selected' : ''}`},
          e('div', {className: 'Clickable', onClick: () => toggleSelect(sc.uid), title: 'Select or unselect for activation'},
            e(CardFace, {card: sc.card, heavy: sc.heavy, showOtherOrientation: false})),
          e('div', {className: 'Stack-controls'},
            st && e('span', {className: `Status Status--${st.status}`},
              st.status === 'ok' ? '✓ operational' : st.status === 'afterburn' ? '🔥 only while afterburning' : '✗ not operational'),
            e('span', {style: {flex: 1}}),
            canActivate && e('button', {onClick: () => selectBest(sc.uid), title: 'Select this card and its best support chain'}, '⚡ best chain'),
            sc.card.radiator && e('button', {className: 'Rotate', onClick: () => toggleHeavy(sc.uid), title: `Rotate to the ${sc.heavy ? 'light' : 'heavy'} side`},
              'rotate', e(FaceStats, {face: sc.card.radiator[sc.heavy ? 'light' : 'heavy']})),
            e('button', {onClick: () => flip(sc.uid), title: 'Flip to the other side'}, sc.card.side === 'white' ? 'flip to black' : 'flip to white'),
            e('button', {onClick: () => remove(sc.uid), title: 'Remove from the stack'}, '✕')),
          st && st.reason && e('div', {className: 'Status-reason'}, st.reason))
      })),
  )
}

// --- Activation results ---

/** @param {{tri: NonNullable<RootResult['triangle']>}} props */
function TriangleBadge({tri}) {
  const fill = tri.fuelType === 'water' ? '#1e88e5' : '#8d8d8d'
  const fuelSize = tri.fuel.length > 2 ? 12 : 18
  return e('svg', {className: 'Triangle', viewBox: '0 0 130 112', role: 'img', 'aria-label': `Net thrust ${tri.net}, fuel consumption ${tri.fuel}`},
    e('polygon', {points: '65,4 126,108 4,108', fill}),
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

/** @param {{lines: {label: string, value: number|string}[], total?: {label: string, value: number|string}}} props */
function Lines({lines, total}) {
  return e('table', {className: 'Lines'},
    e('tbody', null,
      lines.map((l, i) => e('tr', {key: i}, e('td', null, l.label), e('td', {className: 'num'}, typeof l.value === 'number' && i > 0 ? signed(l.value) : String(l.value)))),
      total && e('tr', {className: 'total'}, e('td', null, total.label), e('td', {className: 'num'}, String(total.value)))))
}

/** @param {{platforms: ProspectPlatform[]}} props */
function Prospecting({platforms}) {
  return e('div', null,
    platforms.map(p => e('div', {key: p.platform},
      e('div', null, e('strong', {className: 'Isru-platform'}, e(Icon, {name: p.platform}), `${p.platform}: ISRU ${p.isru}`),
        p.aerostatIsru !== null && e('span', {className: 'Status-reason'}, ` (${p.aerostatIsru} at aerostat sites)`)),
      p.isruLines.length > 1 && e(Lines, {lines: p.isruLines, total: {label: 'ISRU (not below 0)', value: p.isru}}),
      p.sizeRoll.length > 0 && e('ul', {className: 'Notes'}, p.sizeRoll.map((m, i) =>
        e('li', {key: i}, `${signed(m.value)} to size rolls${m.condition ? ` ${m.condition}` : ''} (${m.label})`))),
      p.rerolls.length > 0 && e('ul', {className: 'Notes'}, p.rerolls.map((r, i) => e('li', {key: i}, r))))),
    e('div', {className: 'Status-reason'}, 'A size roll succeeds on a d6 result at or under the site size (I6.3).'))
}

/** Which collapsible sections are open, by name. @typedef {{open: Set<string>, setOpen: React.Dispatch<React.SetStateAction<Set<string>>>}} Sections */

/**
 * A collapsible section with a disclosure triangle. Its open state is kept by name, so it stays
 * open or closed when you switch to another activation.
 * @param {{name: string, title: string, sections: Sections, children?: React.ReactNode}} props
 */
function Section({name, title, sections: {open, setOpen}, children}) {
  return e('details', {
    className: 'Section', open: open.has(name),
    onToggle: (/** @type {React.SyntheticEvent<HTMLDetailsElement>} */ ev) => {
      const isOpen = ev.currentTarget.open
      setOpen(prev => {
        if (prev.has(name) === isOpen) return prev
        const next = new Set(prev)
        if (isOpen) next.add(name)
        else next.delete(name)
        return next
      })
    },
  }, e('summary', null, title), e('div', {className: 'Section-body'}, children))
}

/**
 * One headline number in the result summary.
 * @param {{label: string, value: React.ReactNode, sub?: string, title?: string, className?: string}} props
 */
function Tile({label, value, sub, title, className = ''}) {
  return e('div', {className: `Tile ${className}`, title},
    e('div', {className: 'Tile-label'}, label),
    e('div', {className: 'Tile-value'}, value),
    sub && e('div', {className: 'Tile-sub'}, sub))
}

/** @param {{result: RootResult, stack: StackCard[], settings: Settings, sections: Sections}} props */
function RootResultView({result, stack, settings, sections}) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const root = /** @type {StackCard} */ (byUid.get(result.rootUid))
  const name = (/** @type {string} */ uid) => byUid.get(uid)?.card.name ?? uid
  const tri = result.triangle
  const verdict = result.ok ? 'ok' : result.needsAfterburn ? 'afterburn' : 'no'
  const platforms = root.card.isru ? prospecting(root.uid, stack, settings) : null
  const therms = result.therms
  const thermsShort = therms.needed > therms.radiators + therms.afterburn
  const radHardNames = result.radHardCards.map(name)
  const links = result.chain?.links ?? []
  const radHardTitle = result.radHardCards.map(uid => byUid.get(uid)?.card.radiator ? `${name(uid)}, whose Therms it needs` : name(uid)).join('; ')
  return e('div', {className: 'Result'},
    e('div', {className: 'Result-head'},
      e('span', {className: 'Result-name'}, root.card.name),
      e('span', {className: `Verdict Verdict--${verdict}`},
        verdict === 'ok' ? 'Supported ✓' : verdict === 'afterburn' ? 'Needs afterburn' : 'Not supported ✗')),
    result.problems.length > 0 && e('ul', {className: 'Problems'}, result.problems.map((p, i) => e('li', {key: i}, p))),
    e('div', {className: 'Tiles'},
      tri && e(Tile, {label: 'Thrust', value: tri.net, sub: tri.weightClass, className: 'Tile--thrust',
        title: `Net thrust with empty tanks (dry mass ${tri.dryMass}, ${tri.weightClass}); see the table below for thrust as you add fuel`}),
      tri && e(Tile, {label: 'Fuel', value: fracText(tri.fuel), sub: 'per burn', className: `Tile--${tri.fuelType}`, title: `Fuel steps per burn (${tri.fuelType})`}),
      (therms.needed > 0 || therms.afterburn > 0) && e(Tile, {
        label: 'Therms', value: therms.needed, sub: `of ${therms.radiators}${therms.afterburn ? ' + 1 afterburn' : ''}`,
        className: thermsShort ? 'Tile--bad' : '', title: `Needs ${therms.needed}; the stack's radiators give ${therms.radiators}${therms.afterburn ? ', plus 1 from afterburning' : ''}`,
      }),
      result.radHard !== null && e(Tile, {label: 'Rad-hard', value: result.radHard, sub: radHardNames.join(', '), title: `Lowest rad-hard in the activation: ${radHardTitle}`}),
      tri && e(Tile, {
        label: 'Lands', value: tri.maxLandingSize === null ? '–' : `≤${tri.maxLandingSize}`, sub: tri.maxLandingSize === null ? 'coast only' : 'max size',
        title: 'Powered landing or liftoff needs net thrust greater than the site size (H6a)',
      }),
      platforms && platforms.map(p => e(Tile, {
        key: p.platform, label: 'ISRU', value: e('span', {className: 'Tile-isru'}, e(Icon, {name: p.platform}), p.isru), sub: p.platform,
        className: 'Tile--isru', title: `Prospects as a ${p.platform} with ISRU ${p.isru}`,
      }))),
    result.notes.length > 0 && e('ul', {className: 'Notes'}, result.notes.map((n, i) => e('li', {key: i}, n))),
    (links.length > 0 || result.industrializeOk !== null) && e(Section, {name: 'chain', title: 'Support chain', sections},
      links.length > 0 && e('div', {className: 'Chain'},
        links.map((l, i) => e('div', {key: i},
          `${name(l.from)} `, e('span', {className: 'sym-muted'}, '← ', e('span', {className: `Inline-${l.kind}`, title: subtypeTitle(l.subtype)}, e(Icon, {name: l.subtype})), ` ${l.kind} ←`), ` ${name(l.to)}`,
          tri && result.relevant.includes(l.to) && byUid.get(l.to)?.card.modifier ? e('span', {className: 'sym-muted', title: 'Its movement modifier applies'}, ' 🔧') : null))),
      links.length === 0 && result.chain && e('div', {className: 'sym-muted'}, 'Needs no supports.'),
      result.industrializeOk !== null && e('div', {className: 'Chain-industrialize'},
        result.industrializeOk ? '✓ Can industrialize (Therms not required, J2d)' : '✗ Cannot industrialize with these supports')),
    tri && e(Section, {name: 'triangle', title: 'Dry thrust triangle', sections},
      e('div', {className: 'Triangle-block'},
        e(TriangleBadge, {tri}),
        e('div', null,
          e(Lines, {lines: tri.lines, total: {label: 'Net thrust', value: tri.net}}),
          e('div', {style: {height: 8}}),
          e(Lines, {lines: tri.fuelLines, total: {label: 'Fuel per burn', value: tri.fuel}})))),
    tri && tri.bands.length > 0 && e(Section, {name: 'fuel', title: 'Thrust as you add fuel', sections},
      e('table', {className: 'Lines'},
        e('tbody', null,
          e('tr', {className: 'head'}, e('td', {title: 'Fuel steps loaded'}, 'Steps'), e('td', {title: 'Wet mass, up to'}, 'Wet mass'), e('td', null, 'Class'), e('td', {className: 'num', title: 'Net thrust'}, 'Thrust'),
              tri.afterburn !== null && e('td', {className: 'num', title: `Net thrust while afterburning: it spends ${tri.afterburn} step(s) first, and the weight class is read after that (H3b)`}, 'Afterburn')),
            tri.bands.map((b, i) => e('tr', {key: i},
              e('td', null, b.fromSteps === b.toSteps ? `${b.fromSteps}` : `${b.fromSteps}–${b.toSteps}`),
              e('td', null, b.maxWetMass),
              e('td', null, b.weightClass),
              e('td', {className: 'num'}, String(b.net)),
              tri.afterburn !== null && e('td', {className: 'num'}, b.netAfterburn === null ? '–' : String(b.netAfterburn))))))),
    tri && e(Section, {name: 'details', title: 'Details', sections},
      e('dl', {className: 'Facts'},
        e('dt', null, 'Afterburn'), e('dd', null, tri.afterburn === null ? 'no' : `+1 thrust for ${tri.afterburn} fuel step${tri.afterburn === 1 ? '' : 's'}, once per move${tri.afterburnUsed ? ' (included above)' : ''}`),
        e('dt', null, 'Pushable'), e('dd', null, tri.push ? (tri.pushed ? 'yes (push included above)' : 'yes: +1 with a Powersat') : 'no'),
        e('dt', null, 'Solar'), e('dd', null, tri.solar ? `yes: ${ZONES.find(z => z.id === settings.zone)?.label} zone applied` : 'no'),
        e('dt', null, 'Bonus pivots'), e('dd', null, String(tri.bonusPivots)),
        tri.airEaterTanks !== null && e('dt', null, 'Air-eater refuel'), tri.airEaterTanks !== null && e('dd', null, `${tri.airEaterTanks} tanks per aerobrake`))),
    platforms && e(Section, {name: 'prospecting', title: 'Prospecting', sections}, e(Prospecting, {platforms})),
  )
}

/**
 * @param {{stack: StackCard[], selected: Set<string>, settings: Settings, setSettings: (s: Settings) => void,
 *   analysis: ReturnType<typeof analyzeSelection>|null, abilities: ReturnType<typeof stackAbilities>}} props
 */
function ActivationPanel({stack, selected, settings, setSettings, analysis, abilities}) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const [open, setOpen] = React.useState(/** @type {Set<string>} */ (new Set()))
  /** @type {Sections} */
  const sections = {open, setOpen}
  return e('section', {className: 'Panel Panel--activation'},
    e('h2', null, 'Activation'),
    e('div', {className: 'Settings'},
      e('label', {title: 'Heliocentric zone: modifies solar-powered thrust (H3c)'}, 'Zone ',
        e('select', {
          id: 'zone', value: settings.zone,
          onChange: (/** @type {React.ChangeEvent<HTMLSelectElement>} */ ev) => setSettings({...settings, zone: ev.target.value}),
        }, ZONES.map(z => e('option', {key: z.id, value: z.id}, `${z.label} (${z.modifier === null ? 'no solar' : signed(z.modifier)})`)))),
      e('label', null, e('input', {id: 'powersat', type: 'checkbox', checked: settings.powersat,
        onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setSettings({...settings, powersat: ev.target.checked})}), 'Powersat push'),
      e('label', null, e('input', {id: 'afterburn', type: 'checkbox', checked: settings.afterburn,
        onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ ev) => setSettings({...settings, afterburn: ev.target.checked})}), 'Afterburn')),
    !analysis && e('p', {className: 'Empty'}, 'Select cards in the stack to check an activation.'),
    analysis && analysis.results.map(r => e(RootResultView, {key: r.rootUid, result: r, stack, settings, sections})),
    analysis && analysis.unused.length > 0 && e('div', {className: 'Result'},
      e('div', {className: 'Status Status--afterburn'}, 'Selected but unused'),
      e('ul', {className: 'Notes'}, analysis.unused.map(uid => e('li', {key: uid},
        `${byUid.get(uid)?.card.name}: no selected card needs it, so it is not in a chain and its modifiers do not apply (J1b, J5)`)))),
    abilities.length > 0 && e('div', {className: 'Result'},
      e(Section, {name: 'abilities', title: `Abilities in this stack (${abilities.length})`, sections},
        e('ul', {className: 'Notes Abilities'}, abilities.map(a => e('li', {
          key: a.key, className: a.active ? '' : 'inactive',
          title: a.always ? 'Always in effect, whether or not the card is activated or operational (H6b)' : a.active ? 'Active' : 'Inactive: the card is not operational (J2e)',
        },
          `${a.name}: ${a.ability}`))))),
  )
}

// --- App ---

function App() {
  const initial = React.useMemo(() => decodeState(window.location.hash.slice(1)), [])
  const [entries, setEntries] = React.useState(/** @type {Entry[]} */ (initial?.entries ?? []))
  const [selected, setSelected] = React.useState(/** @type {Set<string>} */ (initial?.selected ?? new Set()))
  const [settings, setSettings] = React.useState(/** @type {Settings} */ (initial?.settings ?? DEFAULT_SETTINGS))
  const [deck, setDeck] = React.useState(/** @type {Deck} */ ('thruster'))
  const [query, setQuery] = React.useState('')

  React.useEffect(() => {
    window.history.replaceState(null, '', entries.length ? `#${encodeState(entries, selected, settings)}` : window.location.pathname)
  }, [entries, selected, settings])

  /** @type {StackCard[]} */
  const stack = React.useMemo(() => entries.map(en => ({uid: en.uid, card: /** @type {Card} */ (BY_ID.get(en.id)), heavy: en.heavy})), [entries])
  const status = React.useMemo(() => stackStatus(stack, settings), [stack, settings])
  const analysis = React.useMemo(() => selected.size ? analyzeSelection(stack, selected, settings) : null, [stack, selected, settings])
  const abilities = React.useMemo(() => stackAbilities(stack, settings), [stack, settings])

  /** @param {Card} card */
  const addSide = (card) => {
    const existing = entries.find(en => BY_ID.get(en.id)?.cardId === card.cardId)
    if (existing) setEntries(entries.map(en => en === existing ? {...en, id: card.id} : en))
    else setEntries([...entries, {uid: newUid(), id: card.id, heavy: false}])
  }
  /** @param {string} uid */
  const flip = (uid) => setEntries(entries.map(en => en.uid === uid ? {...en, id: otherSide(/** @type {Card} */ (BY_ID.get(en.id))).id} : en))
  /** @param {string} uid */
  const toggleHeavy = (uid) => setEntries(entries.map(en => en.uid === uid ? {...en, heavy: !en.heavy} : en))
  /** @param {string} uid */
  const remove = (uid) => {
    setEntries(entries.filter(en => en.uid !== uid))
    setSelected(new Set([...selected].filter(u => u !== uid)))
  }
  /** @param {string} uid */
  const toggleSelect = (uid) => {
    const next = new Set(selected)
    if (next.has(uid)) next.delete(uid)
    else next.add(uid)
    setSelected(next)
  }
  /** @param {string} uid */
  const selectBest = (uid) => {
    const best = bestChain(uid, stack, settings)
    setSelected(new Set(best?.chain ? best.chain.members : [uid]))
  }

  return e('div', null,
    e('header', {className: 'App-header'},
      e('h1', null, 'High Frontier 4 All: stack builder'),
      e('span', {className: 'muted'}, 'Core patent decks. Check support chains and dry thrust triangles.'),
      e('a', {href: './'}, 'Mission planner')),
    e('main', {className: 'App-main'},
      e(DeckPanel, {deck, setDeck, query, setQuery, entries, addSide}),
      e(StackPanel, {
        stack, selected, settings, setSettings, status, toggleSelect, flip, toggleHeavy, remove, selectBest,
        clearSelection: () => setSelected(new Set()),
        clearStack: () => { setEntries([]); setSelected(new Set()) },
      }),
      e(ActivationPanel, {stack, selected, settings, setSettings, analysis, abilities})),
  )
}

ReactDOM.render(e(App), document.getElementById('main'))
