import {preferences,encodePrefs} from './preferences.js';
import {admit,firstTick} from './launch-guards.js';
import {decideEmployer} from './employer-review.js';
import {queueState,checkOffer} from './offer-checks.js';
import {recordResponse,normalizedCounts,byteJson} from './records.js';
import {weeklyReview,usageReport} from './muse-week.js';
import {remapPlan,scaleRows,searchQuotas} from './volume.js';
import {strategyRoute,reconcileRoute,intake} from './search-strategy.js';
import {atsRoute, profileBank, usageToday} from './ats-review.js';
import {friendsRoute} from './friends.js';
import { readChapters, byChapter, chapterRoute, season } from './chapters.js';
import { domains, validTracks, selectedTrack, domainFilter, scopedQuery, needScope, pendingScope, reassign } from './domains.js';
// JobBot web — build 5.1 (29/11). Build 5 was live (441cae7a); this is 5.1.
// Fixes from the owner testing build 5 live: (1) slow: per-tab light loading,
// no full large load, no Google Fonts, 30 s cache; (2) tables scroll
// horizontally with a sticky first column; (3) Mes candidatures shows
// ONLY positive responses (entretien + acceptee), 20 per page; (4) Calendar
// interviews reconciled (confirmed interviews included and declined examples excluded as
// refused/declined); (5) company summaries for future interviews.
// No job posts, no CVs/documents in the app: Sheet/Drive buttons only.
// Interviews only (status 'entretien'). Settings daily_cap = 30, single source.
// Pending approvals (D1) + direct sender/uploader (Gmail/Drive APIs via the
// app's own Google grant) + tool journal (D1, synced to a Sheet by Muse).
// Build 3 notes below still apply where not changed (bus 2214-2256).
// Worker + D1. Finds jobs (Greenhouse/Lever/Ashby), tracks them, exposes the
// queue Muse polls. Muse applies in a browser;
// Statuses (jobs): nouveau / en file / pris en charge / envoye / manuel / echec / doublon
// Cap: 10/day per user, counted per local day (America/Toronto, UTC-5 in winter).
// Auth: Cloudflare Access fronts the Worker for the installation owner.
// Writes accept either the Access JWT assertion (browser, via Access) or
// `Authorization: Bearer <MUSE_SERVICE_TOKEN>` (Muse's queue API).
// Build 3: home page = v0.8 tabbed UI (Principal, Mes candidatures,
// Envois manuels, Historique, Analyses, Notifications, Documents,
// Réglages, Besoin de toi, Offres trouvées) served from D1; per-application
// storage (CV link + mandate copy + ATS score); voice + need-items;
// settings (gauge, countries, quotas); weekly ATS calibration.
import { app } from './ui-app.js';
import { installationConfig, accessConfig } from './installation-config.js';
import { issueFileLink, downloadFileLink } from './file-links.js';
import { nextApplication, applicationResult, uploadTestPage, uploadTestResult, applySchemaReady, APPLY_QUOTA_SQL, applyQuotaArgs } from './apply-queue.js';
import { installationTimeZone, localDateKey, localDayBounds } from './installation-time.js';
import { tokenEncryptionReady, googleScopes, sealRefreshToken, openRefreshToken } from './google-security.js';
import { principal, upcomingInterviews, splitInterviews, interviewRows, PAGE_SIZE } from './analytics.js';
import { scoreAts, ATS_MINIMUM, atsBelowMinimum, parseAtsMinimum } from './ats.js';
import { pwaResponse } from './pwa.js'; // build 5.1 PWA (29/11)
// Build 5.12 (03/12): manual sends, retry, linked questions, pipeline,
// pass heartbeats + alert cron, linked volume settings.
import { passSchedule, routes512, linkVolume, checkPasses, pipelineToday, passHealthToday, sendRatio, parseAppIds, WAITING_SQL, BULK_RETRY_SQL, callerLabel } from './v512.js';

export const BUILD_VERSION = '5.15';
// Change-detection hash for pending approvals (not cryptographic): the
// approved payload must match byte-for-byte when Muse acts on it.
function accountRequest(payload) {
  const email=String(payload?.email||'').trim();
  if(!/^[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)||email.length>254)return null;
  try{
    const site=new URL(payload.site);
    if(site.protocol!=='https:'||site.username||site.password||site.port||site.search||site.hash||
       site.pathname!=='/'||!site.hostname.includes('.')||site.hostname.length>253)return null;
    return {kind:'account_create',site:site.origin,email};
  }catch{return null;}
}
export function simpleHash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
}
const UA = 'JobBot/0.7 (job search)';
const LEASE_SECONDS = 2 * 60 * 60; // 2 h, §15.3

