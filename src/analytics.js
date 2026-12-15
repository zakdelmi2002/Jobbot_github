import { localDateKey } from './installation-time.js';
// JobBot web v0.8 — analytics (pure functions, no I/O). Input: applications rows
// imported read-only from the JobBot sheet (tabs Candidatures + Enseignement).
// Row: { id, track:'ingenierie'|'enseignement', date_found:'dd/mm/yyyy', company, title,
//        place, status, source, cv, offer_url, reason? }
// Event (application_events): { app_id, old_status, new_status, at (unix sec) }

const norm = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Sheet statuses -> 6 stages used everywhere in the UI.
export function stage(status) {
  const s = norm(status);
  if (s.startsWith('accept') || s.includes('offre recue')) return 'acceptee';
  if (s.startsWith('entretien')) return 'entretien';
  if (s.startsWith('refus')) return 'refusee';
  if (s.startsWith('envoye') && !s.includes('par muse')) return 'envoyee';
  if (s.includes('manuel') || s.includes('echec')) return 'manuel';
  return 'preparation'; // réécriture muse, vérification du CV, envoyable par muse, en attente, vide
}
export const STAGE_LABEL = { preparation: 'En préparation', envoyee: 'Envoyée', entretien: 'Entretien', acceptee: 'Acceptée', refusee: 'Refusée', manuel: 'Envoi manuel' };

export function parseDate(d) { // 'dd/mm/yyyy' or ISO 'yyyy-mm-dd' -> Date (UTC) or null
  const s = String(d ?? '');
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return null;
}
export function inWindow(rows, months, now = new Date()) {
  if (!months) return rows;
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, now.getUTCDate()));
  return rows.filter((r) => { const d = parseDate(r.date_found); return d && d >= from; });
}

// Funnel: everything that left preparation counts as sent.
export function funnel(rows) {
  const c = { preparation: 0, envoyee: 0, entretien: 0, acceptee: 0, refusee: 0, manuel: 0 };
  for (const r of rows) c[stage(r.status)]++;
  const sent = c.envoyee + c.entretien + c.acceptee + c.refusee;
  const answered = c.entretien + c.acceptee + c.refusee;
  return { ...c, sent, answered,
    responseRate: sent ? answered / sent : 0,
    interviewRate: sent ? (c.entretien + c.acceptee) / sent : 0 };
}

// Monthly series for the chart: [{month:'2026-10', sent, refusee, entretien, acceptee}]
export function byMonth(rows) {
  const m = new Map();
  for (const r of rows) {
    const d = parseDate(r.date_found); if (!d) continue;
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const o = m.get(k) || { month: k, sent: 0, refusee: 0, entretien: 0, acceptee: 0 };
    const s = stage(r.status);
    if (['envoyee', 'entretien', 'acceptee', 'refusee'].includes(s)) o.sent++;
    if (s in o) o[s]++;
    m.set(k, o);
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month));
}

const country = (p) => { const s = String(p ?? ''); const i = s.indexOf('('); return (i > 0 ? s.slice(0, i) : s).trim() || '—'; };
const FIELDS = [
  ['Enseignement', /enseign|suppl|teacher|tutor|professeur/i],
  ['Automatisation / contrôle', /automat|control|plc|scada|instrument/i],
  ['Télécom / réseaux', /telecom|réseau|network|rf\b|radio/i],
  ['Embarqué / électronique', /embedded|embarqu|firmware|electron|hardware/i],
  ['Logiciel / données', /software|logiciel|developer|data|devops|cloud/i],
  ['Électrique / énergie', /electri|power|énergie|energy/i],
  ['Mécanique / mécatronique', /mechan|mécan|mecatron|mechatron|robot/i],
];
export const field = (title) => (FIELDS.find(([, re]) => re.test(String(title ?? ''))) || ['Autre'])[0];

// What works best: response / interview rate per dimension, min sample to avoid noise.
export function breakdown(rows, dim, minSent = 5) {
  const key = { field: (r) => field(r.title), country: (r) => country(r.place), cv: (r) => r.cv || '—', source: (r) => r.source || '—', track: (r) => r.track }[dim];
  const g = new Map();
  for (const r of rows) { const k = key(r); (g.get(k) || g.set(k, []).get(k)).push(r); }
  return [...g.entries()].map(([k, rs]) => ({ key: k, ...funnel(rs) }))
    .filter((x) => x.sent >= minSent)
    .sort((a, b) => b.interviewRate - a.interviewRate || b.responseRate - a.responseRate);
}

