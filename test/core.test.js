'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core');

test('seeded RNG is deterministic and in [0, 1)', () => {
  const a = core.createRng('milo');
  const b = core.createRng('milo');
  const seqA = Array.from({ length: 20 }, () => a());
  const seqB = Array.from({ length: 20 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  const c = core.createRng('other');
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, () => c()));
  assert.equal(core.seedFromString('milo'), core.seedFromString('milo'));
  assert.notEqual(core.seedFromString('milo'), core.seedFromString('mila'));
});

test('age morph stays bounded and clamps outside 8..90', () => {
  for (const age of [-50, 0, 8, 30, 55, 90, 200]) {
    const m = core.ageMorph(age);
    assert.ok(m.age >= 8 && m.age <= 90);
    assert.ok(m.heightScale >= 0.6 && m.heightScale <= 1);
    assert.ok(m.headRatio >= 0.2 && m.headRatio <= 0.34);
    assert.ok(m.hairGrey >= 0 && m.hairGrey <= 1);
    assert.ok(m.hairCoverage >= 0.45 && m.hairCoverage <= 1);
    assert.ok(m.bounce >= 0.25 && m.bounce <= 1);
    assert.ok(m.wrinkleCount >= 0 && m.wrinkleCount <= 6);
  }
  assert.equal(core.ageMorph(2).age, 8);
  assert.equal(core.ageMorph(140).age, 90);
});

test('age morph moves monotonically where it should', () => {
  const ages = [8, 18, 30, 45, 60, 75, 90];
  const morphs = ages.map((a) => core.ageMorph(a));
  const down = (key) => morphs.every((m, i) => i === 0 || m[key] <= morphs[i - 1][key]);
  const up = (key) => morphs.every((m, i) => i === 0 || m[key] >= morphs[i - 1][key]);
  assert.ok(down('headRatio'), 'head ratio shrinks with age');
  assert.ok(up('stoop'), 'stoop grows with age');
  assert.ok(up('hairGrey'), 'hair greys with age');
  assert.ok(down('hairCoverage'), 'hair thins with age');
  assert.ok(down('bounce'), 'bounce fades with age');
  assert.ok(up('wrinkleCount'), 'wrinkles arrive with age');
  assert.ok(up('cheekSag'), 'cheeks sag with age');
  assert.equal(core.ageMorph(8).wrinkleCount, 0);
  assert.equal(core.ageMorph(90).hairGrey, 1);
});

test('bad age and seed throw clear errors', () => {
  assert.throws(() => core.ageMorph('old'), /age must be a finite number/);
  assert.throws(() => core.ageMorph(NaN), /age must be a finite number/);
  assert.throws(() => core.createCharacter({ seed: '' }), /seed is required/);
  assert.throws(() => core.createCharacter({ seed: {} }), /seed must be a string or number/);
  assert.throws(() => core.createWeather('hail'), /unknown weather kind/);
});

test('character is deterministic per seed; different seeds differ', () => {
  const a = core.createCharacter({ seed: 'milo', age: 30 });
  const b = core.createCharacter({ seed: 'milo', age: 30 });
  assert.equal(a.name, b.name);
  assert.deepEqual(a.palette, b.palette);
  assert.deepEqual(a.body.points, b.body.points);
  assert.ok(a.name.length >= 3);
  const others = ['ana', 'bo', 'cy', 'di', 'el'].map((s) => core.createCharacter({ seed: s, age: 30 }));
  assert.ok(others.some((c) => c.name !== a.name || c.palette.shirt !== a.palette.shirt));
  assert.equal(a.body.points.length, core.MESH_POINTS);
});

test('applyAge re-ages in place and keeps the wobble offset', () => {
  const c = core.createCharacter({ seed: 'milo', age: 10 });
  core.poke(c.body, c.body.center.x + 60, c.body.center.y, 500);
  for (let i = 0; i < 5; i++) core.stepBody(c.body, 1 / 60);
  const offsetBefore = c.body.points.map((p) => p.x - p.restX);
  core.applyAge(c, 85);
  assert.equal(c.age, 85);
  assert.equal(c.morph.hairGrey, 1);
  c.body.points.forEach((p, i) => {
    assert.ok(Math.abs((p.x - p.restX) - offsetBefore[i]) < 0.001);
  });
});

test('poke raises energy, then it decays as the body settles', () => {
  const c = core.createCharacter({ seed: 'milo', age: 30 });
  assert.equal(core.energy(c.body), 0);
  core.poke(c.body, c.body.head.x + 40, c.body.head.y + 20, 560);
  const peak = core.energy(c.body);
  assert.ok(peak > 1, 'poke adds energy, got ' + peak);
  for (let i = 0; i < 600; i++) core.stepBody(c.body, 1 / 60);
  assert.ok(core.energy(c.body) < peak * 0.05, 'energy decays, got ' + core.energy(c.body));
  assert.ok(core.maxDisplacement(c.body) < 6);
});

test('extreme poke and dt never produce NaN or Infinity', () => {
  const c = core.createCharacter({ seed: 'chaos', age: 8 });
  core.poke(c.body, 0, 0, 1e9);
  core.splash(c.body, 'chaos');
  for (const dt of [10, -5, NaN, Infinity, 0, 1 / 60]) {
    for (let i = 0; i < 30; i++) core.stepBody(c.body, dt);
  }
  for (const p of c.body.points) {
    assert.ok([p.x, p.y, p.vx, p.vy].every(Number.isFinite));
  }
  assert.ok(Number.isFinite(core.energy(c.body)));
});

