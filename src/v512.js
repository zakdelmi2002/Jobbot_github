import {UNCERTAIN} from './apply-queue.js';
import {editPlan,initialPlan,scaleRows,searchQuotas} from './volume.js';
import { domains, domainFilter } from './domains.js';
import { installationTimeZone } from './installation-time.js';
// JobBot web — build 5.12 (03/12/2026). Scope validated by the owner
// (live, 3 Dec 18:00 EST) and agreed with Muse (bus 2481-2491):
//  1. Manual sends actionable: links + « Envoyé » / « Abandonner ».
//  2. Retry: one application, or every application waiting to be sent.
//  3. Questions (need_items) linked to one, several or all applications:
//     answering queues every linked application for retry.
//  4. Home: today's pipeline + blocked counts by reason (passes POST it).
//  5. Pass heartbeats + a Worker cron that pushes when a pass fails or
//     does not run.
//  6. Volume settings linked: applications/day <-> gauge % <-> letters/day
//     <-> offers/day (formula agreed in bus 2485/2486).
// Pure helpers are exported for the tests; routes512() is called by index.js
// before its 404.

export const ABANDONED = 'abandoned'; // D1 status, one spelling (bus 2491)
// 5.12.1 (Muse review 2497): '%chec%' matches both « echec » and « échec ».
export const WAITING_SQL = "(status LIKE '%manuel%' OR status LIKE '%chec%')";
const RETRYABLE_SQL=`(${WAITING_SQL} AND status<>'${UNCERTAIN}')`;
// A generic answer must not revive a refused or expired native action.
// The final line of notes also covers outcomes recorded by older Workers.
export const BULK_RETRY_SQL=`(${RETRYABLE_SQL} AND NOT (
  (char(10)||trim(coalesce(notes,''))) LIKE '%'||char(10)||'approval_refused' OR
  (char(10)||trim(coalesce(notes,''))) LIKE '%'||char(10)||'approval_expired' OR
  (char(10)||trim(coalesce(notes,''))) LIKE '%'||char(10)||'approval_unavailable'))`;
export const BLOCK_REASONS = {
  ats_lt70: 'Score ATS sous 70',
  caveat: 'Réserve à lever (CAVEAT)',
  manual: 'Envoi manuel',
  closed: 'Offre fermée',
  waiting_cv: 'CV en vérification',
};

// ---------- 6. linked volume settings ----------
// Master = daily_cap. muse_pct = cap x cost; letters/day = cap (a target,
// not a hard cap: a letter can be rejected after it is written); offers/day =
// offers NEEDED to reach the cap at the 7-day sent/found ratio r, with r
// clamped to [0.2, 1] and offers capped at 60. Whatever field changed, the
// cap is derived from it first, then the three others are recomputed.
export const R_MIN = 0.2, R_MAX = 1, OFFERS_MAX = 60, CAP_MAX = 60;
export function clampR(r) { const x = Number(r); return Number.isFinite(x) && x > 0 ? Math.max(R_MIN, Math.min(R_MAX, x)) : R_MIN; }
export function linkVolume(changed, value, { cost = 0.0259, r = R_MIN } = {}) {
  const rc = clampR(r);
  const v = Math.max(0, Number(value) || 0);
  let cap;
  if (changed === 'muse_pct') cap = Math.round((Math.min(100, v) / 100) / cost);
  else if (changed === 'daily_search_target') cap = Math.floor(Math.min(OFFERS_MAX, v) * rc);
  else cap = Math.round(v); // daily_cap or daily_letters
  cap = Math.max(0, Math.min(CAP_MAX, cap));
  const needed = cap > 0 ? Math.ceil(cap / rc) : 0;
  return {
    daily_cap: cap,
    muse_pct: Math.max(0, Math.min(100, Math.round(cap * cost * 100))),
    daily_letters: cap,
    daily_search_target: Math.min(OFFERS_MAX, needed),
    offers_needed_uncapped: needed,
    reachable_cap: Math.floor(OFFERS_MAX * rc), // most applications/day 60 offers can give at r
    r_used: rc,
  };
}