// Short, plain-language insights (the "analyses" the owner asked for in 2064).
export function insights(rows) {
  const out = []; const f = funnel(rows);
  if (!f.sent) return ['Pas encore assez de candidatures envoyées pour une analyse.'];
  out.push(`${f.sent} candidatures envoyées, ${Math.round(f.responseRate * 100)} % ont reçu une réponse, ${Math.round(f.interviewRate * 100)} % ont mené à un entretien.`);
  const bf = breakdown(rows, 'field');
  if (bf.length > 1) out.push(`Meilleur domaine : ${bf[0].key} (${Math.round(bf[0].interviewRate * 100)} % d'entretiens). Le plus faible : ${bf.at(-1).key}.`);
  const bc = breakdown(rows, 'country');
  if (bc.length > 1) out.push(`Pays qui répond le plus : ${bc.slice().sort((a, b) => b.responseRate - a.responseRate)[0].key}.`);
  const bv = breakdown(rows, 'cv', 8);
  if (bv.length > 1) out.push(`CV le plus efficace : ${bv[0].key} (${Math.round(bv[0].interviewRate * 100)} % d'entretiens, ${bv[0].answered} réponses sur ${bv[0].sent} envoyées).`);
  if (f.manuel) out.push(`${f.manuel} offres n'ont pas pu partir automatiquement : voir la liste « Envoi manuel ».`);
  return out;
}

// Principal (bus 2199 point 7): interviews + offers received, nothing else.
// Build 5.3: interviews = entretien rows PLUS refused rows that had an
// interview (had_interview = 1: historical examples). the owner 29/11:
// the app must show all 9 interviews, not only the 6 live ones. Rounds for
// the same mandate never count twice (the owner 29/11). interview_round is a
// note only; live D1 has it NULL for every row, so no round is displayed.
export function principal(apps) {
  const ints = apps.filter((a) => stage(a.status) === 'entretien' || a.had_interview);
  const rounds = { 1: 0, 2: 0, 3: 0 };
  for (const a of ints) {
    const r = a.interview_round || 1;
    rounds[Math.min(3, Math.max(1, r))] = (rounds[Math.min(3, Math.max(1, r))] || 0) + 1;
  }
  const offers = apps.filter((a) => a.offer_received);
  return { interviews: ints.length, rounds, offers: offers.length, offerRows: offers };
}

// Upcoming interviews (retours 2267-2269): entretien rows whose notes name a
// future date in French ("ven. 4 déc. 14h00"). No date in the notes = not
// shown here. VIAVI 30/11 is not in D1 yet, so it cannot appear until its
// row exists in the sheet.
const MONTHS_FR = { 'janv': 0, 'janv.': 0, 'févr': 1, 'févr.': 1, 'fév': 1, 'fév.': 1, 'mars': 2, 'avr': 3, 'avr.': 3, 'mai': 4, 'juin': 5, 'juil': 6, 'juil.': 6, 'août': 7, 'aout': 7, 'sept': 8, 'sept.': 8, 'oct': 9, 'oct.': 9, 'nov': 10, 'nov.': 10, 'déc': 11, 'déc.': 11 };
const DAYS_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const MONTHS_FR_FULL = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
// Build 5.1: format an interview time in Montreal time, same shape as the
// notes parser produced ("lun. 30 nov. 2026, 12h00").
const interviewFormats = new Map();
export function formatTorontoWhen(d, timeZone = 'UTC') {
  if (!interviewFormats.has(timeZone)) interviewFormats.set(timeZone, new Intl.DateTimeFormat('fr-CA', {
    timeZone, weekday: 'short', day: 'numeric', month: 'short',
    year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }));
  const parts = interviewFormats.get(timeZone).formatToParts(d);
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
  const wd = get('weekday').replace('.', '') + '.';
  const day = get('day');
  const mon = get('month').replace('.', '') + '.';
  return `${wd} ${day} ${mon} ${get('year')}, ${get('hour')}h${get('minute')}`;
}
// Build 5.11: French date written in the notes ("ven. 4 déc. 14h00").
// Same parse upcomingInterviews used inline before; extracted so the
// past/upcoming split reuses exactly the same reading. Returns
// { date, when, sort } or null when no date is named.
export function parseNotesInterview(notes, now = new Date(), timeZone = 'UTC') {
  const today = new Date(localDateKey(now.getTime(), timeZone) + 'T00:00:00Z');
  const m = /(\d{1,2})\s*(janv\.?|févr\.?|fév\.?|mars|avr\.?|mai|juin|juil\.?|août|aout|sept\.?|oct\.?|nov\.?|déc\.?)\b/i.exec(String(notes || ''));
  if (!m) return null;
  const month = MONTHS_FR[m[2].toLowerCase()];
  if (month === undefined) return null;
  const day = Number(m[1]);
  const d = new Date(Date.UTC(today.getUTCFullYear(), month, day));
  const t = /(\d{1,2})h(\d{2})?/.exec(String(notes || '').slice(m.index + m[0].length));
  const when = `${DAYS_FR[d.getUTCDay()]} ${day} ${MONTHS_FR_FULL[month]} ${d.getUTCFullYear()}${t ? `, ${t[1]}h${t[2] || '00'}` : ''}`;
  return { date: d, when, sort: d.getTime() + (t ? Number(t[1]) * 3600000 + Number(t[2] || 0) * 60000 : 0), past: d < today };
}
export function upcomingInterviews(apps, now = new Date(), timeZone = 'UTC') {
  return splitInterviews(apps, now, timeZone).upcoming.map(({ company, title, when }) => ({ company, title, when }));
}

