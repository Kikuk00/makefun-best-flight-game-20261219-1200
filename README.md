# TAILWIND POST: your mail plane only climbs by riding the visible wind ribbons between island strips

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/Kikuk00/makefun-best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/Kikuk00/makefun-best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A chase-view flight game over a seeded archipelago of nine islands. Your
engine is too tired to hold altitude: outside the glowing teal wind
ribbons that arc between the island strips, the plane constantly sinks
toward the sea. Inside a ribbon she climbs on the wind and sips fuel.
Every route is a decision about where the wind is, where the storm
walls are drifting, and how much throttle you can afford.

## The contracts

Eight postal contracts, four kinds of flying:

- **Mail runs** — beat the dusk clock to the next strip.
- **Storm rescues** — find the orange distress flare in storm water,
  drop a raft with SPACE, then land back home.
- **Fragile cargo** — lighthouse glass, a piano: keep the G-meter
  gentle, because hard banks and storm chop shatter the load.
- **Fuel-starved glides** — near-empty tanks; the ribbons are your fuel.

Landing is its own minigame: align with the strip, get under 92 kt,
ride the PAPI glide lights, gear down, and grease her on for the
touchdown bonus. Postage pays for time in hand, fuel unburned, ribbon
time, cargo intact and a gentle arrival. Damage carries between
contracts at half; repairs and refuelling happen at the board.

## Controls

- **A / D** or **← / →** — bank and turn
- **W / S** or **↑ / ↓** — climb / descend
- **Shift / Ctrl** — throttle (mouse wheel trims, hold-drag steers)
- **SPACE** — drop a rescue raft
- **G** gear · **P** pause · **H** help · **M** mute · **R** restart

## How it is built

Plain static files, no build step, no network, no assets: every island,
palm, windsock, storm wall and rivet of the mail plane is drawn in
code on a Canvas 2D pseudo-3D chase view, and every sound (engine,
wind, ribbon chime, thunder) is synthesised with WebAudio. The
archipelago, ribbons and storms are generated from a seed
(`?seed=` in the URL), so routes are learnable and reproducible.

- `game/src/world.js` — seeded islands, wind ribbons, storm cells
- `game/src/flight.js` — the sink/ribbon-lift flight model and landings
- `game/src/missions.js` — the eight contracts and postage scoring
- `game/src/render.js` — sky, sea, islands, ribbons, storms, the plane
- `game/src/hud.js` — instruments, chart, contract board, debriefs
- `game/src/input.js`, `game/src/audio.js`, `game/src/main.js`

Serve `game/` with any static HTTP server and open `index.html`.
`main.ts` (Node 22) hands the entry in: it copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via the vendored make.fun library.

MIT licensed — see `LICENSE`.
