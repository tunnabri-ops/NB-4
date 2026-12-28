#!/usr/bin/env node
'use strict';
const core = require('../src/core');
const { characterSummary } = require('../src/server');

const HELP = `NB-4 — a procedural soft-body character playground.
One little character, drawn entirely by code. No image files, no dependencies.

Usage:
  nb-4 character [seed] [age]            name, palette and proportions as JSON
  nb-4 morph <age>                       age-morph proportions for ages 8-90
  nb-4 snapshot [seed] [age] [weather]   standalone SVG (weather: none|snow|rain|confetti)
  nb-4 simulate [seed] [age] [steps]     poke the mesh headlessly, watch it settle
  nb-4 serve [port]                      local web studio (default http://127.0.0.1:4177)
  nb-4 mcp                               MCP stdio server for AI agents
  nb-4 demo                              a character plus the morph table at 8/30/60/90

Examples:
  nb-4 character milo 12
  nb-4 snapshot milo 85 snow > milo.svg
  nb-4 simulate milo 30 240
`;

function print(value) {
  console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
}

function ageArg(raw, fallback) {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error('age must be a number, got: ' + raw);
  return value;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }
  if (command === 'character') {
    print(characterSummary(core.createCharacter({
      seed: rest[0] === undefined ? 'nb-4' : rest[0],
      age: ageArg(rest[1], 30),
    })));
    return;
  }
  if (command === 'morph') {
    if (rest[0] === undefined) throw new Error('which age? try: nb-4 morph 65');
    print(core.ageMorph(ageArg(rest[0])));
    return;
  }
  if (command === 'snapshot') {
    const character = core.createCharacter({
      seed: rest[0] === undefined ? 'nb-4' : rest[0],
      age: ageArg(rest[1], 30),
    });
    console.log(core.renderSVG(character, { weather: rest[2] || 'none' }));
    return;
  }
  if (command === 'simulate') {
    const steps = rest[2] === undefined ? 120 : Number(rest[2]);
    if (!Number.isFinite(steps)) throw new Error('steps must be a number, got: ' + rest[2]);
    print(core.simulate({
      seed: rest[0] === undefined ? 'nb-4' : rest[0],
      age: ageArg(rest[1], 30),
      steps,
    }));
    return;
  }
  if (command === 'serve') {
    const { serve } = require('../src/server');
    const port = Number(rest[0]) || 4177;
    await serve(port);
    console.log(`NB-4 studio: http://127.0.0.1:${port}  (Ctrl+C to stop)`);
    return;
  }
  if (command === 'mcp') {
    require('../src/mcp').startMcp();
    return;
  }
  if (command === 'demo') {
    const character = core.createCharacter({ seed: 'milo', age: 30 });
    console.log(`Meet ${character.name} (seed "milo", age 30) — palette `
      + `shirt ${character.palette.shirt}, pants ${character.palette.pants}, `
      + `hair ${character.palette.hair}, skin ${character.palette.skin}.`);
    console.log('\nHow the same character morphs with age:\n');
    const rows = [8, 30, 60, 90].map((age) => core.ageMorph(age));
    const cols = ['age', 'heightScale', 'headRatio', 'stoop', 'wrinkleCount',
      'hairGrey', 'hairCoverage', 'bounce', 'smileBase'];
    console.log(cols.map((c) => c.padEnd(13)).join(''));
    for (const row of rows) {
      console.log(cols.map((c) => String(row[c]).padEnd(13)).join(''));
    }
    console.log('\nPoke test (seed "milo", age 30, 240 steps):');
    print(core.simulate({ seed: 'milo', age: 30, steps: 240 }));
    console.log('\nTry the studio: node bin/nb-4.js serve  ->  http://127.0.0.1:4177');
    return;
  }
  throw new Error('unknown command: ' + command + ' (try: nb-4 help)');
}

main(process.argv.slice(2)).catch((e) => {
  console.error('Error: ' + e.message);
  process.exit(1);
});
