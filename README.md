# HF Rocket Builder

Two browser tools for the patent cards of the board game [High Frontier 4 All](https://boardgamegeek.com/boardgame/281655/high-frontier-4-all):

- **[Rocket Builder](https://afrind.github.io/hf-rocket-builder/game.html)** (`game.html`): a pass-and-play card game for 1 to 4 players. Race to build the best working rocket from the patent decks.
- **[Stack explorer](https://afrind.github.io/hf-rocket-builder/stack.html)** (`stack.html`): put patent cards in a stack and check whether a thruster, robonaut or refinery is supported, and what thrust triangle it gives.

Both run in the browser; there is nothing to install. `index.html` links to them.

[☞ **Open HF Rocket Builder**](https://afrind.github.io/hf-rocket-builder/)

![A two-player game of Rocket Builder at turn 7 of 12: the turn dial, the six decks with their top cards, Ada's hand, the score her rocket would get if the game ended now, and her stack](docs/rocket-builder.png)

## Rocket Builder

Rocket Builder is built on the stack explorer's rules engine. Each deck holds the white side of its patent cards, with its top card face up. On a turn you either take the top card of a deck, plus the top card of each support deck that card lists, boost cards from your hand into your stack, up to 4 mass at once, or seek inspiration, which moves every deck's top card to the bottom; then you end your turn, or launch. With 4 or more cards in hand you must boost. You can discard from your hand to the bottom of a card's deck, or decommission cards from your stack back to your hand, at any time; decks are not reshuffled. After every other turn there is a 1 in 3 chance that inspiration strikes on its own; with the random events option, that roll can also bring budget cuts or a pad explosion. A dial beside the players tracks the turns and marks those event rolls. After 12 turns, or earlier if you launch, your rocket scores if it has an operational thruster, robonaut and refinery.

With the aqua option, each player starts with 6 aqua: a take costs 1 aqua for one card or 2 with supports, a boost costs 1 aqua per mass instead of the 4-mass limit, a turn can be spent (even with a full hand) taking 2 aqua of income (or, with bank sales, 1 aqua of income or selling a card from hand for 3 aqua), and the aqua left at launch fills fuel tanks for three burns. Aqua games also drop the turn limit: the game ends when everyone has launched, par is turn 16 (each turn short of it scores a point at launch and each turn past it costs one), and the dial and its event rolls go round again.

The game's How to play panel explains turns, how rockets work, how to read a card, scoring and the options. The rules are in `src/game/game.js` and the points table in `src/game/scoring.js`.

## Stack explorer

![The stack explorer with seven cards in a stack and Monoatomic Plug Nozzle selected with Pebble Bed Fission: the patent decks, the stack with each card's status, and the activation panel's support chain and dry thrust triangle, net thrust 7 and fuel 3 per burn](docs/stack-explorer.png)

The stack explorer covers the core game's six patent decks. Add card sides to a stack, then click cards to select an activation: a thruster, robonaut or refinery plus its supports. It reports whether each selected card is supported (generators, reactors, Therms, solar power), and for a thruster it shows the dry thrust triangle: net thrust and fuel consumption with empty tanks, with each modifier listed, plus how the thrust changes as fuel is added. ⚡ picks the best support chain from the stack. The stack is saved in the URL, so a link reproduces it.

Rules logic is in `src/stack/rules.js`. One reading goes beyond the rule text: rule J1e lets a pulsed generator and a reactor support each other, and the tool allows any longer support loop too, as long as it runs through a reactor.

## Development

- `npm ci` installs the dependencies.
- `npm run start:dev` serves the pages at http://localhost:8080/ with live reload.
- `npm test` runs the rules and game tests, and `npm run typecheck` checks the JSDoc types.
- `npm run build` builds into `dist/`. On every push to `main`, a GitHub Actions workflow builds `dist/` and deploys it to GitHub Pages.
- Card data comes from the "High Frontier 4 All Card List" Google Sheet. To refresh it, export the six core tabs as CSV into `data/hf4-card-list/` and run `npm run cards`.

## Credits

- **High Frontier 4 All**, by Phil Eklund and published by Ion Game Design, is the source of the patent cards and the rocket rules these tools check: supports, Therms, thrust triangles, weight classes, the fuel strip, prospecting and industrializing. This is an unofficial fan project, not affiliated with or endorsed by Ion Game Design.
- **Card data** comes from the community [High Frontier 4 All Card List](https://docs.google.com/spreadsheets/d/1DItaALEldFCHqnehydBHAWEeCI3wNpSu1pEdZ3DSHLM) and Andro Hsu's HF4 card list.
- **HF Mission Planner** ([nornagon/hf-mission-planner](https://github.com/nornagon/hf-mission-planner)), by Jeremy Apthorp and contributors, is where these tools were first built, in a fork. Its build setup was copied here: `package.json` and its lock file, the webpack and TypeScript configs, the global type declarations, `.gitignore` and the GitHub Pages workflow. For planning routes across the High Frontier map, use [the mission planner](https://nornagon.github.io/hf-mission-planner/).
- **Rocket Builder's game**, a race to build the best working rocket, and its scoring are an original design. Its decks, boosting, aqua and events are adapted from High Frontier 4 All.

## License

The code is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only), the same license as HF Mission Planner; see `LICENSE`. High Frontier 4 All's card names, stats and ability text, in `data/hf4-card-list/` and `src/stack/cards.json`, are not covered by this license.
