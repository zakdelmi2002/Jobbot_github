import { app } from './src/ui-app.js';
const base = { settings: { daily_cap: 30, muse_pct: 80, cost_per_app: 0.0267, countries: [], blanket_consent: false }, cap: { cap: 30, used: 0, remaining: 30 }, jobs: [], months: 3, track: '', stageFilter: '', countriesSel: [], apps: [], events: [], notifs: [], docs: [], ats: [], calibration: [], voice: [], needs: [], driveFolders: {}, sheetUrl: '', dailyCounts: null, pending: [], journal: [], vapidPublicKey: 'synthetic-public-key', principal: { interviews: 0, rounds: { 1: 0, 2: 0, 3: 0 }, offers: 0, offerRows: [] }, daily: { date: '2026-11-30', sentToday: 0, answeredToday: 0, jobsToday: 0, manualCount: 0 }, upcoming: [], prep: [], page: 1, pages: 1, total: 0, candFunnel: null };
let pass = 0, fail = 0;
const src = (await import('node:fs')).readFileSync('./src/ui-app.js', 'utf8');
const tabs = [...src.matchAll(/^\s*\['(\w+)',\s*'/gm)].map((m) => m[1]);
for (const tab of ['principal', 'notifications', 'besoin', 'manuels', 'analyses', 'reglages']) {
  let html; try { html = app(tab, { ...base }); } catch (e) { console.log('RENDER-ERR', tab, e.message); fail++; continue; }
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  let ok = scripts.length > 0; for (const s of scripts) { try { new Function(s); } catch (e) { ok = false; console.log('PARSE-ERR', tab, e.message); } }
  if (!html.includes('const VAPID_KEY='+JSON.stringify(base.vapidPublicKey))) { ok = false; console.log('NO-KEY', tab); }
  ok ? pass++ : fail++;
}
console.log(`render tests: ${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
