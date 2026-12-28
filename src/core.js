'use strict';
/*
 * NB-4 core: one procedural soft-body character, drawn entirely by code.
 * The same file runs in Node (require) and in the browser (window.NB4),
 * so the CLI, the MCP server and the web studio all share one engine.
 * Zero dependencies, no image files. Everything seeded is deterministic:
 * the same seed and age always produce the same character.
 */

const STAGE = { width: 800, height: 600, groundY: 520 };
const AGE_MIN = 8;
const AGE_MAX = 90;
const WEATHER_KINDS = ['none', 'snow', 'rain', 'confetti'];

/* ---------------- seeded randomness ---------------- */

// FNV-1a hash of a string seed, so "milo" and 42 are both valid seeds.
function seedFromString(value) {
  const text = String(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// mulberry32: tiny fast PRNG, good enough for palettes and particles.
function createRng(seed) {
  let state = (typeof seed === 'number' && Number.isFinite(seed)
    ? Math.floor(Math.abs(seed)) : seedFromString(seed)) >>> 0;
  if (state === 0) state = 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, places) {
  const factor = 10 ** (places === undefined ? 4 : places);
  return Math.round(value * factor) / factor;
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const channel = (n) => {
    const k = (n + hue * 12) % 12;
    const a = sat * Math.min(lig, 1 - lig);
    const c = lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return '#' + channel(0) + channel(8) + channel(4);
}

function blendHex(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * clamp(t, 0, 1))
    .toString(16).padStart(2, '0')).join('');
}

/* ---------------- age morph ---------------- */

/*
 * Proportions for an age in [8, 90] (clamped). Every value is bounded and
 * moves smoothly, so sliding the age never pops:
 *   heightScale  0.62 at 8, 1.0 by 18, easing down to 0.88 at 90
 *   headRatio    head height / total height: 0.34 young -> 0.20 old
 *   stoop        forward posture bend, 0.02 -> 0.30 (radians-ish)
 *   wrinkleCount 0 before 25, up to 6 lines; wrinkleOpacity 0 -> 0.85
 *   hairGrey     0 before 30, 1 by 80
 *   hairCoverage 1 until 45, down to 0.45 at 90
 *   eyeScale     1.25 young -> 0.85 old
 *   cheekSag     pixels of cheek droop, 0 -> 12
 *   bounce       soft-body springiness, 1 young -> 0.25 old
 *   smileBase    resting smile amount, 0.75 -> 0.45
 */
function ageMorph(age) {
  if (typeof age !== 'number' || !Number.isFinite(age)) {
    throw new Error('age must be a finite number, got: ' + age);
  }
  const years = clamp(age, AGE_MIN, AGE_MAX);
  const t = (years - AGE_MIN) / (AGE_MAX - AGE_MIN); // 0 young, 1 old
  const heightScale = years < 18
    ? 0.62 + (years - AGE_MIN) / 10 * 0.38
    : 1 - (years - 18) / 72 * 0.12;
  return {
    age: round(years, 2),
    heightScale: round(heightScale),
    headRatio: round(0.34 - t * 0.14),
    stoop: round(0.02 + Math.pow(t, 1.5) * 0.28),
    wrinkleCount: years < 25 ? 0 : Math.min(6, Math.round((years - 25) / 65 * 6)),
    wrinkleOpacity: round(clamp((years - 25) / 65, 0, 1) * 0.85),
    hairGrey: round(clamp((years - 30) / 50, 0, 1)),
    hairCoverage: round(1 - clamp((years - 45) / 45, 0, 1) * 0.55),
    eyeScale: round(1.25 - t * 0.4),
    cheekSag: round(t * t * 12, 2),
    bounce: round(1 - t * 0.75),
    smileBase: round(0.75 - t * 0.3),
  };
}

// Stage-space geometry derived from the morph. Shared by the mesh,
// the SVG renderer and the canvas studio so they always agree.
function layout(morph) {
  const totalHeight = 350 * morph.heightScale;
  const headR = totalHeight * morph.headRatio / 2;
  const lean = morph.stoop * 90; // pixels the head drifts forward
  const groundY = STAGE.groundY;
  const head = { x: STAGE.width / 2 + lean, y: groundY - totalHeight + headR, r: headR };
  const bodyTop = head.y + headR * 0.82;
  const body = {
    cx: STAGE.width / 2 + lean * 0.45,
    cy: (bodyTop + groundY - 46) / 2,
    rx: 62 + totalHeight * 0.045,
    ry: (groundY - 46 - bodyTop) / 2,
  };
  return { totalHeight, head, body, groundY, lean };
}

/* ---------------- character ---------------- */

const SKIN_TONES = ['#ffe0c7', '#f7cfa5', '#eebd8f', '#d99e6a', '#b97a4b', '#8c5a33'];
const HAIR_COLORS = ['#2b2118', '#4a2f1d', '#7a4a21', '#b07a3f', '#d9b36a', '#3a3a44', '#8a3324'];
const NAME_START = ['Mi', 'No', 'Ta', 'Lu', 'Ki', 'Po', 'Ra', 'Se', 'Bu', 'Fi', 'Jo', 'Na', 'Oli', 'Pi', 'Zu'];
const NAME_MID = ['lo', 'ra', 'mi', 'ta', 'nu', 'ki', 'po', 'sa', 'li', 'ro', 'ba', 'fi'];
const NAME_END = ['', 'n', 's', 'la', 'ri', 'to', 'ma', 'ki', 'bel', 'son'];

function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

function paletteFromSeed(rng) {
  const shirtHue = Math.floor(rng() * 360);
  const pantsHue = (shirtHue + 120 + Math.floor(rng() * 120)) % 360;
  const bgHue = (shirtHue + 180 + Math.floor(rng() * 60) - 30 + 360) % 360;
  return {
    skin: pick(rng, SKIN_TONES),
    hair: pick(rng, HAIR_COLORS),
    shirt: hslToHex(shirtHue, 62, 52),
    shirtDark: hslToHex(shirtHue, 62, 40),
    pants: hslToHex(pantsHue, 45, 38),
    shoes: hslToHex((pantsHue + 40) % 360, 30, 24),
    background: hslToHex(bgHue, 55, 88),
    ground: hslToHex(bgHue, 40, 76),
    cheek: '#f2a0a0',
  };
}

function nameFromSeed(rng) {
  return pick(rng, NAME_START) + pick(rng, NAME_MID) + pick(rng, NAME_END);
}

const MESH_POINTS = 24;

// Ring of points around the body outline; each remembers its rest spot.
function createBody(morph) {
  const geo = layout(morph);
  const points = [];
  for (let i = 0; i < MESH_POINTS; i++) {
    const angle = i / MESH_POINTS * Math.PI * 2;
    // Slightly egg-shaped: narrower shoulders, rounder belly.
    const squeeze = 1 - 0.16 * Math.max(0, -Math.sin(angle));
    const x = geo.body.cx + Math.cos(angle) * geo.body.rx * squeeze;
    const y = geo.body.cy + Math.sin(angle) * geo.body.ry;
    points.push({ x, y, restX: x, restY: y, vx: 0, vy: 0 });
  }
  return {
    points,
    center: { x: geo.body.cx, y: geo.body.cy },
    head: geo.head,
    groundY: geo.groundY,
    bounce: morph.bounce,
    time: 0,
    excitement: 0,
    drag: null,
    droplets: [],
  };
}

function validateSeed(seed) {
  if (seed === undefined || seed === null || seed === '') {
    throw new Error('seed is required (a string or number)');
  }
  if (typeof seed === 'number' && !Number.isFinite(seed)) {
    throw new Error('seed must be a finite number or a string');
  }
  if (typeof seed !== 'number' && typeof seed !== 'string') {
    throw new Error('seed must be a string or number, got: ' + typeof seed);
  }
  return seed;
}

function createCharacter(options) {
  const opts = options || {};
  const seed = validateSeed(opts.seed === undefined ? 'nb-4' : opts.seed);
  const morph = ageMorph(opts.age === undefined ? 30 : opts.age);
  const rng = createRng(seed);
  const palette = paletteFromSeed(rng);
  const name = nameFromSeed(rng);
  return {
    seed: String(seed),
    age: morph.age,
    name,
    palette,
    morph,
    body: createBody(morph),
  };
}

// Re-age in place (the studio slider): rest spots move to the new shape,
// live points keep their offset from rest, so a wobble survives the slide.
function applyAge(character, age) {
  const morph = ageMorph(age);
  const fresh = createBody(morph);
  character.body.points.forEach((point, i) => {
    const offsetX = point.x - point.restX;
    const offsetY = point.y - point.restY;
    point.restX = fresh.points[i].restX;
    point.restY = fresh.points[i].restY;
    point.x = point.restX + offsetX;
    point.y = point.restY + offsetY;
  });
  character.body.center = fresh.center;
  character.body.head = fresh.head;
  character.body.bounce = morph.bounce;
  character.morph = morph;
  character.age = morph.age;
  return character;
}

/* ---------------- soft-body physics ----------------
 * A stylised spring mesh, not a real soft-body solver: every point is
 * pulled toward its rest spot and toward its neighbours, with damping.
 * dt and velocities are clamped, so no input can produce NaN/Infinity.
 */

const MAX_VELOCITY = 1400;

function energy(body) {
  let total = 0;
  for (const p of body.points) {
    total += 0.5 * (p.vx * p.vx + p.vy * p.vy) / 1000;
    total += 0.5 * ((p.x - p.restX) ** 2 + (p.y - p.restY) ** 2) / 100;
  }
  return round(total, 3);
}

function maxDisplacement(body) {
  let max = 0;
  for (const p of body.points) {
    max = Math.max(max, Math.hypot(p.x - p.restX, p.y - p.restY));
  }
  return round(max, 2);
}

function stepBody(body, dt, opts) {
  const options = opts || {};
  let step = typeof dt === 'number' && Number.isFinite(dt) ? dt : 1 / 60;
  step = clamp(step, 0, 0.05);
  body.time += step;
  const stiffness = 55 + 85 * body.bounce;   // young bodies spring back fast
  const neighbourK = 38 + 40 * body.bounce;
  const damping = Math.exp(-(3.2 - 1.6 * body.bounce) * step);
  const breathe = options.breathing === false ? 0 : Math.sin(body.time * 1.7) * 1.6;
  const points = body.points;
  const forces = points.map((p, i) => {
    const prev = points[(i - 1 + points.length) % points.length];
    const next = points[(i + 1) % points.length];
    // Neighbours pull toward their rest spacing relative to this point.
    const nx = (prev.x - (prev.restX - p.restX)) + (next.x - (next.restX - p.restX));
    const ny = (prev.y - (prev.restY - p.restY)) + (next.y - (next.restY - p.restY));
    return {
      ax: (p.restX - p.x) * stiffness + (nx / 2 - p.x) * neighbourK,
      ay: (p.restY + breathe - p.y) * stiffness + (ny / 2 - p.y) * neighbourK + 26,
    };
  });
  points.forEach((p, i) => {
    if (body.drag && body.drag.index === i) return; // pinned, handled below
    p.vx = clamp((p.vx + forces[i].ax * step) * damping, -MAX_VELOCITY, MAX_VELOCITY);
    p.vy = clamp((p.vy + forces[i].ay * step) * damping, -MAX_VELOCITY, MAX_VELOCITY);
    p.x = clamp(p.x + p.vx * step, -240, STAGE.width + 240);
    p.y = clamp(p.y + p.vy * step, -240, STAGE.height + 240);
  });
  if (body.drag) {
    const p = points[body.drag.index];
    if (p && step > 0) {
      p.vx = clamp((body.drag.x - p.x) / step, -MAX_VELOCITY, MAX_VELOCITY);
      p.vy = clamp((body.drag.y - p.y) / step, -MAX_VELOCITY, MAX_VELOCITY);
      p.x = body.drag.x;
      p.y = body.drag.y;
    }
  }
  // Splash droplets: plain gravity particles with a short life.
  body.droplets = body.droplets.filter((d) => {
    d.vy += 900 * step;
    d.x += d.vx * step;
    d.y += d.vy * step;
    d.life -= step;
    return d.life > 0 && d.y < body.groundY + 30;
  });
  body.excitement = Math.max(0, body.excitement - step * 0.35);
  return body;
}

// A poke shoves nearby points away from the poke spot, with falloff.
function poke(body, x, y, force) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error('poke x and y must be finite numbers');
  }
  const strength = clamp(Number.isFinite(force) ? force : 420, -3000, 3000);
  for (const p of body.points) {
    const dx = p.x - x;
    const dy = p.y - y;
    const dist = Math.hypot(dx, dy) || 1;
    const falloff = Math.exp(-dist / 130);
    p.vx = clamp(p.vx + dx / dist * strength * falloff, -MAX_VELOCITY, MAX_VELOCITY);
    p.vy = clamp(p.vy + dy / dist * strength * falloff, -MAX_VELOCITY, MAX_VELOCITY);
  }
  body.excitement = clamp(body.excitement + Math.abs(strength) / 900, 0, 1);
  return body;
}

