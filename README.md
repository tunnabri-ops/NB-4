# NB-4

**A procedural soft-body character playground.** One little character, drawn
entirely by code: drag its cheek, poke it, splash it, make it snow, and slide
its age from 8 to 90. No image files, no dependencies.

Inspired by https://github.com/EddizEge/nobody — an original implementation
with its own character design, physics and ageing model.

One engine (`src/core.js`) powers all three faces, so they can never disagree:

- a **web studio** (canvas) where you play with the character directly,
- a **CLI** for snapshots, morph tables and headless physics runs,
- an **MCP server** so an AI agent can create characters and render SVGs.

## Quick start

Requires Node.js 18 or newer. No install step, no dependencies.

```bash
git clone https://github.com/tunnabri-ops/NB-4.git
cd NB-4

node bin/nb-4.js serve        # web studio at http://127.0.0.1:4177
node bin/nb-4.js demo         # a character + the age-morph table
npm test                      # 23 tests
```

Open http://127.0.0.1:4177 — drag the character's cheek with mouse or touch,
move the age slider, switch the weather, and download an SVG or PNG portrait.
The page loads the same `core.js` the CLI uses and computes locally in your
browser; the server binds `127.0.0.1` only.

## CLI

| Command | What it does |
| --- | --- |
| `nb-4 character [seed] [age]` | Generated name, palette, proportions and geometry as JSON |
| `nb-4 morph <age>` | Age-morph proportions for any age 8–90 |
| `nb-4 snapshot [seed] [age] [weather]` | Standalone 800×600 SVG on stdout (`none`/`snow`/`rain`/`confetti`) |
| `nb-4 simulate [seed] [age] [steps]` | Poke the mesh headlessly; reports peak/final energy and max displacement |
| `nb-4 serve [port]` | Local web studio (default port 4177) |
| `nb-4 mcp` | MCP stdio server for AI agents |
| `nb-4 demo` | A sample character plus the morph table at ages 8/30/60/90 |

```bash
node bin/nb-4.js character milo 12
node bin/nb-4.js snapshot milo 85 snow > milo-at-85.svg
node bin/nb-4.js simulate milo 30 240
```

The studio server also exposes a small JSON API for scripts:
`GET /api/morph?age=`, `GET /api/character?seed=&age=`,
`GET /api/snapshot.svg?seed=&age=&weather=`, and
`POST /api/simulate` with `{seed, age, steps, poke}`.

## How it works

- **Seeded everything.** A mulberry32 PRNG seeded from any string picks the
  skin tone, hair, shirt, pants and background colours and combines syllables
  into a name. The same seed and age always produce the same character, in
  the browser, the CLI, the SVG and the tests.
- **Age morph.** `ageMorph(age)` returns smooth, bounded proportions for ages
  8–90: height grows to adulthood then eases down, the head ratio shrinks,
  posture stoops, wrinkles fade in after 25, hair greys after 30 and thins
  after 45, cheeks sag, eyes shrink, and the body's bounce fades from 1 to
  0.25. Sliding the age slider re-ages the live character in place, wobble
  included.
- **Soft-body springs.** The torso is a ring of 24 points, each pulled toward
  its rest spot and its neighbours with damping, plus a gentle breathing
  idle. Pokes shove nearby points with distance falloff, dragging pins one
  point to your pointer (release keeps its velocity), and a splash fires a
  radial impulse with gravity droplets. Time steps and velocities are
  clamped, so no input can produce NaN or Infinity — the tests poke it with
  a force of a billion to prove it.
- **Expression.** A blink cycle, pupils that follow your pointer, and a smile
  that widens with the body's excitement after a poke or splash.
- **Weather.** Seeded snow, rain and confetti particle layers with sway,
  spin and wrap-around on the 800×600 stage; deterministic for a given seed.
- **SVG snapshots.** `renderSVG` draws the whole scene — background, weather,
  the live mesh as a smooth closed path, hair, wrinkles, caption — as one
  deterministic string. Same input, identical output.

## MCP tools

`node bin/nb-4.js mcp` speaks JSON-RPC over stdio with four tools:
`character` (seed, age), `morph` (age), `snapshot_svg` (seed, age, weather)
and `simulate` (seed, age, steps). Read/compute only; nothing writes files or
touches the network.

## Tests

```bash
npm test   # 23 tests, node:test, zero dependencies
```

Covered: RNG and character determinism, morph bounds and monotonicity,
physics energy decay, stability under extreme inputs, drag pin/release,
splash droplets, weather determinism and wrap-around, blink/gaze/smile,
SVG determinism and text escaping, serialize round-trip, the HTTP endpoints,
and the MCP protocol including error cases.

## Honest limits

- This is a stylised 2D drawing, not a photorealistic character. The physics
  is a spring mesh tuned to feel wobbly, not a real soft-body solver — there
  is no volume preservation, self-collision or cloth.
- Ageing is a set of smooth proportion curves, not a medical model; everyone
  ages along the same path, only the colours and name vary by seed.
- The studio server and API are tested locally by the test suite; the canvas
  page itself has not been visually tested in a real browser yet, so treat
  the first open as the visual check.
- Snapshots are a fixed 800×600 stage. PNG download uses the canvas as-is.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 tunnabri-ops.
