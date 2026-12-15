// Build 5.4 PWA rev2 tests. Run: node --test test-build5.4-pwa.mjs
// Claude 30/11 (bus 2333): round J icon, transparent badge, drop-in pwa.js rev2.
// Asset checks use the icons embedded in the public module.
// Verified by hand first (Python/PIL): 192/512 RGBA with transparent corners,
// maskable full-bleed, badge 96x96 RGBA with transparent corners. These tests
// lock the same facts in Node so a later icon swap cannot silently regress.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import worker, { BUILD_VERSION } from './src/index.js';
import { pwaResponse, PWA_HEAD, MANIFEST, NOTIF_ICONS, SW } from './src/pwa.js';

test('build version is 5.10', () => {
  assert.equal(BUILD_VERSION, '5.15'); // build 5.14 (Muse 09/12)
});

// Minimal PNG decoder: 8-bit RGBA (colour type 6), non-interlaced only.
// Enough to read corner/centre alpha of the icons we ship.
function decodeRgba(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'not a PNG');
  let off = 8; let w; let h; let bitDepth; let colorType; let interlace; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  assert.equal(bitDepth, 8, 'icons must be 8-bit');
  assert.equal(colorType, 6, 'icons must be RGBA');
  assert.equal(interlace, 0, 'icons must be non-interlaced');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4; const px = Buffer.alloc(h * stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[p++];
    const row = raw.subarray(p, p + stride); p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = y > 0 && x >= 4 ? px[(y - 1) * stride + x - 4] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 0xff;
      else if (filter === 2) v = (v + b) & 0xff;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const pa = Math.abs(b - c); const pb = Math.abs(a - c); const pc = Math.abs(a + b - 2 * c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
      px[y * stride + x] = v;
    }
  }
  const alpha = (x, y) => px[(y * w + x) * 4 + 3];
  return { w, h, alpha };
}

async function iconBuf(path) {
  const r = await worker.fetch(new Request('https://x' + path), {});
  assert.equal(r.status, 200, path);
  assert.match(r.headers.get('content-type'), /image\/png/);
  return Buffer.from(await r.arrayBuffer());
}

