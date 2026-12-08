#!/usr/bin/env node
/**
 * Tiny local server that mimics the production assets Worker for dist/
 * (cloudflare.config.ts: htmlHandling auto-trailing-slash, SPA not-found):
 * exact file → <path>.html → <path>/index.html → _redirects → index.html.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const PORT = Number(process.env.PORT ?? 8788);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json',
};

async function readFile(p) {
  try {
    const stat = await fs.stat(p);
    return stat.isFile() ? await fs.readFile(p) : null;
  } catch {
    return null;
  }
}

async function redirects() {
  const raw = (await readFile(path.join(DIST, '_redirects')))?.toString() ?? '';
  return raw
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((parts) => parts.length >= 2 && !parts[0].startsWith('#'))
    .map(([from, to, status = '302']) => ({ from, to, status: Number(status) }));
}

function matchRedirect(rules, pathname) {
  for (const { from, to, status } of rules) {
    const names = [];
    const re = new RegExp(`^${from.replace(/:(\w+)/g, (_, n) => (names.push(n), '([^/]+)'))}$`);
    const m = pathname.match(re);
    if (m) return { location: names.reduce((t, n, i) => t.replace(`:${n}`, m[i + 1]), to), status };
  }
  return null;
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const send = (status, body, file) => {
      res.writeHead(status, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    };

    for (const candidate of [safe, `${safe}.html`, path.join(safe, 'index.html')]) {
      const body = await readFile(path.join(DIST, candidate));
      if (body) return send(200, body, candidate);
    }
    const redirect = matchRedirect(await redirects(), pathname);
    if (redirect) {
      res.writeHead(redirect.status, { location: redirect.location + url.search });
      return res.end();
    }
    return send(200, await fs.readFile(path.join(DIST, 'index.html')), 'index.html');
  })
  .listen(PORT, () => console.log(`serving dist/ on http://localhost:${PORT}`));
