'use strict';
/*
 * Vercel adapter. Reuses the exact request handler from server.js so /api/health,
 * /api/samples and /api/extract behave identically to `npm start` (same validation,
 * invention guard, rate limit, security headers). The server is built once per warm
 * function instance and is never .listen()ed; Vercel hands us (req, res) directly.
 * Not used by `npm start`, Docker or the tests of server.js.
 */

const { Readable } = require('stream');
const { createServer } = require('../server.js');

let server;
function getServer() {
  if (!server) server = createServer(process.env);
  return server;
}

// Vercel's helpers parse req.body lazily (only when accessed), and we never access it,
// so the raw stream is normally untouched. If a runtime has already consumed the
// stream, rebuild an equivalent stream from req.body so the handler still works.
function withReadableBody(req) {
  if (!req.readableEnded) return req;
  let buf = Buffer.alloc(0);
  try {
    const b = req.body;
    if (Buffer.isBuffer(b)) buf = b;
    else if (typeof b === 'string') buf = Buffer.from(b, 'utf8');
    else if (b !== undefined && b !== null) buf = Buffer.from(JSON.stringify(b), 'utf8');
  } catch (e) {
    buf = Buffer.alloc(0); // unparseable body: handler answers 400 as usual
  }
  const r = Readable.from([buf]);
  r.headers = req.headers;
  r.url = req.url;
  r.method = req.method;
  r.socket = req.socket;
  return r;
}

module.exports = function handler(req, res) {
  getServer().emit('request', withReadableBody(req), res);
};
module.exports._withReadableBody = withReadableBody;
