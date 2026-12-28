'use strict';
/* Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited).
 * Read/compute only — nothing here writes files or touches the network. */
const readline = require('node:readline');
const core = require('./core');
const { characterSummary } = require('./server');

const TOOLS = [
  {
    name: 'character',
    description: 'Create the NB-4 procedural character for a seed and age: generated name, palette, age-morph proportions and body geometry. Deterministic per seed.',
    inputSchema: {
      type: 'object',
      properties: {
        seed: { type: 'string', description: 'Any string or number seed (default "nb-4")' },
        age: { type: 'number', description: 'Age 8-90 (clamped, default 30)' },
      },
    },
  },
  {
    name: 'morph',
    description: 'Age-morph proportions for an age 8-90: height scale, head ratio, stoop, wrinkles, hair grey/coverage, eye scale, cheek sag, bounce, resting smile.',
    inputSchema: {
      type: 'object',
      properties: { age: { type: 'number', description: 'Age 8-90 (clamped)' } },
      required: ['age'],
    },
  },
  {
    name: 'snapshot_svg',
    description: 'Render a deterministic standalone SVG of the character (800x600), optionally with snow, rain or confetti weather.',
    inputSchema: {
      type: 'object',
      properties: {
        seed: { type: 'string', description: 'Seed (default "nb-4")' },
        age: { type: 'number', description: 'Age 8-90 (default 30)' },
        weather: { type: 'string', enum: ['none', 'snow', 'rain', 'confetti'], description: 'Weather layer (default none)' },
      },
    },
  },
  {
    name: 'simulate',
    description: 'Poke the soft-body mesh once and step the physics headlessly; returns peak/final energy and max displacement, showing the wobble settle.',
    inputSchema: {
      type: 'object',
      properties: {
        seed: { type: 'string', description: 'Seed (default "nb-4")' },
        age: { type: 'number', description: 'Age 8-90 (default 30); older bodies bounce less' },
        steps: { type: 'number', description: 'Physics steps at 60/second (default 120)' },
      },
    },
  },
];

function runTool(name, args) {
  switch (name) {
    case 'character':
      return characterSummary(core.createCharacter({ seed: args.seed, age: args.age }));
    case 'morph':
      return core.ageMorph(args.age);
    case 'snapshot_svg': {
      const character = core.createCharacter({ seed: args.seed, age: args.age });
      return core.renderSVG(character, { weather: args.weather || 'none' });
    }
    case 'simulate':
      return core.simulate({ seed: args.seed, age: args.age, steps: args.steps });
    default:
      return null;
  }
}

function handle(message) {
  const { id, method, params } = message;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'nb-4', version: '1.0.0' },
      });
    case 'notifications/initialized':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = params && params.name;
      const args = (params && params.arguments) || {};
      try {
        const result = runTool(name, args);
        if (result === null) return fail(-32602, 'unknown tool: ' + name);
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        return reply({ content: [{ type: 'text', text }] });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true });
      }
    }
    default:
      return id === undefined ? null : fail(-32601, 'method not found: ' + method);
  }
}

function startMcp(input, output) {
  const out = output || process.stdout;
  if (out.on) out.on('error', () => {}); // client closed the pipe; exit quietly
  const rl = readline.createInterface({ input: input || process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const response = handle(message);
    if (response) out.write(JSON.stringify(response) + '\n');
  });
  return rl;
}

module.exports = { handle, startMcp, TOOLS };
