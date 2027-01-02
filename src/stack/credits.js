// Credits for the High Frontier 4 All cards and rules these pages use. Shared by the stack explorer
// and Rocket Builder.

import React from 'react'

const e = React.createElement

/**
 * Where the cards and rocket rules come from: High Frontier 4 All and the community card lists.
 * `what` says what the page is ("The stack explorer is an unofficial fan tool."); `children` add the
 * page's own credits underneath.
 * @param {{what: string, children?: React.ReactNode}} props
 */
export function Credits({what, children}) {
  return e('footer', {className: 'Credits'},
    e('p', null, `${what} Its patent cards, and the rocket rules it checks (supports, Therms, thrust triangles, weight classes, the fuel strip, prospecting and industrializing), come from `,
      e('a', {href: 'https://boardgamegeek.com/boardgame/281655/high-frontier-4-all'}, 'High Frontier 4 All'),
      ' by Phil Eklund, published by Ion Game Design. Card data comes from the community ',
      e('a', {href: 'https://docs.google.com/spreadsheets/d/1DItaALEldFCHqnehydBHAWEeCI3wNpSu1pEdZ3DSHLM'}, 'High Frontier 4 All Card List'),
      ' and Andro Hsu\'s HF4 card list. It is not affiliated with or endorsed by Ion Game Design.'),
    children)
}
