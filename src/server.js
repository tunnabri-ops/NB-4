'use strict';
/* Local studio server. Binds 127.0.0.1 only; the character runs in the
 * browser from the same core.js, the API below exists for scripts and tests. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');

const ROOT = path.join(__dirname, '..');
const BODY_CAP = 64 * 1024;

function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'application/json; charset=utf-8',
    'Cache-Control': 'no-store' });
  res.end(body);
}

function numberParam(url, name, fallback) {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(name + ' must be a number, got: ' + raw);
  return value;
}

function characterSummary(character) {
  return {
    seed: character.seed,
    name: character.name,
    age: character.age,
    palette: character.palette,
    morph: character.morph,
    head: character.body.head,
    center: character.body.center,
    points: character.body.points.length,
  };
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return send(res, 200, fs.readFileSync(path.join(ROOT, 'public', 'index.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname === '/core.js') {
        return send(res, 200, fs.readFileSync(path.join(ROOT, 'src', 'core.js')), 'text/javascript; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname === '/api/morph') {
        return send(res, 200, JSON.stringify(core.ageMorph(numberParam(url, 'age', 30))));
      }
      if (req.method === 'GET' && url.pathname === '/api/character') {
        const character = core.createCharacter({
          seed: url.searchParams.get('seed') || 'nb-4',
          age: numberParam(url, 'age', 30),
        });
        return send(res, 200, JSON.stringify(characterSummary(character)));
      }
      if (req.method === 'GET' && url.pathname === '/api/snapshot.svg') {
        const character = core.createCharacter({
          seed: url.searchParams.get('seed') || 'nb-4',
          age: numberParam(url, 'age', 30),
        });
        const weather = url.searchParams.get('weather') || 'none';
        return send(res, 200, core.renderSVG(character, { weather }), 'image/svg+xml; charset=utf-8');
      }
      if (req.method === 'POST' && url.pathname === '/api/simulate') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > BODY_CAP) req.destroy();
        });
        req.on('end', () => {
          try {
            const input = JSON.parse(body || '{}');
            send(res, 200, JSON.stringify(core.simulate(input)));
          } catch (e) {
            send(res, 400, JSON.stringify({ error: e.message }));
          }
        });
        return;
      }
      send(res, 404, JSON.stringify({ error: 'not found' }));
    } catch (e) {
      send(res, 400, JSON.stringify({ error: e.message }));
    }
  });
}

function serve(port) {
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(port || 4177, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { createServer, serve, characterSummary };