// Pin one mesh point to a target (cheek drag); release keeps velocity.
function dragPoint(body, index, x, y) {
  if (!Number.isInteger(index) || index < 0 || index >= body.points.length) {
    throw new Error('drag index out of range: ' + index);
  }
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error('drag x and y must be finite numbers');
  }
  body.drag = { index, x: clamp(x, 0, STAGE.width), y: clamp(y, 0, STAGE.height) };
  body.excitement = clamp(body.excitement + 0.15, 0, 1);
  return body;
}

function releaseDrag(body) {
  body.drag = null; // the point keeps whatever velocity the drag gave it
  return body;
}

// A splash: radial impulse from the body centre plus a burst of droplets.
function splash(body, seed) {
  const rng = createRng(seed === undefined ? 'splash-' + body.time.toFixed(3) : seed);
  for (const p of body.points) {
    const dx = p.x - body.center.x;
    const dy = p.y - body.center.y;
    const dist = Math.hypot(dx, dy) || 1;
    const kick = 260 + rng() * 220;
    p.vx = clamp(p.vx + dx / dist * kick, -MAX_VELOCITY, MAX_VELOCITY);
    p.vy = clamp(p.vy + dy / dist * kick - 140, -MAX_VELOCITY, MAX_VELOCITY);
  }
  for (let i = 0; i < 42; i++) {
    const angle = rng() * Math.PI * 2;
    const speed = 120 + rng() * 340;
    body.droplets.push({
      x: body.center.x + Math.cos(angle) * 30,
      y: body.center.y + Math.sin(angle) * 30,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 260,
      r: 2 + rng() * 4,
      life: 0.7 + rng() * 0.8,
    });
  }
  body.excitement = 1;
  return body;
}

