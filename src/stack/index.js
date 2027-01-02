// Stack explorer: pick patent cards into a stack, select cards to activate, and see whether
// they are supported and what thrust triangle they give.

import React from 'react'
import {createRoot} from 'react-dom/client'
import './stack.css'
import cardData from './cards.json'
import {
  ZONES, DEFAULT_SETTINGS, analyzeSelection, bestChain, stackStatus, stackAbilities,
  prospecting, dryMass, radiatorSupply, signed,
} from './rules.js'
import {MAX_DRY_MASS} from './fuelStrip.js'
import {Icon} from './icons.js'
import {CardFace, FaceStats, StatusBadge, TriangleBadge, fracText, subtypeTitle} from './cardFace.js'
import {Credits} from './credits.js'
import {MISSION_PLANNER, plannerLink} from './planner.js'

const e = React.createElement

/** @typedef {import('./rules.js').Card} Card */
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
 *   status: ReturnType<typeof stackStatus>,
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
            st && e(StatusBadge, {status: st.status}),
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

/**
 * Opens the mission planner with a fuel-table row's rocket, in one tab that later rows reuse.
 * @param {string|null} href @param {import('./rules.js').FuelRow} row
 */
const flyLink = (href, row) => href && e('a', {
  href, target: 'hf-mission-planner', className: 'Fly',
  title: `Open the mission planner with thrust ${row.net} and ${row.toSteps} fuel steps`,
}, 'fly ↗')

/**
 * `isru` is the activation's robonaut ISRU, if it has a working robonaut, for the mission planner.
 * @param {{result: RootResult, stack: StackCard[], settings: Settings, sections: Sections, isru: number|null}} props
 */