test('PWA rev2 manifest: any 192, any 512, maskable 512 from its own file', async () => {
  const r = await worker.fetch(new Request('https://x/manifest.webmanifest'), {});
  assert.equal(r.status, 200);
  const m = await r.json();
  assert.equal(m.icons.length, 3, 'exactly 3 icon entries');
  assert.ok(m.icons.some((i) => i.src === '/jb-v5/icon-192.png' && i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(m.icons.some((i) => i.src === '/jb-v5/icon-512.png' && i.sizes === '512x512' && i.purpose === 'any'));
  const mask = m.icons.find((i) => i.purpose === 'maskable');
  assert.equal(mask.src, '/jb-v5/icon-maskable-512.png', 'maskable must be its own full-bleed file, not the any 512');
  assert.equal(mask.sizes, '512x512');
  assert.deepEqual(m.icons, MANIFEST.icons);
});

test('PWA rev2 icons: real PNGs at the right sizes, round any icons, full-bleed maskable', async () => {
  for (const [path, size, corners] of [
    ['/icon-192.png', 192, 0],
    ['/icon-512.png', 512, 0],
    ['/icon-maskable-512.png', 512, 255],
  ]) {
    const { w, h, alpha } = decodeRgba(await iconBuf(path));
    assert.equal(w, size, path + ' width'); assert.equal(h, size, path + ' height');
    assert.equal(alpha(0, 0), corners, path + ' top-left corner alpha');
    assert.equal(alpha(size - 1, 0), corners, path + ' top-right corner alpha');
    assert.equal(alpha(0, size - 1), corners, path + ' bottom-left corner alpha');
    assert.equal(alpha(size - 1, size - 1), corners, path + ' bottom-right corner alpha');
    assert.ok(alpha(size >> 1, size >> 1) > 0, path + ' centre must be opaque');
  }
});

test('PWA rev2 badge: 96x96, transparent corners (Android status bar masks to one colour)', async () => {
  const { w, h, alpha } = decodeRgba(await iconBuf('/badge-96.png'));
  assert.equal(w, 96); assert.equal(h, 96);
  assert.equal(alpha(0, 0), 0, 'badge top-left corner must be transparent');
  assert.equal(alpha(95, 0), 0, 'badge top-right corner must be transparent');
  assert.equal(alpha(0, 95), 0, 'badge bottom-left corner must be transparent');
  assert.equal(alpha(95, 95), 0, 'badge bottom-right corner must be transparent');
  assert.ok(alpha(40,48)>0 && alpha(56,48)>0, 'both J and B must be visible');
  assert.equal(alpha(48,48),0,'gap between J and B');
});

test('PWA rev2 NOTIF_ICONS export points at the live icon + badge routes', () => {
  assert.deepEqual(NOTIF_ICONS, { icon: '/jb-v5/icon-192.png', badge: '/jb-v5/badge-96.png' });
});

test('PWA rev2 SW: cache v5, precaches badge, still network-first, never /api', () => {
  assert.match(SW, /jobbot-shell-v5/, 'old jobbot-shell-v4 cache must be dropped');
  assert.match(SW, /'\/jb-v5\/badge-96\.png'/, 'SW must precache the badge');
  assert.match(SW, /mode\s*!==\s*'navigate'/, 'SW must only handle navigations');
  assert.match(SW, /caches\.match\(OFF\)/, 'SW must fall back to offline page');
  assert.doesNotMatch(SW, /\/api\//, 'SW must never mention /api/* caching');
});

test('PWA rev2 head: apple-touch-icon uses the maskable icon', () => {
  assert.match(PWA_HEAD, /apple-touch-icon" href="\/jb-v5\/icon-maskable-512\.png"/);
  assert.match(PWA_HEAD, /crossorigin="use-credentials"/);
});

// Bell fallback (bus 2331 + 2333): the bell is always shown now; without the
// Notification API it falls back instead of staying hidden. Build 5.5
// implements the open-in-Chrome step from bus 2333 (intent://) that this
// test used to hold open: the no-API tap now shows a "Notifications need
// Chrome" panel with an Open in Chrome action, instead of only opening the
// in-app Notifications tab.
test('Bell fallback: always visible, Chrome panel when no Notification API', () => {
  const src = readFileSync(new URL('./src/ui-app.js', import.meta.url), 'utf8');
  // Build 5.10: the bell is now the inbox link (always visible, no API
  // needed). The push fallback moved to the « Activer » button in Réglages.
  assert.match(src, /aria-label="Notifications/, 'bell (inbox link) always rendered');
  assert.match(src, /if\(!supported\)\{pe\.textContent='Notifications \(dans l’appli seulement\)'/, 'no-push browsers get the in-app label');
  assert.match(src, /Les notifications ont besoin de Chrome\./, 'no-push tap must show the Chrome panel');
  assert.match(src, /notify-open-chrome/, 'panel must have an Open in Chrome action');
  assert.match(src, /package=com\.android\.chrome/, 'Open in Chrome must use the Android Chrome intent');
  assert.doesNotMatch(src, /if\(nb&&'Notification'in window\)\{nb\.hidden=false;/, 'old hidden-when-no-API gate must be gone');
});

test('PWA rev2 routes need no DB', async () => {
  for (const p of ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/badge-96.png', '/sw.js', '/offline.html']) {
    const r = await pwaResponse(p);
    assert.ok(r && r.status === 200, p + ' must answer 200 with no env at all');
  }
  assert.equal(pwaResponse('/nope.png'), null, 'unknown paths must fall through to the app router');
});

test('JB favicon, thème et couleur des deux lettres',async()=>{
  const icon=await worker.fetch(new Request('https://x/favicon.svg'),{});
  assert.equal(icon.status,200);
  assert.match(icon.headers.get('content-type'),/image\/svg\+xml/);
  const svg=await icon.text();
  for (const color of ['#0a0c10','#e8eaed','#5b8cff']) assert.ok(svg.includes(color));
  assert.match(PWA_HEAD,/theme-color" content="#0a0c10"/);
  assert.match(PWA_HEAD,/favicon\.svg/);
});

test('Les nouvelles adresses JB et les anciens raccourcis servent les mêmes images',async()=>{
  for(const path of [...MANIFEST.icons.map(i=>i.src),NOTIF_ICONS.badge,'/jb-v5/favicon.svg']){
    assert.ok(SW.includes(path));
    const current=pwaResponse(path),legacy=pwaResponse(path.replace('/jb-v5',''));
    assert.deepEqual(await current.arrayBuffer(),await legacy.arrayBuffer());
  }
  assert.equal(pwaResponse('/jb-v5/sw.js'),null);
  assert.equal(pwaResponse('/manifest.webmanifest').headers.get('cache-control'),'no-cache');
  assert.match(PWA_HEAD,/manifest\.webmanifest\?v=5/);
  assert.match(PWA_HEAD,/jb-v5\/favicon\.svg/);
  assert.equal(MANIFEST.id,'/');
});
