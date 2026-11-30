'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const emergency = require('../public/emergency.js');
const samples = require('../lib/samples.js');
const { validateExtraction, ValidationError, normalizeForMatch } = require('../lib/validate.js');
const { extractJson, pickProvider } = require('../lib/llm.js');
const { createServer } = require('../server.js');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
async function post(port, body, raw) {
  const res = await fetch('http://127.0.0.1:' + port + '/api/extract', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw ? body : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

// ---------- demo data obeys the same rules as live output ----------
test('every mock item has verbatim evidence in its transcript', () => {
  for (const s of samples.SAMPLES) {
    const hay = normalizeForMatch(s.transcript);
    for (const it of s.items) {
      assert.ok(hay.includes(normalizeForMatch(it.evidence)), s.id + ': evidence not in transcript: ' + it.evidence);
    }
  }
});

test('every unclear mock item has a clinic question and missing detail in all languages', () => {
  for (const s of samples.SAMPLES) {
    for (const it of s.items) {
      if (it.status === 'unclear') {
        for (const l of samples.LANGS) {
          assert.ok(it.clinic_question && it.clinic_question[l], s.id + ' question ' + l);
          assert.ok(it.missing_detail && it.missing_detail[l], s.id + ' missing ' + l);
        }
      }
      for (const l of samples.LANGS) assert.ok(it.text[l], s.id + ' text ' + l);
    }
  }
});

test('forgotten-foods sample does not list any foods', () => {
  const s = samples.SAMPLES.find((x) => x.id === 'forgotten-foods');
  const foodItems = s.items.filter((i) => i.category === 'food');
  assert.equal(foodItems.length, 1);
  assert.equal(foodItems[0].status, 'unclear');
  assert.equal(foodItems[0].clinic_question.en, 'Which foods should I avoid?');
});

// ---------- validation ----------
test('validator drops items whose evidence is not in the transcript (invention guard)', () => {
  const transcript = 'Doctor ne bola subah wali tablet leni hai';
  const raw = {
    items: [
      { category: 'medicines', status: 'remembered', text: 'Morning tablet', evidence: 'subah wali tablet leni hai' },
      { category: 'food', status: 'remembered', text: 'Avoid oily food and sugar', evidence: 'avoid oily food and sugar' }, // invented
      { category: 'medicines', status: 'remembered', text: 'Paracetamol 500 mg', evidence: 'Paracetamol 500 mg' } // invented
    ]
  };
  const out = validateExtraction(raw, transcript);
  assert.equal(out.items.length, 1);
  assert.equal(out.dropped, 2);
  assert.equal(out.items[0].text, 'Morning tablet');
});

test('validator ignores case and punctuation when matching evidence', () => {
  const out = validateExtraction(
    { items: [{ category: 'rest', status: 'remembered', text: 'Rest', evidence: 'AARAM karna hai!' }] },
    'Aaram, karna hai.'
  );
  assert.equal(out.items.length, 1);
});

test('validator rejects bad categories/status and malformed shapes', () => {
  assert.throws(() => validateExtraction(null, 'x'), ValidationError);
  assert.throws(() => validateExtraction({}, 'x'), ValidationError);
  assert.throws(() => validateExtraction({ items: 'nope' }, 'x'), ValidationError);
  const out = validateExtraction(
    {
      items: [
        { category: 'diagnosis', status: 'remembered', text: 'x', evidence: 'x' },
        { category: 'food', status: 'verified', text: 'x', evidence: 'x' },
        { category: 'food', status: 'remembered', text: '', evidence: 'x' }
      ]
    },
    'x'
  );
  assert.equal(out.items.length, 0);
  assert.equal(out.dropped, 3);
});

test('validator keeps missing_detail/clinic_question only on unclear items and strips unknown fields', () => {
  const out = validateExtraction(
    {
      items: [
        { category: 'food', status: 'remembered', text: 'Warm water', evidence: 'garam paani', clinic_question: 'Q?', hacked: true },
        { category: 'food', status: 'unclear', text: 'Some foods', evidence: 'kuch foods', missing_detail: 'Which', clinic_question: 'Which foods?' }
      ]
    },
    'garam paani, kuch foods'
  );
  assert.equal(out.items[0].clinic_question, undefined);
  assert.equal(out.items[0].hacked, undefined);
  assert.equal(out.items[1].clinic_question, 'Which foods?');
});

test('extractJson handles fenced and chatty model output', () => {
  assert.deepEqual(extractJson('```json\n{"items":[]}\n```'), { items: [] });
  assert.deepEqual(extractJson('Here you go: {"items":[]} thanks'), { items: [] });
  assert.throws(() => extractJson('no json here'));
});

test('provider selection', () => {
  assert.equal(pickProvider({}), null);
  assert.equal(pickProvider({ ANTHROPIC_API_KEY: 'k' }), 'anthropic');
  assert.equal(pickProvider({ GEMINI_API_KEY: 'k' }), 'gemini');
  assert.equal(pickProvider({ LLM_PROVIDER: 'gemini', ANTHROPIC_API_KEY: 'k' }), null);
});

// ---------- emergency trigger ----------
test('emergency trigger fires for fixed phrases in several languages', () => {
  assert.ok(emergency.detect('I have chest pain since morning').length);
  assert.ok(emergency.detect('Mujhe saans lene mein takleef hai').length);
  assert.ok(emergency.detect('मुझे सीने में दर्द है').length);
  assert.ok(emergency.detect('छातीत दुखतंय').length);
  assert.equal(emergency.detect('subah wali tablet leni hai').length, 0);
});

// ---------- server (demo mode, no AI key) ----------
test('server: health reports demo mode; samples listed', async () => {
  const server = createServer({});
  const port = await listen(server);
  try {
    const h = await (await fetch('http://127.0.0.1:' + port + '/api/health')).json();
    assert.equal(h.ok, true);
    assert.equal(h.liveAi, false);
    const s = await (await fetch('http://127.0.0.1:' + port + '/api/samples?lang=hi')).json();
    assert.equal(s.samples.length, 3);
  } finally { server.close(); }
});

test('server: demo mode returns labelled mock for a sample, in the chosen language', async () => {
  const server = createServer({});
  const port = await listen(server);
  try {
    const sample = samples.SAMPLES[1];
    const r = await post(port, { transcript: sample.transcript, language: 'mr' });
    assert.equal(r.status, 200);
    assert.equal(r.json.mode, 'mock');
    const unclear = r.json.items.find((i) => i.status === 'unclear');
    assert.equal(unclear.clinic_question, sample.items[1].clinic_question.mr);
  } finally { server.close(); }
});

test('server: demo mode refuses arbitrary text instead of faking AI analysis', async () => {
  const server = createServer({});
  const port = await listen(server);
  try {
    const r = await post(port, { transcript: 'Doctor ne bola kuch aur hi', language: 'en' });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'live_ai_unavailable');
    assert.equal(r.json.items, undefined);
  } finally { server.close(); }
});

test('server: input validation and size limit', async () => {
  const server = createServer({ MAX_TRANSCRIPT_CHARS: '50' });
  const port = await listen(server);
  try {
    assert.equal((await post(port, { transcript: '   ' })).status, 400);
    assert.equal((await post(port, '{not json', true)).status, 400);
    assert.equal((await post(port, { transcript: 'x'.repeat(51) })).status, 413);
    assert.equal((await post(port, { transcript: 'x'.repeat(5000) })).status, 413);
  } finally { server.close(); }
});

test('server: emergency phrase is reported alongside the result', async () => {
  const server = createServer({});
  const port = await listen(server);
  try {
    const r = await post(port, { transcript: 'chest pain aaye to bulana. Tablet subah leni hai, lekin khane se pehle ya baad yaad nahi.' });
    // Not an exact sample so demo mode refuses, but urgency must still be reported.
    assert.equal(r.status, 503);
    assert.ok(r.json.urgent.length > 0);
  } finally { server.close(); }
});

test('server: rate limiting', async () => {
  const server = createServer({ RATE_LIMIT_PER_MIN: '3' });
  const port = await listen(server);
  try {
    const t = samples.SAMPLES[0].transcript;
    for (let i = 0; i < 3; i++) assert.equal((await post(port, { transcript: t })).status, 200);
    assert.equal((await post(port, { transcript: t })).status, 429);
  } finally { server.close(); }
});

test('server: static files, traversal blocked, security headers', async () => {
  const server = createServer({});
  const port = await listen(server);
  try {
    const idx = await fetch('http://127.0.0.1:' + port + '/');
    assert.equal(idx.status, 200);
    assert.ok(idx.headers.get('content-security-policy').includes("default-src 'self'"));
    const trav = await fetch('http://127.0.0.1:' + port + '/..%2f..%2fserver.js');
    assert.ok([403, 404].includes(trav.status));
    const bad = await fetch('http://127.0.0.1:' + port + '/server.js');
    assert.equal(bad.status, 404);
  } finally { server.close(); }
});

// ---------- server (live path against a FAKE provider; tests plumbing, not model quality) ----------
function fakeProvider(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => handler(req, b, res));
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

test('server live path (fake Anthropic-style provider): valid items pass, invented items are dropped', async () => {
  const transcript = 'Doctor ne kuch foods avoid karne bole, par kaunse yaad nahi. Subah dawa leni hai.';
  let seen;
  const fp = await fakeProvider((req, body, res) => {
    seen = { headers: req.headers, body: JSON.parse(body) };
    const out = {
      items: [
        { category: 'food', status: 'unclear', text: 'Some foods to avoid', evidence: 'kuch foods avoid karne bole, par kaunse yaad nahi', missing_detail: 'Which foods', clinic_question: 'Which foods should I avoid?' },
        { category: 'medicines', status: 'remembered', text: 'Morning medicine', evidence: 'Subah dawa leni hai' },
        { category: 'food', status: 'remembered', text: 'Avoid fried food', evidence: 'avoid fried food' } // invented by the "model"
      ]
    };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(out) }] }));
  });
  const server = createServer({ ANTHROPIC_API_KEY: 'test-key', LLM_BASE_URL: 'http://127.0.0.1:' + fp.port });
  const port = await listen(server);
  try {
    const r = await post(port, { transcript, language: 'en' });
    assert.equal(r.status, 200);
    assert.equal(r.json.mode, 'live');
    assert.equal(r.json.items.length, 2);
    assert.equal(r.json.droppedCount, 1);
    assert.ok(!JSON.stringify(r.json).includes('fried'));
    // key stays server-side; transcript is wrapped as data
    assert.equal(seen.headers['x-api-key'], 'test-key');
    assert.ok(seen.body.messages[0].content.startsWith('<transcript>'));
    assert.ok(!JSON.stringify(r.json).includes('test-key'));
  } finally { server.close(); fp.srv.close(); }
});

