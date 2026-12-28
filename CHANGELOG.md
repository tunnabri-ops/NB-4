# Changelog

## 1.0.0 — 2026-12-28

- First release: a procedural soft-body character drawn entirely by code —
  seeded name and palette, an age morph from 8 to 90 (head ratio, stoop,
  wrinkles, greying/thinning hair, cheek sag, fading bounce), a 24-point
  spring-mesh torso with poke, cheek-drag and splash droplets, blink/gaze/
  smile expression, and seeded snow, rain and confetti weather.
- Web studio (canvas, pointer drag, age slider, weather buttons, SVG/PNG
  download), CLI (`character`, `morph`, `snapshot`, `simulate`, `serve`,
  `mcp`, `demo`), a small JSON/SVG HTTP API, and an MCP stdio server
  (`character`, `morph`, `snapshot_svg`, `simulate`) — all sharing one
  zero-dependency core.
- 23 automated tests covering determinism, morph monotonicity, physics
  stability under extreme inputs, SVG escaping, the HTTP endpoints and MCP.