// Build 5.11 (the owner 03/12, app message 22): the interview list is split.
// Past interviews (interview_at in the past, a past date in the notes, a
// cancelled interview, or a refused row that had an interview) show under
// "past" and never as upcoming. Upcoming shows only future confirmed dates.
// A live entretien row with no determinable date goes under "undated"
// ("Date à confirmer") so it stays visible instead of vanishing.
// Item: { id, company, title, when, sort, interview_at?, cancelled? }
export function splitInterviews(apps, now = new Date(), timeZone = 'UTC') {
  const upcoming = [], past = [], undated = [];
  for (const a of (apps || []).filter((x) => stage(x.status) === 'entretien' || x.had_interview)) {
    // Build 5.13 (the owner 03/12, app message 29): a dismissed upcoming
    // interview (X button) never shows again in any interview list.
    if (a.interview_dismissed) continue;
    // Build 5.13 (messages 29-31): the mail flags travel with the item so
    // the draft box can hide when the meeting is accepted on the calendar
    // or mails are paused for now.
    const item = { id: a.id, company: a.company, title: a.title,
      interview_calendar_accepted: a.interview_calendar_accepted ? 1 : 0,
      interview_mail_paused: a.interview_mail_paused ? 1 : 0 };
    const live = stage(a.status) === 'entretien';
    const cancelled = /annul/i.test(String(a.notes || ''));
    if (a.interview_at) {
      const d = new Date(Number(a.interview_at) * 1000);
      if (!live || cancelled || d < now) { past.push({ ...item, when: formatTorontoWhen(d, timeZone), sort: d.getTime(), interview_at: a.interview_at, cancelled }); continue; }
      upcoming.push({ ...item, when: formatTorontoWhen(d, timeZone), sort: d.getTime(), interview_at: a.interview_at });
      continue;
    }
    const parsed = parseNotesInterview(a.notes, now, timeZone);
    if (parsed) {
      if (!live || cancelled || parsed.past) { past.push({ ...item, when: parsed.when, sort: parsed.sort, cancelled }); }
      else { upcoming.push({ ...item, when: parsed.when, sort: parsed.sort }); }
      continue;
    }
    if (a.had_interview) { past.push({ ...item, when: '', sort: 0, cancelled }); continue; }
    undated.push({ ...item, when: 'Date à confirmer', sort: 0 });
  }
  upcoming.sort((x, y) => x.sort - y.sort);
  past.sort((x, y) => y.sort - x.sort);
  undated.sort((x, y) => String(x.company).localeCompare(String(y.company)));
  return { upcoming, past, undated };
}

// ATS score buckets (build 5): score vs response/interview rate, with n.
// Only applications with a computed/stored ATS score. Buckets are fixed.
export function atsBuckets(rows) {
  const defs = [
    { label: '0-39', min: 0, max: 39 },
    { label: '40-54', min: 40, max: 54 },
    { label: '55-74', min: 55, max: 74 },
    { label: '75-100', min: 75, max: 100 },
  ];
  return defs.map((d) => {
    const rs = (rows || []).filter((r) => r.ats_score != null && r.ats_score >= d.min && r.ats_score <= d.max);
    const f = funnel(rs);
    return { label: d.label, n: rs.length, sent: f.sent, answered: f.answered, responseRate: f.responseRate, interviewRate: f.interviewRate };
  });
}

