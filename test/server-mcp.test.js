'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../src/server');
const mcp = require('../src/mcp');

async function withServer(fn) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('server serves the studio and the shared core', async () => {
  await withServer(async (base) => {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.ok(html.includes('NB-4'));
    assert.ok(html.includes('/core.js'));
    const coreJs = await fetch(base + '/core.js');
    assert.equal(coreJs.status, 200);
    assert.ok((await coreJs.text()).includes('window.NB4'));
  });
});

test('server morph and character endpoints', async () => {
  await withServer(async (base) => {
    const morph = await (await fetch(base + '/api/morph?age=90')).json();
    assert.equal(morph.age, 90);
    assert.equal(morph.hairGrey, 1);
    const character = await (await fetch(base + '/api/character?seed=milo&age=12')).json();
    assert.equal(character.seed, 'milo');
    assert.equal(character.age, 12);
    assert.ok(character.name.length >= 3);
    assert.ok(character.palette.shirt.startsWith('#'));
    assert.equal(character.points, 24);
    const bad = await fetch(base + '/api/morph?age=old');
    assert.equal(bad.status, 400);
  });
});

test('server snapshot endpoint returns SVG, weather validated', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/snapshot.svg?seed=milo&age=85&weather=snow');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /image\/svg\+xml/);
    const svg = await res.text();
    assert.ok(svg.startsWith('<svg'));
    assert.ok(svg.includes('age 85'));
    const bad = await fetch(base + '/api/snapshot.svg?weather=hail');
    assert.equal(bad.status, 400);
  });
});

test('server simulate endpoint and 404 JSON', async () => {
  await withServer(async (base) => {
    const res = await fetch(base + '/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seed: 'milo', age: 30, steps: 180 }),
    });
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.ok(result.finalEnergy < result.peakEnergy);
    assert.ok(result.maxDisplacement > 0);
    const missing = await fetch(base + '/api/nope');
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error, 'not found');
  });
});

test('MCP initialize, tools/list and tools/call', () => {
  const init = mcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'nb-4');
  const list = mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.result.tools.map((t) => t.name),
    ['character', 'morph', 'snapshot_svg', 'simulate']);
  const call = mcp.handle({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'morph', arguments: { age: 8 } },
  });
  const morph = JSON.parse(call.result.content[0].text);
  assert.equal(morph.wrinkleCount, 0);
  const svg = mcp.handle({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'snapshot_svg', arguments: { seed: 'milo', age: 30, weather: 'rain' } },
  });
  assert.ok(svg.result.content[0].text.startsWith('<svg'));
});

test('MCP unknown tool and unknown method error cleanly', () => {
  const badTool = mcp.handle({
    jsonrpc: '2.0', id: 5, method: 'tools/call',
    params: { name: 'teleport', arguments: {} },
  });
  assert.equal(badTool.error.code, -32602);
  assert.match(badTool.error.message, /unknown tool/);
  const badMethod = mcp.handle({ jsonrpc: '2.0', id: 6, method: 'nope/nope' });
  assert.equal(badMethod.error.code, -32601);
  const badArgs = mcp.handle({
    jsonrpc: '2.0', id: 7, method: 'tools/call',
    params: { name: 'morph', arguments: { age: 'old' } },
  });
  assert.equal(badArgs.result.isError, true);
});