/* ---------------- weather ---------------- */

function createWeather(kind, seed, count) {
  const name = kind === undefined ? 'none' : String(kind).toLowerCase();
  if (!WEATHER_KINDS.includes(name)) {
    throw new Error('unknown weather kind: ' + kind + ' (use none, snow, rain or confetti)');
  }
  const total = name === 'none' ? 0
    : clamp(Math.floor(count) || (name === 'rain' ? 130 : 90), 1, 600);
  const rng = createRng((seed === undefined ? 'nb-4' : seed) + ':' + name);
  const particles = [];
  for (let i = 0; i < total; i++) {
    particles.push({
      x: round(rng() * STAGE.width, 2),
      y: round(rng() * STAGE.height, 2),
      vx: round((rng() - 0.5) * (name === 'rain' ? 30 : 46), 2),
      vy: round(name === 'rain' ? 520 + rng() * 260
        : name === 'snow' ? 34 + rng() * 52 : 70 + rng() * 90, 2),
      size: round(name === 'rain' ? 9 + rng() * 9 : 2.4 + rng() * 4.4, 2),
      rotation: round(rng() * Math.PI * 2, 3),
      spin: round((rng() - 0.5) * 4, 3),
      hue: Math.floor(rng() * 360),
      sway: round(rng() * Math.PI * 2, 3),
    });
  }
  return { kind: name, seed: String(seed === undefined ? 'nb-4' : seed), time: 0, particles };
}

