'use strict';
// Tests the Vercel entry points (api/*.js) by mounting them on a plain local HTTP server
// the way Vercel routes them. This checks Smaran's adapter, NOT Vercel's platform.
// Demo mode only: any provider keys are removed before the handler is first used.
for (const k of ['ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'LLM_PROVIDER', 'LLM_BASE_URL']) delete process.env[k];

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const samples = require('../lib/samples.js');
const health = require('../api/health.js');
const samplesApi = require('../api/samples.js');
const extract = require('../api/extract.js');
const { _withReadableBody } = require('../lib/vercel-handler.js');

const routes = { '/api/health': health, '/api/samples': samplesApi, '/api/extract': extract };
function mount() {
  return http.createServer((req, res) => {
    const fn = routes[new URL(req.url, 'http://x').pathname];
    if (!fn) { res.writeHead(404); return res.end('nf'); }
    fn(req, res);
  });
}
function listen(s) { return new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port))); }
async function post(port, body, raw) {
  const res = await fetch('http://127.0.0.1:' + port + '/api/extract', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ? body : JSON.stringify(body)
  });
  return { status: res.status, headers: res.headers, json: await res.json() };
}

test('vercel: health reports demo mode with no key', async () => {
  const s = mount(); const port = await listen(s);
  const r = await fetch('http://127.0.0.1:' + port + '/api/health');
  const j = await r.json();
  s.close();
  assert.equal(r.status, 200);
  assert.deepEqual(j, { ok: true, liveAi: false, provider: null });
  assert.equal(r.headers.get('content-security-policy').includes("default-src 'self'"), true);
});

test('vercel: samples endpoint honours ?lang=', async () => {
  const s = mount(); const port = await listen(s);
  const j = await (await fetch('http://127.0.0.1:' + port + '/api/samples?lang=hi')).json();
  s.close();
  assert.equal(j.samples.length, samples.listSamples('hi').length);
  assert.deepEqual(j.samples, samples.listSamples('hi'));
});

test('vercel: extract works in demo mode for a built-in sample, labelled mock', async () => {
  const s = mount(); const port = await listen(s);
  const sample = samples.listSamples('en')[0];
  const r = await post(port, { transcript: sample.transcript, language: 'en' });
  s.close();
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'mock');
  assert.ok(r.json.items.length > 0);
});

test('vercel: extract refuses free text in demo mode (503), never fakes AI', async () => {
  const s = mount(); const port = await listen(s);
  const r = await post(port, { transcript: 'some made up text the doctor never said', language: 'en' });
  s.close();
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'live_ai_unavailable');
});

test('vercel: extract validation, wrong method and oversize behave like server.js', async () => {
  const s = mount(); const port = await listen(s);
  assert.equal((await post(port, { transcript: '   ' })).status, 400);
  assert.equal((await post(port, 'not json', true)).status, 400);
  assert.equal((await post(port, { transcript: 'x'.repeat(5000) })).status, 413);
  const g = await fetch('http://127.0.0.1:' + port + '/api/extract');
  s.close();
  assert.equal(g.status, 405);
});

test('vercel: urgent phrase still flagged through the adapter', async () => {
  const s = mount(); const port = await listen(s);
  const r = await post(port, { transcript: 'I have chest pain and cannot breathe', language: 'en' });
  s.close();
  assert.equal(r.status, 503); // demo mode, but the fixed urgent flag is still computed
  assert.ok(r.json.urgent);
});

test('vercel: body is still readable if the runtime already consumed the stream', async () => {
  // Simulate a runtime that consumed the stream and exposes the parsed body on req.body.
  const sample = samples.listSamples('en')[0];
  const s = http.createServer(async (req, res) => {
    for await (const _ of req) { /* consume the stream */ }
    req.body = { transcript: sample.transcript, language: 'en' };
    extract(req, res);
  });
  const port = await listen(s);
  const r = await post(port, { ignored: true });
  s.close();
  assert.equal(r.status, 200);
  assert.equal(r.json.mode, 'mock');
});

test('vercel: adapter leaves an unread stream untouched', () => {
  const req = { readableEnded: false };
  assert.equal(_withReadableBody(req), req);
});
