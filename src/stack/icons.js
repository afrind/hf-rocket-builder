// Support, Therm and card-trait icons, drawn as SVG so they stay crisp at any size and take
// their colour from CSS (currentColor). These are plain generic shapes, not copies of the
// card art.

import React from 'react'

const e = React.createElement

/**
 * Each icon is an outline path (stroked) and/or a solid path (filled), on a 24×24 grid.
 * @type {Record<string, {stroke?: string, fill?: string, strokeWidth?: number}>}
 */
const ICONS = {
  // Pulsed generator: a capacitor (two plates with leads).
  '⟛': {stroke: 'M2.5 12h6.5M15 12h6.5M9 5v14M15 5v14'},
  // Electric generator: a lowercase e.
  'e': {stroke: 'M6 12.5h12a6 6 0 1 0-1.8 4.3'},
  // Exotic reactor.
  'X': {stroke: 'M5.5 5.5l13 13M18.5 5.5l-13 13'},
  // Stationary reactor: one sine period.
  '∿': {stroke: 'M2.5 12c2.4-7 7.1-7 9.5 0s7.1 7 9.5 0'},
  // Burst plasma reactor: a bomb with a lit fuse.
  '💣': {
    fill: 'M16.5 14.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z',
    stroke: 'M14.5 9.5l2.5-2.5M20 2.5v2M23 5.5h-2M21.8 3.2l-1.2 1.2',
  },
  // Therm: a thermometer.
  therm: {
    stroke: 'M9.5 14.2V4.5a2.5 2.5 0 0 1 5 0v9.7',
    fill: 'M16.5 17.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM10.8 7h2.4v9h-2.4z',
  },
  // Solar-powered.
  sun: {
    fill: 'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z',
    stroke: 'M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
  },
  // Bonus pivot: a clockwise turn.
  pivot: {stroke: 'M20 12a8 8 0 1 1-2.6-5.9M18.5 2.5v4h-4'},
  // Mass: a weight.
  mass: {fill: 'M6.5 9.5h11l3.2 11H3.3z', stroke: 'M9 9.5a3 3 0 1 1 6 0'},
  // Rad-hard: a radiation trefoil.
  rad: {fill: 'M13.7 14.94L17.25 21.09A10.5 10.5 0 0 1 6.75 21.09L10.3 14.94A3.4 3.4 0 0 0 13.7 14.94ZM8.6 12L1.5 12A10.5 10.5 0 0 1 6.75 2.91L10.3 9.06A3.4 3.4 0 0 0 8.6 12ZM13.7 9.06L17.25 2.91A10.5 10.5 0 0 1 22.5 12L15.4 12A3.4 3.4 0 0 0 13.7 9.06ZM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z'},
  // Movement modifier: an open-end wrench.
  wrench: {stroke: 'M20.48 7.61A4.5 4.5 0 1 1 16.39 3.52M12.82 11.18L4.5 19.5', strokeWidth: 3.2},
  // Air-eater: an open mouth gulping in streams of air.
  airEater: {
    stroke: 'M9.5 6.2A7.5 7.5 0 1 1 9.5 17.8L13.2 13.4H16M9.5 6.2L13.2 10.6H16M1.5 9.8h4.5M1 12h8.5M1.5 14.2h4.5',
    strokeWidth: 2.1,
  },
  // Robonaut platforms (I6). Missile: a finned rocket with exhaust.
  missile: {
    fill: 'M12 1.5c1.6 1.4 2.5 3.4 2.5 5.5V17h-5V7c0-2.1.9-4.1 2.5-5.5zM9.5 12L6 16.5V19l3.5-1.5zM14.5 12l3.5 4.5V19l-3.5-1.5z',
    stroke: 'M12 19.5v2.5',
  },
  // Raygun: a blaster with a grip and an emitter plate, firing a beam.
  raygun: {
    fill: 'M1 8.5A2.5 2.5 0 0 1 3.5 6h7l2 2H16v3.5h-3.5l-2 2h-7A2.5 2.5 0 0 1 1 11zM4 14h4.2l1.3 6H5.7zM16 5.5h2.2v8.5H16z',
    stroke: 'M20.3 9.75h2.4',
  },
  // Buggy: a rover with three wheels and a mast.
  buggy: {
    fill: 'M2.5 8.5h13.5l4.5 3.5v2.5h-18zM8.2 17.5a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0zM14.1 17.5a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0zM20 17.5a2.6 2.6 0 1 1-5.2 0 2.6 2.6 0 0 1 5.2 0z',
    stroke: 'M5.5 8.5V3.5h3',
  },
  // Aqua: a drop of water.
  drop: {fill: 'M12 2.5c3.4 4.7 6.6 8.3 6.6 12.1a6.6 6.6 0 0 1-13.2 0c0-3.8 3.2-7.4 6.6-12.1z'},
  // Afterburn.
  flame: {fill: 'M12.5 2c.6 3.8 5.8 6 5.8 11.6a6.3 6.3 0 0 1-12.6.2c0-3 1.6-4.7 2.8-6.5.4 1.9 1.2 3 2.3 3.6-.4-3.6.4-6.4 1.7-8.9z'},
}

/**
 * One em square by default, so it scales with the text around it; pass x, y, width and height
 * to place it inside another SVG.
 * @param {{name: string, title?: string, className?: string, x?: number, y?: number,
 *   width?: number|string, height?: number|string, style?: React.CSSProperties}} props
 */
export function Icon({name, title, className = '', width = '1em', height = '1em', ...rest}) {
  const icon = ICONS[name]
  if (!icon) return e('span', {className, title}, name)
  return e('svg', {
    ...rest, className: `Icon ${className}`, width, height, viewBox: '0 0 24 24',
    role: title ? 'img' : undefined, 'aria-hidden': title ? undefined : true,
  },
    title && e('title', null, title),
    icon.fill && e('path', {d: icon.fill, fill: 'currentColor'}),
    icon.stroke && e('path', {d: icon.stroke, fill: 'none', stroke: 'currentColor', strokeWidth: icon.strokeWidth ?? 2.5, strokeLinecap: 'round', strokeLinejoin: 'round'}))
}