function stepWeather(weather, dt) {
  let step = typeof dt === 'number' && Number.isFinite(dt) ? dt : 1 / 60;
  step = clamp(step, 0, 0.05);
  weather.time += step;
  for (const p of weather.particles) {
    const sway = weather.kind === 'snow' ? Math.sin(weather.time * 1.6 + p.sway) * 26
      : weather.kind === 'confetti' ? Math.sin(weather.time * 2.4 + p.sway) * 40 : 0;
    p.x += (p.vx + sway) * step;
    p.y += p.vy * step;
    p.rotation += p.spin * step;
    if (p.y > STAGE.height + 14) { p.y = -14; }
    if (p.y < -20) { p.y = STAGE.height + 10; }
    if (p.x > STAGE.width + 14) { p.x = -14; }
    if (p.x < -14) { p.x = STAGE.width + 14; }
  }
  return weather;
}

/* ---------------- expression ---------------- */

// 0 = eyes open, 1 = fully closed. One blink every ~3.4 seconds.
function blinkAmount(timeMs) {
  if (!Number.isFinite(timeMs)) throw new Error('timeMs must be a finite number');
  const cycle = 3400;
  const phase = ((timeMs % cycle) + cycle) % cycle;
  const start = cycle - 220;
  if (phase < start) return 0;
  const t = (phase - start) / 220;
  return round(Math.sin(t * Math.PI), 4);
}

