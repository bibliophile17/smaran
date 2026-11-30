'use strict';
/*
 * Smaran server. Zero npm dependencies (Node 18+).
 *  - serves ./public
 *  - GET  /api/health   -> {ok, liveAi, provider}
 *  - GET  /api/samples  -> fictional demo transcripts
 *  - POST /api/extract  -> structured, validated checklist
 * Never logs request bodies, transcripts or API keys.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const emergency = require('./public/emergency.js');
const samples = require('./lib/samples.js');
const { validateExtraction, ValidationError } = require('./lib/validate.js');
const { callLlm, pickProvider } = require('./lib/llm.js');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};

function createServer(env, deps) {
  env = env || process.env;
  const fetchImpl = (deps && deps.fetchImpl) || globalThis.fetch;
  const provider = pickProvider(env);
  const MAX_CHARS = Number(env.MAX_TRANSCRIPT_CHARS) || 4000;
  const RATE_LIMIT = Number(env.RATE_LIMIT_PER_MIN) || 20;
  const hits = new Map();

  function rateLimited(ip) {
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 5000) hits.clear();
    return recent.length > RATE_LIMIT;
  }

  function send(res, status, body, headers) {
    const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
    const payload = isObj ? JSON.stringify(body) : body;
    res.writeHead(
      status,
      Object.assign(
        { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' },
        SECURITY_HEADERS,
        headers || {}
      )
    );
    res.end(payload);
  }

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      let size = 0;
      let tooLarge = false;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 1024 * 1024) { req.destroy(); return; } // hard stop for abusive uploads
        if (tooLarge) return; // drain without storing so we can still answer 413
        if (size > limit) { tooLarge = true; chunks.length = 0; return; }
        chunks.push(c);
      });
      req.on('end', () => {
        if (tooLarge) return reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', reject);
    });
  }

  async function handleExtract(req, res) {
    const ip = ((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || 'unknown').trim();
    if (rateLimited(ip)) {
      return send(res, 429, { error: 'rate_limited', message: 'Too many requests. Please wait a minute and try again.' }, { 'Cache-Control': 'no-store', 'Retry-After': '60' });
    }

    let body;
    try {
      body = JSON.parse(await readBody(req, MAX_CHARS * 4 + 1024));
    } catch (e) {
      if (e && e.status === 413) return send(res, 413, { error: 'too_large', message: 'That is too long. Please speak or type a shorter recollection.' }, { 'Cache-Control': 'no-store' });
      return send(res, 400, { error: 'bad_request', message: 'Invalid request.' }, { 'Cache-Control': 'no-store' });
    }

    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    const language = samples.LANGS.includes(body.language) ? body.language : 'en';
    if (!transcript) return send(res, 400, { error: 'empty', message: 'Please say or type what you remember first.' }, { 'Cache-Control': 'no-store' });
    if (transcript.length > MAX_CHARS) return send(res, 413, { error: 'too_large', message: 'That is too long. Please shorten it.' }, { 'Cache-Control': 'no-store' });

    const urgent = emergency.detect(transcript);
    const noStore = { 'Cache-Control': 'no-store' };

    if (provider) {
      try {
        const raw = await callLlm({ transcript, language }, env, fetchImpl);
        const { items, dropped } = validateExtraction(raw, transcript);
        return send(res, 200, { mode: 'live', language, items, droppedCount: dropped, urgent }, noStore);
      } catch (e) {
        const invalid = e instanceof ValidationError || e instanceof SyntaxError;
        return send(
          res,
          502,
          {
            error: invalid ? 'invalid_ai_response' : 'ai_failed',
            message: invalid
              ? 'The AI service returned something Smaran could not safely use. Nothing was shown. Please try again.'
              : 'The AI service could not be reached. Your text is still here. Please try again.',
            urgent
          },
          noStore
        );
      }
    }

    // No live AI configured: demo mode, only for the exact fictional samples.
    const sample = samples.findSampleByTranscript(transcript);
    if (sample) {
      return send(res, 200, { mode: 'mock', language, items: samples.resolveItems(sample, language), droppedCount: 0, urgent }, noStore);
    }
    return send(
      res,
      503,
      {
        error: 'live_ai_unavailable',
        message: 'Live AI is not set up on this server, so Smaran can only analyse the three built-in sample scenarios right now.',
        urgent
      },
      noStore
    );
  }

  function serveStatic(req, res) {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    } catch (e) {
      return send(res, 400, 'Bad request');
    }
    if (urlPath === '/') urlPath = '/index.html';
    const filePath = path.normalize(path.join(PUBLIC_DIR, urlPath));
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
    fs.readFile(filePath, (err, data) => {
      if (err) return send(res, 404, 'Not found');
      const ext = path.extname(filePath).toLowerCase();
      send(res, 200, data, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
      });
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://x').pathname;
      if (pathname === '/api/health' && req.method === 'GET') {
        return send(res, 200, { ok: true, liveAi: !!provider, provider: provider || null }, { 'Cache-Control': 'no-store' });
      }
      if (pathname === '/api/samples' && req.method === 'GET') {
        const lang = samples.LANGS.includes(new URL(req.url, 'http://x').searchParams.get('lang')) ? new URL(req.url, 'http://x').searchParams.get('lang') : 'en';
        return send(res, 200, { samples: samples.listSamples(lang) }, { 'Cache-Control': 'no-store' });
      }
      if (pathname === '/api/extract') {
        if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
        return await handleExtract(req, res);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res);
    } catch (e) {
      // Deliberately no logging of request content.
      if (!res.headersSent) send(res, 500, { error: 'server_error', message: 'Something went wrong.' });
    }
  });

  server.smaranProvider = provider;
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  const server = createServer(process.env);
  server.listen(port, '0.0.0.0', () => {
    console.log(
      'Smaran listening on port ' + port + ' | live AI: ' + (server.smaranProvider ? 'enabled (' + server.smaranProvider + ')' : 'OFF (demo mode, samples only)')
    );
  });
}