function RootResultView({result, stack, settings, sections, isru}) {
  const byUid = new Map(stack.map(sc => [sc.uid, sc]))
  const root = /** @type {StackCard} */ (byUid.get(result.rootUid))
  const name = (/** @type {string} */ uid) => byUid.get(uid)?.card.name ?? uid
  const tri = result.triangle
  // A refinery short only of Therms still industrializes (J2d), as its status says (see stackStatus).
  const verdict = result.ok ? 'ok' : result.needsAfterburn ? 'afterburn' : root.card.deck === 'refinery' && result.industrializeOk ? 'industry' : 'no'
  const [problems, notes] = verdict === 'industry' ? [[], [...result.problems, ...result.notes]] : [result.problems, result.notes]
  const platforms = root.card.isru ? prospecting(root.uid, stack, settings) : null
  const therms = result.therms
  const thermsShort = therms.needed > therms.radiators + therms.afterburn
  const radHardNames = result.radHardCards.map(name)
  const links = result.chain?.links ?? []
  const radHardTitle = result.radHardCards.map(uid => byUid.get(uid)?.card.radiator ? `${name(uid)}, whose Therms it needs` : name(uid)).join('; ')
  const immune = result.radHardImmune.map(name)
  const immuneNote = immune.length ? `. ${immune.join(', ')} ${immune.length === 1 ? 'is' : 'are'} immune to flare and belt rolls` : ''
  return e('div', {className: 'Result'},
    e('div', {className: 'Result-head'},
      e('span', {className: 'Result-name'}, root.card.name),
      e('span', {className: `Verdict Verdict--${verdict}`},
        verdict === 'ok' ? 'Supported ✓' : verdict === 'afterburn' ? 'Needs afterburn' : verdict === 'industry' ? 'Supported for industry 🏭' : 'Not supported ✗')),
    problems.length > 0 && e('ul', {className: 'Problems'}, problems.map((p, i) => e('li', {key: i}, p))),
    e('div', {className: 'Tiles'},
      tri && e(Tile, {label: 'Thrust', value: tri.net, sub: tri.weightClass, className: 'Tile--thrust',
        title: `Net thrust with empty tanks (dry mass ${tri.dryMass}, ${tri.weightClass}); see the table below for thrust as you add fuel`}),
      tri && e(Tile, {label: 'Fuel', value: fracText(tri.fuel), sub: 'per burn', className: `Tile--${tri.fuelType}`, title: `Fuel steps per burn (${tri.fuelType})`}),
      (therms.needed > 0 || therms.afterburn > 0) && e(Tile, {
        label: 'Therms', value: therms.needed, sub: `of ${therms.radiators}${therms.afterburn ? ' + 1 afterburn' : ''}`,
        className: thermsShort && verdict !== 'industry' ? 'Tile--bad' : '', title: `Needs ${therms.needed}; the stack's radiators give ${therms.radiators}${therms.afterburn ? ', plus 1 from afterburning' : ''}`,
      }),
      result.radHard !== null ? e(Tile, {label: 'Rad-hard', value: result.radHard, sub: radHardNames.join(', '),
        title: `Lowest rad-hard in the activation that a flare or belt roll can hit: ${radHardTitle}${immuneNote}`})
        : immune.length > 0 && e(Tile, {label: 'Rad-hard', value: '–', sub: 'immune', title: `Immune to flare and belt rolls: ${immune.join(', ')}`}),
      tri && e(Tile, {
        label: 'Lands', value: tri.maxLandingSize === null ? '–' : `≤${tri.maxLandingSize}`, sub: tri.maxLandingSize === null ? 'coast only' : 'max size',
        title: 'Powered landing or liftoff needs net thrust greater than the site size (H6a)',
      }),
      platforms && platforms.map(p => e(Tile, {
        key: p.platform, label: 'ISRU', value: e('span', {className: 'Tile-isru'}, e(Icon, {name: p.platform}), p.isru), sub: p.platform,
        className: 'Tile--isru', title: `Prospects as a ${p.platform} with ISRU ${p.isru}`,
      }))),
    notes.length > 0 && e('ul', {className: 'Notes'}, notes.map((n, i) => e('li', {key: i}, n))),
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
      e('p', {className: 'sym-muted Fly-note'}, `Fly a row in the mission planner: it gets that row's thrust${tri.solar ? ` (in the ${ZONES.find(z => z.id === settings.zone)?.label} zone)` : ''}, fuel use and most fuel steps${isru === null ? '' : `, and ISRU ${isru}`}.`),
      e('table', {className: 'Lines'},
        e('tbody', null,
          e('tr', {className: 'head'}, e('td', {title: 'Fuel steps loaded'}, 'Steps'), e('td', {title: 'Wet mass, up to'}, 'Wet mass'), e('td', null, 'Class'), e('td', {className: 'num', title: 'Net thrust'}, 'Thrust'),
              e('td', {className: 'num', title: `Burns the fuel gives at ${fracText(tri.fuel)} ${tri.fuelValue > 1 ? 'steps' : 'step'} per burn, not counting afterburns${tri.fuelValue % 1 ? '. Each move rounds the fuel it spends up (H5b), so a move of few burns can cost more: this is the most' : ''}`}, 'Burns'),
              tri.afterburn !== null && e('td', {className: 'num', title: `Net thrust while afterburning: it spends ${tri.afterburn} step(s) first, and the weight class is read after that (H3b)`}, 'Afterburn'),
              e('td', null)),
            tri.bands.map((b, i) => e('tr', {key: i},
              e('td', null, b.fromSteps === b.toSteps ? `${b.fromSteps}` : `${b.fromSteps}–${b.toSteps}`),
              e('td', null, b.maxWetMass),
              e('td', null, b.weightClass),
              e('td', {className: 'num'}, String(b.net)),
              e('td', {className: 'num'}, !b.burns ? '∞' : b.burns.from === b.burns.to ? String(b.burns.from) : `${b.burns.from}–${b.burns.to}`),
              tri.afterburn !== null && e('td', {className: 'num'}, b.netAfterburn === null ? '–' : String(b.netAfterburn)),
              e('td', null, flyLink(plannerLink(tri, b, isru), b))))))),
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
  // The best ISRU among the selected working robonauts, after smelters.
  const isrus = (analysis?.results ?? []).filter(r => r.ok && byUid.get(r.rootUid)?.card.isru)
    .flatMap(r => (prospecting(r.rootUid, stack, settings) ?? []).map(p => p.isru))
  const isru = isrus.length ? Math.min(...isrus) : null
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
    analysis && analysis.results.map(r => e(RootResultView, {key: r.rootUid, result: r, stack, settings, sections, isru})),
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
      e('h1', null, 'High Frontier 4 All: stack explorer'),
      e('span', {className: 'muted'}, 'Core patent decks. Check support chains and dry thrust triangles.'),
      e('a', {href: MISSION_PLANNER}, 'Mission planner'),
      e('a', {href: './game.html'}, 'Rocket Builder')),
    e('main', {className: 'App-main'},
      e(DeckPanel, {deck, setDeck, query, setQuery, entries, addSide}),
      e(StackPanel, {
        stack, selected, settings, setSettings, status, toggleSelect, flip, toggleHeavy, remove, selectBest,
        clearSelection: () => setSelected(new Set()),
        clearStack: () => { setEntries([]); setSelected(new Set()) },
      }),
      e(ActivationPanel, {stack, selected, settings, setSettings, analysis, abilities})),
    e(Credits, {what: 'The stack explorer is an unofficial fan tool.'}),
  )
}

createRoot(/** @type {HTMLElement} */ (document.getElementById('main'))).render(e(App))