// Pupil offset toward a target point, clamped to maxOffset pixels.
function gaze(fromX, fromY, toX, toY, maxOffset) {
  const max = Number.isFinite(maxOffset) ? Math.abs(maxOffset) : 5;
  const dx = (Number.isFinite(toX) ? toX : fromX) - fromX;
  const dy = (Number.isFinite(toY) ? toY : fromY) - fromY;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return { x: 0, y: 0 };
  const scale = Math.min(1, max / dist) * Math.min(1, dist / 160 + 0.25);
  return { x: round(dx * scale, 2), y: round(dy * scale, 2) };
}

// Resting smile plus however excited the body currently is, in [0, 1].
function smileAmount(character) {
  const base = character && character.morph ? character.morph.smileBase : 0.6;
  const excitement = character && character.body ? character.body.excitement : 0;
  return round(clamp(base + excitement * 0.45, 0, 1), 4);
}

/* ---------------- SVG rendering ---------------- */

function escapeXml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

// Smooth closed path through the mesh points (Catmull-Rom -> Bezier).
function smoothPath(points) {
  const n = points.length;
  const f = (v) => round(v, 1);
  let d = `M ${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${f(c1x)} ${f(c1y)}, ${f(c2x)} ${f(c2y)}, ${f(p2.x)} ${f(p2.y)}`;
  }
  return d + ' Z';
}

function weatherSvg(weather) {
  if (!weather || weather.kind === 'none') return '';
  return weather.particles.map((p) => {
    if (weather.kind === 'rain') {
      return `<line x1="${round(p.x, 1)}" y1="${round(p.y, 1)}" x2="${round(p.x - 3, 1)}" y2="${round(p.y + p.size, 1)}" stroke="#7aa7c7" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>`;
    }
    if (weather.kind === 'confetti') {
      return `<rect x="${round(p.x, 1)}" y="${round(p.y, 1)}" width="${round(p.size + 3, 1)}" height="${round(p.size, 1)}" rx="1" fill="${hslToHex(p.hue, 75, 58)}" transform="rotate(${round(p.rotation * 57.3, 1)} ${round(p.x, 1)} ${round(p.y, 1)})"/>`;
    }
    return `<circle cx="${round(p.x, 1)}" cy="${round(p.y, 1)}" r="${round(p.size, 1)}" fill="#ffffff" opacity="0.9"/>`;
  }).join('');
}