test('drag pins a point and release keeps its velocity', () => {
  const c = core.createCharacter({ seed: 'milo', age: 30 });
  const index = 0;
  const rest = { ...c.body.points[index] };
  core.dragPoint(c.body, index, rest.restX + 90, rest.restY - 40);
  core.stepBody(c.body, 1 / 60);
  assert.equal(c.body.points[index].x, rest.restX + 90);
  assert.equal(c.body.points[index].y, rest.restY - 40);
  const velocity = Math.hypot(c.body.points[index].vx, c.body.points[index].vy);
  assert.ok(velocity > 0);
  core.releaseDrag(c.body);
  assert.equal(c.body.drag, null);
  assert.ok(Math.hypot(c.body.points[index].vx, c.body.points[index].vy) > 0);
  assert.throws(() => core.dragPoint(c.body, 99, 0, 0), /out of range/);
});

test('splash creates droplets that fall and expire', () => {
  const c = core.createCharacter({ seed: 'milo', age: 30 });
  core.splash(c.body, 'test-splash');
  assert.ok(c.body.droplets.length > 20);
  const before = c.body.droplets.reduce((sum, d) => sum + d.y, 0);
  for (let i = 0; i < 20; i++) core.stepBody(c.body, 1 / 60);
  assert.ok(c.body.droplets.length === 0
    || c.body.droplets.reduce((sum, d) => sum + d.y, 0) !== before);
  for (let i = 0; i < 300; i++) core.stepBody(c.body, 1 / 60);
  assert.equal(c.body.droplets.length, 0);
  assert.equal(c.body.excitement >= 0, true);
});

test('weather is deterministic per seed and wraps inside the stage', () => {
  const a = core.createWeather('snow', 'milo');
  const b = core.createWeather('snow', 'milo');
  assert.deepEqual(a.particles, b.particles);
  for (let i = 0; i < 600; i++) {
    core.stepWeather(a, 1 / 60);
    core.stepWeather(b, 1 / 60);
  }
  assert.deepEqual(a.particles, b.particles);
  for (const p of a.particles) {
    assert.ok(p.x >= -20 && p.x <= core.STAGE.width + 20);
    assert.ok(p.y >= -20 && p.y <= core.STAGE.height + 20);
  }
  assert.equal(core.createWeather('none', 'milo').particles.length, 0);
  assert.ok(core.createWeather('rain', 'milo').particles.length > 0);
  assert.ok(core.createWeather('confetti', 'milo').particles.length > 0);
});

test('blink amount stays in 0..1 and actually blinks', () => {
  let sawBlink = false;
  for (let t = 0; t < 20000; t += 40) {
    const v = core.blinkAmount(t);
    assert.ok(v >= 0 && v <= 1);
    if (v > 0.8) sawBlink = true;
  }
  assert.ok(sawBlink);
  assert.equal(core.blinkAmount(0), 0);
  assert.throws(() => core.blinkAmount('now'), /finite/);
});

test('gaze is clamped and smile responds to excitement', () => {
  const far = core.gaze(400, 300, 4000, 300, 5);
  assert.ok(Math.hypot(far.x, far.y) <= 5.01);
  assert.deepEqual(core.gaze(10, 10, 10, 10), { x: 0, y: 0 });
  const c = core.createCharacter({ seed: 'milo', age: 30 });
  const calm = core.smileAmount(c);
  core.splash(c.body, 'x');
  assert.ok(core.smileAmount(c) > calm);
  assert.ok(core.smileAmount(c) <= 1);
});

test('SVG is deterministic and carries name, age and weather', () => {
  const c = core.createCharacter({ seed: 'milo', age: 65 });
  const svg1 = core.renderSVG(c, { weather: 'snow' });
  const svg2 = core.renderSVG(core.createCharacter({ seed: 'milo', age: 65 }), { weather: 'snow' });
  assert.equal(svg1, svg2);
  assert.ok(svg1.startsWith('<svg'));
  assert.ok(svg1.includes(c.name));
  assert.ok(svg1.includes('age 65'));
  assert.ok((svg1.match(/<circle/g) || []).length > 20, 'snow dots present');
  const young = core.renderSVG(core.createCharacter({ seed: 'milo', age: 8 }));
  assert.notEqual(young, core.renderSVG(core.createCharacter({ seed: 'milo', age: 90 })));
});

test('SVG escapes text in the caption', () => {
  const c = core.createCharacter({ seed: 'milo', age: 30 });
  c.name = '<script>alert(1)</script>';
  const svg = core.renderSVG(c);
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.equal(core.escapeXml('a & "b"'), 'a &amp; &quot;b&quot;');
});

test('serialize round-trips and bad state throws', () => {
  const c = core.createCharacter({ seed: 'milo', age: 44 });
  core.poke(c.body, 460, 300, 400);
  core.stepBody(c.body, 1 / 60);
  const restored = core.deserialize(core.serialize(c));
  assert.equal(restored.name, c.name);
  assert.equal(restored.age, 44);
  assert.deepEqual(
    restored.body.points.map((p) => Math.round(p.x)),
    c.body.points.map((p) => Math.round(p.x)));
  assert.throws(() => core.deserialize('not json'), /not valid JSON/);
  assert.throws(() => core.deserialize('{"version":2}'), /unsupported/);
  assert.throws(() => core.deserialize('{"version":1,"seed":"x","age":30,"points":[1]}'),
    /array of 24/);
});

test('simulate settles: final energy below peak, displacement sane', () => {
  const result = core.simulate({ seed: 'milo', age: 30, steps: 300 });
  assert.ok(result.peakEnergy > 0);
  assert.ok(result.finalEnergy < result.peakEnergy);
  assert.ok(result.maxDisplacement > 0 && result.maxDisplacement < 300);
  assert.equal(result.steps, 300);
});