export function normalizeTitle(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

// §15.3 lease-expiry decision. evidence: 'sent' | 'none' | 'unknown'.
// submit_started_at set => never auto-requeue, goes to 'manuel'.
export function leaseExpiryDecision({ submitStartedAt, evidence, requeueCount }) {
  if (submitStartedAt) return { status: 'manuel', requeue: false };
  if (evidence === 'sent') return { status: 'envoye', requeue: false };
  if (evidence === 'unknown') return { status: 'manuel', requeue: false };
  if ((requeueCount || 0) < 1) return { status: 'en file', requeue: true };
  return { status: 'echec', requeue: false };
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nowSec = () => Math.floor(Date.now() / 1000);
const todayIso = (env) => localDateKey(Date.now(), installationTimeZone(env));

// ---------- auth (build 5.6, 30/11) ----------
// Cause of the 29/11 bug: the path-scoped Access app "JobBot web v0.7 API"
// BYPASSES /api/*, so Access never injects Cf-Access-Jwt-Assertion there and
// every browser API call got 401 (settings never saved, push enable failed).
// Fix: the Worker itself verifies the Access JWT (RS256, team JWKS, aud, iss,
// exp/nbf) from the header or the CF_Authorization cookie. Mere presence of
// the header is no longer trusted. Bearer MUSE_SERVICE_TOKEN still works for
// machine callers. Fails closed if nothing matches.
const AUTHED = new WeakMap(); // requests that passed the central /api gate
let JWKS = { team: '', at: 0, keys: new Map() };

function b64uBytes(s) {
  const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function b64uJson(s) { return JSON.parse(new TextDecoder().decode(b64uBytes(s))); }

async function accessKey(env, kid, force = false) {
  const config = accessConfig(env);
  if (!config) return null;
  const team = config.team;
  if (force || JWKS.team !== team || !JWKS.keys.size || Date.now() - JWKS.at > 3600 * 1000) {
    const r = await fetch(`${team}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } });
    if (!r.ok) throw new Error('jwks_fetch_' + r.status);
    const d = await r.json();
    const keys = new Map();
    for (const k of d.keys || []) {
      if (k.kty !== 'RSA' || !k.kid) continue;
      keys.set(k.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    JWKS = { team, at: Date.now(), keys };
  }
  return JWKS.keys.get(kid) || null;
}

// Returns null if valid, else a short reason (logged server-side only).
export async function verifyAccessJwt(env, token, nowS = Math.floor(Date.now() / 1000)) {
  const config = accessConfig(env);
  if (!config) return 'configuration';
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return 'format';
  let h, pl;
  try { h = b64uJson(parts[0]); pl = b64uJson(parts[1]); } catch { return 'format'; }
  if (h.alg !== 'RS256' || !h.kid) return 'alg';
  let key = await accessKey(env, h.kid);
  if (!key) key = await accessKey(env, h.kid, true); // key rotation
  if (!key) return 'kid';
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) return 'sig';
  const aud = Array.isArray(pl.aud) ? pl.aud : [pl.aud];
  if (!aud.includes(config.aud)) return 'aud';
  if (pl.iss !== config.team) return 'iss';
  if (typeof pl.exp !== 'number' || pl.exp < nowS - 60) return 'exp';
  if (typeof pl.nbf === 'number' && pl.nbf > nowS + 60) return 'nbf';
  return null;
}

// Only use the email claim of the browser credential already verified by apiGate.
function sessionEmail(req) {
  if (AUTHED.get(req)!=='browser') return '';
  const jwt=req.headers.get('cf-access-jwt-assertion') || cookieVal(req,'CF_Authorization');
  const email=b64uJson(jwt.split('.')[1]).email;
  return typeof email==='string' && email.length<=254 ? email : '';
}

function cookieVal(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

// 'muse' | 'chatgpt' | 'browser' | null
export async function authenticate(env, req) {
  const h = req.headers.get('authorization') || '';
  if (env.MUSE_SERVICE_TOKEN && h === `Bearer ${env.MUSE_SERVICE_TOKEN}`) return 'muse';
  if (env.CHATGPT_SERVICE_TOKEN && h === `Bearer ${env.CHATGPT_SERVICE_TOKEN}`) return 'chatgpt';
  const tok = req.headers.get('cf-access-jwt-assertion') || cookieVal(req, 'CF_Authorization');
  if (!tok) return null;
  try {
    const why = await verifyAccessJwt(env, tok);
    if (!why) return 'browser';
    console.log('access_jwt_rejected', why);
  } catch (e) { console.log('access_jwt_error', String(e && e.message || e)); }
  return null;
}

// Authenticate every Worker route, including HTML, assets and the OAuth callback.
export async function apiGate(env, req, p) {
  const who = await authenticate(env, req);
  if (!who) return json({ error: 'unauthorized' }, 401);
  if (who === 'browser' && req.method !== 'GET' && req.method !== 'HEAD') {
    // CSRF: cookie-authenticated writes must come from this app's own pages.
    const origin = req.headers.get('origin');
    const site = req.headers.get('sec-fetch-site');
    const self = new URL(req.url).origin;
    if (!(origin === self || (!origin && site === 'same-origin'))) return json({ error: 'forbidden_origin' }, 403);
  }
  AUTHED.set(req, who);
  return null;
}

// Kept for the existing per-route calls: passes only if the gate passed.
function requireServiceToken(env, req) {
  if (AUTHED.has(req)) return null;
  return json({ error: 'unauthorized' }, 401);
}

// ---------- settings (build 3, points 4-6; build 5.2 gauge fix) ----------
// Build 5.2: ONE source of truth is daily_cap = 30. The gauge reads 78%
// for 30 applications/day (cost_per_app 0.0259, MEASURED 01/12/2026 from
// the real token use of the 30/11 + 01/12 passes — see the document
// "Coût mesuré en jetons" in the app, and analytics.js capFromGauge).
// The old defaults (50%, 0.04) said 12/day and contradicted the real
// 30/day cap. Notification toggles default on.
const SETTING_DEFAULTS = {
  daily_cap: '0', muse_pct: '0', cost_per_app: '0.04', paused: '1',
  daily_search_target: '0', daily_letters: '0',
  // Build 5.13 (the owner 03/12, app messages 32-33): who last changed the
  // CVs-per-day number and when, shown in the Settings tab.
  daily_cap_updated_by: '', daily_cap_updated_at: '0',
  countries: '[]',
  jobs_per_country: '{}',
  notif_manual: '1', notif_info: '1', notif_deadline: '1',
  blanket_consent: '0',
  // Build 5.10: read receipt from Muse as a notification (the owner 30/11: on;
  // the receipt also shows as a tick on the message itself).
  notif_ack: '1',
  // Build 5.8: pass times, set from the Settings "Passes" card. The morning
  // pass applies a changed time to the real schedule itself.
  // Build 5.10.4 (the owner 01/12): two extra message-reading passes, at
  // midnight and at noon — the old "no pass at midnight or at noon" line
  // was wrong; he asked for exactly these two on 30/11 and again 01/12.
  pass_search_time: '05:41', pass_send_time: '10:00',
  pass_sweep_morning_time: '09:00', pass_sweep_evening_time: '17:00',
  pass_read_midnight_time: '00:00', pass_read_noon_time: '12:00',
  pass_validation_time: '07:00', pass_contacts_time: '09:00', pass_ats_time: '13:17',
  pass_validation_applied: '07:00', pass_contacts_applied: '09:00', pass_ats_applied: '13:17',
  // Build 5.11 (the owner 03/12, app message 23): display names for the two
  // agents, so he can tell them apart and they can coordinate. Defaults
  // keep the names he already knows.
  agent_muse_name: 'Muse',
};
const REVIEW_TIME_KEYS = ['pass_contacts_time']; // validation + ATS merged into send pass 2026-12-15
const PASS_TIME_KEYS = ['pass_search_time', 'pass_send_time', 'pass_sweep_morning_time', 'pass_sweep_evening_time', 'pass_read_midnight_time', 'pass_read_noon_time', ...REVIEW_TIME_KEYS];
const MUSE_PASS_TIME_KEYS = ['pass_search_time', 'pass_send_time', 'pass_sweep_morning_time', 'pass_sweep_evening_time', 'pass_read_midnight_time', 'pass_read_noon_time'];
const validTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : null;
const cleanAgentName = (v, fallback) => { const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40); return s || fallback; };
const KNOWN_COUNTRIES = ['Canada', 'Irlande', 'États-Unis', 'France', 'Royaume-Uni', 'Australie'];

// Legacy installations seeded a global tour_done_at. Record this visit per
// verified account instead, without storing the email in the settings key.
async function tourKey(req) {
  if (!req || AUTHED.get(req)!=='browser') return null;
  const jwt=req.headers.get('cf-access-jwt-assertion') || cookieVal(req,'CF_Authorization');
  const subject=b64uJson(jwt.split('.')[1]).sub;
  const identity=sessionEmail(req).trim().toLowerCase() || (subject && 'sub:'+subject);
  if (!identity) return 'tour_done_at';
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
  return 'tour_v2_'+b64urlEnc(new Uint8Array(digest));
}

async function getSettings(env,req) {
  const rows = await env.DB.prepare('SELECT key, value FROM settings').all();
  const s = { ...SETTING_DEFAULTS };
  const saved = new Map((rows.results || []).map(r=>[r.key,r.value]));
  for (const [key,value] of saved) s[key]=value;
  // Import legacy hours only when the installation has no newer override.
  for(const [old,key] of [['validation','validation'],['last','contacts'],['ats','ats']]){
    for(const suffix of ['time','applied']){
      const active='pass_'+key+'_'+suffix, legacy='pass_claude_'+old+'_'+suffix;
      if(!saved.has(active)&&saved.has(legacy))s[active]=saved.get(legacy);
    }
  }
  return {
    ...preferences(s),
    uncertain_review:s.uncertain_review!=='0',
    review_passes:(safeJson(s.review_passes,null)??(s.operations_v1==='1'?['contacts'].filter(k=>safeJson(s.schedule_times,{})?.[k]):null))?.filter(k=>k==='contacts')??null,
    search_paused_until:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)?$/.test(s.search_paused_until||'')?s.search_paused_until:null,
    search_pause_reason:String(s.search_pause_reason||'').slice(0,140),
    ats_min: parseAtsMinimum(s.ats_min) ?? ATS_MINIMUM,
    daily_cap: Math.max(0, Math.min(60, Math.floor(Number(s.daily_cap) || 0))),
    muse_pct: Number(s.muse_pct) || 0,
    cost_per_app: Number(s.cost_per_app) || 0.04,
    tour_done_at: Number(s[(await tourKey(req)) || 'tour_done_at']) || null,
    paused: s.paused === '1' || s.paused === 'true',
    daily_search_target: Math.max(0, Math.min(60, Math.floor(Number(s.daily_search_target) || 0))),
    daily_letters: Math.max(0, Math.min(60, Math.floor(Number(s.daily_letters) || 0))),
    daily_cap_updated_by: /^claude$/i.test(s.daily_cap_updated_by) ? 'Ancien réglage' : String(s.daily_cap_updated_by || ''),
    daily_cap_updated_at: Number(s.daily_cap_updated_at) || 0,
    tracks: safeJson(s.tracks, []),
    countries: safeJson(s.countries, []),
    jobs_per_country: safeJson(s.jobs_per_country, {})||{},
    application_plan:safeJson(s.application_plan,null),
    muse_week:safeJson(s.muse_week,null),
    muse_previous_week:safeJson(s.muse_previous_week,null),
    notif_manual: s.notif_manual !== '0' && s.notif_manual !== 'false',
    notif_info: s.notif_info !== '0' && s.notif_info !== 'false',
    notif_deadline: s.notif_deadline !== '0' && s.notif_deadline !== 'false',
    notif_ack: s.notif_ack !== '0' && s.notif_ack !== 'false',
    blanket_consent: s.blanket_consent === '1' || s.blanket_consent === 'true',
    pass_search_time: validTime(s.pass_search_time) || '05:41',
    pass_send_time: validTime(s.pass_send_time) || '10:00',
    pass_sweep_morning_time: validTime(s.pass_sweep_morning_time) || '09:00',
    pass_sweep_evening_time: validTime(s.pass_sweep_evening_time) || '17:00',
    pass_read_midnight_time: validTime(s.pass_read_midnight_time) || '00:00',
    pass_read_noon_time: validTime(s.pass_read_noon_time) || '12:00',
    pass_validation_time: validTime(s.pass_validation_time) || '07:00',
    pass_contacts_time: validTime(s.pass_contacts_time) || '09:00',
    pass_ats_time: validTime(s.pass_ats_time) || '13:17',
    pass_validation_applied: validTime(s.pass_validation_applied) || '07:00',
    pass_contacts_applied: validTime(s.pass_contacts_applied) || '09:00',
    pass_ats_applied: validTime(s.pass_ats_applied) || '13:17',
    agent_muse_name: cleanAgentName(s.agent_muse_name, 'Muse'),
    managed_ai:env.JOBBOT_MANAGED_AI==='1',
    confirmed_times:s.schedule_zone===installationTimeZone(env)?safeJson(s.schedule_times,null):null,
  };
}
// Build 5.11 (agreed scope, bus 2383/2386/2389): server-side pass-time
// validation. Rules, in order: (1) no Muse pass inside the CV review window
// [validation, validation + 30 min); (2) the search pass runs before the send
// pass; (3) any two Muse passes are at least 30 min apart (round the
// clock). The 00:00 and 12:00 message-reading passes are ordinary Muse
// passes here: they pass every rule as set, and nothing in this function
// rejects those times. Returns null when valid, else { rule, detail }.
export function validatePassTimes(s) {
  const toMin = (t) => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + m; };
  const muse = MUSE_PASS_TIME_KEYS.map((k) => [k, toMin(s[k] || '00:00')]);
  if (toMin(s.pass_search_time) >= toMin(s.pass_send_time)) return { rule: 'search_after_send', detail: `la recherche (${s.pass_search_time}) doit être avant l'envoi (${s.pass_send_time})` };
  const sorted = muse.map(([, t]) => t).sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], b = sorted[(i + 1) % sorted.length] + (i + 1 === sorted.length ? 1440 : 0);
    if (b - a < 30) return { rule: 'gap_too_small', detail: "deux passes sont à moins de 30 min l'une de l'autre" };
  }
  return null;
}
function safeJson(v, fallback) {
  try { const d = JSON.parse(v); return d ?? fallback; } catch { return fallback; }
}
async function setSettings(env, patch, by, req, plan) {
  const now = nowSec();
  const clean = encodePrefs(patch,KNOWN_COUNTRIES);
  const seenKey=patch.tour_done_at && await tourKey(req);
  if (seenKey) clean[seenKey]=String(now);
  const saved=()=>{
    if (!seenKey) return clean;
    const {[seenKey]:tour_done_at,...other}=clean;
    return {...other,tour_done_at};
  };
  const atsMin = parseAtsMinimum(patch.ats_min);
  if (typeof patch.uncertain_review==='boolean')clean.uncertain_review=patch.uncertain_review?'1':'0';
  if (atsMin !== null) clean.ats_min = String(atsMin);
  if (patch.daily_cap !== undefined) {
    clean.daily_cap = String(Math.max(0, Math.min(60, Number(patch.daily_cap) || 0)));
    // Build 5.13 (the owner 03/12, app messages 32-33): when the CVs-per-day
    // number really changes, record who changed it and when, so the
    // Settings tab can show it. The same value saved again records nothing.
    const current = await getSettings(env);
    if (Number(clean.daily_cap) !== Number(current.daily_cap)) {
      clean.daily_cap_updated_by = String(by || 'Muse').slice(0, 40);
      clean.daily_cap_updated_at = String(now);
    }
  }
  if (patch.muse_pct !== undefined) clean.muse_pct = String(Math.max(0, Math.min(100, Number(patch.muse_pct) || 0)));
  if (patch.cost_per_app !== undefined) clean.cost_per_app = String(Number(patch.cost_per_app) || 0.04);
  if (patch.paused !== undefined) clean.paused = patch.paused ? '1' : '0';
  if (patch.search_paused_until !== undefined) clean.search_paused_until = patch.search_paused_until ? String(patch.search_paused_until).slice(0,40) : '';
  if (patch.search_pause_reason !== undefined) clean.search_pause_reason = String(patch.search_pause_reason||'').slice(0,140);
  for (const k of ['notif_manual', 'notif_info', 'notif_deadline', 'notif_ack', 'blanket_consent']) {
    if (patch[k] !== undefined) clean[k] = patch[k] ? '1' : '0';
  }
  if (patch.daily_search_target !== undefined) clean.daily_search_target = String(Math.max(0, Math.min(60, Number(patch.daily_search_target) || 0)));
  if (patch.daily_letters !== undefined) clean.daily_letters = String(Math.max(0, Math.min(60, Number(patch.daily_letters) || 0)));
  for (const k of PASS_TIME_KEYS) {
    if (patch[k] !== undefined) { const t = validTime(patch[k]); if (t) clean[k] = t; }
  }
  if (patch.agent_muse_name !== undefined) clean.agent_muse_name = cleanAgentName(patch.agent_muse_name, 'Muse');
  if (Array.isArray(patch.countries)) clean.countries = JSON.stringify(patch.countries.filter((c) => KNOWN_COUNTRIES.includes(c)));
  if (patch.jobs_per_country && typeof patch.jobs_per_country === 'object') {
    const pc = {};
    for (const [k, v] of Object.entries(patch.jobs_per_country)) {
      if (KNOWN_COUNTRIES.includes(k)) pc[k] = Math.max(0, Math.min(30, Math.floor(Number(v) || 0)));
    }
    clean.jobs_per_country = JSON.stringify(pc);
  }
  // Only the validated volume route may supply a new matrix. Keep older clients consistent.
  if(!plan&&(patch.tracks!==undefined||clean.countries!==undefined||clean.jobs_per_country!==undefined||clean.daily_cap!==undefined)){
    const current=await getSettings(env);
    if(current.application_plan){
      const countries=clean.countries?JSON.parse(clean.countries):current.countries;
      const tracks=patch.tracks||current.application_plan.rows.map(r=>r.track);
      const changed=JSON.stringify(countries)!==JSON.stringify(current.application_plan.countries)||patch.tracks!==undefined;
      plan=changed?remapPlan(current,tracks,countries):current.application_plan;
      const total=plan.rows.reduce((n,r)=>n+r.total,0);
      if(clean.daily_cap!==undefined&&plan.rows.some(r=>r.weights.some(Boolean)))
        plan={...plan,rows:scaleRows(Number(clean.daily_cap),plan.rows)};
      else if(changed||!total)clean.daily_cap=String(total);
      if(changed||clean.jobs_per_country!==undefined){
        const limits=clean.jobs_per_country?JSON.parse(clean.jobs_per_country):current.jobs_per_country;
        plan.search={cap:Number(clean.daily_cap??current.daily_cap),weights:countries.map(c=>limits[c]||0)};
      }else if(plan.search&&clean.daily_cap!==undefined){
        clean.jobs_per_country=JSON.stringify(searchQuotas(plan,Number(clean.daily_cap)));
      }
      if(clean.daily_cap!==undefined){
        const v=linkVolume('daily_cap',clean.daily_cap,{cost:current.cost_per_app});
        clean.muse_pct=String(v.muse_pct);clean.daily_letters=String(v.daily_letters);
        clean.daily_search_target=String(v.daily_search_target);
      }
    }
  }
  if(clean.daily_cap!==undefined&&patch.muse_pct===undefined){
    const cost=Number(clean.cost_per_app)||(await getSettings(env)).cost_per_app;
    clean.muse_pct=String(linkVolume('daily_cap',clean.daily_cap,{cost}).muse_pct);
  }
  if(plan)clean.application_plan=JSON.stringify(plan);
  const scheduleWrites=[];
  if (PASS_TIME_KEYS.some(key=>key in clean)) {
    const current=await getSettings(env);
    if(PASS_TIME_KEYS.some(key=>key in clean&&clean[key]!==current[key])){
      // One outstanding request, even when editing several fields. Muse reads the latest plan.
      scheduleWrites.push(env.DB.prepare(`INSERT INTO voice_requests(text,kind,status,at)
        SELECT ?,'schedule','nouveau',? WHERE NOT EXISTS
        (SELECT 1 FROM voice_requests WHERE kind='schedule' AND status='nouveau')`)
        .bind('Horaires modifiés. Lire GET /api/passes/schedule, ajuster les tâches JobBot dans Muse puis confirmer par POST sur cette route les heures et le fuseau relus dans le calendrier.',now));
    }
  }
  if (patch.tracks !== undefined) {
    const old = await domains(env.DB, await getSettings(env));
    clean.tracks = JSON.stringify(patch.tracks);
    const writes = reassign(env.DB, old, patch.tracks);
    if(JSON.stringify(old)!==JSON.stringify(patch.tracks) &&
      await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='share_levels'").first()){
      writes.unshift(env.DB.prepare('DELETE FROM share_levels'),env.DB.prepare('UPDATE friends SET revision=revision+1'));
    }
    for (const [key,value] of Object.entries(clean)) writes.push(env.DB.prepare(
      'INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at'
    ).bind(key,value,now));
    await env.DB.batch([...writes,...scheduleWrites]);
    return saved();
  }
  if(plan||scheduleWrites.length){
    await env.DB.batch([...scheduleWrites,...Object.entries(clean).map(([key,value])=>env.DB.prepare(
      'INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at'
    ).bind(key,value,now))]);
    return saved();
  }
  for (const [k, v] of Object.entries(clean)) {
    await env.DB.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind(k, v, now).run();
  }
  return saved();
}

// Build 5.11 (the owner 03/12, app message 27): reply drafts for interviews.
// Suggested wording, professional tone, no invented detail: confirm the
// proposed time when one is set, otherwise offer to agree on a time.
export function suggestInterviewReply(company, title, when, displayName = '') {
  const signature = displayName ? '\n\n' + displayName : '';
  const c = String(company || 'l’entreprise');
  const t = String(title || 'le poste');
  if (!when || when === 'Date à confirmer') {
    return `Bonjour,\n\nMerci pour votre invitation à une entrevue pour le poste de ${t} chez ${c}.\n\nJe suis disponible pour en discuter : dites-moi quels jours et horaires vous arrangent, et je m'adapterai.\n\nAu plaisir d'échanger avec vous,${signature}`;
  }
  return `Bonjour,\n\nMerci beaucoup pour votre invitation à une entrevue pour le poste de ${t} chez ${c}, le ${when}.\n\nJe confirme ma présence avec plaisir. N'hésitez pas à me dire s'il y a un document à préparer ou un lien à utiliser pour la rencontre.\n\nAu plaisir d'échanger avec vous,${signature}`;
}
// Build 5.11: prep sheets for past interviews must not show under
// "Prochaines entrevues". A prep row without a date stays (legacy rows).
export function futurePrep(prep, nowS = nowSec()) {
  return (prep || []).filter((r) => !r.interview_at || Number(r.interview_at) >= nowS);
}
// Build 5.11: when an interview request arrives (an upcoming interview
// with no draft yet), prepare the draft and tell the owner where to edit it.
// One draft row + one notification per interview, ever: an existing draft
// row or an existing notification for the same app skips it, so reloading
// the home page never duplicates anything. Returns how many were created.
// Avoid a round trip per interview. Only prepare missing drafts. Recheck absence
// within each atomic D1 batch so simultaneous visits cannot duplicate notices.
async function homeDrafts(env, items, page, list) {
  if (typeof env.DB.batch !== 'function') {
    await ensureInterviewDraftNotifs(env,items);
    return env.DB.prepare('SELECT * FROM interview_replies ORDER BY interview_at ASC').all();
  }
  const ids = items.map(it=>it.id).filter(id=>id!=null);
  if (!ids.length) return {results:[]};
  const existing = await env.DB.prepare('SELECT app_id FROM interview_replies WHERE app_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids)).all();
  const seen = new Set(existing.results.map(r=>r.app_id));
  const now=nowSec(), name=installationConfig(env).displayName;
  const missing=[];
  for (const it of items) {
    if(it.id==null || seen.has(it.id)) continue;
    seen.add(it.id);
    const draft=suggestInterviewReply(it.company,it.title,it.when,name);
    const message=`Entrevue ${it.company} (${it.when}). Brouillon prêt dans Accueil : corrige-le, puis demande à Muse de l'envoyer.`;
    missing.push([it.id,it.company,it.title,it.interview_at||null,draft,message]);
  }
  const writes=[];
  for(let i=0;i<missing.length;i+=100) {
    const data=JSON.stringify(missing.slice(i,i+100));
    writes.push(env.DB.prepare(`INSERT INTO notifications(kind,text,app_id,at,read)
      SELECT 'interview-draft',json_extract(value,'$[5]'),json_extract(value,'$[0]'),?,0 FROM json_each(?)
      WHERE json_extract(value,'$[0]') NOT IN (SELECT app_id FROM interview_replies)
      AND json_extract(value,'$[0]') NOT IN (SELECT app_id FROM notifications WHERE kind='interview-draft' AND app_id IS NOT NULL)`).bind(now,data));
    writes.push(env.DB.prepare(`INSERT INTO interview_replies(app_id,company,title,interview_at,draft,status,updated_at)
      SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),
      json_extract(value,'$[3]'),json_extract(value,'$[4]'),'brouillon',? FROM json_each(?) WHERE true
      ON CONFLICT(app_id) DO NOTHING`).bind(now,data));
  }
  if(writes.length) await env.DB.batch(writes);
  const n=list==='upcoming'?Math.min(Math.ceil(ids.length/8),Math.max(1,Math.floor(page)||1)):1;
  return env.DB.prepare('SELECT id,app_id,draft,status FROM interview_replies WHERE app_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(ids.slice((n-1)*8,n*8))).all();
}

export async function ensureInterviewDraftNotifs(env, items, nowS = nowSec()) {
  let created = 0;
  for (const it of items || []) {
    if (!it || it.id == null) continue;
    const hasDraft = await env.DB.prepare('SELECT id FROM interview_replies WHERE app_id = ?').bind(it.id).first().catch(() => null);
    if (hasDraft) continue;
    const hasNotif = await env.DB.prepare("SELECT id FROM notifications WHERE kind = 'interview-draft' AND app_id = ?").bind(it.id).first().catch(() => null);
    const draft = suggestInterviewReply(it.company, it.title, it.when, installationConfig(env).displayName);
    await env.DB.prepare('INSERT INTO interview_replies (app_id, company, title, interview_at, draft, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(it.id, it.company, it.title, it.interview_at || null, draft, 'brouillon', nowS).run();
    if (!hasNotif) {
      await env.DB.prepare("INSERT INTO notifications (kind, text, app_id, at, read) VALUES ('interview-draft', ?, ?, ?, 0)")
        .bind(`Entrevue ${it.company} (${it.when}). Brouillon prêt dans Accueil : corrige-le, puis demande à Muse de l'envoyer.`, it.id, nowS).run();
    }
    created++;
  }
  return created;
}

// Build 5.1: light columns for application rows. mandate_text is never
// rendered by the app, and notes are only needed where the tab shows them
// (interviews, manual sends). Loading them for all large datasets on every page
// was the main server-side cost of the home route.
const APP_LIGHT = 'id, track, date_found, company, title, place, country, mode, status, source, cv, cv_link, chance, response_date, offer_url, ats_score, ats_detail, interview_round, offer_received, interview_at, had_interview, interview_dismissed, interview_calendar_accepted, interview_mail_paused, updated_at';
const APP_FULL_LIGHT = APP_LIGHT + ', notes';
function normTrack(a) {
  return { ...a, reason: a.notes || '' };
}

async function capRow(env) {
  const settings = await getSettings(env);
  const cap = settings.daily_cap;
  const now = nowSec();
  const day = localDayBounds(now * 1000, installationTimeZone(env));
  if (await applySchemaReady(env)) {
    const row = await env.DB.prepare('SELECT '+APPLY_QUOTA_SQL+' AS n').bind(...applyQuotaArgs(day,now)).first();
    return { cap, used: row?.n || 0 };
  }
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM jobs WHERE status IN ('envoye','pris en charge') AND updated_at >= ? AND updated_at < ?"
  ).bind(day.start, day.end).first();
  return { cap, used: r?.n || 0 };
}

// ---------- fetchers (public board APIs, honest UA) ----------
async function fetchGreenhouse(token) {
  const r = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!r.ok) throw new Error(`greenhouse ${r.status}`);
  const d = await r.json();
  return (d.jobs || []).map((j) => ({
    board_job_id: String(j.id), company: token, title: j.title, location: (j.location || {}).name || '',
    url: j.absolute_url, posted_at: j.updated_at || null,
  }));
}
async function fetchLever(site) {
  const r = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!r.ok) throw new Error(`lever ${r.status}`);
  const d = await r.json();
  return (Array.isArray(d) ? d : []).map((j) => ({
    board_job_id: String(j.id), company: site, title: j.text, location: (j.categories || {}).location || '',
    url: j.hostedUrl, posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : null,
  }));
}
async function fetchAshby(slug) {
  const r = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`, {
    method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/json', accept: 'application/json' }, body: '{}',
  });
  if (!r.ok) throw new Error(`ashby ${r.status}`);
  const d = await r.json();
  return (d.jobs || []).map((j) => ({
    board_job_id: String(j.id), company: slug, title: j.title, location: j.location || '',
    url: j.jobUrl, posted_at: j.publishedAt || null,
  }));
}
async function fetchSmartRecruiters(company) {
  const r = await fetch(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings`, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!r.ok) throw new Error(`smartrecruiters ${r.status}`);
  const d = await r.json();
  const list = d.content || d.postings || [];
  return list.map((j) => ({
    board_job_id: String(j.id || j.uuid || j.name), company, title: j.name || j.title,
    location: (j.location || {}).city ? `${(j.location || {}).city}, ${(j.location || {}).country || ''}` : '',
    url: j.ref || j.applyUrl || '', posted_at: j.releasedDate || null,
  }));
}
const FETCHERS = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby, smartrecruiters: fetchSmartRecruiters };

// ---------- direct sender/uploader (build 5) ----------
// The app acts with the user's own Google grant (OAuth refresh token stored
// as Worker secrets by the owner, once). Without those secrets every sender
// route answers 503 google_not_connected with setup steps, and nothing is
// sent. The Worker never sees a password; tokens live only in secrets.
// Prefer the installation's refresh token secret. D1 may contain only authenticated ciphertext.
async function googleRefreshToken(env) {
  if (env.GOOGLE_REFRESH_TOKEN) return env.GOOGLE_REFRESH_TOKEN;
  if (!tokenEncryptionReady(env)) return null;
  try {
    const r = await env.DB.prepare("SELECT refresh_token FROM google_auth WHERE moved_to_secret = 0 AND refresh_token LIKE 'v1.%' ORDER BY staged_at DESC LIMIT 1").first();
    return await openRefreshToken(env, r?.refresh_token);
  } catch { return null; }
}
async function installationCvText(env, label) {
  const key = String(label || '').trim();
  if (!key || key.length > 200) return '';
  try {
    const row = await env.DB.prepare('SELECT cv_text FROM cv_templates WHERE label = ?').bind(key).first();
    return typeof row?.cv_text === 'string' ? row.cv_text.slice(0, 100000) : '';
  } catch { return ''; }
}
async function googleStatus(env) {
  const configured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const secret = Boolean(env.GOOGLE_REFRESH_TOKEN);
  const oauthReady = configured && tokenEncryptionReady(env);
  const encrypted = oauthReady && !secret && Boolean(await googleRefreshToken(env));
  return { configured, oauth_ready: oauthReady, connected: secret || encrypted, via_secret: secret, encrypted, staged: encrypted, gmail_send_allowed: env.GOOGLE_GMAIL_SEND_ALLOWED === '1', gmail_read_allowed: env.GOOGLE_GMAIL_READ_ALLOWED === '1' };
}
const GOOGLE_SETUP_STEPS = [
  'Create a Web application OAuth client in your own Google Cloud project.',
  'Register your installation origin followed by /api/google/callback as the authorized redirect URI.',
  'Store the client ID, secret and a random 32-byte base64url GOOGLE_TOKEN_ENCRYPTION_KEY in Worker secrets; never in messages or source code.',
  'Connect with your authorized Google account and review the requested permissions before consenting.',
];
async function googleAccessToken(env) {
  const refresh = await googleRefreshToken(env);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !refresh) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: 'refresh_token' }),
  });
  if (!r.ok) return null;
  const d = await r.json();
  return d.access_token || null;
}
const b64url = (str) => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlEnc = (bytes) => {
  let s = '';
  const b = new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64urlDec = (str) => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const concatBytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
};
const textBytes = (s) => new TextEncoder().encode(s);
async function hmacSha256(keyBytes, msgBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, msgBytes));
}