// Monthly average ATS score of sent CVs (build 5.10.2): [{month, n, avg}].
// Sent rows only (envoyé/entretien/accepté/refusé) with a stored score.
export function atsByMonth(rows) {
  const m = new Map();
  for (const r of rows || []) {
    if (r.ats_score == null) continue;
    if (!['envoyee', 'entretien', 'acceptee', 'refusee'].includes(stage(r.status))) continue;
    const d = parseDate(r.date_found); if (!d) continue;
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const o = m.get(k) || { month: k, n: 0, sum: 0 };
    o.n++; o.sum += Number(r.ats_score);
    m.set(k, o);
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month))
    .map((o) => ({ month: o.month, n: o.n, avg: Math.round((o.sum / o.n) * 10) / 10 }));
}

// Interview rows (build 5.3): status 'entretien' (past or future) PLUS
// refused rows that had an interview (had_interview = 1). A refused row
// without had_interview never appears here.
export function interviewRows(apps) {
  return (apps || []).filter((a) => stage(a.status) === 'entretien' || a.had_interview)
    .sort((x, y) => String(y.date_found || '').localeCompare(String(x.date_found || '')));
}

// Build 5.1: positive responses only (entretien + acceptee). Refusals,
// unanswered and manual rows never appear in Mes candidatures.
export function positiveRows(apps) {
  const s = (a) => stage(a.status);
  return (apps || []).filter((a) => s(a) === 'entretien' || s(a) === 'acceptee')
    .sort((x, y) => String(y.date_found || '').localeCompare(String(x.date_found || '')));
}

// Build 5.1: job interviews for the Main page (Ingénierie track only).
// The teaching entretien (CSS des Laurentides, suppléance) stays visible
// under Mes candidatures, not in the Main interview count.
export function jobInterviewRows(apps) {
  return interviewRows(apps).filter((a) => String(a.track || '').toLowerCase() !== 'enseignement');
}

// Build 5.1: page size for every paginated list in the app.
export const PAGE_SIZE = 20;

// Daily summary for the Notifications tab (retours 2267-2269): computed live
// from D1, never stored. Toronto day = UTC-5.
export function dailySummary(apps, events, jobsToday, now = new Date(), timeZone = 'UTC') {
  const day = localDateKey(now.getTime(), timeZone);
  const atDay = (sec) => localDateKey(sec * 1000, timeZone) === day;
  const sentToday = (events || []).filter((e) => e.new_status === 'envoyé' && atDay(e.at)).length;
  const answeredToday = (events || []).filter((e) => ['entretien', 'acceptee', 'refusee'].includes(stage(e.new_status)) && atDay(e.at)).length;
  const manualCount = (apps || []).filter((a) => stage(a.status) === 'manuel').length;
  return { date: day, sentToday, answeredToday, jobsToday: jobsToday || 0, manualCount };
}

// Distinct countries present in the data, with counts (multi-country filter).
export function countries(apps) {
  const c = new Map();
  for (const a of apps) {
    const k = (a.country || a.place || '—').split('(')[0].trim() || '—';
    c.set(k, (c.get(k) || 0) + 1);
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1]);
}