// Deterministic standalone SVG of the scene. Same input, same string.
function renderSVG(character, opts) {
  const options = opts || {};
  if (!character || !character.body || !character.morph || !character.palette) {
    throw new Error('renderSVG needs a character from createCharacter');
  }
  const { morph, palette, body } = character;
  const geo = layout(morph);
  const head = geo.head;
  const blink = clamp(Number.isFinite(options.blink) ? options.blink : 0, 0, 1);
  const gazeX = clamp(Number.isFinite(options.gazeX) ? options.gazeX : 0, -6, 6);
  const gazeY = clamp(Number.isFinite(options.gazeY) ? options.gazeY : 0, -6, 6);
  const smile = smileAmount(character);
  const hairColor = blendHex(palette.hair, '#c9c9c9', morph.hairGrey);
  const weather = options.weather
    ? (typeof options.weather === 'string'
      ? createWeather(options.weather, character.seed) : options.weather)
    : null;
  const f = (v) => round(v, 1);

  // Hair: a cap over the top of the head, thinner as coverage drops.
  const hairSweep = Math.PI * (0.55 + 0.45 * morph.hairCoverage);
  const hairStart = Math.PI * 1.5 - hairSweep / 2;
  const hairEnd = Math.PI * 1.5 + hairSweep / 2;
  const hairOuter = head.r * 1.04;
  const hairInner = head.r * (1.04 - 0.34 * morph.hairCoverage);
  const arcPoint = (angle, r) => `${f(head.x + Math.cos(angle) * r)} ${f(head.y + Math.sin(angle) * r)}`;
  const hairPath = `M ${arcPoint(hairStart, hairOuter)} A ${f(hairOuter)} ${f(hairOuter)} 0 0 1 ${arcPoint(hairEnd, hairOuter)}`
    + ` L ${arcPoint(hairEnd, hairInner)} A ${f(hairInner)} ${f(hairInner)} 0 0 0 ${arcPoint(hairStart, hairInner)} Z`;

  const eyeY = head.y - head.r * 0.05;
  const eyeDx = head.r * 0.36;
  const eyeR = head.r * 0.13 * morph.eyeScale;
  const eye = (cx) => {
    const open = Math.max(0.06, 1 - blink);
    return `<ellipse cx="${f(cx)}" cy="${f(eyeY)}" rx="${f(eyeR)}" ry="${f(eyeR * open)}" fill="#ffffff"/>`
      + `<circle cx="${f(cx + gazeX)}" cy="${f(eyeY + gazeY)}" r="${f(eyeR * 0.52 * open)}" fill="#26221f"/>`;
  };
  const browY = eyeY - eyeR * 2.1;
  const brow = (cx, flip) => `<path d="M ${f(cx - eyeR * 1.2)} ${f(browY + flip * 1.5)} Q ${f(cx)} ${f(browY - eyeR * 0.7)} ${f(cx + eyeR * 1.2)} ${f(browY - flip * 1.5)}" fill="none" stroke="${hairColor}" stroke-width="${f(head.r * 0.045)}" stroke-linecap="round"/>`;

  let wrinkles = '';
  for (let i = 0; i < morph.wrinkleCount; i++) {
    const y = head.y - head.r * 0.52 + i * head.r * 0.11;
    const half = head.r * (0.42 - i * 0.035);
    wrinkles += `<path d="M ${f(head.x - half)} ${f(y)} Q ${f(head.x)} ${f(y - head.r * 0.05)} ${f(head.x + half)} ${f(y)}" fill="none" stroke="#000000" stroke-width="1.4" opacity="${morph.wrinkleOpacity}"/>`;
  }

  const mouthY = head.y + head.r * 0.42;
  const mouthHalf = head.r * (0.2 + smile * 0.22);
  const mouthDip = head.r * (0.05 + smile * 0.24);
  const cheekY = head.y + head.r * 0.3 + morph.cheekSag;
  const legTop = geo.groundY - 52;
  const legW = geo.body.rx * 0.42;
  const caption = `${character.name}, age ${Math.round(character.age)}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE.width} ${STAGE.height}" width="${STAGE.width}" height="${STAGE.height}" role="img" aria-label="${escapeXml(caption)}">`
    + `<rect width="${STAGE.width}" height="${STAGE.height}" fill="${palette.background}"/>`
    + `<ellipse cx="${STAGE.width / 2}" cy="${geo.groundY + 26}" rx="300" ry="46" fill="${palette.ground}"/>`
    + `<ellipse cx="${f(geo.body.cx)}" cy="${geo.groundY + 8}" rx="${f(geo.body.rx * 1.25)}" ry="13" fill="#000000" opacity="0.14"/>`
    // legs and shoes
    + `<rect x="${f(geo.body.cx - legW - 7)}" y="${legTop}" width="${f(legW)}" height="46" rx="9" fill="${palette.pants}"/>`
    + `<rect x="${f(geo.body.cx + 7)}" y="${legTop}" width="${f(legW)}" height="46" rx="9" fill="${palette.pants}"/>`
    + `<rect x="${f(geo.body.cx - legW - 13)}" y="${geo.groundY - 12}" width="${f(legW + 14)}" height="13" rx="6" fill="${palette.shoes}"/>`
    + `<rect x="${f(geo.body.cx + 1)}" y="${geo.groundY - 12}" width="${f(legW + 14)}" height="13" rx="6" fill="${palette.shoes}"/>`
    // arms, following the stoop
    + `<path d="M ${f(geo.body.cx - geo.body.rx * 0.9)} ${f(geo.body.cy - geo.body.ry * 0.55)} Q ${f(geo.body.cx - geo.body.rx * 1.45)} ${f(geo.body.cy + geo.body.ry * 0.2)} ${f(geo.body.cx - geo.body.rx * 1.18)} ${f(geo.body.cy + geo.body.ry * 0.72)}" fill="none" stroke="${palette.shirtDark}" stroke-width="${f(head.r * 0.34)}" stroke-linecap="round"/>`
    + `<path d="M ${f(geo.body.cx + geo.body.rx * 0.9)} ${f(geo.body.cy - geo.body.ry * 0.55)} Q ${f(geo.body.cx + geo.body.rx * 1.45 + geo.lean * 0.4)} ${f(geo.body.cy + geo.body.ry * 0.2)} ${f(geo.body.cx + geo.body.rx * 1.18 + geo.lean * 0.5)} ${f(geo.body.cy + geo.body.ry * 0.72)}" fill="none" stroke="${palette.shirtDark}" stroke-width="${f(head.r * 0.34)}" stroke-linecap="round"/>`
    // soft body (the live mesh) as the shirt
    + `<path d="${smoothPath(body.points)}" fill="${palette.shirt}"/>`
    + `<path d="${smoothPath(body.points)}" fill="none" stroke="${palette.shirtDark}" stroke-width="3" opacity="0.35"/>`
    // head
    + `<circle cx="${f(head.x - head.r)}" cy="${f(head.y + head.r * 0.08)}" r="${f(head.r * 0.2)}" fill="${palette.skin}"/>`
    + `<circle cx="${f(head.x + head.r)}" cy="${f(head.y + head.r * 0.08)}" r="${f(head.r * 0.2)}" fill="${palette.skin}"/>`
    + `<circle cx="${f(head.x)}" cy="${f(head.y)}" r="${f(head.r)}" fill="${palette.skin}"/>`
    + `<path d="${hairPath}" fill="${hairColor}"/>`
    + wrinkles
    + brow(head.x - eyeDx, 1) + brow(head.x + eyeDx, -1)
    + eye(head.x - eyeDx) + eye(head.x + eyeDx)
    + `<path d="M ${f(head.x)} ${f(head.y + head.r * 0.14)} Q ${f(head.x + head.r * 0.09)} ${f(head.y + head.r * 0.3)} ${f(head.x)} ${f(head.y + head.r * 0.34)}" fill="none" stroke="#00000033" stroke-width="2" stroke-linecap="round"/>`
    + `<ellipse cx="${f(head.x - head.r * 0.58)}" cy="${f(cheekY)}" rx="${f(head.r * 0.2)}" ry="${f(head.r * 0.13)}" fill="${palette.cheek}" opacity="0.55"/>`
    + `<ellipse cx="${f(head.x + head.r * 0.58)}" cy="${f(cheekY)}" rx="${f(head.r * 0.2)}" ry="${f(head.r * 0.13)}" fill="${palette.cheek}" opacity="0.55"/>`
    + `<path d="M ${f(head.x - mouthHalf)} ${f(mouthY)} Q ${f(head.x)} ${f(mouthY + mouthDip)} ${f(head.x + mouthHalf)} ${f(mouthY)}" fill="none" stroke="#7a4636" stroke-width="${f(head.r * 0.055)}" stroke-linecap="round"/>`
    + body.droplets.map((d) => `<circle cx="${f(d.x)}" cy="${f(d.y)}" r="${f(d.r)}" fill="#6db3e8" opacity="0.8"/>`).join('')
    + weatherSvg(weather)
    + `<text x="${STAGE.width / 2}" y="${STAGE.height - 26}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="24" font-weight="600" fill="#33302b">${escapeXml(caption)}</text>`
    + '</svg>';
}