// ---------- Web Push (build 5.5, RFC 8291 aes128gcm + RFC 8292 VAPID) ----------
// Phone notifications: the browser subscribes with the VAPID public key
// below, the Worker sends pushes with the matching private key (Worker
// secret VAPID_PRIVATE_KEY, never in code). The crypto follows RFC 8291
// sections 3.3-3.4 exactly; test-build5.5.mjs checks it against the RFC's
// own example values, so a wrong derivation fails loudly instead of
// silently producing pushes no phone can open.
export const VAPID_PUBLIC_KEY = ''; // No shared installation key.
export function derToRaw(sig) {
  // Node's subtle.sign returns ECDSA signatures already raw (r||s, 64 bytes);
  // workerd returns DER. Accept both, always return raw r||s.
  if (sig.length === 64 && sig[0] !== 0x30) return new Uint8Array(sig);
  const der = sig;
  if (der[1] & 0x80) off = 2 + (der[1] & 0x7f);
  if (der[off] !== 0x02) throw new Error('bad der');
  const lenR = der[off + 1];
  const r = der.subarray(off + 2, off + 2 + lenR);
  off = off + 2 + lenR;
  if (der[off] !== 0x02) throw new Error('bad der');
  const lenS = der[off + 1];
  const s = der.subarray(off + 2, off + 2 + lenS);
  const pad = (v) => { const out = new Uint8Array(32); out.set(v.subarray(Math.max(0, v.length - 32)), 32 - Math.min(32, v.length)); return out; };
  const out = new Uint8Array(64);
  out.set(pad(r), 0);
  out.set(pad(s), 32);
  return out;
}
export async function vapidJwt(env, audience, publicKey = env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY) {
  const priv = b64urlDec(env.VAPID_PRIVATE_KEY || '');
  if (priv.length !== 32) return null;
  const pub = b64urlDec(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) return null;
  const subject = String(env.VAPID_SUBJECT || '').trim();
  if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject) && !/^https:\/\/[^\s]+$/.test(subject)) return null;
  const key = await crypto.subtle.importKey('jwk',
    { kty: 'EC', crv: 'P-256', x: b64urlEnc(pub.subarray(1, 33)), y: b64urlEnc(pub.subarray(33, 65)), d: b64urlEnc(priv) },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = b64urlEnc(textBytes(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64urlEnc(textBytes(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const data = textBytes(`${header}.${payload}`);
  const der = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data));
  return `${header}.${payload}.${b64urlEnc(derToRaw(der))}`;
}
export async function encryptPushPayload(subscription, payloadText, opts = {}) {
  const uaPub = b64urlDec(subscription.keys.p256dh);
  const auth = b64urlDec(subscription.keys.auth);
  if (uaPub.length !== 65 || uaPub[0] !== 0x04) throw new Error('bad p256dh');
  if (auth.length !== 16) throw new Error('bad auth');
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  let ephPriv, asPub;
  if (opts.senderPrivate && opts.senderPublic) {
    const spPub = b64urlDec(opts.senderPublic);
    ephPriv = await crypto.subtle.importKey('jwk',
      { kty: 'EC', crv: 'P-256', x: b64urlEnc(spPub.subarray(1, 33)), y: b64urlEnc(spPub.subarray(33, 65)), d: opts.senderPrivate },
      { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    asPub = spPub;
  } else {
    const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    ephPriv = eph.privateKey;
    asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  }
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, ephPriv, 256));
  // RFC 8291 3.3-3.4: PRK_key = Extract(auth, shared); IKM = Expand(PRK_key, key_info, 32)
  const prkKey = await hmacSha256(auth, shared);
  const keyInfo = concatBytes(textBytes('WebPush: info'), new Uint8Array([0]), uaPub, asPub);
  const ikm = await hmacSha256(prkKey, concatBytes(keyInfo, new Uint8Array([1])));
  // RFC 8188: PRK = Extract(salt, IKM); CEK/nonce = Expand(PRK, info, len)
  const prk = await hmacSha256(salt, ikm);
  const cek = (await hmacSha256(prk, concatBytes(textBytes('Content-Encoding: aes128gcm'), new Uint8Array([0]), new Uint8Array([1])))).subarray(0, 16);
  const nonce = (await hmacSha256(prk, concatBytes(textBytes('Content-Encoding: nonce'), new Uint8Array([0]), new Uint8Array([1])))).subarray(0, 12);
  const payload = textBytes(payloadText);
  const plain = new Uint8Array(payload.length + 1);
  plain.set(payload, 0);
  plain[payload.length] = 0x02;
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plain));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  // RFC 8188 aes128gcm header: salt || rs || keyid length || keyid || ciphertext.
  const body = concatBytes(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
  return { body, salt, asPublic: asPub };
}
async function sendPush(env, sub, payloadText) {
  const { body, salt, asPublic } = await encryptPushPayload(sub, payloadText);
  const endpoint = new URL(sub.endpoint);
  const vapidPub = env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY;
  const jwt = await vapidJwt(env, endpoint.origin, vapidPub);
  if (!jwt) return { error: 'vapid_not_configured' };
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/octet-stream',
      'content-encoding': 'aes128gcm',
      encryption: 'salt=' + b64urlEnc(salt),
      'crypto-key': 'dh=' + b64urlEnc(asPublic),
      authorization: 'vapid t=' + jwt + ',k=' + vapidPub,
      ttl: '86400',
    },
    body,
  });
  return { ok: r.ok, status: r.status };
}
async function gmailSendRaw(env, { to, subject, body }) {
  if (env.GOOGLE_GMAIL_SEND_ALLOWED !== '1') return { error: 'gmail_send_not_authorized' };
  if ((await getSettings(env)).paused) return { error: 'paused' };
  const token = await googleAccessToken(env);
  if (!token) return { error: 'google_not_connected' };
  const raw = b64url(`To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}`);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  if (!r.ok) return { error: 'gmail_send_failed', status: r.status };
  const d = await r.json();
  return { ok: true, id: d.id };
}
async function driveList(env, folderId, query = '') {
  if (!folderId) return { error: 'drive_folder_not_configured' };
  const token = await googleAccessToken(env);
  if (!token) return { error: 'google_not_connected' };
  const q = `'${folderId}' in parents and trashed=false` + (query ? ` and name contains '${query.replace(/'/g, "")}'` : '');
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,modifiedTime,webViewLink)&pageSize=50`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r.ok) return { error: 'drive_list_failed', status: r.status };
  return { ok: true, files: (await r.json()).files || [] };
}
async function driveUpload(env, { name, mimeType, bytes, folderId }) {
  if (!folderId && !installationConfig(env).rootFolder) return { error: 'drive_folder_not_configured' };
  const token = await googleAccessToken(env);
  if (!token) return { error: 'google_not_connected' };
  const fd = new FormData();
  fd.append('metadata', new Blob([JSON.stringify({ name, parents: [folderId || installationConfig(env).rootFolder] })], { type: 'application/json' }));
  fd.append('file', new Blob([bytes], { type: mimeType || 'application/octet-stream' }));
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd,
  });
  if (!r.ok) return { error: 'drive_upload_failed', status: r.status };
  const d = await r.json();
  return { ok: true, id: d.id, webViewLink: d.webViewLink };
}
async function logTool(env, tool, action, detail, result) {
  try {
    await env.DB.prepare('INSERT INTO tool_journal (tool, action, detail, result, at, synced) VALUES (?, ?, ?, ?, ?, 0)')
      .bind(tool, action, String(detail || '').slice(0, 500), String(result || '').slice(0, 200), nowSec()).run();
  } catch { /* journal must never break the action itself */ }
}

async function insertJobs(env, board, token, list) {
  const now = nowSec();
  let inserted = 0, duplicates = 0;
  // Batched: 2 sequential D1 queries per job would hit the per-invocation
  // query limit on big boards (GitLab = 244 jobs). Chunked env.DB.batch().
  const CHUNK = 50;
  const titleNorms = list.map((j) => normalizeTitle(j.title));
  const seen = new Set();
  for (let i = 0; i < list.length; i += CHUNK) {
    const slice = list.slice(i, i + CHUNK);
    const stmts = slice.map((j, k) => env.DB.prepare(
      "SELECT id FROM jobs WHERE company = ? AND title_norm = ? AND created_at > ? LIMIT 1"
    ).bind(j.company, titleNorms[i + k], now - 30 * 86400));
    const results = await env.DB.batch(stmts);
    results.forEach((r, k) => { if ((r.results || []).length) seen.add(i + k); });
  }
  const fresh = list.map((j, i) => ({ j, i })).filter(({ i }) => !seen.has(i));
  for (let i = 0; i < fresh.length; i += CHUNK) {
    const slice = fresh.slice(i, i + CHUNK);
    const stmts = slice.map(({ j, i: k }) => env.DB.prepare(
      "INSERT OR IGNORE INTO jobs (board, board_token, board_job_id, company, title, title_norm, location, url, posted_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'nouveau', ?, ?)"
    ).bind(board, token, j.board_job_id, j.company, j.title, titleNorms[k], j.location || '', j.url, j.posted_at, now, now));
    const results = await env.DB.batch(stmts);
    results.forEach((r) => { if (r.meta && r.meta.changes) inserted++; else duplicates++; });
  }
  duplicates += seen.size;
  return { inserted, duplicates };
}

// Build 5.10: send one Web Push to every subscribed device (used by
// /api/push/send and by the read receipt). Dead subscriptions are removed.
async function pushAll(env, title, text, url = '/') {
  const subs = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions').all().catch(() => ({ results: [] }));
  const payload = JSON.stringify({ title, body: text, url });
  let sent = 0, failed = 0, removed = 0;
  for (const s of subs.results || []) {
    try {
      const res = await sendPush(env, { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      if (res.ok) sent += 1;
      else {
        failed += 1;
        if (res.status === 410 || res.status === 404) {
          await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
          removed += 1;
        }
      }
    } catch { failed += 1; }
  }
  return { sent, failed, removed };
}

// Build 5.10: badge counts shown on every page (bell, À faire). One query;
// a missing table never breaks the page.
async function navCounts(query) {
  try {
    const r = await query(`SELECT
      (SELECT COUNT(*) FROM notifications WHERE read = 0) AS unread,
      (SELECT COUNT(*) FROM need_items WHERE status = 'ouvert' AND ${needScope}) AS needs,
      (SELECT COUNT(*) FROM pending_actions WHERE status = 'pending' AND (kind!='account_create' OR expires_at>unixepoch()) AND ${pendingScope}) AS pending,
      (SELECT COUNT(*) FROM selected WHERE ${WAITING_SQL}) AS manual`).first();
    return { unread: Number(r?.unread) || 0, needs: Number(r?.needs) || 0, pending: Number(r?.pending) || 0, manual: Number(r?.manual) || 0 };
  } catch { return { unread: 0, needs: 0, pending: 0, manual: 0 }; }
}

// ---------- routes ----------
const DEPS = { json, nowSec, todayIso, getSettings, setSettings, pushAll };
export default {
  // Build 5.12: Worker cron (wrangler.toml [triggers]) checks the passes
  // every 15 min and pushes once per pass and day when one is missing.
  async scheduled(event, env, ctx) {
    if(!await firstTick(env,event.scheduledTime||Date.now()))return;
    ctx.waitUntil(weeklyReview(env,event.scheduledTime||Date.now()).catch(e=>console.log('weeklyReview',String(e))));
    ctx.waitUntil(checkPasses(env, DEPS).catch((e) => console.log('checkPasses', String(e))));
  },
  async fetch(req, env) {
    const limited=await admit(env,req);
    if(limited)return limited;
    const url = new URL(req.url);
    const p = url.pathname;
    // Peer endpoints use their own short-lived invitation or scoped token.
    if (p==='/api/share'||p==='/api/friends/accept') return friendsRoute(req,env,nowSec());
    if (req.method === 'GET' && p.startsWith('/f/')) {
      try { return await downloadFileLink(p.slice(3), env, { nowSec, googleAccessToken }); }
      catch { return Response.json({ error: 'internal' }, { status: 500, headers: { 'cache-control': 'no-store' } }); }
    }
    // Public, immutable PWA shell resources only; HTML and APIs remain protected.
    if (req.method === 'GET' || req.method === 'HEAD') {
      const pw = pwaResponse(p);
      if (pw) return req.method === 'HEAD' ? new Response(null, {status:pw.status, headers:pw.headers}) : pw;
    }
    // JobBot has no text-message transport. A new one must pass the consent review.
    if(/^\/api\/(sms|texting)(?:\/|$)/i.test(p))return json({error:'channel_disabled'},403);
    const gate = await apiGate(env, req, p);
    if (gate) return gate;
    try {
      if (p==='/api/friends'||p.startsWith('/api/friends/')|| (p==='/' && url.searchParams.get('tab')==='amis')) {
        if(AUTHED.get(req)!=='browser')return json({error:'forbidden'},403);
        if(p!=='/')return friendsRoute(req,env,nowSec(),await getSettings(env));
      }
      if (p === '/api/chapters' || p.startsWith('/api/chapters/')) {
        return await chapterRoute(req,env.DB,p,nowSec(),installationTimeZone(env));
      }
      if (p === '/api/health' && req.method === 'GET') {
        const timezone_missing = !String(env.JOBBOT_TIME_ZONE || '').trim();
        try { return json({ok: !timezone_missing, timezone_missing, time_zone: timezone_missing ? null : installationTimeZone(env)}, timezone_missing ? 503 : 200); }
        catch { return json({ok:false, timezone_missing:false, error:'invalid_installation_timezone'},503); }
      }
      if (p === '/api/files/link' && req.method === 'POST') {
        return await issueFileLink(req, env, AUTHED.get(req), { nowSec, logTool });
      }
      if(p==='/api/muse/usage')return await usageReport(req,env,AUTHED.get(req));
      if(p==='/api/applications/response')return await recordResponse(req,env.DB,AUTHED.get(req),installationTimeZone(env),(await getSettings(env)).operations_v1);
      if(p==='/api/search/check')return await checkOffer(req,env,AUTHED.get(req),await getSettings(env));
      if(p==='/api/search/intake')return await intake(req,env,AUTHED.get(req),await getSettings(env),todayIso(env));
      if(p==='/api/search/strategy')return await strategyRoute(req,env,AUTHED.get(req),await getSettings(env));
      if(p==='/api/applications/reconcile')return await reconcileRoute(req,env,AUTHED.get(req));
      if (p === '/api/apply/next' && req.method === 'GET') return await nextApplication(env, AUTHED.get(req), { nowSec, getSettings, requestedId:url.searchParams.get('application_id') });
      if (p === '/api/apply/result' && req.method === 'POST') return await applicationResult(req, env, AUTHED.get(req), { nowSec, getSettings });
      if (p === '/test/upload-form' && req.method === 'GET') return uploadTestPage();
      if (p === '/test/upload-form' && req.method === 'POST') return await uploadTestResult(req);
      // (Build 5.6's /api/diag was removed in 5.7 — bus 2361.)
      if (p === '/' && req.method === 'GET') {
        // Build 5.1: per-tab loading. Before, every tab loaded ALL 584
        // applications (with notes + mandates), all events and documents
        // and 12 queries. Now each tab loads only what it renders.
        const tab = url.searchParams.get('tab') || 'principal';
        const months = Number(url.searchParams.get('months') ?? 0);
        const stageFilter = url.searchParams.get('stage') || '';
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const countriesSel = (url.searchParams.get('countries') || '').split(',').map((s) => s.trim()).filter(Boolean);
        // Build 5.15 (the owner 10/12, « l'appli est lourde »): the shared
        // queries run together instead of one after the other.
        const [settings, cap, google0] = await Promise.all([getSettings(env,req), capRow(env), googleStatus(env)]);
        const [tracks, chapters] = await Promise.all([
          domains(env.DB, settings),
          readChapters(env.DB,nowSec()).catch(error=>{
            // A legacy installation may not have run the additive migration yet.
            if (/no such table: (?:main\.)?chapters/i.test(error.message)) return null;
            throw error;
          })
        ]);
        const requested = url.searchParams.get('chapter');
        const chapter = requested==='all' || chapters?.some(c=>String(c.id)===requested)
          ? requested : String(chapters?.find(c=>c.ended_at==null)?.id ?? '');
        const track = ['reglages','amis'].includes(tab) ? '' : selectedTrack(tracks,url,cookieVal(req,'jb_track'));
        const filter = domainFilter(track,tracks);
        const period = ['principal','analyses'].includes(tab) ? byChapter(filter,chapters,chapter) : filter;
        const query = scopedQuery(env.DB,period);
        const countsPromise = navCounts(query);
        const base = {
          timeZone: installationTimeZone(env),
          timezoneMissing: !String(env.JOBBOT_TIME_ZONE || '').trim(),
          chapters,chapter,season:season(nowSec(),installationTimeZone(env)),
          settings, cap, jobs: [], months, track, stageFilter, countriesSel,
          apps: [], events: [], notifs: [], docs: [], ats: [], calibration: [],
          voice: [], needs: [], driveFolders: installationConfig(env).folders.filter(f => f.id), sheetUrl: installationConfig(env).sheetUrl, driveUrl: installationConfig(env).rootFolder ? 'https://drive.google.com/drive/folders/' + installationConfig(env).rootFolder : '',
          dailyCounts: null, pending: [], journal: [], vapidPublicKey: env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY,
          principal: { interviews: 0, rounds: { 1: 0, 2: 0, 3: 0 }, offers: 0, offerRows: [] },
          daily: { date: todayIso(env), sentToday: 0, answeredToday: 0, jobsToday: 0, manualCount: 0 },
          homeList: url.searchParams.get("list"), upcoming: [], prep: [], page, pages: 1, total: 0, candFunnel: null,
          view: url.searchParams.get('view') || '',
          tracks,
        };
        const day = localDayBounds(Date.now(), installationTimeZone(env));
        const dayStart = day.start;
        if (tab === 'principal') {
          const [intR, prepR, manR, evR, voiceR, dcR, jobsToday] = await Promise.all([
            query(`SELECT ${APP_FULL_LIGHT} FROM selected WHERE status IN ('entretien','acceptee') OR offer_received = 1 OR had_interview = 1 ORDER BY date_found DESC`).all(),
            query('SELECT * FROM interview_prep p WHERE EXISTS (SELECT 1 FROM selected a WHERE a.company=p.company AND a.title=p.title) ORDER BY interview_at ASC').all().catch(() => ({ results: [] })),
            query(`SELECT COUNT(*) AS n FROM selected WHERE ${WAITING_SQL}`).first().catch(() => ({ n: 0 })),
            query('SELECT new_status, COUNT(DISTINCT app_id) AS n FROM application_events WHERE app_id IN (SELECT id FROM selected) AND at >= ? AND at < ? GROUP BY new_status',dayStart,day.end).all().catch(() => ({ results: [] })),
            env.DB.prepare('SELECT * FROM voice_requests ORDER BY at DESC LIMIT 20').all(),
            env.DB.prepare('SELECT * FROM daily_counts WHERE date=?').bind(day.date).all().catch(() => ({ results: [] })),
            env.DB.prepare("SELECT COUNT(*) AS n FROM jobs WHERE created_at >= ? AND created_at < ?").bind(day.start, day.end).first().catch(() => ({ n: 0 })),
          ]);
          const jobsR = jobsToday;
          const apps = (intR.results || []).map(normTrack);
          const evCounts = Object.fromEntries((evR.results || []).map((r) => [r.new_status, r.n]));
          base.apps = apps;
          if(settings.operations_v1){
            const events=(await query(`SELECT h.* FROM interview_attendance h JOIN selected a ON a.id=h.app_id`).all()).results;
            for(const app of apps)app.attendance=events.filter(e=>e.app_id===app.id);
          }
          base.principal = { ...principal(apps), interviews: interviewRows(apps).length };
          // Build 5.11: past interviews never show as upcoming; only future
          // confirmed dates are upcoming; prep sheets follow the same rule.
          const split = splitInterviews(apps, new Date(), installationTimeZone(env));
          base.upcoming = split.upcoming;
          base.pastInterviews = split.past;
          base.undatedInterviews = split.undated;
          base.prep = futurePrep(prepR.results || []);
          // Build 5.11: one reply draft per upcoming interview, created
          // (with the suggested wording) the first time it is seen, plus a
          // notification saying where to edit it. Reloads never duplicate.
          // Build 5.15: drafts, pipeline and pass health load in parallel.
          const [repR, pipe, health] = await Promise.all([
            homeDrafts(env,[...split.upcoming,...split.undated],base.page,base.homeList)
              .catch(() => ({results:[]})),
            pipelineToday(env, todayIso(env)).catch(() => null),
            passHealthToday(env, DEPS).catch(() => []),
          ]);
          base.replies = {};
          for (const r of (repR.results || [])) {
            if (r && r.app_id != null && typeof r.draft === 'string') base.replies[r.app_id] = { id: r.id, draft: r.draft, status: r.status };
          }
          base.voice = voiceR.results || [];
          base.dailyCounts = chapters || tracks.length > 1 ? null : (dcR.results || [])[0] || null;
          // Build 5.12: today's pipeline + pass health on the home page.
          base.pipeline = pipe;
          base.offerQueue=await queueState(env.DB,settings);
          base.reviews=health.filter(x=>x.pass.startsWith('read_')&&x.note);
          if(base.pipeline&&dcR.results?.[0]?.source==='correction:muse')base.pipeline={...pipe,sent:dcR.results[0].sent};
          base.passHealth = health;
          // Daily reports overlap with the event stream and may still describe yesterday.
          const reported = pipe?.date === day.date && !pipe.stale && dcR.results?.[0]?.source!=='correction:muse' ? Number(pipe.sent) || 0 : 0;
          const globalEvents=chapters||tracks.length>1 ? await env.DB.prepare("SELECT COUNT(DISTINCT app_id) n FROM application_events WHERE new_status='envoyé' AND at>=? AND at<?").bind(dayStart,day.end).first() : null;
          const sentToday = Math.max(globalEvents?.n || evCounts['envoyé'] || 0, Number(dcR.results?.[0]?.sent) || 0, reported);
          base.daily = { date: day.date, sentToday, global:!!chapters || tracks.length>1,
            answeredToday: (evCounts['entretien'] || 0) + (evCounts['acceptee'] || 0) + (evCounts['refusé'] || 0),
            jobsToday: chapters || tracks.length > 1 ? null : jobsR?.n || 0, manualCount: manR?.n || 0 };
        } else if (tab === 'candidatures') {
          // Build 5.1: positive responses ONLY (entretien + acceptee), 20 per page.
          const monthsSql = months ? ` AND date_found >= date('now', '-${months} months')` : '';
          const stageSql = (stageFilter === 'entretien' || stageFilter === 'acceptee') ? ` AND status = '${stageFilter}'` : '';
          const where = `WHERE status IN ('entretien','acceptee')${monthsSql}${stageSql}`;
          const [rowsR, totalR, funR] = await Promise.all([
            query(`SELECT ${APP_FULL_LIGHT} FROM selected ${where} ORDER BY date_found DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`).all(),
            query(`SELECT COUNT(*) AS n FROM selected ${where}`).first(),
            query(`SELECT status, COUNT(*) AS n FROM selected WHERE status IN ('entretien','acceptee')${monthsSql} GROUP BY status`).all(),
          ]);
          base.apps = (rowsR.results || []).map(normTrack);
          base.total = totalR?.n || 0;
          base.pages = Math.max(1, Math.ceil(base.total / PAGE_SIZE));
          base.candFunnel = Object.fromEntries((funR.results || []).map((r) => [r.status, r.n]));
        } else if (tab === 'manuels') {
          // Build 5.15 (the owner 10/12): no 1/3/6-month filter here; every
          // waiting manual send is listed, whatever its date.
          const months = 0;
          const monthsSql = months ? ` AND date_found >= date('now', '-${months} months')` : '';
          const where = `WHERE (${WAITING_SQL})${monthsSql}`;
          const [rowsR, totalR] = await Promise.all([
            // Build 5.12: links + retry flag for the action buttons.
            query(`SELECT ${APP_FULL_LIGHT}, letter_link, sheet_id, retry_requested_at, retry_reason FROM selected ${where} ORDER BY date_found DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`).all(),
            query(`SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE ${BULK_RETRY_SQL}) AS retryable FROM selected ${where}`).first(),
          ]);
          base.retryable = totalR?.retryable || 0;
          base.apps = (rowsR.results || []).map(normTrack);
          base.total = totalR?.n || 0;
          base.pages = Math.max(1, Math.ceil(base.total / PAGE_SIZE));
        } else if (tab === 'analyses') {
          const [appsR, atsR, calR] = await Promise.all([
            query(`SELECT ${APP_LIGHT} FROM selected ORDER BY date_found DESC`).all(),
            query('SELECT * FROM ats_scores s WHERE EXISTS (SELECT 1 FROM selected a WHERE a.company=s.company AND a.title=s.title) ORDER BY score DESC').all(),
            query("SELECT *, (tool_score - our_score) AS gap FROM ats_calibration s WHERE EXISTS (SELECT 1 FROM selected a WHERE a.company=s.company AND a.title=s.title) ORDER BY week DESC, our_score DESC").all(),
          ]);
          base.apps = (appsR.results || []).map(normTrack);
          base.ats = atsR.results || [];
          base.calibration = calR.results || [];
        } else if (tab === 'notifications') {
          // Build 5.10: inbox = notifications + messages to Muse (two views
          // of one page). The daily summary moved to the Main page.
          const [notR, voiceR] = await Promise.all([
            env.DB.prepare('SELECT * FROM notifications ORDER BY at DESC LIMIT 100').all(),
            env.DB.prepare('SELECT * FROM voice_requests ORDER BY at DESC LIMIT 50').all().catch(() => ({ results: [] })),
          ]);
          base.notifs = notR.results || [];
          base.voice = voiceR.results || [];
        } else if (tab === 'besoin') {
          const [needR, pendR] = await Promise.all([
            query(`SELECT * FROM need_items WHERE ${needScope} ORDER BY CASE status WHEN 'ouvert' THEN 0 ELSE 1 END, created_at DESC`).all(),
            query(`SELECT * FROM pending_actions WHERE status = 'pending' AND (kind!='account_create' OR expires_at>unixepoch()) AND ${pendingScope} ORDER BY created_at DESC`).all().catch(() => ({ results: [] })),
          ]);
          base.needs = needR.results || [];
          base.pending = pendR.results || [];
          // Build 5.12: names of the applications each question is linked to.
          const ids = new Set();
          for (const n of base.needs) { const l = parseAppIds(n.app_ids); if (Array.isArray(l)) l.forEach((i) => ids.add(i)); }
          base.needApps = {};
          if (ids.size) {
            const list = [...ids].slice(0, 300);
            const ar = await env.DB.prepare('SELECT id, company, title, status, track FROM applications WHERE id IN (SELECT value FROM json_each(?))')
              .bind(JSON.stringify(list)).all();
            for (const a of ar.results || []) base.needApps[a.id] = a;
          }
          const wr = await env.DB.prepare(`SELECT COUNT(*) AS n FROM applications WHERE ${BULK_RETRY_SQL}`).first();
          base.waitingCount = Number(wr && wr.n) || 0;
        }
        if (tab === 'reglages') base.aiUsage=await usageToday(env).catch(()=>null);
        if (tab === 'reglages' && (env.JOBBOT_CV_PROFILES_JSON!==undefined || settings.managed_ai)) {
          const bank=profileBank(env.JOBBOT_CV_PROFILES_JSON);
          const templates=await env.DB.prepare("SELECT label FROM cv_templates WHERE length(trim(cv_text))>0").all().catch(()=>null);
          const labels=new Set(templates?.results.map(row=>row.label));
          base.cvByTrack=Object.fromEntries(tracks.map(track=>{
            const label=bank?.get(track)?.cv;
            return [track,!templates?'Vérification indisponible':labels.has(label)?label:'À configurer avec Muse'];
          }));
        }
        if (tab === 'reglages') base.ratio = await sendRatio(env, todayIso(env)).catch(() => null);
        base.counts = await countsPromise;
        base.google = google0;
        if (tab==='reglages') base.accountEmail=sessionEmail(req);
        base.showTour = AUTHED.get(req)==='browser' &&
          (!settings.tour_done_at || url.searchParams.get('tour')==='1');
        const html = app(tab, base);
        return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': (base.showTour || tab==='amis') ? 'private, no-store' : 'private, max-age=30', 'vary':'Cookie, Authorization',
          ...(track ? {'set-cookie': 'jb_track='+encodeURIComponent(track)+'; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax'} : {}) } });
      }
      if (p === '/offres' && req.method === 'GET') {
        // Build 5.14 (the owner 09/12): the full postings list is gone from
        // the app — too much info for nothing. The Sheet holds every
        // posting, so /offres now sends you there. Interviews stay on the
        // home page, and the home page already has its "Ouvrir le Sheet"
        // button. (The /api/queue JSON feed the passes use is untouched.)
        const sheetUrl = installationConfig(env).sheetUrl;
        return sheetUrl ? Response.redirect(sheetUrl, 302) : json({ error: 'sheet_not_configured' }, 503);
      }
      if (p === '/api/queue' && req.method === 'GET') {
        const rows = await env.DB.prepare("SELECT * FROM jobs WHERE status = 'en file' ORDER BY created_at ASC LIMIT 100").all();
        return json({ jobs: rows.results || [] });
      }
      if (p === '/api/status' && req.method === 'GET') {
        const settings=await getSettings(env);
        const jobs = await env.DB.prepare('SELECT status, COUNT(*) AS count FROM jobs GROUP BY status').all();
        const apps = await env.DB.prepare('SELECT status, COUNT(*) AS count FROM applications GROUP BY status').all();
        const queue = await env.DB.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status = 'en file'").first();
        const cap = await capRow(env);
        const pend = await env.DB.prepare("SELECT COUNT(*) AS count FROM pending_actions WHERE status = 'pending'").first().catch(() => null);
        const gs = await googleStatus(env);
        return json({
          build: BUILD_VERSION,
          operations_revision:settings.operations_v1?'verified-queue-v1':'migration-pending',
          revision: 'ats-review-v1', volume_revision: 'metiers-v1',
          jobs: Object.fromEntries((jobs.results || []).map((r) => [r.status, r.count])),
          applications: normalizedCounts(apps.results||[]),
          offer_queue:await queueState(env.DB,settings), locations:settings.locations,location_summaries:settings.location_summaries,
          queue: queue ? queue.count : 0,
          cap, pending_approvals: pend ? pend.count : 0,
          google_connected: gs.connected, google_configured: gs.configured,
        });
      }
      if (p === '/api/cap' && req.method === 'GET') {
        const c = await capRow(env);
        return json({ cap: c.cap, used: c.used, remaining: Math.max(0, c.cap - c.used) });
      }
      if (p === '/api/jobs.csv' && req.method === 'GET') {
        const rows = await env.DB.prepare('SELECT company, title, location, url, status, posted_at FROM jobs ORDER BY created_at DESC LIMIT 1000').all();
        const csv = ['entreprise,titre,lieu,url,statut,publie'].join(',') + '\n' +
          (rows.results || []).map((j) => [j.company, j.title, j.location, j.url, j.status, j.posted_at].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8' } });
      }
      // ----- build 3 APIs -----
      if(p==='/api/passes/schedule'){
        if(AUTHED.get(req)!=='muse')return json({error:'muse_only'},403);
        const settings=await getSettings(env);
        const time_zone=installationTimeZone(env);
        const plan=passSchedule(settings);
        const times=Object.fromEntries(plan.map(r=>[r.pass,r.requested_time]));
        if(req.method==='GET')return json({time_zone,times,paused:settings.paused,confirmed:settings.confirmed_times,search_paused_until:settings.search_paused_until,search_pause_reason:settings.search_pause_reason});
        if(req.method!=='POST')return json({error:'method'},405);
        const body=await req.json().catch(()=>null);
        if(body?.time_zone!==time_zone||!body.times||Object.keys(body.times).length!==plan.length||
           plan.some(r=>body.times[r.pass]!==r.requested_time))return json({error:'schedule_mismatch'},409);
        // Store what was actually read back. A concurrent edit must stay pending.
        const stamp=nowSec();
        const writes=[['schedule_times',JSON.stringify(times)],['schedule_zone',time_zone],
          ...plan.filter(r=>r.applied).map(r=>[r.applied,r.requested_time])];
        const guard=plan.map(()=>"(COALESCE((SELECT value FROM settings WHERE key=?),?)=?)").join(" AND ");
        const args=plan.flatMap(r=>[r.key,r.requested_time,r.requested_time]);
        const results=await env.DB.batch([...writes.map(([k,v])=>env.DB.prepare(
          "INSERT INTO settings(key,value,updated_at) SELECT ?,?,? WHERE "+guard+
          " ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at"
        ).bind(k,v,stamp,...args)),env.DB.prepare(
          "UPDATE voice_requests SET status='traite',processed_at=?,answer='Horaires vérifiés dans Muse.' WHERE kind='schedule' AND status='nouveau' AND "+guard
        ).bind(stamp,...args)]);
        if(!results[0].meta.changes)return json({error:'schedule_changed'},409);
        return json({ok:true,time_zone,times});
      }
      if (p === '/api/settings' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        return json(await getSettings(env,req));
      }
      if (p === '/api/settings' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        if(body?.location){
          const existing=(await getSettings(env)).locations;
          body.locations=[...existing.filter(x=>x.country!==body.location.country),body.location];
        }
        if(!body||typeof body!=='object'||!encodePrefs(body,KNOWN_COUNTRIES))return json({error:'invalid_preferences'},422);
        if (body.tracks !== undefined && !validTracks(body.tracks)) return json({error:"Domaines invalides"},400);
        if (body.ats_min !== undefined && parseAtsMinimum(body.ats_min) === null) return json({ error: 'invalid_ats_min' }, 400);
        // Build 5.11: validate the merged pass times before saving
        // anything; a rejected change saves nothing and names the rule.
        // The 00:00 and 12:00 reading passes are valid values here.
        if('uncertain_review' in body && (AUTHED.get(req)!=='browser'||typeof body.uncertain_review!=='boolean'))return json({error:'owner_only'},403);
        if(Object.keys(body).some(k=>/^pass_.*_applied$/.test(k)))return json({error:'schedule_confirmation_required'},400);
        if(PASS_TIME_KEYS.some(k=>k in body&&!validTime(body[k])))return json({error:'invalid_time'},400);
        const current = await getSettings(env);
        if(current.managed_ai&&REVIEW_TIME_KEYS.some(k=>k in body))return json({error:'inactive_pass'},400);
        if(['pass_validation_time','pass_ats_time'].some(k=>k in body))return json({error:'merged_into_send_pass'},400);
        const merged = { ...current };
        let timesChanged = false;
        for (const k of PASS_TIME_KEYS) if (body[k] !== undefined && validTime(body[k])) { merged[k] = body[k]; timesChanged = true; }
        // Build 5.12.1: only a pass-time change is validated (a toggle or a
        // name never fails because of an unrelated time).
        const bad = timesChanged ? validatePassTimes(merged) : null;
        if (bad) return json({ error: 'invalid_pass_times', rule: bad.rule, detail: bad.detail }, 400);
        const saved = await setSettings(env, body, callerLabel(env, req),req);
        return json({ ok: true, saved, schedule_pending:timesChanged&&passSchedule(merged).some(r=>r.pending) });
      }
      if (p === '/api/notifications/read' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        await env.DB.prepare('UPDATE notifications SET read = 1 WHERE read = 0').run();
        return json({ ok: true });
      }
      // Build 5.10 (the owner 30/11): he deletes notifications and messages
      // himself, one by one or all at once. « Tout effacer » keeps kind
      // 'besoin' notifications (things he still has to do; bus 2383/2384);
      // those go only with their own delete button. need_items are never touched.
      const delNotif = p.match(/^\/api\/notifications\/(\d+)$/);
      if (delNotif && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const r = await env.DB.prepare('DELETE FROM notifications WHERE id = ?').bind(Number(delNotif[1])).run();
        return r.meta.changes ? json({ ok: true }) : json({ error: 'not_found' }, 404);
      }
      const voiceId = p.match(/^\/api\/voice\/(\d+)$/);
      if (voiceId && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const r = await env.DB.prepare('DELETE FROM voice_requests WHERE id = ?').bind(Number(voiceId[1])).run();
        return r.meta.changes ? json({ ok: true }) : json({ error: 'not_found' }, 404);
      }
      if (p === '/api/inbox' && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const [n, v] = await env.DB.batch([
          env.DB.prepare("DELETE FROM notifications WHERE kind IS NULL OR kind != 'besoin'"),
          env.DB.prepare('DELETE FROM voice_requests'),
        ]);
        await logTool(env, 'inbox', 'clear', 'all notifications + messages', `${n?.meta?.changes ?? 0} notifications, ${v?.meta?.changes ?? 0} messages`);
        return json({ ok: true, notifications: n?.meta?.changes ?? 0, messages: v?.meta?.changes ?? 0 });
      }
      // Build 5.10.2 (the owner 30/11, message 13): « Tout effacer » deleted
      // everything at once; he only wanted the notifications gone. Two
      // separate batch deletes now: notifications (besoin kept) and messages.
      if (p === '/api/notifications' && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const r = await env.DB.prepare("DELETE FROM notifications WHERE kind IS NULL OR kind != 'besoin'").run();
        await logTool(env, 'inbox', 'clear', 'all notifications', `${r?.meta?.changes ?? 0} notifications`);
        return json({ ok: true, notifications: r?.meta?.changes ?? 0 });
      }
      if (p === '/api/voice' && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const r = await env.DB.prepare('DELETE FROM voice_requests').run();
        await logTool(env, 'inbox', 'clear', 'all messages', `${r?.meta?.changes ?? 0} messages`);
        return json({ ok: true, messages: r?.meta?.changes ?? 0 });
      }
      // Build 5.10.3 (the owner 30/11, message 16): clear only the answered
      // need_items; open ones stay untouched.
      if (p === '/api/needs/answered' && req.method === 'DELETE') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const tracks=await domains(env.DB,await getSettings(env));
        const track=url.searchParams.get('track');
        if(track!==null&&!tracks.includes(track))return json({error:'invalid_track'},400);
        if(!track&&tracks.length>1)return json({error:'track_required'},400);
        const query=tracks.length>1 ? scopedQuery(env.DB,domainFilter(track,tracks)) : sql=>env.DB.prepare(sql);
        // Keep shared answers when clearing just one domain, including legacy CSV links.
        const scope=tracks.length>1 ? `AND ${needScope} AND app_ids NOT IN ('','*','[]')
          AND NOT EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(app_ids) THEN app_ids
            WHEN json_valid('['||app_ids||']') THEN '['||app_ids||']' ELSE '[]' END)
            WHERE value IS NULL OR value NOT IN (SELECT id FROM selected))` : '';
        const r = await query(`DELETE FROM need_items WHERE status != 'ouvert' ${scope} AND (COALESCE(kind,'')!='ats_fact' OR NOT EXISTS (SELECT 1 FROM ats_review r,json_each(r.state,'$.waiting') w WHERE json_extract(w.value,'$.need_id')=need_items.id))`).run();
        await logTool(env, 'inbox', 'clear', 'answered need items', `${r?.meta?.changes ?? 0} need items`);
        return json({ ok: true, needs: r?.meta?.changes ?? 0 });
      }
      // Build 5.10: Muse marks a message read ('lu') or processed ('traite'),
      // optionally with a short answer shown under the message. The read
      // time (processed_at) shows as « Lu par Muse ✓ hh:mm ». If the setting
      // notif_ack is on, a « lu » notification + phone push is sent too.
      if (voiceId && req.method === 'PATCH') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const status = String(body.status || '');
        if (!['lu', 'traite'].includes(status)) return json({ error: 'status_must_be_lu_or_traite' }, 400);
        const id = Number(voiceId[1]);
        const prev = await env.DB.prepare('SELECT id, text, status FROM voice_requests WHERE id = ?').bind(id).first();
        if (!prev) return json({ error: 'not_found' }, 404);
        const answer = body.answer != null ? String(body.answer).slice(0, 2000) : null;
        const update = env.DB.prepare('UPDATE voice_requests SET status = ?, processed_at = ?, answer = COALESCE(?, answer) WHERE id = ?')
          .bind(status, nowSec(), answer, id);
        // The ack is sent once only: on the first change away from 'nouveau'
        // (a retry or the later 'traite' never sends a second one). Update and
        // ack notification go in one D1 batch (bus 2383).
        const settings = prev.status === 'nouveau' ? await getSettings(env) : null;
        const ack = !!settings?.notif_ack;
        const short = String(prev.text || '').slice(0, 60) + (String(prev.text || '').length > 60 ? '…' : '');
        if (ack) {
          const museName = settings?.agent_muse_name || 'Muse';
          await env.DB.batch([update, env.DB.prepare('INSERT INTO notifications (kind, text, at, read) VALUES (?, ?, ?, 0)').bind('lu', `${museName} a lu : « ${short} »`, nowSec())]);
          await pushAll(env, 'JobBot', `${museName} a lu : « ${short} »`, '/?tab=notifications&view=messages').catch(() => null);
        } else {
          await update.run();
        }
        return json({ ok: true, status, acked: ack });
      }
      if (p === '/api/push/public-key' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        return json({ public_key: env.VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY });
      }
      if (p === '/api/push/subscribe' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const endpoint = String(body.endpoint || '').trim();
        const keys = body.keys || {};
        const p256dh = String(keys.p256dh || '');
        const authSecret = String(keys.auth || '');
        if (!endpoint.startsWith('https://') || !p256dh || !authSecret) return json({ error: 'endpoint_keys_required' }, 400);
        try {
          if (b64urlDec(p256dh).length !== 65 || b64urlDec(authSecret).length !== 16) return json({ error: 'bad_keys' }, 400);
        } catch { return json({ error: 'bad_keys' }, 400); }
        await env.DB.prepare('INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at')
          .bind(endpoint, p256dh, authSecret, nowSec()).run();
        return json({ ok: true });
      }
      if (p === '/api/push/send' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const title = String(body.title || 'JobBot').slice(0, 100);
        const text = String(body.body || body.text || '').slice(0, 500);
        const url = String(body.url || '/').slice(0, 500);
        if (!text) return json({ error: 'body_required' }, 400);
        const { sent, failed, removed } = await pushAll(env, title, text, url);
        await logTool(env, 'push_send', 'send', `${title} / ${text.slice(0, 80)}`, `sent ${sent}, failed ${failed}`);
        return json({ ok: true, sent, failed, removed });
      }
      if (p === '/api/documents' && req.method === 'POST') {
        // Registers a document already on Drive (the Worker has no Google
        // credentials to upload itself). Deposit the file in the Drive
        // folder first; it is then listed here with its link.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const name = String(body.name || '').trim();
        const type = String(body.type || 'Autre');
        if (!name) return json({ error: 'name_required' }, 400);
        let driveId = String(body.drive_id || '').trim();
        const m = driveId.match(/\/d\/([A-Za-z0-9_-]+)/) || driveId.match(/([A-Za-z0-9_-]{20,})/);
        if (m) driveId = m[1];
        const r = await env.DB.prepare(
          'INSERT INTO documents (name, type, drive_id, drive_url, uploaded_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(name, type, driveId || null, driveId ? `https://drive.google.com/file/d/${driveId}/view` : null, nowSec()).run();
        return json({ ok: true, id: r.meta.last_row_id });
      }
      if (p === '/api/drive/upload' && req.method === 'POST') {
        // Build 5.4: the app uploads the file itself with its own Google
        // grant (drive.file scope can create files), so the file is visible
        // to the app afterwards via /api/drive/files. Before 5.4 a file had
        // to come through the Drive picker or another grant, and the app
        // could record the link but not open it (test 29/11: files:[]).
        // The caller is the user tapping Upload in the app (their tap is
        // consent for that file) or Muse under the blanket consent toggle.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const name = String(body.name || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 200);
        if (!name) return json({ error: 'name_required' }, 400);
        const b64 = String(body.content_base64 || '');
        if (!b64) return json({ error: 'content_base64_required' }, 400);
        let bytes;
        try { bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); }
        catch { return json({ error: 'bad_base64' }, 400); }
        if (bytes.length === 0) return json({ error: 'empty_file' }, 400);
        if (bytes.length > 5 * 1024 * 1024) return json({ error: 'file_too_large', max_bytes: 5 * 1024 * 1024 }, 400);
        const mimeType = String(body.mimeType || 'application/octet-stream').slice(0, 100);
        const folder = String(body.folder || '').trim() || installationConfig(env).rootFolder;
        const up = await driveUpload(env, { name, mimeType, bytes, folderId: folder });
        if (up.error) return json({ error: up.error, status: up.status || null }, 503);
        const driveUrl = up.webViewLink || `https://drive.google.com/file/d/${up.id}/view`;
        const r = await env.DB.prepare(
          'INSERT INTO documents (name, type, drive_id, drive_url, uploaded_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(name, String(body.type || 'Autre'), up.id, driveUrl, nowSec()).run();
        await logTool(env, 'drive_upload', 'upload', `${name} -> Drive ${up.id}`, 'registered');
        return json({ ok: true, id: r.meta.last_row_id, drive_id: up.id, drive_url: driveUrl });
      }
      if (p === '/api/voice' && req.method === 'POST') {
        // Point 11: voice request stored in D1; Muse syncs it to the Drive
        // Sheet "Historique vocal JobBot" at the fixed processing hours.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const text = String(body.text || '').trim();
        if (!text) return json({ error: 'text_required' }, 400);
        const kind = /reglage|pays|quota|jauge|pause/i.test(text) ? 'reglage' : 'question';
        const r = await env.DB.prepare(
          'INSERT INTO voice_requests (text, kind, status, at) VALUES (?, ?, ?, ?)'
        ).bind(text, kind, 'nouveau', nowSec()).run();
        return json({ ok: true, id: r.meta.last_row_id, sheet: installationConfig(env).voiceSheet || null });
      }
      if (p === '/api/voice' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const rows = await env.DB.prepare("SELECT * FROM voice_requests WHERE status = 'nouveau' ORDER BY at ASC").all();
        return json({ voice: rows.results || [] });
      }
      if (p === '/api/voice.csv' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const rows = await env.DB.prepare('SELECT * FROM voice_requests ORDER BY at ASC').all();
        const csv = 'date,heure,origine,demande, reponse,statut\n' + (rows.results || []).map((v) => {
          const d = new Date(v.at * 1000);
          const date = d.toLocaleDateString('fr-CA', { timeZone: installationTimeZone(env) });
          const time = d.toLocaleTimeString('fr-CA', { timeZone: installationTimeZone(env), hour: '2-digit', minute: '2-digit' });
          return [date, time, 'appli', v.text, v.answer || '', v.status].map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',');
        }).join('\n');
        return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8' } });
      }
      // Build 5.15 (the owner 10/12): a small X abandons an open question.
      // Nothing is relaunched: the linked applications keep waiting.
      const factReply=p.match(/^\/api\/need\/(\d+)\/(reply|action|abandon)$/);
      if (factReply && req.method==='POST') {
        const item=await env.DB.prepare('SELECT kind FROM need_items WHERE id=?').bind(Number(factReply[1])).first();
        if(item?.kind==='employer_review'){
          if(AUTHED.get(req)!=='browser'||factReply[2]==='action')return json({error:'owner_only'},403);
          const choice=factReply[2]==='abandon'?'non':String((await req.json().catch(()=>null))?.answer||'').trim().toLowerCase();
          return await decideEmployer(env.DB,Number(factReply[1]),choice,nowSec());
        }
        if(item?.kind==='ats_fact'){
          if(AUTHED.get(req)!=='browser'||factReply[2]==='action')return json({error:'owner_only'},403);
          if(factReply[2]==='reply'){
            const value=await req.clone().json().catch(()=>null);
            if(!/^(oui|non)$/i.test(String(value?.answer||'').trim()))return json({error:'oui_ou_non'},400);
          }
        }
      }
      const needAb = p.match(/^\/api\/need\/(\d+)\/abandon$/);
      if (needAb && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const r = await env.DB.prepare(
          "UPDATE need_items SET status = 'abandonne', answer = ?, answered_at = ? WHERE id = ? AND status = 'ouvert'"
        ).bind('Abandonnée par l’utilisateur', nowSec(), Number(needAb[1])).run();
        if (!r.meta.changes) return json({ error: 'not_found_or_closed' }, 404);
        await logTool(env, 'need', 'abandon', `question ${Number(needAb[1])}`, 'abandonnée').catch(() => null);
        return json({ ok: true });
      }
      const need = p.match(/^\/api\/need\/(\d+)\/reply$/);
      if (need && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const answer = String(body.answer || '').trim();
        if (!answer) return json({ error: 'answer_required' }, 400);
        const r = await env.DB.prepare(
          "UPDATE need_items SET status = 'repondu', answer = ?, answered_at = ? WHERE id = ? AND status = 'ouvert'"
        ).bind(answer, nowSec(), Number(need[1])).run();
        if (!r.meta.changes) return json({ error: 'not_found_or_closed' }, 404);
        // Build 5.12 (the owner 03/12): a question linked to applications
        // queues every linked application for the next send pass once
        // answered ('*' = every application waiting to be sent).
        let queued = 0;
        const linked = await env.DB.prepare('SELECT app_ids FROM need_items WHERE id = ?').bind(Number(need[1])).first().catch(() => null);
        const ids = parseAppIds(linked && linked.app_ids);
        const now = nowSec();
        const reason = `réponse à la question ${Number(need[1])}`;
        if (ids === '*') {
          const q = await env.DB.prepare(`UPDATE applications SET retry_requested_at = ?, retry_reason = ?, updated_at = ? WHERE ${BULK_RETRY_SQL}`).bind(now, reason, now).run();
          queued = q.meta.changes || 0;
        } else if (ids.length) {
          const q = await env.DB.prepare(`UPDATE applications SET retry_requested_at = ?, retry_reason = ?, updated_at = ? WHERE id IN (${ids.map(() => '?').join(',')}) AND ${BULK_RETRY_SQL}`) /* 5.12.1: same rule as '*' (Muse review 2497) */.bind(now, reason, now, ...ids).run();
          queued = q.meta.changes || 0;
        }
        return json({ ok: true, queued });
      }
      if (p === '/api/applications' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const status = url.searchParams.get('status') || '';
        // Build 5.1: paginated, light columns (no mandate_text, no notes).
        // Default 20 per page, max 50. No more 500-row dumps.
        const limit=Number(url.searchParams.get('limit')??10),offset=Number(url.searchParams.get('offset')??0);
        if(!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(offset)||offset<0)return json({error:'invalid_page'},400);
        const name = url.searchParams.get('track');
        let filter = name ? domainFilter(name,await domains(env.DB,await getSettings(env))) : {sql:'1',args:[]};
        const period = url.searchParams.get('chapter');
        if (period && period!=='all') {
          const chapters=await readChapters(env.DB,nowSec());
          if (!chapters.some(c=>String(c.id)===period)) return json({error:'Période inconnue.'},400);
          filter=byChapter(filter,chapters,period);
        }
        const checks=(await getSettings(env)).operations_v1?
          ',(SELECT verified_open_at FROM offer_checks WHERE app_id=applications.id) verified_open_at,(SELECT block_reason FROM offer_checks WHERE app_id=applications.id) block_reason':'';
        const rows = await env.DB.prepare(`SELECT ${APP_LIGHT}${checks} FROM applications WHERE ${filter.sql}${status ? ' AND status = ?' : ''} ORDER BY date_found DESC,id DESC LIMIT ? OFFSET ?`)
          .bind(...filter.args,...(status ? [status] : []),limit+1,offset).all();
        return byteJson({applications:rows.results.slice(0,limit),limit,offset,next_offset:rows.results.length>limit?offset+limit:null});
      }
      if (p === '/api/interviews' && req.method === 'GET') {
        // Build 5.3: interviews = entretien + acceptee + refused rows that
        // had an interview (had_interview = 1: historical examples).
        // Light rows, with upcoming dates and company summaries.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const paged=(AUTHED.get(req)!=='browser'&&(await getSettings(env)).operations_v1)||url.searchParams.has('limit')||url.searchParams.has('offset');
        const limit=Number(url.searchParams.get('limit')??3),offset=Number(url.searchParams.get('offset')??0);
        if(!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(offset)||offset<0)
          return json({error:'invalid_page'},400);
        const page=q=>paged?env.DB.prepare(q+' LIMIT ? OFFSET ?').bind(limit+1,offset).all():env.DB.prepare(q).all();
        const rows = await page(`SELECT ${APP_FULL_LIGHT} FROM applications WHERE status IN ('entretien','acceptee') OR had_interview = 1 ORDER BY interview_at ASC, date_found DESC, id ASC`);
        const prep = await page('SELECT * FROM interview_prep ORDER BY interview_at ASC, rowid ASC');
        const take=arr=>paged?arr.slice(0,limit):arr;
        const apps=take(rows.results || []).map(normTrack);
        const data={interviews:apps,upcoming:upcomingInterviews(apps,new Date(),installationTimeZone(env)),prep:take(prep.results||[])};
        if(paged)data.next_offset=Math.max(rows.results.length,prep.results.length)>limit?offset+limit:null;
        // A fixed byte buffer lets Workers calculate the UTF-8 length without manual Content-Length.
        return new Response(new TextEncoder().encode(JSON.stringify(data)),{headers:{
          'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, no-transform'}});

      }
      // Build 5.11: reply drafts for interviews. the owner writes and corrects
      // the draft in the app; status 'à envoyer' tells Muse's next pass to
      // send it, and the pass marks it 'envoyé' afterwards.
      if (p === '/api/interview-replies' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const status = url.searchParams.get('status') || '';
        const rows = status
          ? await env.DB.prepare('SELECT * FROM interview_replies WHERE status = ? ORDER BY interview_at ASC').bind(status).all()
          : await env.DB.prepare('SELECT * FROM interview_replies ORDER BY interview_at ASC').all();
        return json({ replies: rows.results || [] });
      }
      if (p === '/api/interview-replies' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const appId = Number(body.app_id);
        const draft = String(body.draft || '').trim();
        if (!appId) return json({ error: 'app_id_required' }, 400);
        if (!draft) return json({ error: 'draft_required' }, 400);
        if (draft.length > 2000) return json({ error: 'draft_too_long' }, 400);
        const row = await env.DB.prepare('SELECT id, company, title, interview_at FROM applications WHERE id = ?').bind(appId).first();
        if (!row) return json({ error: 'app_not_found' }, 404);
        const status = body.request_send ? 'à envoyer' : 'brouillon';
        const r = await env.DB.prepare(
          `INSERT INTO interview_replies (app_id, company, title, interview_at, draft, status, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(app_id) DO UPDATE SET draft = excluded.draft, status = excluded.status, updated_at = excluded.updated_at`
        ).bind(appId, row.company, row.title, row.interview_at || null, draft, status, nowSec()).run();
        return json({ ok: true, id: r.meta.last_row_id || null, status });
      }
      // Build 5.13: interview actions (the owner 03/12, app messages 29-31).
      // Dismiss an upcoming interview (X button): it disappears from every
      // interview list; the application row and the Sheet row stay untouched,
      // so a pass can bring it back if the Sheet still says 'entretien'.
      // Mail flags hide the reply-draft box for that interview: accepted on
      // the calendar (set by the noon pass) or paused for now by the owner.
      const interviewAct = p.match(/^\/api\/interviews\/(\d+)\/(dismiss|mail)$/);
      if (interviewAct && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const id = Number(interviewAct[1]);
        const row = await env.DB.prepare('SELECT id FROM applications WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'app_not_found' }, 404);
        const b = await req.json().catch(() => ({}));
        if (interviewAct[2] === 'dismiss') {
          const dismissed = b.dismissed === undefined ? 1 : (b.dismissed ? 1 : 0);
          await env.DB.prepare('UPDATE applications SET interview_dismissed = ?, updated_at = ? WHERE id = ?').bind(dismissed, nowSec(), id).run();
          return json({ ok: true, id, dismissed });
        }
        const sets = [], args = [];
        if (b.calendar_accepted !== undefined) { sets.push('interview_calendar_accepted = ?'); args.push(b.calendar_accepted ? 1 : 0); }
        if (b.mail_paused !== undefined) { sets.push('interview_mail_paused = ?'); args.push(b.mail_paused ? 1 : 0); }
        if (!sets.length) return json({ error: 'no_flag_given' }, 400);
        sets.push('updated_at = ?'); args.push(nowSec());
        await env.DB.prepare(`UPDATE applications SET ${sets.join(', ')} WHERE id = ?`).bind(...args, id).run();
        const cur = await env.DB.prepare('SELECT interview_calendar_accepted, interview_mail_paused FROM applications WHERE id = ?').bind(id).first();
        return json({ ok: true, id, calendar_accepted: cur?.interview_calendar_accepted ? 1 : 0, mail_paused: cur?.interview_mail_paused ? 1 : 0 });
      }
      // Build 5.10.4: ATS check for the send pass — same scorer as record,
      // no write. The 10h pass must call this BEFORE submitting and skip
      // (mark 'réécriture muse' + note the missing skills) when the score
      // is below the minimum. Build 5.10.6 (DECISION 2417, ACKed 2418):
      // enforcement lives ONLY here, at the submission step — /record
      // always inserts, so a real submission is never lost from the tracker.
      if (['/api/ats/setup','/api/ats/edits','/api/ats/queue','/api/ats/usage'].includes(p)) {
        return await atsRoute(req,env,AUTHED.get(req),{getSettings,installationCvText});
      }
      if (p === '/api/ats/score' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const cvText = await installationCvText(env, body.cv);
        const { ats_min: minimum } = await getSettings(env);
        if (!cvText) return json({ error: 'cv_template_not_configured', score: null, minimum, below_minimum: true }, 422);
        const ats = scoreAts({ title: String(body.title || ''), mandate: String(body.mandate_text || ''), cvText, company: String(body.company || ''), place: String(body.place || ''), minimum });
        return json({ score: ats.score, raw_score: ats.raw, minimum, below_minimum: ats.score == null || atsBelowMinimum(ats.score, minimum), covered: ats.covered, missing: ats.missing, note: ats.note });
      }
      if (p === '/api/applications/record' && req.method === 'POST') {
        // Per-application storage (bus 2216/2218): link to the CV sent + a
        // copy of the mandate, so the ATS score is reproducible.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const company = String(body.company || '').trim();
        const title = String(body.title || '').trim();
        if (!company || !title) return json({ error: 'company_and_title_required' }, 400);
        const cv = String(body.cv || '');
        const cvText = await installationCvText(env, cv);
        const ats = scoreAts({ title, mandate: body.mandate_text || '', cvText, company, place: String(body.place || '') });
        const detail = ats.score == null ? null
          : 'Couvert : ' + ats.covered.join(', ') + (ats.missing.length ? ' ; Manquant : ' + ats.missing.join(', ') : '');
        // Build 5.10.6 (DECISION 2417 1a-1d, ACKed 2418): /record always
        // inserts, no 409. The 409 only fired when the /ats/score
        // pre-check had been skipped — exactly the case where losing the
        // row is worst (a real submission vanishing from the tracker).
        // Enforcement lives at the submission step only (/ats/score
        // pre-check, unchanged). The response returns below_minimum so
        // callers can see it; the badge already renders from the stored
        // score ('ATS N · sous le minimum' for any stored score < 70),
        // so a below-minimum row recorded from a manual send is visible,
        // not lost. No schema change.
        const r = await env.DB.prepare(
          `INSERT INTO applications (track, date_found, company, title, place, country, mode, status, source, cv, cv_link, chance, response_date, notes, offer_url, mandate_text, ats_score, ats_detail, ats_source, interview_round, offer_received, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'envoyé', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'app', NULL, 0, ?)`
        ).bind(
          String(body.track || '').trim().slice(0,80) || (await domains(env.DB, await getSettings(env)))[0] || '',
          todayIso(env), company, title,
          String(body.place || ''), String(body.country || ''), String(body.mode || ''),
          String(body.source || ''), cv, String(body.cv_link || ''), String(body.chance || '').trim().toLowerCase(),
          null, '', String(body.offer_url || ''), String(body.mandate_text || ''),
          ats.score, detail, nowSec(),
        ).run();
        await env.DB.prepare('INSERT INTO application_events (app_id, old_status, new_status, at) VALUES (?, NULL, ?, ?)')
          .bind(r.meta.last_row_id, 'envoyé', nowSec()).run();
        return json({ ok: true, id: r.meta.last_row_id, ats_score: ats.score, ats_detail: detail, below_minimum: atsBelowMinimum(ats.score) });
      }
      if (p === '/api/fetch' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = req.headers.get('content-type')?.includes('application/json') ? await req.json() : Object.fromEntries(new URLSearchParams(await req.text()));
        const board = String(body.board || '').toLowerCase();
        const token = String(body.token || '').trim();
        if (!FETCHERS[board] || !token) return json({ error: 'bad_board_or_token' }, 400);
        const list = await FETCHERS[board](token);
        const out = await insertJobs(env, board, token, list);
        return json({ board, fetched: list.length, ...out });
      }
      const claim = p.match(/^\/api\/jobs\/(\d+)\/claim$/);
      if (claim && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const settings = await getSettings(env);
        if (settings.paused) return json({ error: 'paused' }, 409);
        if(settings.operations_v1)return json({error:'use_verified_queue'},409);
        // Legacy jobs lack both track and country and cannot consume a scoped reservation.
        if(settings.application_plan)return json({error:'use_scoped_apply_queue'},409);
        const body = await req.json().catch(() => ({}));
        const by = String(body.claimed_by || 'muse');
        const cap = settings.daily_cap;
        const now = nowSec();
        const day = localDayBounds(now * 1000, installationTimeZone(env));
        // Atomic claim (§15) + cap enforced in the same UPDATE.
        // Cap counts today's 'envoye' + 'pris en charge', local day (UTC-5).
        const sharedQuota = await applySchemaReady(env);
        const quotaSql = sharedQuota ? APPLY_QUOTA_SQL : "(SELECT COUNT(*) FROM jobs WHERE status IN ('envoye','pris en charge') AND updated_at >= ? AND updated_at < ?)";
        const quotaArgs = sharedQuota ? applyQuotaArgs(day,now) : [day.start,day.end];
        const res = await env.DB.prepare(
          "UPDATE jobs SET status = 'pris en charge', claimed_by = ?, claimed_at = ?, updated_at = ? WHERE id = ? AND status = 'en file' AND "+quotaSql+" < ?"
        ).bind(by, now, now, Number(claim[1]), ...quotaArgs, cap).run();
        if (!res.meta.changes) {
          const row = await env.DB.prepare('SELECT status FROM jobs WHERE id = ?').bind(Number(claim[1])).first();
          if (!row || row.status !== 'en file') return json({ error: 'not_claimable' }, 409);
          return json({ error: 'cap_reached' }, 409);
        }
        return json({ ok: true, lease_seconds: LEASE_SECONDS });
      }
      // Allowed transitions (review 2155): nouveau->en file|doublon,
      // en file->nouveau, pris en charge->envoye|manuel|echec.
      // 'pris en charge' is set only by the atomic claim endpoint.
      const TRANSITIONS = { 'nouveau': ['en file', 'doublon'], 'en file': ['nouveau'], 'pris en charge': ['envoye', 'manuel', 'echec'] };
      const st = p.match(/^\/api\/jobs\/(\d+)\/status$/);
      if (st && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const row = await env.DB.prepare('SELECT status FROM jobs WHERE id = ?').bind(Number(st[1])).first();
        if (!row) return json({ error: 'not_found' }, 404);
        if (!(TRANSITIONS[row.status] || []).includes(body.status)) return json({ error: 'invalid_transition', from: row.status, to: body.status }, 409);
        const sets = ['status = ?', 'updated_at = ?'];
        const vals = [body.status, nowSec()];
        if (body.submit_started_at) { sets.push('submit_started_at = ?'); vals.push(Number(body.submit_started_at)); }
        if (body.note !== undefined) { sets.push('note = ?'); vals.push(String(body.note)); }
        if (body.status === 'en file') { sets.push('claimed_by = NULL', 'claimed_at = NULL'); }
        const upd = await env.DB.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ? AND status = ?`).bind(...vals, Number(st[1]), row.status).run();
        if (!upd.meta.changes) return json({ error: 'invalid_transition' }, 409);
        return json({ ok: true });
      }
      const exp = p.match(/^\/api\/jobs\/(\d+)\/lease-expired$/);
      if (exp && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const row = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(Number(exp[1])).first();
        if (!row) return json({ error: 'not_found' }, 404);
        if (row.status !== 'pris en charge') return json({ error: 'not_claimable' }, 409);
        if (!row.claimed_at || row.claimed_at > nowSec() - LEASE_SECONDS) return json({ error: 'lease_active' }, 409);
        const d = leaseExpiryDecision({ submitStartedAt: row.submit_started_at, evidence: body.evidence || 'none', requeueCount: row.requeue_count });
        const upd = await env.DB.prepare(
          "UPDATE jobs SET status = ?, requeue_count = ?, claimed_by = NULL, claimed_at = NULL, updated_at = ? WHERE id = ? AND status = 'pris en charge' AND claimed_at <= ?"
        ).bind(d.status, d.requeue ? row.requeue_count + 1 : row.requeue_count, nowSec(), Number(exp[1]), nowSec() - LEASE_SECONDS).run();
        if (!upd.meta.changes) return json({ error: 'not_claimable' }, 409);
        return json({ ok: true, ...d });
      }
      // ----- build 5: daily counts, pending approvals, sender/uploader -----
      if (p === '/api/daily-counts' && req.method === 'GET') {
        const rows = await env.DB.prepare('SELECT * FROM daily_counts ORDER BY date DESC LIMIT 30').all().catch(() => ({ results: [] }));
        return json({ counts: rows.results || [] });
      }
      if (p === '/api/daily-counts' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const date = String(body.date || todayIso(env));
        if (![body.sent,body.manual].every(n=>n==null || (Number.isSafeInteger(Number(n)) && Number(n)>=0)))
          return json({error:'invalid_counts'},400);
        if(body.correct===true){
          if(AUTHED.get(req)!=='muse')return json({error:'muse_only'},403);
          if(!Number.isSafeInteger(body.sent)||typeof body.reason!=='string'||!body.reason.trim()||
             !/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:'correction_reason_and_count_required'},400);
          const stamp=nowSec();
          const result=await env.DB.batch([
            env.DB.prepare(`INSERT INTO tool_journal(tool,action,detail,result,at,synced)
              SELECT 'daily_counts','correct',? || ' · ' || sent || ' → ' || ?,?, ?,0 FROM daily_counts WHERE date=?`)
              .bind(date,body.sent,body.reason.trim().slice(0,300),stamp,date),
            env.DB.prepare("UPDATE daily_counts SET sent=?,manual=COALESCE(?,manual),source='correction:muse',updated_at=? WHERE date=?")
              .bind(body.sent,body.manual??null,stamp,date)]);
          if(!result[1].meta.changes)return json({error:'day_not_found'},404);
        }else{
          await env.DB.prepare(`INSERT INTO daily_counts(date,sent,manual,source,updated_at) VALUES(?,?,?,?,?)
            ON CONFLICT(date) DO UPDATE SET sent=MAX(daily_counts.sent,excluded.sent),
            manual=COALESCE(?,daily_counts.manual),source=CASE WHEN excluded.sent>daily_counts.sent THEN excluded.source
            ELSE daily_counts.source END,updated_at=excluded.updated_at`)
            .bind(date,Number(body.sent)||0,Number(body.manual)||0,body.source==='correction:muse'?'sheet':String(body.source||'sheet'),nowSec(),body.manual??null).run();
        }
        return json({ ok: true, date });
      }
      if (p === '/api/pending-actions' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const rows = await env.DB.prepare("SELECT * FROM pending_actions WHERE status = 'pending' ORDER BY created_at DESC").all().catch(() => ({ results: [] }));
        return json({ pending: rows.results || [] });
      }
      if (p === '/api/pending-actions' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const kind = String(body.kind || 'action');
        const account=kind==='account_create'?accountRequest(body.payload):null;
        if(kind==='account_create'&&AUTHED.get(req)!=='muse')return json({error:'muse_only'},403);
        if(kind==='account_create'&&!account)return json({error:'invalid_site_or_email'},400);
        const preview=account?`Créer un compte sur ${account.site} avec ${account.email} ? Accord valable pour ce site et cette adresse uniquement.`:String(body.preview || '').slice(0,1000);
        const payload=JSON.stringify(account||body.payload||{kind,preview});
        if (!preview) return json({ error: 'preview_required' }, 400);
        // Build 5.4 blanket consent: the user ticked "allow all Gmail sends
        // and document uploads" in Settings. A gmail_send action is then
        // approved at creation, no tap per send. The action is still
        // recorded with its exact preview and hash, and /api/send still
        // checks the hash, so a changed payload still needs a new action.
        // Every other kind still waits for a tap.
        const settings = await getSettings(env).catch(() => null);
        const auto = settings?.blanket_consent === true && kind === 'gmail_send';
        const status = auto ? 'approved' : 'pending';
        const r = await env.DB.prepare(
          'INSERT INTO pending_actions (kind, preview, payload_hash, payload, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).bind(kind, preview, simpleHash(payload), payload, status, nowSec(), nowSec() + 24 * 3600).run();
        if (auto) {
          await env.DB.prepare("UPDATE pending_actions SET decided_at = ? WHERE id = ?").bind(nowSec(), r.meta.last_row_id).run();
          await logTool(env, 'approval', 'approved (blanket consent)', `pending_action ${r.meta.last_row_id} (${kind})`, 'approved');
        }
        return json({ ok: true, id: r.meta.last_row_id, expires_in_hours: 24, auto_approved: auto });
      }
      const grant=p.match(/^\/api\/pending-actions\/(\d+)\/consume$/);
      if(grant&&req.method==='POST'){
        if(AUTHED.get(req)!=='muse')return json({error:'muse_only'},403);
        const account=accountRequest(await req.json().catch(()=>null));
        if(!account)return json({error:'invalid_site_or_email'},400);
        const now=nowSec();
        const result=await env.DB.prepare(`UPDATE pending_actions SET status='consumed'
          WHERE id=? AND kind='account_create' AND status='approved' AND expires_at>?
          AND payload=?`).bind(Number(grant[1]),now,JSON.stringify(account)).run();
        return result.meta.changes?json({ok:true,...account}):json({error:'no_matching_approval'},409);
      }
      const dec = p.match(/^\/api\/pending-actions\/(\d+)\/decision$/);
      if (dec && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const decision = body.decision === 'approved' ? 'approved' : 'refused';
        const row = await env.DB.prepare('SELECT * FROM pending_actions WHERE id = ?').bind(Number(dec[1])).first().catch(() => null);
        if (!row) return json({ error: 'not_found' }, 404);
        if(row.kind==='account_create'&&AUTHED.get(req)!=='browser')return json({error:'owner_only'},403);
        if (row.status !== 'pending') return json({ error: 'already_decided', status: row.status }, 409);
        if (row.expires_at && row.expires_at < nowSec()) {
          await env.DB.prepare("UPDATE pending_actions SET status = 'expired' WHERE id = ?").bind(Number(dec[1])).run();
          return json({ error: 'expired' }, 409);
        }
        const changed=await env.DB.prepare("UPDATE pending_actions SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
          .bind(decision, nowSec(), Number(dec[1])).run();
        if(!changed.meta.changes)return json({error:'already_decided'},409);
        await logTool(env, 'approval', decision, `pending_action ${dec[1]} (${row.kind})`, decision);
        return json({ ok: true, decision });
      }
      const nact = p.match(/^\/api\/need\/(\d+)\/action$/);
      if (nact && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const answer = String(body.answer || '').trim();
        if (!answer) return json({ error: 'answer_required' }, 400);
        const action = String(body.action || 'done');
        const r = await env.DB.prepare(
          "UPDATE need_items SET status = 'repondu', answer = ?, answered_at = ? WHERE id = ? AND status = 'ouvert'"
        ).bind(`[${action}] ${answer}`, nowSec(), Number(nact[1])).run();
        if (!r.meta.changes) return json({ error: 'not_found_or_closed' }, 404);
        return json({ ok: true });
      }
      if (p === '/api/send/status' && req.method === 'GET') {
        const connected = Boolean(await googleAccessToken(env).catch(() => null));
        const gs = await googleStatus(env);
        return json({ google_connected: connected,
          google_configured: gs.configured,
          setup: connected ? null : (gs.configured
            ? 'Google is configured but not connected yet: use Connect Google in Settings, sign in with your authorized Google account and review the requested scopes.'
            : 'Grant Google access once: ' + GOOGLE_SETUP_STEPS.join(' ')) });
      }
      // ----- build 5.2: Google sign-in (OAuth grant for Gmail send + Drive read) -----
      if (p === '/api/google/status' && req.method === 'GET') {
        return json(await googleStatus(env));
      }
      if (p === '/api/google/auth' && req.method === 'GET') {
        // Starts the OAuth grant. Needs GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET
        // as Worker secrets first; without them the button shows the setup
        // steps instead of a dead redirect.
        const gs = await googleStatus(env);
        if (!gs.oauth_ready && AUTHED.get(req)==='browser') return new Response('Demande à Muse de terminer la configuration de ton compte Google.', {status:503,headers:{'content-type':'text/plain; charset=utf-8'}});
        if (!gs.oauth_ready) return json({ error: 'google_oauth_not_configured', setup: GOOGLE_SETUP_STEPS }, 503);
        const origin = new URL(req.url).origin;
        const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
        await env.DB.prepare('INSERT INTO oauth_state (state, created_at) VALUES (?, ?)').bind(state, nowSec()).run();
        const params = new URLSearchParams({
          ...(sessionEmail(req) ? {login_hint:sessionEmail(req)} : {}),
          client_id: env.GOOGLE_CLIENT_ID,
          redirect_uri: `${origin}/api/google/callback`,
          response_type: 'code',
          scope: googleScopes(env).join(' '),
          access_type: 'offline', prompt: 'consent', state,
        });
        return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
      }
      if (p === '/api/google/callback' && req.method === 'GET') {
        // An authenticated owner returns from Google. Never persist an unencrypted refresh token.
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');
        const err = url.searchParams.get('error');
        const page = (title, body) => new Response(
          `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>JobBot — Google</title><body style="background:#0b0d10;color:#e6e8eb;font-family:system-ui;padding:24px"><h1>${title}</h1><p>${body}</p><p><a href="/" style="color:#4f8cff">Retour à JobBot</a></p>`,
          { headers: { 'content-type': 'text/html; charset=utf-8' } });
        if (err) return page('Ton compte Google', 'Tu as annulé la demande. Tu peux reprendre dans Réglages.');
        if (!code || !state) return page('Ton compte Google', 'Google n’a pas pu terminer la connexion. Réessaie dans Réglages.');
        if (!tokenEncryptionReady(env)) return page('Ton compte Google', 'Demande à Muse de terminer la configuration de ton compte Google.');
        const row = await env.DB.prepare('DELETE FROM oauth_state WHERE state = ? AND created_at > ? RETURNING state').bind(state, nowSec() - 600).first().catch(() => null);
        if (!row) return page('Ton compte Google', 'Ce lien a expiré ou a déjà servi. Recommence dans Réglages.');
        const origin = new URL(req.url).origin;
        const r = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: `${origin}/api/google/callback` }),
        });
        if (!r.ok) return page('Ton compte Google', 'Google n’a pas pu terminer la connexion. Réessaie dans Réglages.');
        const d = await r.json();
        if (!d.refresh_token) return page('Ton compte Google', 'Google n’a pas pu terminer la connexion. Réessaie dans Réglages.');
        const sealed = await sealRefreshToken(env, d.refresh_token);
        await env.DB.prepare('INSERT INTO google_auth (refresh_token, staged_at, moved_to_secret) VALUES (?, ?, 0)').bind(sealed, nowSec()).run();
        return page('Ton compte Google', '✓ Google connecté. Tu peux retirer cette autorisation dans Réglages.');
      }
      if (p === '/api/send' && req.method === 'POST') {
        // Direct send via the app's own Google grant. Requires an approved
        // pending action whose payload hash matches this exact send.
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const pendingId = Number(body.pending_id);
        const to = String(body.to || '').trim();
        const subject = String(body.subject || '').trim();
        const text = String(body.body || '');
        if (!pendingId || !to || !subject || !text) return json({ error: 'pending_id_to_subject_body_required' }, 400);
        const row = await env.DB.prepare('SELECT * FROM pending_actions WHERE id = ?').bind(pendingId).first().catch(() => null);
        if (!row) return json({ error: 'pending_not_found' }, 404);
        if(row.kind==='account_create')return json({error:'wrong_action'},409);
        if (row.status !== 'approved') return json({ error: 'not_approved', status: row.status }, 409);
        if (row.expires_at && row.expires_at < nowSec()) return json({ error: 'expired' }, 409);
        const payload = JSON.stringify({ kind: 'gmail_send', to, subject, body: text });
        if (simpleHash(payload) !== row.payload_hash) return json({ error: 'payload_changed_needs_new_approval' }, 409);
        const sent = await gmailSendRaw(env, { to, subject, body: text });
        if (sent.error) return json({ error: sent.error, status: sent.status || null }, 503);
        await env.DB.prepare("UPDATE pending_actions SET status = 'executed', decided_at = ? WHERE id = ?").bind(nowSec(), pendingId).run();
        await logTool(env, 'gmail_send', 'send', `to ${to} / ${subject}`, `sent id ${sent.id}`);
        return json({ ok: true, gmail_id: sent.id });
      }
      if (p === '/api/drive/files' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const folder = url.searchParams.get('folder') || installationConfig(env).rootFolder;
        const q = url.searchParams.get('q') || '';
        const out = await driveList(env, folder, q);
        if (out.error) return json({ error: out.error, setup: 'Grant Google access once in Settings (scopes: gmail.send + drive.file only).' }, 503);
        return json(out);
      }
      if (p === '/api/tool-journal' && req.method === 'GET') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const rows = await env.DB.prepare('SELECT * FROM tool_journal ORDER BY at DESC LIMIT 100').all().catch(() => ({ results: [] }));
        return json({ journal: rows.results || [] });
      }
      if (p === '/api/tool-journal' && req.method === 'POST') {
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        await logTool(env, String(body.tool || 'tool'), String(body.action || ''), String(body.detail || ''), String(body.result || ''));
        return json({ ok: true });
      }
      if (p === '/api/apply/prepare' && req.method === 'POST') {
        // Board apply package: fetch the posting from a public board API,
        // return the apply URL + the CV/letter Drive links to use.
        // Direct API submission needs the employer's own API key, which the
        // app does not have; where no API apply exists, the package opens
        // the employer's apply page (browser fallback, CAPTCHA may need you).
        const auth = requireServiceToken(env, req); if (auth) return auth;
        const body = await req.json().catch(() => ({}));
        const board = String(body.board || '').toLowerCase();
        const token = String(body.token || '').trim();
        const jobId = String(body.job_id || '').trim();
        if (!FETCHERS[board] || !token) return json({ error: 'bad_board_or_token', boards: Object.keys(FETCHERS) }, 400);
        let list = [];
        try { list = await FETCHERS[board](token); } catch (e) { return json({ error: 'fetch_failed', message: String(e).slice(0, 200) }, 502); }
        const job = list.find((j) => j.board_job_id === jobId);
        if (!job) return json({ error: 'job_not_found' }, 404);
        await logTool(env, 'apply_prepare', board, `${job.company} / ${job.title}`, job.url);
        return json({ ok: true, job, apply_url: job.url, cv_folder: installationConfig(env).folders[0], letters_folder: installationConfig(env).folders[3],
          note: 'Apply on the employer page with the CV and letter from Drive. A human check on the page still needs you.' });
      }
      // Build 5.12 routes (manual sends, retry, needs, pipeline, heartbeats, volume).
      if(req.method==='POST'&&['/api/passes/heartbeat','/api/pipeline/report'].includes(p)&&AUTHED.get(req)!=='muse')
        return json({error:'muse_only'},403);
      const r512 = await routes512(req, env, p, DEPS);
      if (r512) return r512;
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'internal', message: String(e).slice(0, 300) }, 500);
    }
  },
};
