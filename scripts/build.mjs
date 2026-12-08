#!/usr/bin/env node
/**
 * Static build for Cloudflare Pages.
 *
 *   public/assets/**  → dist/assets/** with content-hashed names (immutable cache)
 *   src/js/main.js    → dist/js/*.[hash].js (esbuild: bundled, minified, game split out)
 *   src/css/app.css   → minified and inlined into every page (no render-blocking request)
 *   src/index.html    → dist/index.html, dist/<fruit>.html ×17, dist/toot-fairy.html
 *   _headers / _redirects / manifest.json generated alongside.
 *
 * Env: SITE_ORIGIN (absolute URLs for OG tags), TOOTFRUIT_API (leaderboard base URL).
 * Flags: --watch
 */
import { createHash } from 'node:crypto';
import { brotliCompressSync } from 'node:zlib';
import fs from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { FRUITS, DEFAULT_FRUIT_ID, findFruit, fruitPalette } from '../src/js/fruits.js';
import { STORAGE_KEYS } from '../src/js/storage.js';
import { FAIRY_PATH, fruitPath } from '../src/js/routes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const PUBLIC = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');
const HASHED_DIR = 'assets';
// Social previews need absolute URLs; set SITE_ORIGIN in the Pages build env.
const ORIGIN = (process.env.SITE_ORIGIN ?? '').replace(/\/$/, '');
const API_BASE = process.env.TOOTFRUIT_API ?? '';
const DESCRIPTION =
  'This fruity little fart app lets you swipe between fruits and revel in a carefully curated collection of scatological delights.';
const IMMUTABLE = 'public, max-age=31536000, immutable';

async function walk(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('.')) continue;
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const shortHash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);

/** Copies public/, hashing everything under assets/. Returns logical → URL map. */
async function copyPublic() {
  const manifest = {};
  for (const file of await walk(PUBLIC)) {
    const rel = path.relative(PUBLIC, file).split(path.sep).join('/');
    const buf = await fs.readFile(file);
    let outRel = rel;
    if (rel.startsWith(`${HASHED_DIR}/`)) {
      const ext = path.extname(rel);
      outRel = `${rel.slice(0, -ext.length)}.${shortHash(buf)}${ext}`;
      manifest[rel.slice(HASHED_DIR.length + 1)] = `/${outRel}`;
    }
    const dest = path.join(DIST, outRel);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buf);
  }
  return manifest;
}

/** Replaces /assets/<key> references with hashed URLs. */
function rewriteAssetUrls(text, manifest) {
  return text.replace(/\/assets\/([\w./-]+)/g, (m, key) => manifest[key] ?? m);
}

async function bundleJs(manifest) {
  const result = await esbuild.build({
    entryPoints: [path.join(SRC, 'js/main.js')],
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: ['es2020', 'safari14'],
    outdir: path.join(DIST, 'js'),
    entryNames: '[name].[hash]',
    chunkNames: '[name].[hash]',
    define: { __ASSETS__: JSON.stringify(manifest) },
    metafile: true,
    legalComments: 'none',
    logLevel: 'warning',
  });
  const toUrl = (out) => `/${path.relative(DIST, path.resolve(ROOT, out)).split(path.sep).join('/')}`;
  const [entryOut, entryMeta] = Object.entries(result.metafile.outputs).find(([, o]) => o.entryPoint);
  // Static imports of the entry (shared chunks) are needed for first paint too.
  const shared = entryMeta.imports.filter((i) => i.kind === 'import-statement').map((i) => toUrl(i.path));
  return { entry: toUrl(entryOut), preloads: shared };
}

async function buildCss(manifest) {
  const raw = await fs.readFile(path.join(SRC, 'css/app.css'), 'utf8');
  const { code } = await esbuild.transform(raw, { loader: 'css', minify: true, target: ['safari14'] });
  return rewriteAssetUrls(code.trim(), manifest);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/**
 * Root page only: a returning visitor's saved fruit (or a legacy hash link)
 * may differ from the pre-rendered default, so hide until JS applies it.
 */
function pendingScript() {
  const key = JSON.stringify(STORAGE_KEYS.fruit);
  const def = JSON.stringify(DEFAULT_FRUIT_ID);
  return `<script>try{var f=localStorage.getItem(${key});if((f&&f!==${def})||location.hash.length>2||/[?&]fruit=/.test(location.search))document.documentElement.setAttribute('data-pending','')}catch(e){}</script>`;
}

function renderPage(template, { fruit, screen, canonicalPath, css, js, preloads, manifest, pending }) {
  const p = fruitPalette(fruit);
  const isFairy = screen === 'fairy';
  const pageTitle = isFairy ? 'Toot Fairy · Toot Fruit' : canonicalPath === '/' ? 'Toot Fruit' : `${fruit.title} · Toot Fruit`;
  const vars = {
    htmlAttrs: '',
    pageTitle,
    ogTitle: isFairy ? 'Toot Fairy' : canonicalPath === '/' ? 'Toot Fruit' : `${fruit.emoji} ${fruit.title}`,
    description: DESCRIPTION,
    origin: ORIGIN,
    canonicalPath,
    apiBase: API_BASE,
    bg: isFairy ? '#53baf3' : p.bg,
    bgEdge: p.bgEdge,
    text: p.text,
    contrast: p.contrast,
    fruitId: fruit.id,
    fruitTitle: fruit.title,
    fruitSrc: manifest[`fruit/${fruit.id}.svg`],
    css,
    js,
    preloads: preloads.map((u) => `<link rel="modulepreload" href="${u}">`).join(''),
    pendingScript: pending ? pendingScript() : '',
    tootHidden: isFairy ? ' hidden' : '',
    fairyHidden: isFairy ? '' : ' hidden',
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in vars)) throw new Error(`template: unknown placeholder {{${k}}}`);
    // css/js/script are trusted build output; everything else is escaped.
    return ['css', 'preloads', 'pendingScript', 'tootHidden', 'fairyHidden', 'htmlAttrs'].includes(k) ? vars[k] : escapeHtml(vars[k]);
  });
}