/* ---------------- simulate + serialize ---------------- */

// Headless run: poke once, step, report how much energy is left.
function simulate(options) {
  const opts = options || {};
  const steps = clamp(Math.floor(opts.steps) || 120, 1, 100000);
  const character = createCharacter({ seed: opts.seed, age: opts.age });
  const body = character.body;
  const pokeAt = opts.poke && Number.isFinite(opts.poke.x) && Number.isFinite(opts.poke.y)
    ? opts.poke
    : { x: body.head.x + body.head.r * 0.7, y: body.head.y + body.head.r * 0.3 };
  poke(body, pokeAt.x, pokeAt.y, Number.isFinite(opts.force) ? opts.force : 520);
  const peakEnergy = energy(body);
  let peakDisplacement = maxDisplacement(body);
  for (let i = 0; i < steps; i++) {
    stepBody(body, 1 / 60);
    peakDisplacement = Math.max(peakDisplacement, maxDisplacement(body));
  }
  return {
    seed: character.seed,
    name: character.name,
    age: character.age,
    steps,
    peakEnergy,
    finalEnergy: energy(body),
    maxDisplacement: round(peakDisplacement, 2),
  };
}

function serialize(character) {
  if (!character || !character.body) {
    throw new Error('serialize needs a character from createCharacter');
  }
  return JSON.stringify({
    version: 1,
    seed: character.seed,
    age: character.age,
    name: character.name,
    palette: character.palette,
    points: character.body.points.map((p) => ({
      x: round(p.x, 2), y: round(p.y, 2), vx: round(p.vx, 2), vy: round(p.vy, 2),
    })),
  });
}