// 7-day sent/found ratio from the pipeline records (one record per pass; per
// day keep the highest found and the highest sent). null when no data yet.
export function ratioFromReports(rows) {
  const byDay = new Map();
  for (const r of rows || []) {
    const d = byDay.get(r.run_date) || { found: 0, sent: 0 };
    d.found = Math.max(d.found, Number(r.found) || 0);
    d.sent = Math.max(d.sent, Number(r.sent) || 0);
    byDay.set(r.run_date, d);
  }
  let found = 0, sent = 0;
  for (const d of byDay.values()) { found += d.found; sent += d.sent; }
  return found > 0 ? { r: sent / found, found, sent, days: byDay.size } : null;
}

// ---------- 3. need_items linked to applications ----------
export function parseAppIds(v) {
  if (v == null || v === '') return [];
  if (v === '*' || (Array.isArray(v) && v.includes('*'))) return '*';
  let list = v;
  if (typeof v === 'string') { try { list = JSON.parse(v); } catch { list = v.split(','); } }
  if (!Array.isArray(list)) list = [list];
  return [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}
export function serializeAppIds(v) {
  const ids = parseAppIds(v);
  if (ids === '*') return '*';
  return ids.length ? JSON.stringify(ids) : null;
}

// ---------- 5. pass schedule + alert decision ----------
// Extra review times are configured separately on older installations.
// Validation/letters/CV-under-70 and ATS scoring are part of the send pass
// (decision 2026-12-15), not separate expected passes. Contacts remains the
// only extra review pass, reported by the morning email sweep.
export const REVIEW_PASSES = [
  { pass: 'contacts', key: 'pass_contacts_time', applied: 'pass_contacts_applied', time: '09:00', label: 'contacts et courriels de relance' },
];
export const MUSE_PASSES = [
  { pass: 'read_midnight', key: 'pass_read_midnight_time', label: 'lecture des messages' },
  { pass: 'search', key: 'pass_search_time', label: 'recherche des offres' },
  { pass: 'sweep_morning', key: 'pass_sweep_morning_time', label: 'tri des courriels du matin' },
  { pass: 'send', key: 'pass_send_time', label: 'corrections, lettres, CV sous 70, score ATS et envois' },
  { pass: 'read_noon', key: 'pass_read_noon_time', label: 'lecture des messages' },
  { pass: 'sweep_evening', key: 'pass_sweep_evening_time', label: 'tri des courriels du soir' },
];
export function passSchedule(settings = {}) {
  const muse = MUSE_PASSES.map((m) => ({ ...m, who: 'muse', time: settings[m.key] || null })).filter((m) => m.time);
  // The watchdog follows the APPLIED time (what really runs).
  const review = settings.managed_ai?[]:REVIEW_PASSES.filter(c=>!settings.review_passes||settings.review_passes.includes(c.pass)).map((c) => ({ ...c, who: 'muse', time: settings[c.applied] || c.time,
    requested_time:settings[c.key] || c.time,applied_time:settings[c.applied] || c.time,
    pending:(settings[c.key] || c.time)!==(settings[c.applied] || c.time) }));
  return [...muse, ...review].map(row=>{
    const requested=settings[row.key]||row.time;
    const applied=settings.confirmed_times?.[row.pass]||row.applied_time||null;
    const paused = row.pass==='search' && settings.search_paused_until
      ? { paused_until: settings.search_paused_until, pause_reason: settings.search_pause_reason || '' } : {};
    return {...row,...paused,requested_time:requested,applied_time:applied,time:applied||requested,
      pending:requested!==settings.confirmed_times?.[row.pass]};
  }).sort((a, b) => a.time.localeCompare(b.time));
}
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
export const GRACE_MIN = 30, UNFINISHED_MIN = 180;
// events: [{event, at}] for (pass, today). nowMin: minutes since local midnight.
// Returns null | 'failed' | 'missing' | 'unfinished'. A pass that never sent a
// heartbeat in the last 7 days is not watched (no false alarm while a pass
// has not adopted the heartbeat yet).
export function passAlertKind({ time, events = [], nowMin, watched }) {
  if (!watched) return null;
  if (events.at(-1)?.event === 'failed') return 'failed';
  const due = toMin(time);
  const started = events.some((e) => e.event === 'start' || e.event === 'end');
  const ended = events.at(-1)?.event === 'end';
  if (!started && nowMin >= due + GRACE_MIN) return 'missing';
  if (started && !ended && nowMin >= due + UNFINISHED_MIN) return 'unfinished';
  return null;
}
export function passHealth(schedule, eventsByPass, nowMin, watched = null) {
  return schedule.map((s) => {
    const ev = eventsByPass[s.pass] || [];
    const last = ev.length ? ev[ev.length - 1] : null;
    let state = 'later';
    if (s.paused_active) state = 'paused';
    else if (last?.event === 'failed') state = 'failed';
    else if (last?.event === 'end') state = 'done';
    else if (last?.event === 'start') state = 'running';
    else if (watched && !watched.has(s.pass)) state = 'unknown'; // never reported yet
    else if (nowMin >= toMin(s.time) + GRACE_MIN) state = 'missing';
    return { ...s, state, note:last?.note||null, last_at: last ? last.at : null };
  });
}
const ALERT_TEXT = {
  failed: (s) => `Passe « ${s.label} » (${s.time}) : échouée.`,
  missing: (s) => `Passe « ${s.label} » (${s.time}) : pas démarrée.`,
  unfinished: (s) => `Passe « ${s.label} » (${s.time}) : pas finie après 3 h.`,
};
export function alertText(kind, s) { return (ALERT_TEXT[kind] || (() => ''))(s); }

// Build 5.13: who changed a setting, for the "last changed" note in
// Settings (the owner 03/12, app messages 32-33). A service token identifies
// the agent; a browser write is the owner himself in the tab.
export function callerLabel(env, req) {
  const h = req.headers.get('authorization') || '';
  if (env.MUSE_SERVICE_TOKEN && h === `Bearer ${env.MUSE_SERVICE_TOKEN}`) return 'Muse';
  return 'toi';
}

// ---------- routes ----------
// deps: { json, nowSec, todayIso, getSettings, setSettings, pushAll }
export async function routes512(req, env, p, deps) {
  const { json, nowSec, todayIso } = deps;
  const m = req.method;
  const body = async () => (m === 'GET' ? {} : await req.json().catch(() => ({})));

  // 1. manual send done / abandoned (browser button or Muse)
  let mm = p.match(/^\/api\/applications\/(\d+)\/(sent|abandon|retry|retry-done)$/);
  if (mm && m === 'POST') {
    const id = Number(mm[1]); const act = mm[2]; const b = await body();
    const row = await env.DB.prepare('SELECT id, status FROM applications WHERE id = ?').bind(id).first();
    if (!row) return json({ error: 'not_found' }, 404);
    const now = nowSec();
    const conflict=()=>json({error:'application_changed'},409);
    if (act === 'retry') {
      const changed=await env.DB.prepare(`UPDATE applications SET retry_requested_at = ?, retry_reason = ?, updated_at = ?
        WHERE id = ? AND ${RETRYABLE_SQL}`)
        .bind(now, String(b.reason || 'demande de l’utilisateur').slice(0, 200), now, id).run();
      if(!changed.meta.changes)return conflict();
      return json({ ok: true, id, queued: 1 });
    }
    let next = null;
    if (act === 'sent') next = 'envoyé';
    else if (act === 'abandon') next = ABANDONED;
    else { // retry-done, reported by Muse's send pass
      const outcome = String(b.outcome || '');
      if (outcome === 'sent') next = 'envoyé';
      else if (outcome === 'still_manual') next = null;
      else return json({ error: 'outcome_must_be_sent_or_still_manual' }, 400);
    }
    // An old tab or a delayed retry must not overwrite a later decision.
    if(next && row.status===next)return json({ok:true,id,status:next});
    const retryGuard=act==='retry-done'?` AND retry_requested_at IS NOT NULL AND ${RETRYABLE_SQL}`:'';
    const stmts = [env.DB.prepare(`UPDATE applications SET retry_requested_at = NULL, retry_reason = ?,
      status = COALESCE(?, status), updated_at = ? WHERE id = ? AND status=? AND (${WAITING_SQL})${retryGuard}`)
      .bind(act === 'retry-done' && !next ? String(b.reason || 'réessai sans succès').slice(0, 200) : null, next, now, id,row.status)];
    if (next) stmts.push(env.DB.prepare('INSERT INTO application_events (app_id, old_status, new_status, at) SELECT ?, ?, ?, ? WHERE changes()=1').bind(id, row.status, next, now));
    const [changed]=await env.DB.batch(stmts);
    if(!changed.meta.changes)return conflict();
    return json({ ok: true, id, status: next || row.status });
  }
  if (p === '/api/applications/retry-all' && m === 'POST') {
    const now = nowSec();
    const body = await req.json().catch(()=>({}));
    const filter = body.track ? domainFilter(body.track,await domains(env.DB,await deps.getSettings(env))) : {sql:'1',args:[]};
    const r = await env.DB.prepare(`UPDATE applications SET retry_requested_at = ?, retry_reason = 'réessayer toutes', updated_at = ? WHERE ${BULK_RETRY_SQL} AND ${filter.sql}`).bind(now,now,...filter.args).run();
    return json({ ok: true, queued: r.meta.changes || 0 });
  }
  // Muse's send pass reads this queue (oldest first).
  if (p === '/api/retry-queue' && m === 'GET') {
    const rows = await env.DB.prepare(`SELECT id, sheet_id, company, title, status, offer_url, cv_link, letter_link, retry_requested_at, retry_reason FROM applications WHERE retry_requested_at IS NOT NULL AND ${RETRYABLE_SQL} ORDER BY retry_requested_at ASC LIMIT 200`).all();
    return json({ queue: rows.results || [] });
  }
  // Muse attaches links / the Sheet id to an application (sync from the Sheet).
  mm = p.match(/^\/api\/applications\/(\d+)\/links$/);
  if (mm && m === 'POST') {
    const b = await body(); const id = Number(mm[1]);
    const r = await env.DB.prepare('UPDATE applications SET letter_link = COALESCE(?, letter_link), cv_link = COALESCE(?, cv_link), offer_url = COALESCE(?, offer_url), sheet_id = COALESCE(?, sheet_id), updated_at = ? WHERE id = ?')
      .bind(b.letter_link || null, b.cv_link || null, b.offer_url || null, b.sheet_id || null, nowSec(), id).run();
    if (!r.meta.changes) return json({ error: 'not_found' }, 404);
    return json({ ok: true, id });
  }

  // 3. create a need_item linked to applications (Muse's passes)
  if (p === '/api/needs' && m === 'POST') {
    const b = await body();
    const title = String(b.title || '').trim();
    if (!title) return json({ error: 'title_required' }, 400);
    const r = await env.DB.prepare('INSERT INTO need_items (title, detail, status, created_at, kind, action_label, app_ids) VALUES (?, ?, \'ouvert\', ?, ?, ?, ?)')
      .bind(title.slice(0, 300), String(b.detail || '').slice(0, 4000), nowSec(), b.kind ? String(b.kind) : null, b.action_label ? String(b.action_label) : null, serializeAppIds(b.app_ids)).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }

  // 4. pipeline record
  if (p === '/api/pipeline/report' && m === 'POST') {
    const b = await body();
    const pass = String(b.pass || '').trim();
    if (!pass) return json({ error: 'pass_required' }, 400);
    const blocked = {};
    if(b.track!==undefined){
      const s=await deps.getSettings(env);
      if(!(await domains(env.DB,s)).includes(b.track))return json({error:'invalid_track'},422);
      blocked.__track=b.track;
    }
    if(typeof b.shortfall_reason==='string')blocked.__reason=b.shortfall_reason.trim().slice(0,140);
    for(const k of ['found','letters','validated','sent'])if(b[k]!=null&&(!Number.isSafeInteger(Number(b[k]))||Number(b[k])<0))return json({error:'invalid_counts'},422);
    for (const k of Object.keys(BLOCK_REASONS)) if (b.blocked && b.blocked[k] != null) blocked[k] = Math.max(0, Number(b.blocked[k]) || 0);
    // Rule 14/12/2026: each pass updates its own subject in JobBot as it
    // works, not only at the end. Subject counts ride in blocked_json under
    // __updates so existing installations need no migration.
    const updates = {};
    for (const k of ['responses','interviews','refusals','contacts','followups','messages','questions'])
      if (b.updates && b.updates[k] != null) updates[k] = Math.max(0, Number(b.updates[k]) || 0);
    if (Object.keys(updates).length) blocked.__updates = updates;
    const n = (v) => (v == null ? null : Math.max(0, Number(v) || 0));
    const date=String(b.date || todayIso(env)).slice(0,10);
    if(b.sent!=null && (!Number.isSafeInteger(Number(b.sent)) || Number(b.sent)<0))
      return json({error:'invalid_counts'},400);
    const writes = [env.DB.prepare('INSERT INTO pipeline_reports (run_date, pass, found, letters, validated, sent, blocked_json, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(date, pass.slice(0,40), n(b.found), n(b.letters), n(b.validated), n(b.sent), JSON.stringify(blocked), nowSec())];
    if(b.sent!=null&&b.track)writes.push(env.DB.prepare(`INSERT INTO daily_counts(date,sent,manual,source,updated_at)
      SELECT ?,sum(total),0,'pipeline:tracks',? FROM
        (SELECT max(sent) total FROM pipeline_reports WHERE run_date=? AND json_valid(blocked_json)
         AND json_extract(blocked_json,'$.__track') IS NOT NULL GROUP BY json_extract(blocked_json,'$.__track'))
      WHERE true ON CONFLICT(date) DO UPDATE SET sent=excluded.sent,source=excluded.source,updated_at=excluded.updated_at
      WHERE excluded.sent>daily_counts.sent`).bind(date,nowSec(),date));
    if(b.sent!=null&&!b.track)writes.push(env.DB.prepare(
      'INSERT INTO daily_counts(date,sent,manual,source,updated_at) VALUES(?,?,0,?,?) ON CONFLICT(date) DO UPDATE SET '+
      'sent=excluded.sent,source=excluded.source,updated_at=excluded.updated_at WHERE excluded.sent>daily_counts.sent')
      .bind(date,n(b.sent),'pipeline:'+pass.slice(0,40),nowSec()));
    // A completed daily report is also evidence that this named pass finished.
    if(!b.track&&b.partial!==true&&[...MUSE_PASSES,...REVIEW_PASSES].some(x=>x.pass===pass)&&date===todayIso(env)){
      writes.push(env.DB.prepare("INSERT INTO pass_runs(pass,run_date,event,counts_json,note,at) VALUES (?,?,'end',?,?,?)")
        .bind(pass,date,JSON.stringify({sent:n(b.sent),found:n(b.found)}),String(b.note||'pipeline/report').slice(0,500),nowSec()));
    }
    await env.DB.batch(writes);
    return json({ ok: true });
  }
  if (p === '/api/pipeline' && m === 'GET') {
    return json(await pipelineToday(env, todayIso(env)));
  }

  // 5. heartbeats
  if (p === '/api/passes/heartbeat' && m === 'POST') {
    const b = await body();
    const pass = String(b.pass || '').trim().slice(0, 40);
    const event = String(b.event || '');
    if (!pass || !['start', 'end', 'failed'].includes(event)) return json({ error: 'pass_and_event_start_end_failed_required' }, 400);
    const runDate = String(b.run_date || todayIso(env)).slice(0, 10);
    await env.DB.prepare('INSERT INTO pass_runs (pass, run_date, event, counts_json, note, at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(pass, runDate, event, b.counts ? JSON.stringify(b.counts).slice(0, 2000) : null, b.note ? String(b.note).slice(0, 500) : null, nowSec()).run();
    if (event === 'failed') {
      const s = passSchedule(await deps.getSettings(env)).find((x) => x.pass === pass) || { label: pass, time: '' };
      await raiseAlert(env, deps, s, runDate, 'failed', b.note);
    }
    return json({ ok: true });
  }
  if (p === '/api/passes/health' && m === 'GET') {
    return json({ passes: await passHealthToday(env, deps) });
  }

  // 6. linked volume settings (one write for all four values)
  if (p === '/api/settings/volume' && m === 'POST') {
    const b = await body();
    const changed = String(b.changed || '');
    const scoped=['track_country','track_total'].includes(changed);
    if (!scoped&&!['daily_cap','muse_pct','daily_letters','daily_search_target'].includes(changed)) return json({error:'bad_field'},400);
    if(!Number.isSafeInteger(b.value)||b.value<0||b.value>(changed==='muse_pct'?100:60))return json({error:'invalid_volume'},400);
    const s=await deps.getSettings(env);
    const ratio=await sendRatio(env,todayIso(env));
    const tracks=s.countries.length?await domains(env.DB,s):[];
    const edit=scoped?editPlan(s,tracks,b):null;
    if(scoped&&!edit)return json({error:'invalid_track_country_or_total'},422);
    const v=linkVolume(scoped?'daily_cap':changed,edit?.cap??b.value,{cost:s.cost_per_app,r:ratio?.r});
    if(changed==='muse_pct')v.muse_pct=b.value;
    if(scoped&&s.daily_cap===v.daily_cap)v.muse_pct=s.muse_pct;
    if(v.daily_cap && s.application_plan && !s.countries.length)return json({error:'assign_country_first'},422);
    let plan=edit?.plan;
    if(!plan&&tracks.length){
      plan=initialPlan(s,tracks);
      if(v.daily_cap&&!plan.rows.some(r=>r.weights.some(Boolean)))return json({error:'assign_track_first'},422);
      plan.rows=scaleRows(v.daily_cap,plan.rows);
    }
    if(plan)v.jobs_per_country=searchQuotas(plan,v.daily_cap);
    await deps.setSettings(env,v,callerLabel(env,req),req,plan);
    return json({ok:true,...v,ratio,application_plan:plan});
  }
  return null;
}

export async function sendRatio(env, today) {
  const since = new Date(new Date(today + 'T12:00:00Z').getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const rows = await env.DB.prepare('SELECT run_date, found, sent, blocked_json FROM pipeline_reports WHERE run_date > ? AND run_date <= ?').bind(since, today).all().catch(() => ({ results: [] }));
  const days=new Map();
  for(const row of rows.results||[]){
    if(!days.has(row.run_date))days.set(row.run_date,[]);
    days.get(row.run_date).push(row);
  }
  return ratioFromReports([...days].map(([run_date,list])=>({run_date,...mergeReports(list)})));
}

export async function pipelineToday(env, today) {
  const rows = await env.DB.prepare('SELECT * FROM pipeline_reports WHERE run_date = ? ORDER BY at ASC').bind(today).all().catch(() => ({ results: [] }));
  const list = rows.results || [];
  if (!list.length) {
    const prev = await env.DB.prepare('SELECT * FROM pipeline_reports ORDER BY at DESC LIMIT 1').first().catch(() => null);
    return prev ? { date: prev.run_date, stale: true, ...mergeReports([prev]) } : { date: today, stale: false, empty: true };
  }
  return { date: today, stale: false, ...mergeReports(list) };
}
// Several passes report on one day: keep the highest value of each stage
// and the latest blocked counts.
export function mergeReports(list) {
  const groups=new Map();
  let reason='';
  for(const r of list){
    let meta;
    try{meta=JSON.parse(r.blocked_json)}catch{}
    if(meta?.__reason)reason=meta.__reason;
    const key=meta?.__track||'';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  const out=mergeScope(groups.get('')||[]);
  groups.delete('');
  if(reason)out.shortfall_reason=reason;
  if(!groups.size)return out;
  const scopes=[...groups].map(([track,rows])=>({track,...mergeScope(rows)}));
  out.tracks=scopes;
  const combine=(target,values,keys)=>{
    for(const key of keys){
      const present=values.filter(v=>v[key]!=null);
      if(present.length)target[key]=Math.max(target[key]||0,present.reduce((n,v)=>n+v[key],0));
    }
  };
  combine(out,scopes,['found','letters','validated','sent']);
  for(const name of ['updates','blocked']){
    const values=scopes.map(v=>v[name]);
    combine(out[name],values,new Set(values.flatMap(Object.keys)));
  }
  out.passes=[...new Set(list.map(r=>r.pass))];
  return out;
}
function mergeScope(list) {
  const out = { found: null, letters: null, validated: null, sent: null, blocked: {}, updates: {}, passes: [] };
  for (const r of list) {
    for (const k of ['found', 'letters', 'validated', 'sent']) if (r[k] != null) out[k] = Math.max(out[k] ?? 0, Number(r[k]) || 0);
    let b = {}; try { b = JSON.parse(r.blocked_json || '{}') || {}; } catch { b = {}; }
    delete b.__track;delete b.__reason;
    if (b?.waiting_claude_cv!=null) {
      b.waiting_cv ??= b.waiting_claude_cv;
      delete b.waiting_claude_cv;
    }
    if (b.__updates) { for (const [k,v] of Object.entries(b.__updates)) out.updates[k] = Math.max(out.updates[k] ?? 0, Number(v) || 0); delete b.__updates; }
    if (Object.keys(b).length) out.blocked = b;
    out.passes.push(r.pass);
  }
  return out;
}

async function eventsToday(env, today) {
  const rows = await env.DB.prepare('SELECT pass, event, at, note FROM pass_runs WHERE run_date = ? ORDER BY at ASC, id ASC').bind(today).all().catch(() => ({ results: [] }));
  const by = {};
  for (const r of rows.results || []) (by[r.pass] = by[r.pass] || []).push(r);
  return by;
}
// 5.12.1 (Muse review 2497): DST-aware Toronto clock (EST/EDT).
export const localNowMin = (nowS, timeZone = 'UTC') => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowS * 1000));
  const g = (t) => Number(parts.find((x) => x.type === t).value);
  return g('hour') * 60 + g('minute');
};

async function watchedPasses(env, today) {
  const since = new Date(new Date(today + 'T12:00:00Z').getTime() - 7 * 86400000).toISOString().slice(0, 10);
  const r = await env.DB.prepare('SELECT DISTINCT pass FROM pass_runs WHERE run_date >= ?').bind(since).all().catch(() => ({ results: [] }));
  return new Set((r.results || []).map((x) => x.pass));
}
export async function passHealthToday(env, deps) {
  const s = await deps.getSettings(env);
  const today = deps.todayIso(env);
  const watched=await watchedPasses(env,today);
  for(const key of Object.keys(s.confirmed_times||{}))watched.add(key);
  const now=deps.nowSec();
  const schedule=passSchedule(s).map(r=>({...r,paused_active:!!(r.paused_until && Date.parse(r.paused_until)/1000>now)}));
  return passHealth(schedule,await eventsToday(env,today),localNowMin(now,installationTimeZone(env)),watched);
}

async function raiseAlert(env, deps, s, runDate, kind, note) {
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO pass_alerts (pass, run_date, kind, at) VALUES (?, ?, ?, ?)').bind(s.pass || 'inconnue', runDate, kind, deps.nowSec()).run();
  if (!ins.meta.changes) return false; // already alerted today
  const text = alertText(kind, s) + (note ? ` (${String(note).slice(0, 80)})` : '');
  await env.DB.prepare("INSERT INTO notifications (kind, text, at, read) VALUES ('erreur', ?, ?, 0)").bind(text, deps.nowSec()).run();
  await deps.pushAll(env, 'JobBot : passe', text, '/?tab=principal').catch(() => null);
  return true;
}

// Worker cron (every 15 min): alert once per pass and day when a watched
// pass is missing or unfinished.
export async function checkPasses(env, deps) {
  const s = await deps.getSettings(env);
  if (s.paused) return []; // JobBot paused by the owner: no pass alerts
  const today = deps.todayIso(env);
  const nowMin = localNowMin(deps.nowSec(), installationTimeZone(env));
  const watched = await watchedPasses(env, today);
  const ev = await eventsToday(env, today);
  const raised = [];
  for (const sch of passSchedule(s)) {
    if (sch.paused_until && Date.parse(sch.paused_until)/1000>deps.nowSec()) continue; // voluntary pause, e.g. queue plan
    const kind = passAlertKind({ time: sch.time, events: ev[sch.pass] || [], nowMin, watched: watched.has(sch.pass)||!!s.confirmed_times?.[sch.pass] });
    if (kind && kind !== 'failed' && await raiseAlert(env, deps, sch, today, kind)) raised.push([sch.pass, kind]);
  }
  return raised;
}