// Concrete advice (bus 2199 point 8): v9 findings + data-driven rules.
// rows = ALL sent applications in scope (not only answered ones): the rates
// (response, interview) must be computed against sent, never against
// answered-only, otherwise they read 100 % (retours the owner 2267-2269).
// Only the co-op check uses the answered subset.
export function advice(rows, atsRows) {
  const out = [];
  const answered = rows.filter((a) => ['entretien', 'acceptee', 'refusee'].includes(stage(a.status)));
  if (!answered.length) return ['Pas encore de réponse reçue sur cette sélection.'];
  const f = funnel(rows);
  // Build 5.10.2 (ATS contradiction, 30/11): the CV / field lines used to
  // run on the answered subset, where sent == answered, so every rate read
  // 100 % and the ranking fell back to interview rate without saying so.
  // Rates are computed on ALL sent rows now. The country line is gone
  // here: insights() already says it, on all sent rows.
  const bv = breakdown(rows, 'cv', 5);
  if (bv.length > 1) {
    const best = bv[0], worst = bv.at(-1);
    out.push(`CV à privilégier : ${best.key} (${Math.round(best.interviewRate * 100)} % d’entretiens, ${best.answered} réponses). Le moins efficace : ${worst.key}.`);
  }
  const bf = breakdown(rows, 'field', 5);
  if (bf.length > 1) out.push(`Meilleur domaine : ${bf[0].key}. Le plus faible : ${bf.at(-1).key} — regarde si le CV colle vraiment à ces postes.`);
  const coops = answered.filter((a) => /co-op|stage|intern/i.test(a.title) && /étudiant inscrit|inscrit/i.test((a.notes || '') + ' ' + a.title));
  if (coops.length) out.push(`Ne plus postuler aux stages et co-ops qui exigent d’être étudiant inscrit : ${coops.length} refus sur cette sélection ; vérifie le statut étudiant exigé avant de postuler.`);
  const low = (atsRows || []).filter((r) => r.score < 40);
  if (low.length) out.push(`${low.length} poste(s) avec un score ATS sous 40 : le cœur du métier manque au CV selon les compétences manquantes. Évite ces postes ou change de CV.`);
  const wrongCv = (atsRows || []).filter((r) => /mal choisi/i.test(r.missing || ''));
  if (wrongCv.length) out.push(`Vérifie le CV choisi avant d’envoyer : ${wrongCv.map((r) => r.company).join(', ')} sont partis avec le mauvais CV.`);
  if (f.interviewRate < 0.1 && f.sent >= 20) out.push(`Taux d’entretien sous 10 % sur ${f.sent} réponses : compare les domaines et niveaux de poste qui obtiennent des entretiens dans cette installation.`);
  if (!out.length) out.push(`${answered.length} réponses sur cette sélection, ${Math.round(f.responseRate * 100)} % de réponses, ${f.entretien + f.acceptee} entretiens.`);
  return out;
}

// History: status-change events, newest first, within the window.
export function history(events, apps, months, nowSec = Math.floor(Date.now() / 1000)) {
  const byId = new Map(apps.map((a) => [a.id, a]));
  const from = months ? nowSec - months * 30 * 86400 : 0;
  return events.filter((e) => e.at >= from).sort((a, b) => b.at - a.at)
    .map((e) => ({ ...e, app: byId.get(e.app_id) })).filter((e) => e.app);
}

// Muse gauge (2019-2020): daily applications allowed for a share of Muse's budget.
// costPerApp = share of Muse's daily budget one application used.
// Build 5.2: 0.04 was a PLACEHOLDER, never measured, and it contradicted the
// real cap (50% / 0.04 = 12/day, while JobBot really does 30/day). The
// calibrated value was 0.0267, so 80% = 30 applications/day: 80% was the
// working estimate from 27 Nov 2026 (20 applications + 20 emails a day
// = about 80% of Muse), rescaled to the 30/day actually done.
// Build 5.10.5 (01/12/2026): costPerApp is now MEASURED from the real token
// use of the JobBot passes of 30/11 + 01/12 (muse.db, per-pass totals;
// document "Coût mesuré en jetons" in the app). Measured: 76 946 155 tokens
// per day on average (2-day average, passes included), 2 564 872 tokens per
// application at the 30/day target, against a daily budget of ~99.1M tokens
// (additional-tokens pool ~2.97B treated as a 30-day budget). So
// costPerApp = 0.0259 and 78% = 30 applications/day (100% ≈ 39/day).
// Limits, stated in the document: the per-application figure is blended
// (pass overhead included, not separable per application); recorded input
// includes repeated context re-reads, so billed use is lower; the daily
// budget is an assumption (the pool's reset period is not stated).
// The gauge is a measured setting, not a meter. Rounding (not floor) so the
// gauge and the cap agree in both directions: 78% -> 30/day, 30/day -> 78%.
export function capFromGauge(pct, costPerApp = 0.0259, hardMax = 60) {
  return Math.max(0, Math.min(hardMax, Math.round((pct / 100) / costPerApp)));
}
// Inverse: which gauge % does a given daily cap imply?
export function pctFromCap(cap, costPerApp = 0.0259) {
  return Math.max(0, Math.min(100, Math.round(cap * costPerApp * 100)));
}