test('server live path: malformed AI output -> safe error, nothing shown', async () => {
  const fp = await fakeProvider((req, body, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Sorry, I cannot help with that.' }] }));
  });
  const server = createServer({ ANTHROPIC_API_KEY: 'k', LLM_BASE_URL: 'http://127.0.0.1:' + fp.port });
  const port = await listen(server);
  try {
    const r = await post(port, { transcript: 'subah dawa leni hai' });
    assert.equal(r.status, 502);
    assert.equal(r.json.error, 'invalid_ai_response');
    assert.equal(r.json.items, undefined);
  } finally { server.close(); fp.srv.close(); }
});

test('server live path: provider outage -> ai_failed, no mock substituted', async () => {
  const fp = await fakeProvider((req, body, res) => { res.writeHead(500); res.end('boom'); });
  const server = createServer({ GEMINI_API_KEY: 'k', LLM_BASE_URL: 'http://127.0.0.1:' + fp.port });
  const port = await listen(server);
  try {
    // even an exact sample must NOT silently fall back to mock when live AI is configured but failing
    const r = await post(port, { transcript: samples.SAMPLES[0].transcript });
    assert.equal(r.status, 502);
    assert.equal(r.json.error, 'ai_failed');
  } finally { server.close(); fp.srv.close(); }
});

test('server live path (fake Gemini-style provider) parses candidates', async () => {
  const fp = await fakeProvider((req, body, res) => {
    assert.ok(req.url.includes(':generateContent'));
    assert.equal(req.headers['x-goog-api-key'], 'gk');
    const out = { items: [{ category: 'rest', status: 'remembered', text: 'Rest', evidence: 'aaram karna hai' }] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }));
  });
  const server = createServer({ GEMINI_API_KEY: 'gk', LLM_BASE_URL: 'http://127.0.0.1:' + fp.port });
  const port = await listen(server);
  try {
    const r = await post(port, { transcript: 'Aaram karna hai' });
    assert.equal(r.status, 200);
    assert.equal(r.json.items.length, 1);
  } finally { server.close(); fp.srv.close(); }
});
