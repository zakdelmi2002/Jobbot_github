import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { verifyAccessJwt, suggestInterviewReply } from './src/index.js';
import { installationTimeZone, localDateKey, localDayBounds } from './src/installation-time.js';
import { scoreAts } from './src/ats.js';
import { app } from './src/ui-app.js';

const token = 'test-only';
const url = 'https://example.invalid';
const request = (path, method = 'GET', body, authorized = true) => new Request(url + path, {
  method, headers: { ...(authorized ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
function fakeDB({ cv = '', settings = [] } = {}) {
  const calls = [];
  return { calls, prepare(sql) {
    function stmt(args = []) {
      return {
        bind: (...values) => stmt(values),
        all: async () => { calls.push({ sql, args }); return { results: sql.includes('FROM settings') ? settings : [] }; },
        first: async () => { calls.push({ sql, args }); return sql.includes('FROM cv_templates') ? (cv ? { cv_text: cv } : null) : { n: 0 }; },
        run: async () => { calls.push({ sql, args }); return { meta: { changes: 1, last_row_id: 1 } }; },
      };
    }
    return stmt();
  }};
}
const envFor = DB => ({ DB, MUSE_SERVICE_TOKEN: token, JOBBOT_TIME_ZONE: 'America/Toronto' });

test('Toronto spring and fall local days have 23 and 25 hours', () => {
  const spring = localDayBounds(Date.parse('2026-03-08T18:00:00Z'), 'America/Toronto');
  const fall = localDayBounds(Date.parse('2026-11-01T18:00:00Z'), 'America/Toronto');
  assert.equal(spring.end - spring.start, 23 * 3600);
  assert.equal(fall.end - fall.start, 25 * 3600);
  assert.equal(spring.start, Date.parse('2026-03-08T05:00:00Z') / 1000);
  assert.equal(fall.start, Date.parse('2026-11-01T04:00:00Z') / 1000);
});
test('calendar isolation: date differs by installation, including fractional offset', () => {
  const ms = Date.parse('2026-12-11T02:00:00Z');
  assert.equal(localDateKey(ms, 'America/Toronto'), '2026-12-10');
  assert.equal(localDateKey(ms, 'Europe/Paris'), '2026-12-11');
  const ktm = localDayBounds(ms, 'Asia/Kathmandu');
  assert.equal(ktm.start, Date.parse('2026-12-10T18:15:00Z') / 1000);
  assert.equal(installationTimeZone(), 'UTC');
  assert.throws(() => installationTimeZone({ JOBBOT_TIME_ZONE: 'not-a-zone' }));
});
test('missing Access configuration fails closed', async () => {
  assert.equal(await verifyAccessJwt({}, 'synthetic.jwt.token'), 'configuration');
});
test('interview reply has no inherited signature', () => {
  assert.ok(!suggestInterviewReply('Example', 'Test role', '').includes('Example Candidate'));
  assert.ok(suggestInterviewReply('Example', 'Test role', '', 'Example Candidate').endsWith('Example Candidate'));
});
test('ATS uses supplied CV, not previous installation, and missing input has no score', () => {
  const p = { title: 'Firmware developer', mandate: 'Firmware C C++ Python Linux UART I2C SPI RTOS Git' };
  const good = scoreAts({ ...p, cvText: 'Firmware developer C C++ Python Linux UART I2C SPI RTOS Git' });
  const bad = scoreAts({ ...p, cvText: 'Retail customer service' });
  assert.ok(good.score >= 80);
  assert.ok(bad.score < good.score);
  assert.equal(scoreAts(p).score, null);
});
test('degree credit is never assumed from a prior personal profile', () => {
  const p = { title: 'Analyst', mandate: 'Bachelor degree required' };
  const without = scoreAts({ ...p, cvText: 'Analyst customer service' });
  const withDegree = scoreAts({ ...p, cvText: 'Analyst Bachelor degree' });
  assert.ok(without.missing.includes('Baccalauréat (B.Eng.)'));
  assert.ok(withDegree.covered.includes('Baccalauréat (B.Eng.)'));
});
test('ATS preflight fails closed with an absent installation CV', async () => {
  const DB = fakeDB();
  const response = await worker.fetch(request('/api/ats/score', 'POST', { cv: 'missing', mandate_text: 'Python' }), envFor(DB));
  const data = await response.json();
  assert.equal(response.status, 422);
  assert.equal(data.below_minimum, true);
  assert.equal(data.score, null);
  assert.ok(DB.calls.every(c => !/INSERT|UPDATE|DELETE/.test(c.sql)));
});
test('ATS preflight scores CV read by bound installation-local label', async () => {
  const DB = fakeDB({ cv: 'Firmware developer C C++ Python Linux UART I2C SPI RTOS Git' });
  const response = await worker.fetch(request('/api/ats/score', 'POST', { title: 'Firmware developer', mandate_text: 'Firmware C C++ Python Linux UART I2C SPI RTOS Git', cv: 'own-cv' }), envFor(DB));
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.ok(data.score >= 80);
  assert.ok(DB.calls.some(c => c.sql.includes('WHERE label = ?') && c.args[0] === 'own-cv'));
});
test('new installation stays paused and quota remains zero', async () => {
  const DB = fakeDB();
  const cap = await (await worker.fetch(request('/api/cap'), envFor(DB))).json();
  assert.equal(cap.cap, 0);
  const claim = await worker.fetch(request('/api/jobs/1/claim', 'POST', {}), envFor(DB));
  assert.equal(claim.status, 409);
  assert.equal((await claim.json()).error, 'paused');
  assert.ok(DB.calls.every(c => !c.sql.startsWith('UPDATE jobs')));
});
test('unauthenticated ATS route is rejected before DB access', async () => {
  const DB = fakeDB();
  const res = await worker.fetch(request('/api/ats/score', 'POST', {}, false), envFor(DB));
  assert.equal(res.status, 401);
  assert.equal(DB.calls.length, 0);
});
test('UI hides unconfigured Sheet and Drive links', () => {
  const blank = app('principal', { apps: [], principal: {}, settings: {}, timeZone: 'UTC' });
  assert.ok(!blank.includes('Toutes les réponses dans le Sheet'));
  assert.ok(!blank.includes('Dossier Drive'));
  const configured = app('principal', { apps: [], principal: {}, settings: {}, timeZone: 'UTC', sheetUrl: 'https://example.invalid/sheet', driveUrl: 'https://example.invalid/drive' });
  assert.ok(configured.includes('https://example.invalid/sheet'));
  assert.ok(configured.includes('https://example.invalid/drive'));
});

// 5.16 (décision de Claude, architecte) : les fichiers PWA (manifest, icônes, sw.js) restent publics,
// sans base de données, comme l'exigent les tests 5.1 et 5.4-pwa ; ils ne contiennent aucune donnée privée
// et Cloudflare Access protège le domaine en production. L'accueil et le retour OAuth exigent l'auth.
test('home and OAuth callback are authenticated; PWA files stay public without the DB', async () => {
  const DB = fakeDB();
  for (const path of ['/', '/api/google/callback?code=fixture&state=fixture']) {
    const res = await worker.fetch(request(path, 'GET', undefined, false), envFor(DB));
    assert.equal(res.status, 401);
  }
  const pwa = await worker.fetch(request('/manifest.webmanifest', 'GET', undefined, false), envFor(DB));
  assert.equal(pwa.status, 200);
  assert.equal(DB.calls.length, 0);
});