function headersFile() {
  return `/assets/*
  Cache-Control: ${IMMUTABLE}
/js/*
  Cache-Control: ${IMMUTABLE}
/icons/*
  Cache-Control: public, max-age=604800
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`;
}

function redirectsFile() {
  // Legacy Flutter routes → canonical paths. Hash forms (/#/toot/x) never
  // reach the server; the client router handles those.
  return `/toot/:fruit /:fruit 301
/toot /  301
/toot_fairy ${FAIRY_PATH} 301
/launch / 301
`;
}

function webManifest(manifest) {
  return JSON.stringify(
    {
      name: 'Toot Fruit',
      short_name: 'Toot Fruit',
      start_url: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: FRUITS[0].color,
      theme_color: FRUITS[0].color,
      description: DESCRIPTION,
      icons: [
        { src: '/icons/Icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/Icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icons/Icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icons/Icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    null,
    2,
  );
}


async function build() {
  const started = performance.now();
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  const manifest = await copyPublic();
  const [{ entry: js, preloads }, css, template] = await Promise.all([
    bundleJs(manifest),
    buildCss(manifest),
    fs.readFile(path.join(SRC, 'index.html'), 'utf8'),
  ]);

  const defaultFruit = findFruit(DEFAULT_FRUIT_ID);
  const pages = [
    { file: 'index.html', fruit: defaultFruit, screen: 'toot', canonicalPath: '/', pending: true },
    { file: 'toot-fairy.html', fruit: defaultFruit, screen: 'fairy', canonicalPath: FAIRY_PATH, pending: false },
    ...FRUITS.map((fruit) => ({
      file: `${fruit.id}.html`,
      fruit,
      screen: 'toot',
      canonicalPath: fruitPath(fruit.id),
      pending: false,
    })),
  ];
  for (const page of pages) {
    const html = renderPage(template, { ...page, css, js, preloads, manifest });
    await fs.writeFile(path.join(DIST, page.file), html);
  }

  await Promise.all([
    fs.writeFile(path.join(DIST, '_headers'), headersFile()),
    fs.writeFile(path.join(DIST, '_redirects'), redirectsFile()),
    fs.writeFile(path.join(DIST, 'manifest.json'), webManifest(manifest)),
  ]);

  if (!ORIGIN) console.warn('warning: SITE_ORIGIN unset; og:image/canonical URLs are relative');
  await report(performance.now() - started);
}

async function report(ms) {
  const rows = [];
  let total = 0;
  for (const file of await walk(DIST)) {
    const buf = await fs.readFile(file);
    const br = /\.(html|js|css|svg|json)$/.test(file) ? brotliCompressSync(buf).length : buf.length;
    total += br;
    rows.push([path.relative(DIST, file), buf.length, br]);
  }
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  const pick = (re) => rows.filter(([f]) => re.test(f));
  const sum = (list) => list.reduce((a, [, , b]) => a + b, 0);
  const shell = pick(/^index\.html$/);
  const mainJs = pick(/^js\/(main|chunk)\./);
  const gameJs = pick(/^js\/fairy-screen\./);
  console.log(`built dist/ in ${ms.toFixed(0)} ms — ${rows.length} files, ${kb(total)} over the wire (brotli)`);
  console.log(`  first view : html ${kb(sum(shell))} + js ${kb(sum(mainJs))} (+ one fruit svg)`);
  console.log(`  game chunk : js ${kb(sum(gameJs))} (lazy)`);
}

await build();

if (process.argv.includes('--watch')) {
  let timer = null;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error(e.message)), 50);
  };
  watch(SRC, { recursive: true }, rebuild);
  watch(PUBLIC, { recursive: true }, rebuild);
  console.log('watching src/ and public/ …');
}
