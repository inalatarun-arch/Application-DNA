#!/usr/bin/env node
/**
 * Runs the gateway with Node 20+, and serves the built app from the same address when dist/ exists.
 * That makes one container enough for a private installation: see ../deploy/Dockerfile.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import worker from './worker.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json' };

async function serveFile(dist, path, res) {
  const file = normalize(join(dist, decodeURIComponent(path === '/' ? '/index.html' : path)));
  if (!file.startsWith(dist + sep) || !(await stat(file).catch(() => null))?.isFile()) {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
  });
  res.end(await readFile(file));
}

export function createGateway(env, dist) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://gateway.local');
      const api = url.pathname.startsWith('/gateway/');
      if (!api && dist && (req.method === 'GET' || req.method === 'HEAD')) return await serveFile(resolve(dist), url.pathname, res);
      if (api) url.pathname = url.pathname.slice('/gateway'.length);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      // Browsers omit Origin on GET requests to the page's own address, so it is taken from the referrer. That is why pages
      // are served with the same-origin referrer policy above.
      if (!headers.has('origin') && headers.get('sec-fetch-site') === 'same-origin' && headers.get('referer')) headers.set('origin', new URL(headers.get('referer')).origin);
      const hasBody = req.method === 'POST';
      const out = await worker.fetch(new Request(url, { method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: hasBody ? 'half' : undefined }), env);
      res.writeHead(out.status, Object.fromEntries(out.headers));
      if (out.body) Readable.fromWeb(out.body).pipe(res);
      else res.end();
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end('The gateway failed.');
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT) || 8790;
  const dist = process.env.APP_DIR || fileURLToPath(new URL('../dist', import.meta.url));
  const host = process.env.HOST || '127.0.0.1';
  createGateway(process.env, dist).listen(port, host, () => console.log(`Gateway ready on http://${host}:${port} (gateway address: http://${host}:${port}/gateway)`));
}