function deserialize(json) {
  let data;
  try {
    data = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    throw new Error('character state is not valid JSON');
  }
  if (!data || typeof data !== 'object') throw new Error('character state must be an object');
  if (data.version !== 1) throw new Error('unsupported character state version: ' + data.version);
  const character = createCharacter({ seed: data.seed, age: data.age });
  if (typeof data.name === 'string' && data.name) character.name = data.name;
  if (data.points !== undefined) {
    if (!Array.isArray(data.points) || data.points.length !== MESH_POINTS) {
      throw new Error('character state points must be an array of ' + MESH_POINTS);
    }
    data.points.forEach((saved, i) => {
      if (!saved || ![saved.x, saved.y, saved.vx, saved.vy].every(Number.isFinite)) {
        throw new Error('character state point ' + i + ' has non-numeric fields');
      }
      Object.assign(character.body.points[i], {
        x: saved.x, y: saved.y, vx: saved.vx, vy: saved.vy,
      });
    });
  }
  return character;
}

const api = {
  STAGE, AGE_MIN, AGE_MAX, WEATHER_KINDS, MESH_POINTS,
  seedFromString, createRng, clamp, hslToHex, blendHex,
  ageMorph, layout, createCharacter, applyAge,
  createBody, stepBody, poke, dragPoint, releaseDrag, splash,
  energy, maxDisplacement,
  createWeather, stepWeather,
  blinkAmount, gaze, smileAmount,
  escapeXml, smoothPath, renderSVG,
  simulate, serialize, deserialize,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.NB4 = api;
