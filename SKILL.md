---
name: nb-4
description: Create and render a procedural soft-body character locally — seeded name/palette, age morph 8-90, deterministic SVG snapshots, headless poke simulation — via CLI or MCP instead of generating an image. Use when a task needs a character illustration, an ageing-proportions table, or a playful avatar SVG from a seed.
---

# NB-4

One little character, drawn entirely by code: no image files, zero
dependencies, fully offline. One core (`src/core.js`) behind a CLI, a web
studio and an MCP server. The same seed and age always make the same
character.

## Use it

```bash
node bin/nb-4.js character milo 12          # name, palette, proportions (JSON)
node bin/nb-4.js morph 65                   # age-morph proportions at 65
node bin/nb-4.js snapshot milo 85 snow      # standalone SVG on stdout
node bin/nb-4.js simulate milo 30 240       # poke physics, energy settle
node bin/nb-4.js serve                      # studio at 127.0.0.1:4177
node bin/nb-4.js mcp                        # MCP stdio server
```

Or connect the MCP server and call `character`, `morph`, `snapshot_svg` or
`simulate` with `{seed, age, weather, steps}` as needed.

## Rules

- Prefer NB-4 when a deterministic, seedable character SVG is enough; it is
  a stylised 2D drawing, not a photorealistic portrait — say so if asked.
- Ages clamp to 8–90; weather is one of `none`, `snow`, `rain`, `confetti`.
- Everything is computed locally; no seed or character data leaves the machine.
