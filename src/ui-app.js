import {locationForm,policyForm,preferenceScript} from './preferences-ui.js';
import {UNCERTAIN} from './apply-queue.js';
import {initialPlan,distribute,scaleRows} from './volume.js';
import {friendView,friendsCSS,friendsScript} from './friends-ui.js';
// JobBot web — UI, build 5.10 (30/11/2026, redesign asked by the owner).
// Tabs (URL ?tab=): principal | besoin | manuels | analyses | reglages | notifications
// Build 5.10:
// - Navigation: 4 destinations. Phone = bottom tab bar (no drawer to open or
//   close). Wide screen = fixed left sidebar. « À faire » groups Needs you
//   (besoin) and manual sends (manuels) behind one segmented control.
// - Inbox (tab=notifications): bell + chat icons in the top bar open one
//   page with two views, Notifications and Messages (talk to Muse). Every
//   item has a delete button; « Tout effacer » deletes all notifications
//   except kind besoin (bus 2383) AND
//   all messages at once (need_items are untouched: they live in « À faire »).
//   Each message shows its state: Envoyé / Lu par Muse / Traité + Muse reply.
// - Pages are short: key numbers first, everything else in sections that
//   open and close (closed by default except the first useful one).
// - No horizontal scrolling on a phone: rows are list items (wrap), the only
//   tables left are small numeric ones that fit 360 px. Long text is cut to
//   2-3 lines; a tap opens it.
// - One language: French.
// data: { apps, notifs, voice, needs, pending, settings, cap, months, track,
//   stageFilter, countriesSel, principal, daily, dailyCounts, upcoming, prep,
//   ats, calibration, page, pages, total, candFunnel, google, sheetUrl,
//   counts:{unread,needs,pending,manual}, view, vapidPublicKey }
// Routes the page calls: POST /api/settings · POST /api/notifications/read ·
//   DELETE /api/notifications/:id · DELETE /api/voice/:id · DELETE /api/inbox ·
//   POST /api/voice {text} · POST /api/need/:id/reply {answer} ·
//   POST /api/drive/upload · POST /api/pending-actions/:id/decision ·
//   POST /api/push/subscribe · GET /api/push/public-key
import { localDateKey } from './installation-time.js';
import * as A from './analytics.js';
import { TOUR_SCRIPT } from './tour.js';
import { PWA_HEAD } from './pwa.js';
const BUILD = '5.15'; // shown in the sidebar; keep equal to BUILD_VERSION in index.js
import { BLOCK_REASONS, REVIEW_PASSES, parseAppIds, linkVolume, clampR, OFFERS_MAX } from './v512.js'; // build 5.12

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => `${Math.round(x * 100)} %`;
const TONE = { preparation: 'neutral', envoyee: 'info', entretien: 'warn', acceptee: 'ok', refusee: 'bad', manuel: 'warn' };
const pill = (st) => `<span class="pill ${TONE[st] || 'neutral'}">${esc(A.STAGE_LABEL[st] || st)}</span>`;
const fmt = (sec, timeZone = 'UTC') => sec ? new Date(sec * 1000).toLocaleString('fr-CA', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const fmtTime = (sec, timeZone = 'UTC') => sec ? new Date(sec * 1000).toLocaleTimeString('fr-CA', { timeZone, hour: '2-digit', minute: '2-digit' }) : '';
// '2026-11-29' -> 'dim. 29 nov.' (Toronto calendar day, noon UTC avoids day shifts).
const dayLabel = (iso) => { const m = /^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')); return m ? new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) : esc(iso || ''); };
const qs = (o) => '?' + Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

// ---------- icons (inline SVG, 24 px grid, stroke = currentColor) ----------
const svg = (d, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  home: svg('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  todo: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  chart: svg('<path d="M3 20h18M6 16v-5M11 16V6M16 16v-8"/>'),
  sliders: svg('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  bell: svg('<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  chat: svg('<path d="M4 5h16v11H9l-5 4z"/>'),
  x: svg('<path d="M6 6l12 12M18 6 6 18"/>', 16),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', 18),
  send: svg('<path d="M4 12 20 4l-6 16-3-7z"/>', 18),
  ext: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 16),
  chev: svg('<path d="m9 6 6 6-6 6"/>', 16),
};

// Navigation: key, label, icon, tabs that light it up.
const NAV = [
  ['principal', 'Accueil', I.home, ['principal']],
  ['besoin', 'À faire', I.todo, ['besoin', 'manuels']],
  ['analyses', 'Analyses', I.chart, ['analyses']],
  ['reglages', 'Réglages', I.sliders, ['reglages']],
];
const ALL_COUNTRIES = ['Canada', 'Irlande', 'États-Unis', 'France', 'Royaume-Uni', 'Australie'];
const TITLES = { amis: 'Amis', principal: 'Accueil', besoin: 'À faire', manuels: 'À faire', analyses: 'Analyses', reglages: 'Réglages', notifications: 'Boîte de réception' };

// ---------- small building blocks ----------
const kpi = (label, value, tone = '', cls = '') => `<div class="kpi ${tone} ${cls}"><div class="v">${value}</div><div class="l">${label}</div></div>`;
const empty = (t) => `<div class="empty">${esc(t)}</div>`;
// A section that opens and closes. open=true for the first useful one.
const section = (title, body, { open = false, count = null, id = '' } = {}) =>
  `<details class="card sec"${open ? ' open' : ''}${id ? ` id="${id}"` : ''}><summary><span>${title}${count != null ? ` <span class="count">${count}</span>` : ''}</span><i class="chev">${I.chev}</i></summary><div class="bd">${body}</div></details>`;
const card = (title, body, extra = '') => `<div class="card">${title ? `<div class="hd"><span>${title}</span>${extra}</div>` : ''}<div class="bd">${body}</div></div>`;
// One list row: main text + optional right side. Wraps on a phone.
const row = (main, side = '') => `<div class="row"><div class="main">${main}</div>${side ? `<div class="side-val">${side}</div>` : ''}</div>`;
// Escaped text with http(s) links made clickable (notifications carry survey / posting links).
const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (u) => `<a class="lnk" href="${u}" target="_blank" rel="noopener">${u}</a>`);
const clamp = (text, lines = 2) => text ? `<div class="clamp l${lines}" data-clamp tabindex="0" role="button" aria-expanded="false">${linkify(text)}</div>` : '';
const titleLink = (a) => a.offer_url ? `<a class="t lnk" href="${esc(a.offer_url)}" target="_blank" rel="noopener">${esc(a.title)}</a>` : `<span class="t">${esc(a.title)}</span>`;
const when = (a, timeZone) => esc(a.interview_at ? A.formatTorontoWhen(new Date(a.interview_at * 1000), timeZone) : (a.date_found || ''));
const atsText = (score) => score != null ? ` · ATS ${score}${score < 70 ? ' (sous le minimum)' : ''}` : '';

function seg(items) {
  // items: [[href, label, on, count?]]
  return `<nav class="seg">${items.map(([href, l, on, n]) => `<a class="${on ? 'on' : ''}" href="${href}">${l}${n != null ? ` <span class="count">${n}</span>` : ''}</a>`).join('')}</nav>`;
}
function periodPicker(tab, d) {
  return seg([[1, '1 mois'], [3, '3 mois'], [6, '6 mois'], [0, 'Tout']].map(([m, l]) => [`/${qs({ tab, months: m, track: d.track })}`, l, +d.months === m]));
}
const filters = (tab, d) => `<div class="filters">${periodPicker(tab, d)}</div>`;
const scope = (d) => A.inWindow(d.apps, +d.months || 0);
const ANSWERED = ['entretien', 'acceptee', 'refusee'];

function pager(tab, d, label) {
  const pages = d.pages || 1, page = d.page || 1, total = d.total ?? 0;
  if (pages <= 1) return `<div class="foot">${total} ${label}</div>`;
  const link = (n, l) => `<a class="btn ghost" href="/${qs({ tab, months: d.months, track: d.track, stage: d.stageFilter, page: n })}">${l}</a>`;
  return `<div class="foot pager"><span>Page ${page} sur ${pages} · ${total} ${label}</span><span>${page > 1 ? link(page - 1, 'Précédente') : ''}${page < pages ? link(page + 1, 'Suivante') : ''}</span></div>`;
}

// ---------- Accueil ----------
function googlePermission(d) {
  const google = d.google || {};
  const email = d.accountEmail ? ' ('+esc(d.accountEmail)+')' : '';
  if (google.connected) return `<p>✓ Google connecté${email}</p>
    <a class="btn ghost" href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer" aria-label="Retirer l’autorisation de JobBot dans ton compte Google">Retirer</a>`;
  if (!google.oauth_ready) return '<p>Google n’est pas connecté. Demande à Muse de terminer la configuration de ton compte Google.</p>';
  const uses = [d.sheetUrl && 'remplir ton Sheet', 'ranger tes CV dans ton Drive',
    google.gmail_read_allowed && 'lire tes courriels', google.gmail_send_allowed && 'envoyer tes courriels de candidature'].filter(Boolean);
  const last = uses.pop();
  return `<a class="btn" style="white-space:normal;min-height:48px;height:auto" href="/api/google/auth">Autoriser JobBot à utiliser ton Google</a>
    <p>JobBot pourra ${uses.length ? uses.join(', ')+' et ' : ''}${last}. Tu peux retirer cette autorisation quand tu veux.</p>`;
}

function tabPrincipal(d) {
  const p = d.principal || { interviews: 0, offers: 0, offerRows: [] };
  const prep = d.prep || [];
  const replies = d.replies || {};
  const dy = d.daily || {};
  const dc = d.dailyCounts || null;
  const interviews = A.interviewRows(d.apps || []);
  // Build 5.11: the interview list is split — future confirmed dates under
  // "Prochaines entrevues", past ones (date in the past, cancelled, or a
  // refused row that had an interview) under "Entrevues passées", never as
  // upcoming. The route passes the split; when the page is rendered
  // directly (tests) it is derived from the rows instead.
  const derived = d.pastInterviews == null ? A.splitInterviews(d.apps || [], new Date(), d.timeZone) : null;
  const upcoming = d.upcoming || (derived ? derived.upcoming : []);
  const past = d.pastInterviews ?? (derived ? derived.past : []);
  const undated = d.undatedInterviews ?? (derived ? derived.undated : []);

  // Build 5.15 (10/12): the first thing on Accueil answers « what
  // is waiting for me? ». Then 4 numbers, never repeated lower down.
  const c = d.counts || {};
  const forYou = (c.needs ?? 0) + (c.pending ?? 0);
  const manual = c.manual ?? dy.manualCount ?? 0;
  const failedPasses = (d.passHealth || []).filter((h) => h.state === 'failed' || h.state === 'missing').length;
  const todoItems = [
    forYou ? `<a class="todo-item" href="/?tab=besoin"><b>${forYou}</b><span>question(s) ou approbation(s) pour toi</span>${I.chev}</a>` : '',
    manual ? `<a class="todo-item" data-tour="manual" href="/?tab=manuels"><b>${manual}</b><span>envoi(s) manuel(s) à faire</span>${I.chev}</a>` : '',
    failedPasses ? `<a class="todo-item bad" href="#sec-passes"><b>${failedPasses}</b><span>passe(s) en défaut aujourd’hui</span>${I.chev}</a>` : '',
  ].filter(Boolean);
  const todoCard = `<div class="card todo${todoItems.length ? '' : ' calm'}"><div class="hd"><span data-tour="todo">Pour toi</span></div><div class="bd">${todoItems.length ? todoItems.join('') : `<div class="s">Rien ne t’attend${d.track ? " pour "+esc(d.track) : ""} dans cette vue.</div>`}</div></div>`;
  // Rows were already filtered by application period and domain. A later refusal
  // must not erase attendance, and a calendar invitation is not evidence.
  const completed=(d.apps||[]).reduce((total,a)=>total+(a.attendance?.length?
    a.attendance.filter(h=>h.attended&&h.interview_at<=Date.now()/1000).length:
    Number(!!a.had_interview&&(!a.interview_at||a.interview_at<=Date.now()/1000))),0);
  const kpis = `<section class="kpis kpis-home"${d.showTour ? ' data-tour="today"' : ''}>
    ${kpi('Entrevues à venir', upcoming.length + undated.length, 'info')}
    ${kpi('Entrevues passées', completed, 'held')}
    ${kpi('Envoyées aujourd’hui'+(dy.global?' · tous domaines':''), dy.sentToday ?? 0)}
    ${kpi('Offres reçues', p.offers ?? 0, 'ok')}
  </section>`;

  // Build 5.12: today's pipeline (posted by the passes) + pass health.
  const pl = d.pipeline;
  const stageV = (v) => (v == null ? '—' : v);
  const blockedRows = pl && !pl.empty ? Object.entries(pl.blocked || {}).filter(([, n]) => n > 0) : [];
  const blockedTotal = blockedRows.reduce((s, [, n]) => s + n, 0);
  const PASS_STATE = { done: ['ok', 'faite ✓'], running: ['info', 'en cours'], failed: ['bad', 'échec'], missing: ['bad', 'pas démarrée'], later: ['neutral', 'à venir'], unknown: ['neutral', 'pas encore suivie'] };
  const health = d.passHealth || [];
  const bad = health.filter((h) => h.state === 'failed' || h.state === 'missing');
  const passName = () => d.settings?.agent_muse_name || 'Muse';
  // Build 5.15: one « Aujourd'hui » block = the day's pipeline + the state of
  // the passes (was 3 blocks: Pipeline du jour, État des passes, Aujourd'hui).
  const pipeBody = !pl || pl.empty || pl.stale
    ? `<div class="pipe">${[['Trouvées', dy.jobsToday ?? '—'], ['Lettres', '—'], ['Validées', '—'], ['Envoyées', dy.sentToday ?? 0]].map(([l, v]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('')}</div><div class="note">Pas encore de bilan détaillé : chaque passe met à jour son sujet ici pendant qu’elle travaille.</div>`
    : `<div class="pipe">${[['Trouvées', pl.found], ['Lettres', pl.letters], ['Validées', pl.validated], ['Envoyées', Math.max(dy.sentToday || 0, pl.sent || 0)]].map(([l, v]) => `<div class="kpi"><div class="v">${stageV(v)}</div><div class="l">${l}</div></div>`).join('')}</div>`
      + (pl.updates && Object.keys(pl.updates).length ? `<div class="note" style="margin-top:8px">Mis à jour pendant les passes : ${Object.entries(pl.updates).map(([k,n])=>esc({responses:'réponses',interviews:'entrevues',refusals:'refus',contacts:'contacts',followups:'relances',messages:'messages',questions:'questions'}[k]||k)+' <b>'+n+'</b>').join(' · ')}</div>` : '')
      + (blockedRows.length ? `<div class="t" style="margin-top:12px">Bloquées : ${blockedTotal}</div><ul class="facts">${blockedRows.map(([k, n]) => `<li>${esc(BLOCK_REASONS[k] || k)} : <b>${n}</b></li>`).join('')}</ul>` : '')
      + (pl.stale ? `<div class="note">Dernier bilan reçu : ${dayLabel(pl.date)}.</div>` : '');
  const sheetLine = dc ? `<div class="note">Bilan du jour, ${dayLabel(dc.date)} : <b>${dc.sent}</b> envoyée(s), <b>${dc.manual}</b> manuel(s).</div>` : '';
  const passList = health.length ? `<details class="inner" id="sec-passes"${bad.length ? ' open' : ''}><summary><span>État des passes${bad.length ? `<span class="bad-t"> · ${bad.length} en défaut</span>` : ` <span class="s">${health.filter((h) => h.state === 'done').length}/${health.length} faites</span>`}</span><i class="chev">${I.chev}</i></summary>${health.map((h) => {
    const [tone, lab] = PASS_STATE[h.state] || PASS_STATE.later;
    return `<div class="pass"><span class="tm"><b>${esc(h.time)}</b></span><span><b>${esc(passName(h))}</b> · ${esc(h.label)}${h.pending?' · demandé à '+esc(h.requested_time)+' (à confirmer)':''} <span class="pill ${tone}">${lab}</span></span></div>`;
  }).join('')}<div class="note">Une passe en échec ou pas démarrée 30 min après son heure t’envoie une notification.</div></details>` : '';
  const queue=d.offerQueue;
  const remaining=Math.max(0,(d.settings?.daily_cap||0)-(dy.sentToday||0)-(queue?.counted||0));
  const progress=queue?`<div class="note">File · ${queue.counted}/${queue.limit} vérifiées · ${queue.blocked} à revoir.
    ${!queue.free&&queue.days?'Recherche suspendue · '+queue.days+' jour(s) couverts au rythme actuel.':''}
    ${remaining?'Il manque '+remaining+' poste(s) pour aujourd’hui. '+esc(pl?.shortfall_reason||(queue.blocked?'Certaines offres sont bloquées ou à revérifier.':'Motif à préciser par Muse.')):''}</div>`:'';
  const reviews=(d.reviews||[]).map(r=>`<div class="note">Revue de ${esc(r.time)} · ${esc(r.note)}</div>`).join('');
  const pipelineHtml = card('Pipeline du jour', '<div class="note">Les étapes de ta recherche aujourd’hui.</div>' + pipeBody + progress + reviews + sheetLine + passList, `<span class="s">${dayLabel((pl && !pl.empty && pl.date) || dy.date)}</span>`);

  // Upcoming interviews, each with its prep sheet inside (closed by default).
  const prepFor = (company) => prep.find((r) => String(r.company || '').toLowerCase().split(' ')[0] === String(company || '').toLowerCase().split(' ')[0]);
  const used = new Set();
  const prepBody = (r) => `<dl class="prep">
      ${r.summary ? `<dt>L’entreprise</dt><dd>${esc(r.summary)}</dd>` : ''}
      ${r.fit ? `<dt>Ton profil</dt><dd>${esc(r.fit)}</dd>` : ''}
      ${r.gaps ? `<dt>Écarts à assumer</dt><dd>${esc(r.gaps)}</dd>` : ''}
      ${r.questions ? `<dt>Questions à poser</dt><dd>${esc(r.questions)}</dd>` : ''}</dl>`;
  // Past interviews only: date in the past, cancelled, or a refused row
  // that had an interview. Full rows (place, ATS, outcome) matched by id.
  const byId = new Map();
  const byKey = new Map();
  for (const a of interviews) {
    if (!byId.has(a.id)) byId.set(a.id, a);
    const k = `${a.company}|${a.title}`;
    if (!byKey.has(k)) byKey.set(k, a);
  }
  // Full row for a split item: by id when present, else by company + title
  // (rows rendered directly, e.g. in tests, carry no id).
  const fullRow = (it) => (it.id != null ? byId.get(it.id) : null) || byKey.get(`${it.company}|${it.title}`);
  // Build 5.11: one reply draft per upcoming interview, pre-filled with a
  // suggested wording. He corrects it here, saves it, and asks Muse to
  // send it at the next pass. No draft box without an application id.
  const draftBox = (u) => {
    if (u.id == null) return '';
    // Build 5.13 (the owner 03/12, app messages 29-31): no mail section when
    // the meeting is accepted on the calendar (noon pass) or when mails are
    // paused for now; either state can be lifted from here.
    if (u.interview_calendar_accepted) return `<div class="draft-box"><div class="note" style="margin-top:0">Rendez-vous accepté sur le calendrier : pas besoin d’envoyer de mail.</div><div class="actions"><button class="btn ghost" data-mail-show="${u.id}">Remettre la section mail</button></div></div>`;
    if (u.interview_mail_paused) return `<div class="draft-box"><div class="note" style="margin-top:0">Mails en pause pour l’instant : aucun mail ne sera proposé pour cette entrevue.</div><div class="actions"><button class="btn ghost" data-mail-resume="${u.id}">Reprendre les mails</button></div></div>`;
    const r = replies[u.id];
    const state = !r ? '' : r.status === 'à envoyer' ? 'À envoyer par Muse à sa prochaine passe ✓' : r.status === 'envoyé' ? 'Envoyé ✓' : 'Brouillon enregistré';
    // Build 5.15: folded by default (it filled a whole phone screen); open
    // when a draft already exists.
    return `<details class="inner draft-fold"${r ? ' open' : ''}><summary><span>Brouillon de réponse${state ? ` <span class="s">· ${esc(state)}</span>` : ''}</span><i class="chev">${I.chev}</i></summary><div class="draft-box"><label for="draft-${u.id}">Brouillon de réponse à l'entrevue</label>
      <textarea id="draft-${u.id}" data-draft="${u.id}" rows="5" aria-label="Brouillon de réponse à l'entrevue chez ${esc(u.company)}">${esc(r ? r.draft : '')}</textarea>
      <div class="actions"><button class="btn" data-save-draft="${u.id}">Enregistrer le brouillon</button>
      <button class="btn ghost" data-send-draft="${u.id}">Demander l'envoi à Muse</button>
      <button class="btn ghost" data-mail-pause="${u.id}">Ne pas envoyer de mails pour l’instant</button>
      <span class="s" data-draft-status="${u.id}">${state}</span></div>
      <div class="note">Le texte proposé est un point de départ : corrige-le ici. « Demander l'envoi » dit à Muse de l'envoyer à sa prochaine passe.</div></div></details>`;
  };
  const upItem = (u) => {
    const r = prepFor(u.company); if (r) used.add(r);
    const a = fullRow(u);
    // Build 5.13 (the owner 03/12, app message 29): a small X to delete an
    // upcoming interview the app got wrong.
    const delBtn = u.id != null ? `<button class="icon-btn sm x-del" data-dismiss-interview="${u.id}" aria-label="Supprimer cette entrevue" title="Supprimer cette entrevue">${I.x}</button>` : '';
    const head = `<div class="t">${delBtn}${esc(u.company)}</div><div class="s">${esc(u.title)}</div><div class="s when">${esc(u.when)}</div>${a && (a.place || a.ats_score != null) ? `<div class="s">${esc(a.place || '—')}${atsText(a.ats_score)}</div>` : ''}`;
    const body = (r ? prepBody(r) : '') + draftBox(u);
    return r ? `<details class="sub-item"><summary>${head}<span class="more">Préparation</span></summary>${body}</details>` : `<div class="sub-item">${head}${body}</div>`;
  };
  // Render only the current window, including drafts. Keep totals independent.
  function windowOf(key, items, limit = 20) {
    const pages = Math.max(1, Math.ceil(items.length / limit));
    const expanded = d.homeList === key;
    const page = expanded ? Math.min(pages, Math.max(1, Math.floor(d.page) || 1)) : 1;
    const link = (n, label) => `<a class="btn ghost" href="/?tab=principal&list=${key}&page=${n}#${key}">${label}</a>`;
    const nav = expanded
      ? (page > 1 ? link(page - 1, 'Précédent') : '') + ` ${page} / ${pages} ` + (page < pages ? link(page + 1, 'Suivant') : '')
      : pages > 1 ? link(1, 'Voir tout') : '';
    return { rows: items.slice((page - 1) * limit, page * limit), nav };
  }
  const next = windowOf('upcoming', [...upcoming, ...undated], 8);
  const upItems = next.rows.map(upItem);
  const previous = windowOf("past", past, 12);
  const companies = new Set([...upcoming, ...undated].map(x => String(x.company).toLowerCase().split(' ')[0]));
  const sheets = windowOf('prep', prep.filter(r => !used.has(r) && !companies.has(String(r.company).toLowerCase().split(' ')[0])), 4);
  const extraPrep = sheets.rows.map((r) => `<details class="sub-item"><summary><div class="t">${esc(r.company)}</div><div class="s">${esc(r.title)}</div><div class="s when">${esc(r.when_text || '')}</div><span class="more">Préparation</span></summary>${prepBody(r)}</details>`);
  const nextAction = upcoming[0] || undated[0];
  const upHtml = section('Entrevues à venir',
    (nextAction ? `<div class="note" style="margin-top:0">Prochaine action : <b>${esc(nextAction.company)}</b> · ${esc(nextAction.title)} · ${esc(nextAction.when || 'date à confirmer')}</div>` : '')
    + (upItems.length || extraPrep.length
      ? upItems.join('') + next.nav + '<div id="prep">' + extraPrep.join('') + sheets.nav + '</div>'
      : empty('Aucune entrevue à venir pour l’instant.')),
    { open: true, count: upcoming.length + undated.length || extraPrep.length });

  const pastRows = previous.rows.map((it) => {
    const a = fullRow(it) || { company: it.company, title: it.title };
    const refused = A.stage(a.status) === 'refusee';
    const outcome = refused ? (/d[eé]clin/i.test(a.notes || '') ? 'Offre déclinée' : 'Refusée') : (it.cancelled ? 'Annulée' : '');
    const held=a.attendance?.find(e=>e.interview_at===a.interview_at)?.attended??(a.had_interview&&!a.attendance?.length?1:null);
    const confirm=a.interview_at&&a.interview_at<=Date.now()/1000&&!it.cancelled?
      `<div class="s">${held===null?'Entrevue effectuée ?':held?'Effectuée':'Non effectuée'}
      <button class="lnk" data-held="${a.id}" data-version="${a.updated_at}" data-value="${held?0:1}">${held?'Annuler la confirmation':'Oui, effectuée'}</button>
      ${held===null?'<button class="lnk" data-held="'+a.id+'" data-version="'+a.updated_at+'" data-value="0">Non</button>':''}</div>`:'';
    return row(`<div class="t">${esc(a.company)}</div><div class="s">${titleLink(a)}</div>${confirm}<div class="s">${esc(a.place || '—')}${atsText(a.ats_score)}${outcome ? ` · ${outcome}` : ''}</div>`, `<span class="date">${esc(it.when || when(a, d.timeZone))}</span>`);
  }).join('');
  const declined = interviews.filter(a => A.stage(a.status) === 'refusee').length;
  const pastHtml = section('Entrevues passées', (pastRows ? `<div class="rows">${pastRows}</div>` : empty('Aucune entrevue passée pour l’instant.'))
    + `<div class="note">Le compteur inclut les rencontres confirmées comme effectuées pour les candidatures de cette période${declined ? ' (y compris les '+declined+' terminées par un refus ou une offre déclinée)' : ''}.</div>`);

  // Build 5.14.2 (the owner 09/12): the Réponses tab is gone, but every
  // response stays reachable via the Sheet — one button here, next to the
  // interviews, not a whole tab just for a link.
  const responsesLink = `<div class="quick">${d.sheetUrl ? `<a class="btn ghost" href="${esc(d.sheetUrl)}" target="_blank" rel="noopener">${I.ext} Toutes les réponses dans le Sheet</a>` : ''}${d.driveUrl ? `<a class="btn ghost" href="${esc(d.driveUrl)}" target="_blank" rel="noopener">${I.ext} Dossier Drive</a>` : ''}</div>`;

  const received = windowOf('offers', p.offerRows || [], 10);
  const offers = received.rows.map((a) => row(`<div class="t">${esc(a.company)}</div><div class="s">${esc(a.title)}</div>${clamp(a.notes, 2)}`)).join('');
  const offersHtml = section('Offres reçues', offers ? `<div class="rows">${offers}</div>` + received.nav : empty('Aucune offre enregistrée.'), { open:d.homeList === 'offers', count: p.offers ?? 0 });

  const google = d.google || {};
  const googleWarn = google.connected ? '' : `<div${google.oauth_ready ? ' data-tour="google"' : ''}>${card('Ton compte Google',googlePermission(d))}</div>`;

  return `${googleWarn}${todoCard}${kpis}<div id="upcoming">${upHtml}</div>${pipelineHtml}<div id="past">${d.homeList === 'past' ? pastHtml.replace('<details ', '<details open ') : pastHtml}${previous.nav}</div>${responsesLink}<div id="offers">${offersHtml}</div>`;
}

// ---------- À faire: segmented control (Pour toi | Envois manuels) ----------
function todoSeg(tab, d) {
  const c = d.counts || {};
  const forYou = (c.needs ?? 0) + (c.pending ?? 0);
  return seg([['/?tab=besoin', 'Pour toi', tab === 'besoin', forYou], ['/?tab=manuels', 'Envois manuels', tab === 'manuels', c.manual ?? null]]);
}

function tabManuels(d) {
  // Build 5.12 (the owner 03/12): each manual send is actionable from here:
  // open the offer, CV and letter, then « Envoyé », « Réessayer » or
  // « Abandonner ». « Réessayer toutes » queues every waiting row for
  // Muse's next send pass.
  const rows = (d.apps || []).filter((a) => A.stage(a.status) === 'manuel');
  const lnk = (href, label) => href ? `<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener">${I.ext} ${label}</a>` : '';
  const body = rows.map((a) => `<div class="row man" data-item><div class="main">
      <div class="t">${esc(a.company)}</div><div class="s">${titleLink(a)}</div>${a.status===UNCERTAIN?'<p>Vérifie la réception sur le site ou dans tes courriels avant toute nouvelle tentative. Si tu as une confirmation, touche « Envoyé ».</p>':clamp(a.reason || a.notes || 'Formulaire à remplir à la main (compte, captcha ou questions).', 2)}
      ${a.retry_requested_at ? `<div class="s"><span class="pill info">Réessai demandé${a.retry_reason ? ' · ' + esc(a.retry_reason) : ''}</span></div>` : ''}
      <div class="actions">${lnk(a.offer_url, 'Offre')}${lnk(a.cv_link, 'CV')}${lnk(a.letter_link, 'Lettre')}</div>
      <div class="actions"><button class="btn sm" data-app-act="sent" data-id="${Number(a.id)}">Envoyé ✓</button>${a.status===UNCERTAIN?'':`<button class="btn ghost sm" data-app-act="retry" data-id="${Number(a.id)}">Réessayer</button>`}<button class="btn danger sm" data-app-act="abandon" data-id="${Number(a.id)}">Abandonner</button><span class="s" data-app-status="${Number(a.id)}"></span></div>
    </div><div class="side-val"><span class="date">${esc(a.date_found || '')}</span></div></div>`).join('');
  const retryable=d.retryable??(d.total || rows.length);
  const all = retryable ? `<div class="actions" style="margin:0 0 10px"><button class="btn ghost" data-act="retry-all" data-domain="${esc(d.track)}">Réessayer toutes (${retryable})</button></div>` : '';
  return `${todoSeg('manuels', d)}${all}
  <div class="card">${body ? `<div class="rows">${body}</div>` : empty('Aucun envoi manuel. Muse ajoutera ici les candidatures qui ont besoin de toi.')}</div>
  ${pager('manuels', d, 'envoi(s) manuel(s)')}
  <div class="note">« Envoyé » : tu l’as envoyée toi-même. « Réessayer » : Muse la retente à sa prochaine passe d’envoi. « Abandonner » : elle quitte la liste (gardée dans l’historique).</div>`;
}

const KIND_LABEL = { employer_review:'Choix d’entreprise', ats_fact: 'Fait du CV', code: 'Code', reset: 'Mot de passe', 'reset-link': 'Lien', submit: 'Envoi', 'human-check': 'Vérification', 'easy-apply': 'LinkedIn', question: 'Question', 'upload-doc': 'Document', assessment: 'Test', decision: 'Décision', time: 'Horaire' };
const PENDING_LABEL = { account_create: 'Création de compte avec Google', gmail_send: 'Courriel à envoyer', drive_move: 'Déplacement Drive', drive_upload: 'Dépôt Drive' };
const HINTS = {
  ats_fact: 'Réponds oui ou non. Seul un oui autorise cet ajout au CV.',
  code: 'Entre le code reçu (SMS ou courriel).', reset: 'Touche Fait une fois le mot de passe réinitialisé.',
  'reset-link': 'Touche Fait une fois le lien de réinitialisation ouvert.', submit: 'Appuie sur Envoyer sur le site, puis touche Fait ici.',
  'human-check': 'Fais la vérification humaine sur le site, puis touche Fait ici.', 'easy-apply': 'Postule sur LinkedIn toi-même, puis touche Fait ici.',
  question: 'Réponds à la question ci-dessous.', 'upload-doc': 'Le fichier sera rangé dans Drive. Pour le transmettre à un employeur, approuve la candidature dans Muse.',
  assessment: 'Commence le test, ou réponds « Passer ».', decision: 'Choisis ci-dessous.', time: 'Propose une heure ci-dessous.',
};
function tabBesoin(d) {
  // Build 5.12: a question can be linked to one, several or all waiting
  // applications; answering it relaunches every linked application.
  const linkedLine = (n) => {
    const ids = parseAppIds(n.app_ids);
    if (ids === '*') return `<div class="s linked">Concerne : toutes les candidatures en attente (${d.waitingCount ?? '?'}) · tous métiers confondus${n.status === 'ouvert' ? ' · ta réponse les relance toutes' : ''}</div>`;
    if (!ids.length) return '';
    const names = ids.map((i) => (d.needApps || {})[i]).filter(Boolean).map((a) => `${a.company} – ${a.title}${a.track && d.tracks?.length>1?' ('+a.track+')':''}`);
    const shown = names.slice(0, 3).map(esc).join(' · ');
    const more = names.length && ids.length > Math.min(3,names.length) ? ` et ${ids.length - Math.min(3,names.length)} autre(s)` : '';
    return `<div class="s linked">Concerne : ${shown || ids.length + ' candidature(s)'}${more}${n.kind!=='employer_review' && n.status === 'ouvert' ? ` · ta réponse ${ids.length > 1 ? 'les relance' : 'la relance'}` : ''}</div>`;
  };
  const needs = d.needs || [];
  const open = needs.filter((n) => n.status === 'ouvert');
  const done = needs.filter((n) => n.status !== 'ouvert');
  const pending = d.pending || [];
  const pendingHtml = pending.length ? card(`Approbations en attente <span class="count">${pending.length}</span>`,
    pending.map((p) => `<div class="sub-item"><div class="t">${esc(PENDING_LABEL[p.kind] || p.kind)}</div>${p.kind==='account_create'?'<p>'+esc(p.preview)+'</p>':clamp(p.preview, 3)}<div class="actions"><button class="btn" data-approve="${p.id}">Approuver</button><button class="btn ghost" data-refuse="${p.id}">Refuser</button></div></div>`).join('')
    + '<div class="note">Usage unique, expire en 24 h. Muse n’agit que si le texte approuvé est identique.</div>') : '';
  const item = (n) => `<div class="card need">
    <div class="hd"><span>${esc(n.title)}</span><span class="hd-r">${n.kind ? `<span class="pill warn">${esc(KIND_LABEL[n.kind] || n.kind)}</span>` : ''}${n.status === 'ouvert' ? `<button class="icon-btn sm" data-abandon-need="${Number(n.id)}" aria-label="Abandonner cette question" title="Abandonner cette question">${I.x}</button>` : ''}</span></div>
    <div class="bd">${clamp(n.detail, 3)}${HINTS[n.kind] ? `<div class="s hint">${esc(HINTS[n.kind])}</div>` : ''}${linkedLine(n)}
    ${n.kind === 'upload-doc' && n.status === 'ouvert' ? `<div class="upl"><input type="file" data-upload-need="${n.id}" aria-label="Choisir un document à envoyer dans Drive"> <span class="s" data-upload-status="${n.id}"></span></div>` : ''}
    ${n.status === 'ouvert' ? `<form class="up" data-need="${n.id}"><input name="answer" required ${['ats_fact','employer_review'].includes(n.kind)?'pattern="[Oo][Uu][Ii]|[Nn][Oo][Nn]" placeholder="Oui ou non" title="Réponds oui ou non"':'placeholder="Ta réponse…"'} aria-label="Réponse"><button class="btn">Fait</button></form>`
      : n.status === 'abandonne' ? `<div class="s">✕ Abandonnée</div>` : `<div class="s"><span class="ok">✓</span> Fait : ${esc(n.answer || '')}</div>`}</div></div>`;
  return `${todoSeg('besoin', d)}${pendingHtml}
  ${open.length ? open.map(item).join('') : (pending.length ? '' : empty('Rien n’attend ta réponse pour l’instant.'))}
  ${done.length ? section('Déjà fait', done.map(item).join('') + `<div class="actions"><button class="btn ghost" data-act="clear-done-needs" data-domain="${esc(d.track||'')}" data-many="${d.tracks?.length>1?1:0}">Effacer les réponses</button></div>`, { count: done.length }) : ''}`;
}

// ---------- Analyses ----------
function barChart(series) {
  if (!series.length) return empty('Pas encore de données.');
  const W = 640, H = 220, P = 28, max = Math.max(1, ...series.map((s) => s.sent));
  const bw = (W - P * 2) / series.length;
  const bars = series.map((s, i) => {
    const x = P + i * bw + bw * 0.15, w = bw * 0.7, y = (v) => H - P - (v / max) * (H - P * 2);
    const segm = (v0, v1, c) => v1 > v0 ? `<rect x="${x}" y="${y(v1)}" width="${w}" height="${y(v0) - y(v1)}" fill="${c}" rx="3"><title>${s.month}</title></rect>` : '';
    const ans = s.refusee + s.entretien + s.acceptee;
    return segm(0, s.sent, 'var(--c-sent)') + segm(0, ans, 'var(--c-ans)') + segm(0, s.entretien + s.acceptee, 'var(--c-int)')
      + `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${s.month.slice(5)}/${s.month.slice(2, 4)}</text>`
      + `<text x="${x + w / 2}" y="${y(s.sent) - 4}" text-anchor="middle">${s.sent}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Candidatures par mois">${bars}</svg>
  <div class="legend"><span><i style="background:var(--c-sent)"></i>Envoyées</span><span><i style="background:var(--c-ans)"></i>Réponses</span><span><i style="background:var(--c-int)"></i>Entretiens</span></div>`;
}
// Monthly average ATS score of sent CVs (build 5.10.2): one bar per month,
// 0-100 scale, n under the bar. Closed by default (a <details> section).
function atsBarChart(series) {
  if (!series.length) return empty('Pas encore de données.');
  const W = 640, H = 220, P = 28, max = 100;
  const bw = (W - P * 2) / series.length;
  const bars = series.map((s, i) => {
    const x = P + i * bw + bw * 0.15, w = bw * 0.7, y = (v) => H - P - (v / max) * (H - P * 2);
    return `<rect x="${x}" y="${y(s.avg)}" width="${w}" height="${y(0) - y(s.avg)}" fill="var(--c-int)" rx="3"><title>${s.month} : ${s.avg} (n=${s.n})</title></rect>`
      + `<text x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${s.month.slice(5)}/${s.month.slice(2, 4)} (n=${s.n})</text>`
      + `<text x="${x + w / 2}" y="${y(s.avg) - 4}" text-anchor="middle">${s.avg}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Score ATS moyen par mois">${bars}</svg>`;
}
const miniTable = (head, rows) => `<table class="mini"><thead><tr>${head.map((h, i) => `<th${i ? ' class="r"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
function countryFilter(d) {
  const all = A.countries(d.apps || []);
  const sel = d.countriesSel || [];
  if (!all.length) return '';
  return `<div class="chips">${all.slice(0, 12).map(([c, n]) => {
    const on = sel.includes(c);
    const next = on ? sel.filter((x) => x !== c) : [...sel, c];
    return `<a class="chip ${on ? 'on' : ''}" href="/${qs({ tab: 'analyses', months: d.months, track: d.track, countries: next.join(',') || undefined })}">${esc(c)} <span class="count">${n}</span></a>`;
  }).join('')}</div>`;
}
function tabAnalyses(d) {
  // Rates are on ALL sent rows (never on answered only, which reads 100 %).
  const base = scope(d);
  const sel = d.countriesSel || [];
  const f = A.funnel(base);
  const ats = d.ats || [];
  const cal = d.calibration || [];
  const gaps = cal.filter((c) => c.tool_score != null && c.our_score != null);
  const avgGap = gaps.length ? (gaps.reduce((s, c) => s + Math.abs(c.gap ?? (c.tool_score - c.our_score)), 0) / gaps.length).toFixed(1) : null;
  const steps = [['Envoyées', f.sent], ['Réponses', f.answered], ['Entretiens', f.entretien + f.acceptee], ['Acceptées', f.acceptee]];

  const kpis = `<section class="kpis">
    ${kpi('Envoyées', f.sent)}${kpi('Taux de réponse', f.sent ? pct(f.answered / f.sent) : '—', 'info')}
    ${kpi('Entretiens', f.entretien + f.acceptee, 'warn')}${kpi('Acceptées', f.acceptee, 'ok')}</section>`;
  const insights = [...A.insights(base), ...A.advice(base, ats)];
  const li = (t) => `<li>${esc(t)}</li>`;
  const learn = card('À retenir', `<ul class="facts">${insights.slice(0, 4).map(li).join('')}</ul>${insights.length > 4 ? `<details class="more-list"><summary class="lnk">${insights.length - 4} autre(s) conseil(s)</summary><ul class="facts">${insights.slice(4).map(li).join('')}</ul></details>` : ''}`);
  const funnel = card('Entonnoir', steps.map(([l, v]) => `<div class="fn"><span>${l}</span><div class="bar"><i style="width:${f.sent ? Math.max(2, v / f.sent * 100) : 0}%"></i></div><b>${v}</b></div>`).join('')
    + `<div class="note">En préparation : ${f.preparation} · Sans réponse : ${f.sent - f.answered} · Sur ${f.answered} réponses : ${f.refusee} refus, ${f.entretien + f.acceptee} entretiens.</div>`);
  const months = card('Par mois', barChart(A.byMonth(base)));

  const byCountry = A.breakdown(base, 'country');
  const countryHtml = byCountry.length ? section('Par pays', countryFilter(d) + miniTable(['Pays', 'Envoyées', 'Réponse', 'Sans réponse', 'Entretien'],
    byCountry.slice(0, 8).map((r) => `<tr><td>${esc(r.key)}</td><td class="r">${r.sent}</td><td class="r">${pct(r.responseRate)} <span class="s">(${r.answered}/${r.sent})</span></td><td class="r">${r.sent - r.answered}</td><td class="r">${pct(r.interviewRate)}</td></tr>`)), { count: sel.length ? `${sel.length} filtre(s)` : null }) : '';
  const bucketRows = A.atsBuckets(base);
  const scoredUnanswered = bucketRows.reduce((s, b) => s + (b.sent - b.answered), 0);
  const buckets = section('Score ATS et réponses', miniTable(['Score ATS', 'n', 'Réponse', 'Sans réponse', 'Entretien'],
    bucketRows.map((b) => `<tr><td>${b.label}</td><td class="r">${b.n}</td><td class="r">${pct(b.responseRate)}</td><td class="r">${b.sent - b.answered}</td><td class="r">${pct(b.interviewRate)}</td></tr>`))
    + `<div class="note">Seulement les postes avec un score ATS. n = nombre de postes par tranche. Minimum 70 avant envoi : un CV sous 70 ne part pas, il est à corriger d’abord.${scoredUnanswered === 0 && bucketRows.some((b) => b.n) ? ' Échantillon biaisé : tous les postes notés ont déjà reçu une réponse, le taux de réponse ne veut rien dire pour l’instant.' : ''}</div>`);
  const atsMonths = A.atsByMonth(base);
  const atsGraph = atsMonths.length ? section('Score ATS moyen des CV envoyés, par mois', atsBarChart(atsMonths)
    + '<div class="note">Moyenne des scores ATS des CV envoyés chaque mois. n = nombre de postes notés ce mois-ci. Utile seulement quand beaucoup de postes sont notés.</div>') : '';
  const atsRows = ats.map((r) => row(`<div class="t">${esc(r.company)}</div><div class="s">${esc(r.title)} · ${esc(r.city || '')} · ${esc(r.response || '')}</div>${clamp([r.covered, r.missing ? 'Manque : ' + r.missing : ''].filter(Boolean).join(' — '), 2)}`, `<b class="score">${r.score}</b>`)).join('');
  const retro = section('Score ATS rétro', (atsRows ? `<div class="rows">${atsRows}</div>` : empty('Pas encore de score ATS.'))
    + '<div class="note">Le score estime la part des exigences du poste couvertes par le CV envoyé. Moyenne : entretiens 66, refus 55.</div>', { count: ats.length || null });
  const calRows = cal.map((c) => row(`<div class="t">${esc(c.company)}</div><div class="s">${esc(c.title)} · ${esc(c.week)}</div>${clamp(c.note, 2)}`, `<span class="s">nous <b>${c.our_score}</b> · outil <b>${c.tool_score ?? '—'}</b></span>`)).join('');
  const weekly = section('Contrôle hebdomadaire ATS', `<div class="note">4 postes par semaine comparés à un outil gratuit ; si l’écart moyen dépasse 15 points, on ajuste la grille.${avgGap != null ? ` Écart moyen : <b>${avgGap}</b> points.` : ' Score outil en attente.'}</div>${calRows ? `<div class="rows">${calRows}</div>` : ''}`);

  return `${filters('analyses', d)}${kpis}${learn}<div class="grid2">${funnel}${months}</div>${countryHtml}${buckets}${atsGraph}${retro}${weekly}${section('Bilan de Muse · tous les métiers',weeklySummary(d.settings||{}))}`;
}

// ---------- Boîte de réception: Notifications | Messages ----------
const NOTIF_ICON = { reponse: '✉', entretien: '★', rappel: '⏰', plafond: '■', manuel: '✋', erreur: '!', version: '↑', besoin: '?', lu: '✓', 'interview-draft': '✎' };
function inbox(d) {
  const n = d.notifs || [];
  const v = d.voice || [];
  const museName = d.settings?.agent_muse_name || 'Muse';
  const view = d.view === 'messages' ? 'messages' : 'notifs';
  const unread = n.filter((x) => !x.read).length;
  const del = (attr, id) => `<button class="icon-btn sm" ${attr}="${Number(id)}" aria-label="Supprimer">${I.x}</button>`;
  const notifList = n.length ? `<ul class="notes">${n.map((x) => `<li class="${x.read ? '' : 'unread'}" data-item><span class="ic">${NOTIF_ICON[x.kind] || '•'}</span><div class="main">${clamp(x.text, 3)}<div class="s">${fmt(x.at, d.timeZone)}</div></div>${del('data-del-notif', x.id)}</li>`).join('')}</ul>` : empty('Aucune notification.');
  const state = (m) => m.status === 'traite' ? `Traité ✓${m.processed_at ? ' · ' + fmtTime(m.processed_at, d.timeZone) : ''}` : m.status === 'lu' ? `Lu par ${esc(museName)} ✓${m.processed_at ? ' · ' + fmtTime(m.processed_at, d.timeZone) : ''}` : 'Envoyé';
  const msgs = v.length ? `<div class="thread">${[...v].reverse().map((m) => `<div class="msg-wrap" data-item>
      <div class="msg me">${esc(m.text)}<div class="meta"><span class="${m.status === 'nouveau' ? '' : 'ok'}">${state(m)}</span><span>${fmt(m.at, d.timeZone)}</span>${del('data-del-voice', m.id)}</div></div>
      ${m.answer ? `<div class="msg muse"><div class="who">${esc(museName)}</div>${esc(m.answer)}</div>` : ''}</div>`).join('')}</div>` : empty('Aucun message. Écris à Muse ci-dessus.');
  const composer = `<div class="composer"><button class="icon-btn" id="voice-record" aria-label="Dicter">${I.mic}</button>
    <input id="voice-text" placeholder="Écris à ${esc(museName)}…" aria-label="Message à ${esc(museName)}" autocomplete="off">
    <button class="btn" id="voice-send" aria-label="Envoyer">${I.send}</button></div><div id="voice-status" class="s"></div>`;
  return `<div class="inbox-head">${seg([['/?tab=notifications', 'Notifications', view === 'notifs', unread || null], ['/?tab=notifications&view=messages', 'Messages', view === 'messages', null]])}
    <div class="actions">${unread && view === 'notifs' ? '<button class="btn ghost" data-act="read">Tout marquer lu</button>' : ''}${view === 'notifs' && n.length ? '<button class="btn danger" data-act="clear-notifs">Effacer les notifications</button>' : ''}${view === 'messages' && v.length ? '<button class="btn danger" data-act="clear-voice">Effacer les messages</button>' : ''}</div></div>
  <section data-view="notifs" ${view === 'notifs' ? '' : 'hidden'}><div class="card">${notifList}</div></section>
  <section data-view="messages" ${view === 'messages' ? '' : 'hidden'}>${msgs}${card('', composer)}
    <div class="note">${esc(museName)} lit tes messages à ses passes et coche « Lu ». Un message de réglage crée une demande : il ne change rien tout seul.</div></section>`;
}

// ---------- Réglages ----------
function chapterPicker(d) {
  if (!d.chapters) return '';
  const current = d.chapters.find(c=>c.ended_at==null);
  const chosen = d.chapters.find(c=>String(c.id)===d.chapter);
  const label = chosen ? (chosen===current?'Période en cours':'Période passée') : d.chapter==='all'?'Toutes les périodes':'Recherche en pause';
  const date = chosen && new Date(chosen.started_at*1000).toLocaleDateString('fr-CA',{timeZone:d.timeZone,day:'numeric',month:'short',year:'numeric'});
  return `<div class="period"><label for="chapter-select">${label}${chosen?' · '+(chosen===current?'depuis le ':'du ')+date:''}</label>
    <select id="chapter-select">${!current?'<option value="">En pause</option>':''}${d.chapters.map(c=>`<option value="${c.id}"${chosen===c?' selected':''}>${esc(c.name)}</option>`).join('')}
    <option value="all"${d.chapter==='all'?' selected':''}>Tout</option></select>
    <a class="btn ghost" href="/?tab=reglages#chapters">Gérer</a></div>`;
}
function chapterSettings(d) {
  if (!d.chapters) return '';
  const date=sec=>localDateKey(sec*1000,d.timeZone || 'UTC');
  const shown=sec=>new Date(sec*1000).toLocaleDateString('fr-CA',{timeZone:d.timeZone || 'UTC',day:'numeric',month:'short',year:'numeric'});
  const current=d.chapters.find(c=>c.ended_at==null);
  const cancel='<button class="btn ghost" type="button" data-cancel>Annuler</button>';
  const editor=(c,start=false)=>`<form data-period="${c?'/'+c.id:start?'/start':''}">
    <label>Nom<input required maxlength="80" name="name" value="${esc(c?.name ?? (start?d.season:''))}"></label>
    ${start?'':`<label>Début<input required type="date" name="started_at" value="${c?date(c.started_at):''}"></label>
    ${c && !c.ended_at?'':`<label>Dernier jour<input required type="date" name="ended_at" value="${c?date(c.ended_at-1):''}"></label>`}`}
    <button class="btn">${start?'Commencer':'Enregistrer'}</button> ${cancel}</form>`;
  const end=current?`<details><summary>Terminer cette période</summary>
    <p>Choisis une raison pour mettre les envois de Muse en pause et garder tes candidatures.</p>
    <form data-period="/end">${[['emploi','J’ai trouvé un emploi'],['pause','Je fais une pause'],['etudes','Je retourne aux études'],['autre','Autre']].map(([v,l])=>`<button class="btn ghost" value="${v}">${l}</button>`).join('')}${cancel}</form></details>`:
    `<details><summary>Commencer une nouvelle période</summary><p>Muse reprendra les envois.</p>${editor(null,true)}</details>`;
  return section('Périodes de postulation',`
    <p>Chaque période regroupe tes candidatures entre deux dates. Quand tu commences une nouvelle période, les compteurs repartent de zéro. Tu peux toujours consulter tes résultats précédents.</p>
    ${end}<details><summary>Ajouter une période passée</summary>${editor(null)}</details>
    ${d.chapters.map(c=>`<div class="chapter-row"><strong>${esc(c.name)}</strong>
      <div class="s">${shown(c.started_at)} · ${c.ended_at?'au '+shown(c.ended_at-1):'En cours'}</div>
      <details><summary>Modifier</summary>${editor(c)}</details>
      <details><summary>Supprimer</summary><p>Tes candidatures seront conservées en dehors de cette période.${c.ended_at?'':' Muse fera une pause.'}</p>
      <form data-period="/${c.id}" data-remove><button class="btn danger">Supprimer cette période</button> ${cancel}</form></details></div>`).join('')}`,{id:'chapters'});
}
function chapterControls(api) {
  const picker=document.getElementById('chapter-select');
  if(picker) picker.onchange=()=>{
    const url=new URL(location.href);
    url.searchParams.set('chapter',picker.value);
    for(const key of ['page','months','list']) url.searchParams.delete(key);
    location.assign(url);
  };
  for(const b of document.querySelectorAll('#chapters [data-cancel]')) b.onclick=()=>{
    b.form.reset(); b.closest('details').open=false;
  };
  for(const f of document.querySelectorAll('[data-period]')) f.onsubmit=async e=>{
    e.preventDefault();
    const btn=e.submitter;
    const path=f.dataset.period;
    const method=f.hasAttribute('data-remove')?'DELETE':/^\/\d+$/.test(path)?'PATCH':'POST';
    const data=Object.fromEntries(new FormData(f));
    if(path==='/end') data.reason=btn.value;
    if(method==='PATCH') for(const field of f.querySelectorAll('input[type=date]'))
      if(field.defaultValue===field.value) delete data[field.name];
    btn.disabled=true;
    const res=await api('/api/chapters'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(res.ok) {
      const url=new URL(location.href);url.searchParams.delete('chapter');url.hash='chapters';
      if(url.search===location.search) location.reload();
      else location.replace(url);
      return;
    }
    btn.disabled=false;
    const msg=f.querySelector('[role=alert]')||document.createElement('p');
    msg.setAttribute('role','alert');msg.textContent=(await res.json().catch(()=>({}))).error||'Réessaie dans un instant.';f.append(msg);
  };
}

function weeklySummary(s){
  const week=s.muse_week;
  const weekNote=week?`<p>${esc(week.start)} – ${esc(week.end)} · ${week.days} / 7 jours renseignés</p>
    ${week.state==='measured'?`<p>${week.tokens.toLocaleString('fr-CA')} jetons pour ${week.applications} candidatures. En moyenne, ${week.tokens_per_application.toLocaleString('fr-CA')} jetons par candidature et ${week.measured_pct} % de la capacité quotidienne utilisée.</p>`:
    week.state==='relative'?`<p>${week.tokens_per_application.toLocaleString('fr-CA')} jetons par candidature. Sans relevé de capacité, ce chiffre sert à comparer les semaines. Le pourcentage reste une estimation.</p>`:
    '<p>Données insuffisantes. L’estimation précédente est conservée.</p>'}`:'<p>Première estimation en attente des relevés de Muse.</p>';
  const prev=s.muse_previous_week;
  const delta=week?.tokens_per_application&&prev?.tokens_per_application?Math.round((week.tokens_per_application/prev.tokens_per_application-1)*100):null;
  return `<div class="note">${weekNote}${delta===null?'':`<p>Jetons par candidature par rapport au bilan précédent · ${delta>0?'+':''}${delta} %</p>`}<p>Le samedi, JobBot vérifie les sept jours précédents. Le bilan ajuste l’estimation sans changer tes plafonds.</p></div>`;
}

function tabReglages(d) {
  const s = d.settings || {}; const p = s.muse_pct ?? 0;
  const cost = s.cost_per_app || 0.04;
  const est = A.capFromGauge(p, cost);
  const dailyCap = s.daily_cap ?? 0;
  const countries = s.countries || [];
  const perCountry = s.jobs_per_country || {};
  const allCountries = ALL_COUNTRIES;
  const totalPerCountry = allCountries.reduce((n, c) => n + (countries.includes(c) ? (Number(perCountry[c]) || 0) : 0), 0);
  const google = d.google || {};
  // Build 5.12: linked volume (bus 2485/2486). r = share of found offers
  // that end up sent over 7 days (from the passes' pipeline records).
  const ratio = d.ratio || null;
  const vol = linkVolume('daily_cap', dailyCap, { cost, r: ratio ? ratio.r : null });
  const volNote = (ratio
    ? `Réel sur 7 jours : ${Math.round(ratio.r * 100)} % des offres trouvées partent (${ratio.sent} envoyées sur ${ratio.found} trouvées).`
    : 'Pas encore de mesure réelle : estimation de 20 % des offres trouvées qui partent.')
    + (vol.offers_needed_uncapped > OFFERS_MAX ? ` Avec ce taux, ${dailyCap} candidatures par jour demanderaient ${vol.offers_needed_uncapped} offres par jour ; avec ${OFFERS_MAX} offres au plus, le maximum réaliste est ${vol.reachable_cap} par jour. Le blocage est après la recherche, pas dans le nombre d’offres.` : '')
    + ` Lettres / jour est un objectif, pas une limite. La capacité réelle doit être mesurée pour chaque installation. Valeur utilisée partout : daily_cap = ${dailyCap}.`;
  // Build 5.13 (the owner 03/12, app messages 32-33): when the CVs-per-day
  // number was last changed, and by whom, so he sees it in Settings.
  const capChange = s.daily_cap_updated_at
    ? `<div class="note">Dernier changement : <b>${dailyCap}</b> CV à poster par jour, modifié par ${esc(s.daily_cap_updated_by || 'Muse')} le ${fmt(s.daily_cap_updated_at, d.timeZone)}.</div>`
    : '';

  const status = `<div class="card status ${s.paused ? 'paused' : ''}"><div class="bd row-flex"><div><div class="t">${s.paused ? 'JobBot est en pause' : 'JobBot est actif'}</div><div class="s">${s.paused ? 'Muse n’envoie rien.' : `Jusqu’à ${dailyCap} candidatures par jour · aujourd’hui ${d.cap?.used ?? 0} / ${d.cap?.cap ?? dailyCap}`}</div></div>
    <button class="btn ${s.paused ? '' : 'danger'}" data-act="pause">${s.paused ? '▶ Reprendre' : '❚❚ Pause'}</button></div></div>`;

  const activities = [
    ['Recherche d’offres',"Cherche de nouvelles offres, calcule tes chances d'être accepté, lit le mandat et prépare un CV ciblé pour chaque poste.",['pass_search_time']],
    ['Vérification',"L'IA Cloudflare propose les changements, Muse vérifie les faits, puis lettres et CV sont optimisés pour le score ATS.",['pass_validation_time']],
    ['Envoi',"À l’heure prévue, ouvre Muse. Vérifie le poste et les fichiers, puis approuve chaque candidature avant l’envoi.",['pass_send_time']],
    ['Courriels',"Muse classe les réponses, les refus et les invitations, puis note les échéances et les contacts.",['pass_sweep_morning_time','pass_sweep_evening_time']],
    ['Tes messages',"Muse répond à tes messages et vérifie les onglets, les compteurs et les horaires.",['pass_read_midnight_time','pass_read_noon_time']],
    ['Suivi',"Relances à faire et entrevues à venir, préparées à l'avance.",['pass_ats_time']]
  ];
  const description=key=>key==='pass_contacts_time'
    ? 'Noter ou récupérer les contacts reçus, les ajouter et préparer les relances.'
    : activities.find(a=>a[2].includes(key))?.[1] ?? '';
  const applied=key=>s.confirmed_times?.[key.slice(5,-5)] || '';
  const badge=(key,time)=>{
    const ran=applied(key);
    const previous=s[reviewByKey[key]?.applied];
    const msg=ran===time?'Horaire confirmé':ran?'En attente · heure active '+ran:
      previous&&previous!==time?'À confirmer · ancienne heure '+previous:'À confirmer par Muse';
    return `<span role="status" data-applied="${esc(ran)}" class="pill ${ran===time?'ok':'warn'}">${esc(msg)}</span>`;
  };
  const passRow = (time, who, what, key) => `<div class="pass"${key==='pass_send_time'?' data-send-slot':''}><span class="tm">${key ? `<input type="time" data-passtime="${key}" value="${time}" aria-label="Heure de la passe ${esc(what)}">` : `<b>${time}</b>`}</span><span><b>${esc(who)}</b> · ${esc(what)}${key==='pass_send_time'?'<span class="approval-label">Ton accord dans Muse</span>':''}<small>${esc(description(key))}</small>${badge(key,time)}</span></div>`;
  const museName = s.agent_muse_name || 'Muse';
  // Build 5.14.1 (the owner 09/12): pass hours grouped by common task, not by
  // agent — each group in chronological order (sorted by the real time, so a
  // changed hour still lands in the right place).
  const reviewByKey = Object.fromEntries(REVIEW_PASSES.map((c) => [c.key, c]));
  const groups = [
    ['Candidatures', [
      [s.pass_search_time || '05:41', s.managed_ai?museName+' + IA Cloudflare':museName, 'Recherche', 'pass_search_time'],
      [s.pass_validation_time || '07:00', museName+' + IA Cloudflare', 'Vérification du CV', 'pass_validation_time'],
      [s.pass_send_time || '10:00', museName, 'Envoi', 'pass_send_time'],
      [s.pass_ats_time || '13:17', museName, 'Suivi (score ATS)', 'pass_ats_time'],
    ]],
    ['Messages de l\u2019appli', [
      [s.pass_read_midnight_time || '00:00', museName, 'Minuit', 'pass_read_midnight_time'],
      [s.pass_read_noon_time || '12:00', museName, 'Midi', 'pass_read_noon_time'],
    ]],
    ['Courriels', [
      [s.pass_sweep_morning_time || '09:00', museName, 'Matin', 'pass_sweep_morning_time'],
      [s.pass_contacts_time || '09:00', museName, 'Contacts et relances', 'pass_contacts_time'],
      [s.pass_sweep_evening_time || '17:00', museName, 'Soir', 'pass_sweep_evening_time'],
    ]],
  ];
  for(const group of groups)group[1]=group[1].filter(row=>{
    const extra=reviewByKey[row[3]];
    return !extra||(!s.managed_ai&&(!s.review_passes||s.review_passes.includes(extra.pass)));
  });
  const passes = section('Passes quotidiennes', `
    ${groups.map(([title, rows], i) => `<div class="t" style="margin:${i === 0 ? 10 : 14}px 0 4px">${esc(title)}</div>
    ${rows.slice().sort((a, b) => a[0].localeCompare(b[0])).map(([time, who, what, key]) => passRow(time, who, what, key)).join('')}`).join('')}
    <div class="note">Horaires de ${esc(d.timeZone||'ton installation')}. Touche une heure pour la modifier. Muse confirme le changement après avoir vérifié son calendrier. L’IA Cloudflare aide pour les modifications du CV, Muse vérifie avant envoi. Deux passes lisent tes messages, à minuit et à midi par défaut.</div>`, { open: true });

  const names = section('Nom de Muse', `
    <div class="field first"><label for="name-muse">Nom de Muse</label><input type="text" id="name-muse" maxlength="40" value="${esc(s.agent_muse_name || 'Muse')}" data-agent-name="agent_muse_name"></div>
    <div class="note">Le nom est repris dans les passes et les messages. Un nom modifié s’enregistre tout de suite.</div>`);

  const countryBoxes = allCountries.map((c) => {
    const on = countries.includes(c);
    return `<div><label class="check"><input type="checkbox" data-country="${esc(c)}" ${on ? 'checked' : ''}> <b>${esc(c)}</b>${on ? '' : ' <span class="s">désactivé</span>'}</label>${on?locationForm(c,s,esc):''}</div>`;
  }).join('');
  const plan=initialPlan(s,d.tracks||s.tracks||[]);
  const matrix=plan.rows.map((r,i)=>`<div class="track-budget">
    <div class="track-head"><label for="track-${i}"><b>${esc(r.track)}</b><span class="s">${plan.rows.length===1?'Répartition par pays':'Candidatures par jour'}</span></label>
      <input ${plan.rows.length===1?'hidden':''} id="track-${i}"  type="number" inputmode="numeric" min="0" max="60" data-track-total="${i}" value="${r.total}" aria-label="Candidatures par jour · ${esc(r.track)}"></div>
    <div class="track-countries">${plan.countries.map((country,j)=>`<label><span>${esc(country)}</span>
      <input type="number" min="0" max="60" inputmode="numeric" value="${r.limits[j]}" data-track-country="${i}" data-col="${j}" aria-label="${esc(r.track)} · ${esc(country)}"></label>`).join('')}</div>
    <div class="s track-zero" ${r.total?'hidden':''}>Aucun envoi programmé.</div>
  </div>`).join('');
  const volume = section('Pays et volume', `
    <div class="field first"><label>Pays de recherche</label><div class="note">Choisis les pays où trouver des offres. Le nombre d’envois se règle par métier ci-dessous.</div>
      <div class="search-quota">${countryBoxes}</div></div>
    <div class="field"><label for="cap">Candidatures par jour</label>
      <div class="note" style="margin:0 0 8px">Le nombre de candidatures que JobBot envoie chaque jour. Plus il y en a, plus ${esc(museName)} utilise de sa capacité : la barre montre la part de ${esc(museName)} réservée à JobBot. Les deux se règlent ensemble.</div>
      <div class="vol-main"><input type="number" min="0" max="60" data-vol="daily_cap" value="${dailyCap}" id="cap"><span class="s">ou règle la part de ${esc(museName)} :</span></div>
      <input type="range" min="0" max="100" step="1" data-vol="muse_pct" value="${p}" id="gauge" aria-label="Part de ${esc(museName)} pour JobBot"><div class="fn2"><span id="gv">${Math.max(p,Math.round(dailyCap*cost*100))} %</span><b><span id="ge">${dailyCap}</span> candidatures / jour</b></div>
      <div class="note" id="capacity-note">${s.muse_week?.state==='measured'?'Estimation fondée sur la dernière semaine mesurée.':'Estimation provisoire pour les nouveaux CV. Un bilan complet est nécessaire.'}</div>
      <div class="vol-status s" role="status" aria-live="polite"></div>
      <div class="quota-title">Répartition des envois</div>
      ${matrix&&plan.countries.length?`<div class="note">Donne une part à chaque métier. Les places sont prises sur le total disponible. La jauge ajuste les métiers et les pays en nombres entiers. Un métier à zéro reste en surveillance.</div>
        <div class="quota-draft note" ${s.application_plan?'hidden':''}>Répartition proposée. Elle s’applique dès que tu modifies un plafond d’envoi ou la jauge.</div>${matrix}`:
        '<div class="note">Choisis au moins un pays et ajoute un métier pour répartir les envois.</div>'}
      <div class="vol-out"><div><span class="s">Lettres à écrire / jour</span><b id="letters">${vol.daily_letters}</b></div><div><span class="s">Offres nécessaires estimées / jour</span><b id="search_target">${vol.daily_search_target}</b></div></div>
      <details class="more-list"><summary class="lnk">Comment c’est calculé</summary><div class="note" id="vol-note">${volNote}</div></details>${capChange}</div>
    ${policyForm(s,esc)}
    <div class="field"><b>Bilan hebdomadaire de ${esc(museName)}</b>${weeklySummary(s)}</div>`);

  const notif = (key, label, desc, def = true) => `<label class="check"><input type="checkbox" data-notif="${key}" ${(def ? s[key] !== false : s[key] === true) ? 'checked' : ''}> <span><b>${label}</b><span class="s">${desc}</span></span></label>`;
  const notifs = section('Notifications', `
    ${notif('notif_manual', 'Envoi manuel nécessaire', 'Avec la raison, pour savoir quoi faire.')}
    ${notif('notif_info', 'Information demandée', 'Un code, une réinitialisation, une vérification humaine.')}
    ${notif('notif_deadline', 'Échéances et rappels', 'Dates limites, entrevues, salons.')}
    ${notif('notif_ack', 'Accusé de lecture de Muse', 'Une notification quand Muse lit ton message (la coche sur le message reste dans tous les cas).')}
    <div class="field"><button class="btn" id="push-enable">Activer sur ce téléphone</button> <span class="s" id="push-status"></span>
      <div class="note">Notifications même appli fermée. Nécessite Chrome.</div></div>`);

  const account = `<section id="sec-acces" aria-label="Compte"><b>Ton compte Google</b>
    ${!google.connected && d.accountEmail ? '<p>'+esc(d.accountEmail)+'</p>' : ''}
    ${googlePermission(d)}
    <a class="btn ghost" href="/cdn-cgi/access/logout">Se déconnecter</a></section>`;
  const permissions = section('Autorisations d’envoi', `
    <p><b>Fichiers et candidatures</b> · Muse te demande ton accord pour chaque candidature. Le CV et la lettre peuvent être réunis sur une carte si le site le permet. Si le site exige deux dépôts, vérifie les deux cartes dans Muse.</p>
    <p><b>Création de compte</b> · Pour utiliser ton adresse Gmail sur un nouveau site, Muse doit obtenir un accord distinct. Vérifie le site et l’adresse dans À faire. Tu peux refuser. Utiliser Muse dans Chrome peut faciliter la connexion.</p>
    <label class="check"><input type="checkbox" data-consent="uncertain_review" ${s.uncertain_review!==false?'checked':''}><span>Me demander avant de retenir une offre si le lien de l’entreprise avec la défense est incertain. Les exclusions restent actives.</span></label>
    <label class="check"><input type="checkbox" data-consent="blanket_consent" ${s.blanket_consent ? 'checked' : ''}> <span><b>Autoriser les courriels Gmail sans confirmation dans JobBot</b><span class="s">Ce choix concerne les courriels envoyés par JobBot. Il ne donne aucun accord pour transmettre ton CV ou créer un compte.</span></span></label>`);

  const u=d.aiUsage;
  const counter=u?`<p>CV · ${esc(u.day)} UTC</p><ul class="facts"><li>Appels Cloudflare · ${u.calls} / ${u.limits.calls}</li><li>Renvois · ${u.retries} / ${u.limits.retries}</li><li>Questions · ${u.questions} / ${u.limits.questions}</li><li>Neurones réservés · ${u.reserved} / ${u.ceiling}</li></ul><p>${!u.configured?'IA indisponible.':!u.ceiling?'Budget gratuit à confirmer par Muse.':'Réservation prudente, remise à zéro à minuit UTC.'}</p>`:'';
  const tokens = section('Détails techniques · Consommation de Muse', `<p>La jauge estime la part de Muse utilisée. Chaque candidature compte quelques points : changer le nombre d’envois change la part de façon visible. Le nombre de candidatures possibles dépend de la consommation réelle.</p><p>L’IA Cloudflare propose les changements au CV, créé nouveau pour chaque poste. Muse vérifie les faits et les liens, puis te pose ses questions dans À faire. En cas de panne, Muse peut proposer des modifications avec les mêmes contrôles ou garder le texte confirmé.</p>${counter}`);

  // Build 5.15 (the owner 10/12): a short explanation at the very top; to
  // change a setting he writes to Muse in the existing messaging (one
  // sentence, no link, no second box), or uses the settings below.
  const S = (k, def) => esc(s[k] || def);
  const how = section('Comment fonctionne JobBot', `<div class="how">
    <a class="btn ghost" href="/?tab=principal&tour=1">Revoir la visite guidée</a>
    <p>JobBot cherche des offres d’emploi qui correspondent à ton profil. Il prépare ton CV et ta lettre. Chaque candidature exige ton accord dans Muse avant toute transmission à l’employeur. Une nouvelle installation reste en pause.</p>
    <p>${esc(museName)} organise les recherches et vérifie les changements proposés par l’IA. Les étapes prévues à heures fixes sont appelées des « passes ». En cas de doute, consulte À faire ou <a class="lnk" href="/?tab=notifications&view=messages">écris à Muse</a>.</p>
    <ol class="flow">
      ${activities.map(([title,text,keys])=>{
        const rows=keys.map(key=>groups.flatMap(group=>group[1]).find(row=>row[3]===key)).filter(Boolean);
        if(!rows.length)return '';
        const who=keys.includes('pass_sweep_morning_time')
          ? s.managed_ai||s.review_passes&&!s.review_passes.includes('contacts')?`${esc(museName)} matin et soir`:`${esc(museName)} matin et soir · relances à ${S('pass_contacts_time', '09:00')}`
          : `${esc(rows[0][1])} · ${rows.map(row=>esc(row[0])).join(' et ')}`;
        return `<li${keys.includes('pass_send_time')?' data-send-slot':''}><b>${esc(title)}</b> <span class="who" data-flow="${keys.join(' ')}">${who}${rows.some(r=>applied(r[3])!==r[0])?' · à confirmer':''}</span><span>${esc(text)}</span></li>`;
      }).join('')}
    </ol>
    <p class="s">Toutes tes candidatures sont listées dans un tableau Google Sheet (bouton sur l’Accueil). Tes CV et lettres sont rangés dans ton Google Drive. JobBot rassemble tes questions dans À faire. Les cartes d’envoi apparaissent dans Muse. Sans accord, la candidature reste en attente.</p>
    <p class="change">Pour changer un réglage, écris-le simplement à ${esc(museName)} dans la messagerie (l’icône de bulle en haut de l’écran). ${esc(museName)} lit tes messages deux fois par jour, à ${S('pass_read_midnight_time', '00:00')} et à ${S('pass_read_noon_time', '12:00')}, puis te répond. Tu peux aussi modifier les réglages toi-même ci-dessous.</p>
</div>`);
  const domains = section('Domaines de recherche', `<ul class="facts">${(d.tracks || []).map(name=>
    `<li><strong>${esc(name)}</strong> · CV de base — ${esc(d.cvByTrack?.[name] || 'Fourni par Muse pour chaque dossier')}</li>`).join('') || 'Aucun domaine pour le moment.'}</ul>
    <p>Pour ajouter un autre domaine d’emploi ou en changer un, écris-le à Muse, directement ou dans la <a class="lnk" href="/?tab=notifications&view=messages">messagerie de l’appli</a> (la bulle en haut).</p>`);
  return `${how}${account}${section(s.paused?'JobBot en pause':'JobBot actif',status)}${chapterSettings(d)}${domains}${passes}${volume}${notifs}${permissions}${names}${tokens}`;
}

const VIEWS = { amis: friendView, principal: tabPrincipal, notifications: inbox, besoin: tabBesoin, manuels: tabManuels, analyses: tabAnalyses, reglages: tabReglages };

const CSS = `
:root{--bg:#0a0c10;--panel:#12161c;--panel2:#181d24;--line:#232a33;--text:#e8eaed;--dim:#8d95a0;--accent:#5b8cff;--accent2:#1c2a47;
--ok:#3ecf8e;--warn:#f5a524;--bad:#f2555a;--info:#5b8cff;--c-sent:#2a3a55;--c-ans:#5b8cff;--c-int:#3ecf8e;--r:14px}
*{box-sizing:border-box}[hidden]{display:none!important}html,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
a{color:inherit;text-decoration:none}button{font:inherit}
.lnk{color:var(--accent)}.lnk:hover{text-decoration:underline}
.layout{min-height:100vh}
.side{display:none}
.topbar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:8px;height:56px;padding:0 12px 0 16px;background:rgba(10,12,16,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.brand{font-weight:700;letter-spacing:-.01em;font-size:17px}.brand b{color:var(--accent)}
.topbar h1{font-size:17px;font-weight:600;margin:0;display:none}
.top-actions{margin-left:auto;display:flex;gap:4px;align-items:center}
.icon-btn{position:relative;display:inline-grid;place-items:center;width:40px;height:40px;border-radius:12px;border:0;background:transparent;color:var(--dim);cursor:pointer}
.icon-btn:hover,.icon-btn.on{color:var(--text);background:var(--panel2)}
.icon-btn.sm{width:30px;height:30px;border-radius:8px;flex:0 0 30px}
.badge{position:absolute;top:4px;right:3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:var(--bad);color:#fff;font-size:11px;font-weight:600;line-height:17px;text-align:center}
main{max-width:980px;margin:0 auto;padding:16px 14px 96px}
.bnav{position:fixed;left:0;right:0;bottom:0;z-index:40;display:grid;grid-template-columns:repeat(4,1fr);background:rgba(18,22,28,.97);backdrop-filter:blur(10px);border-top:1px solid var(--line);padding-bottom:env(safe-area-inset-bottom)}
.bnav a{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;padding:9px 0 8px;font-size:11px;color:var(--dim)}
.bnav a.on{color:var(--accent)}.bnav .badge{top:3px;right:calc(50% - 22px)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);margin-bottom:12px;overflow:hidden}
.card .hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px 0;font-weight:600}
.card .bd{padding:12px 16px 16px}
details.sec>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px;font-weight:600;cursor:pointer;list-style:none;user-select:none}
details>summary::-webkit-details-marker{display:none}
details.sec>summary .chev{display:inline-grid;color:var(--dim);transition:transform .15s}details.sec[open]>summary .chev{transform:rotate(90deg)}
details.sec>.bd{padding:0 16px 16px}details.sec[open]>summary{padding-bottom:10px}
.count{display:inline-block;min-width:20px;padding:0 7px;border-radius:10px;background:var(--panel2);color:var(--dim);font-size:12px;font-weight:500;text-align:center}
.kpis{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:12px}.kpis-2{grid-template-columns:repeat(2,minmax(0,1fr))}.kpis-home{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;grid-auto-rows:1fr}.kpis-home .held .v{color:#65c9e4}.kpis-home .kpi{min-width:0;overflow-wrap:anywhere;padding:10px}.kpis-home .kpi .l{font-size:13px;line-height:1.35}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:12px 14px}
.kpi .v{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1.2}.kpi .l{color:var(--dim);font-size:12.5px}
.kpi.info .v{color:var(--info)}.kpi.ok .v{color:var(--ok)}.kpi.warn .v{color:var(--warn)}
.grid2{display:grid;gap:12px}.grid2>.card{margin-bottom:0}.grid2{margin-bottom:12px}
.rows .row:first-child{border-top:0}
.row{display:flex;gap:12px;align-items:flex-start;padding:12px 16px;border-top:1px solid var(--line)}
.card>.rows .row{padding:12px 16px}.sec .rows{margin:0 -16px}
.row .main{flex:1;min-width:0}.side-val{display:flex;flex-direction:column;align-items:flex-end;gap:4px;text-align:right;flex:0 0 auto;max-width:42%}
.t{font-weight:600;overflow-wrap:anywhere}.s{color:var(--dim);font-size:13px;overflow-wrap:anywhere}.s .t{color:var(--text)}
.date{color:var(--dim);font-size:12.5px;font-variant-numeric:tabular-nums}
.score{font-size:18px;font-variant-numeric:tabular-nums}
.clamp{color:var(--dim);font-size:13px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;cursor:pointer;overflow-wrap:anywhere}
.clamp.l2{-webkit-line-clamp:2}.clamp.l3{-webkit-line-clamp:3}.clamp.open{-webkit-line-clamp:unset;display:block}
.notes .clamp{color:var(--text);font-size:14px}
.note{color:var(--dim);font-size:12.5px;margin-top:10px}
.foot{color:var(--dim);font-size:13px;margin:4px 2px 12px}.pager{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}.pager span{display:flex;gap:6px}
.facts{margin:0;padding-left:18px}.facts li{margin:5px 0}.facts.num{padding-left:22px}
.sub-item{padding:12px 0;border-top:1px solid var(--line)}.sub-item:first-child{border-top:0;padding-top:2px}
details.sub-item>summary{list-style:none;cursor:pointer;position:relative;padding-right:96px}
.more{position:absolute;right:0;top:2px;font-size:12px;color:var(--accent);border:1px solid #5b8cff55;border-radius:999px;padding:2px 10px}
details.sub-item[open] .more{background:var(--accent2)}
.when{color:var(--accent)}.x-del{float:right}.more-list{margin-top:8px}.more-list>summary{cursor:pointer;list-style:none;font-size:13.5px}
.prep{margin:10px 0 0}.prep dt{font-size:12px;color:var(--dim);text-transform:uppercase;letter-spacing:.04em;margin-top:10px}.prep dd{margin:2px 0 0}
.seg{display:flex;background:var(--panel2);border:1px solid var(--line);border-radius:11px;padding:3px;margin-bottom:10px;gap:2px}
.seg a{flex:1;text-align:center;padding:7px 6px;border-radius:8px;font-size:13px;color:var(--dim);white-space:nowrap}
.seg a.on{background:var(--panel);color:var(--text);box-shadow:0 1px 2px rgba(0,0,0,.4)}
.filters{margin-bottom:4px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.chip{padding:5px 11px;border-radius:999px;border:1px solid var(--line);font-size:13px;color:var(--dim)}.chip.on{color:var(--text);background:var(--accent2);border-color:#5b8cff66}
.pill{display:inline-block;font-size:12px;padding:1px 9px;border-radius:999px;border:1px solid var(--line);white-space:nowrap}
.pill.info{color:var(--info);border-color:#5b8cff55}.pill.ok{color:var(--ok);border-color:#3ecf8e55}.pill.warn{color:var(--warn);border-color:#f5a52455}.pill.bad{color:var(--bad);border-color:#f2555a55}
.btn{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;background:var(--accent);color:#fff;border:0;border-radius:10px;padding:9px 14px;font-weight:600;font-size:14px;cursor:pointer}
.btn.ghost{background:transparent;border:1px solid var(--line);color:var(--text);font-weight:500;padding:8px 12px}
.btn.danger{background:#2a1619;color:var(--bad);border:1px solid #f2555a55}
.btn:disabled{opacity:.6}
.quick{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 12px}
.banner{border-radius:var(--r);padding:12px 14px;margin-bottom:12px;font-size:14px}.banner.warn{background:#2a2112;border:1px solid #f5a52455}
input,select{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:10px;padding:9px 11px;font:inherit;font-size:16px;max-width:100%}
input[type=checkbox]{width:20px;height:20px;accent-color:var(--accent);flex:0 0 20px;margin:2px 0 0}
input[type=range]{width:100%;margin-inline:0;padding:0;accent-color:var(--accent)}
input[type=number]{width:84px}
.field{margin-top:16px}.field.first{margin-top:0}.field>label{display:block;font-size:13px;color:var(--dim);margin-bottom:6px}
.field.two{display:flex;gap:16px;flex-wrap:wrap}.field.two label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--dim)}
.check{display:flex;gap:10px;align-items:flex-start;margin:10px 0;flex-wrap:wrap}.check>span{display:flex;flex-direction:column;flex:1;min-width:200px}
.fn,.fn2{display:grid;grid-template-columns:88px 1fr 44px;gap:10px;align-items:center;margin:7px 0}.fn2{grid-template-columns:auto 1fr;justify-items:end}.fn b{text-align:right;font-variant-numeric:tabular-nums}
.bar{height:8px;background:var(--line);border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent)}
.chart{width:100%;height:auto}.chart text{fill:var(--dim);font-size:12px}.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--dim)}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
table.mini{width:100%;border-collapse:collapse;font-size:13px;margin-top:4px}
.mini th{font-weight:500;color:var(--dim);font-size:12px;text-align:left;padding:6px 4px;border-bottom:1px solid var(--line)}
.mini td{padding:8px 4px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}.mini tr:last-child td{border-bottom:0}.r{text-align:right}
.empty{padding:32px 16px;text-align:center;color:var(--dim);font-size:14px}
.pass{display:grid;grid-template-columns:128px minmax(0,1fr);gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}.pass:first-child{border-top:0}
.pass>span{min-width:0;overflow-wrap:anywhere}.pass small{display:block;color:var(--dim);margin-top:4px;line-height:1.45}.pass .pill{white-space:normal;max-width:100%;margin-top:4px}
.pass[data-send-slot],.flow li[data-send-slot]{background:#102f45;border:1px solid #488aae;border-radius:12px;margin:6px 0}
.pass[data-send-slot]{padding:12px 10px}.flow li[data-send-slot]{padding-right:10px}.flow li[data-send-slot]::before{left:6px}
.approval-label{display:block;color:#92e1ff;font-weight:650;font-size:13px;margin-top:4px}
.pass[data-send-slot] small,.flow li[data-send-slot]>span:last-child{color:#e0f2ff}
@media(max-width:480px){.pass[data-send-slot]{grid-template-columns:1fr}.pass[data-send-slot] .tm{grid-row:2}}
.pass input{max-width:100%;width:128px;padding:6px 8px;font-size:15px}
.btn.sm{padding:6px 10px;font-size:13px}.row.man .actions{margin-top:8px}.linked{margin-top:6px;color:var(--warn)}
.pipe{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.pipe .kpi{padding:8px 10px;min-width:0;overflow-wrap:anywhere}@media(max-width:420px){.pipe{grid-template-columns:repeat(2,minmax(0,1fr))}}.pipe .kpi .v{font-size:20px}
.vol label{min-width:140px}
.row-flex{display:flex;align-items:center;justify-content:space-between;gap:12px}
main .domains{flex-wrap:wrap;overflow:visible}
main .domains a{flex:1 1 auto;max-width:100%;text-align:center;overflow-wrap:anywhere}
.status .btn{flex-shrink:0}.status .row-flex>div{min-width:0}.status{border-color:#3ecf8e44}.status.paused{border-color:#f5a52466}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
form.up{display:flex;gap:8px;margin-top:12px}form.up input{flex:1;min-width:0}
.draft-box{margin-top:4px}
.draft-box label{display:block;font-size:13px;color:var(--dim);margin-bottom:6px}
.draft-box textarea{width:100%;min-height:110px;resize:vertical}
.hint{margin-top:6px}.upl{margin-top:10px}
.need .hd .pill{font-weight:500}.hd-r{display:flex;align-items:center;gap:6px;flex:0 0 auto}.need .hd{align-items:flex-start}
.inbox-head{display:flex;flex-direction:column;gap:2px}.inbox-head .actions{justify-content:flex-end;margin:0 0 10px}
.notes{list-style:none;margin:0;padding:0}.notes li{display:flex;gap:12px;align-items:flex-start;padding:12px 10px 12px 14px;border-top:1px solid var(--line)}.notes li:first-child{border-top:0}
.notes li.unread{background:#141c2a}.notes li.unread .ic{color:var(--accent)}.ic{width:22px;flex:0 0 22px;text-align:center;color:var(--dim)}.notes .main{flex:1;min-width:0}
.composer{display:flex;gap:8px;align-items:center}.composer input{flex:1;min-width:0}
.thread{display:flex;flex-direction:column;gap:10px;margin:4px 0 8px}
.msg-wrap{display:flex;flex-direction:column;gap:6px}
.msg{max-width:88%;padding:10px 12px;border-radius:16px;font-size:14.5px;overflow-wrap:anywhere}
.msg.me{align-self:flex-end;background:var(--accent2);border:1px solid #5b8cff40;border-bottom-right-radius:5px}
.msg.muse{align-self:flex-start;background:var(--panel);border:1px solid var(--line);border-bottom-left-radius:5px}
.msg .who{font-size:12px;color:var(--accent);font-weight:600;margin-bottom:2px}
.msg .meta{display:flex;gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap;margin-top:6px;font-size:12px;color:var(--dim)}
.msg .meta .ok{color:var(--ok)}.need .ok{color:var(--ok)}.msg .meta .icon-btn{width:26px;height:26px;flex-basis:26px;margin:-4px 0}
#sess-bar{position:fixed;left:0;right:0;bottom:0;z-index:99}
#nav-progress{position:fixed;top:0;left:0;height:3px;width:0;background:var(--accent);z-index:100;opacity:0}#nav-progress.on{opacity:1;width:85%;transition:width 2.5s cubic-bezier(.1,.7,.2,1)}
.todo .bd{padding-top:8px}.todo-item{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--line)}.todo-item:first-child{border-top:0}
.todo-item b{min-width:32px;font-size:20px;color:var(--warn);font-variant-numeric:tabular-nums}.todo-item.bad b{color:var(--bad)}.bad-t{color:var(--bad)}.todo-item span{flex:1}.todo-item svg{color:var(--dim)}
.todo{border-color:#f5a52444}.todo.calm{border-color:var(--line)}
details.inner{margin-top:12px;border-top:1px solid var(--line);padding-top:4px}details.inner>summary{display:flex;justify-content:space-between;align-items:center;padding:8px 0;cursor:pointer;list-style:none;font-weight:600}
details.inner>summary .chev{display:inline-grid;margin-right:4px;color:var(--dim);transition:transform .15s}details.inner[open]>summary .chev{transform:rotate(90deg)}
.how p{margin:0 0 10px}.flow{list-style:none;counter-reset:f;margin:0 0 10px;padding:0}
.flow li{counter-increment:f;position:relative;padding:8px 0 8px 38px;border-top:1px solid var(--line);display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline}.flow li:first-child{border-top:0}
.flow li::before{content:counter(f);position:absolute;left:0;top:8px;width:26px;height:26px;border-radius:50%;background:var(--accent2);color:var(--accent);font-weight:700;font-size:13px;display:grid;place-items:center}
.flow .who{color:var(--dim);font-size:12.5px;font-variant-numeric:tabular-nums}.flow li>span:last-child{flex-basis:100%;color:var(--dim);font-size:13.5px}
.how .change{margin:12px 0 0;padding-top:12px;border-top:1px solid var(--line)}
.track-budget{border:1px solid var(--line);border-radius:14px;padding:12px;margin:12px 0;background:rgba(128,150,168,.055)}
.track-head,.track-countries label{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.track-head label,.track-countries span{overflow-wrap:anywhere;min-width:0}
.track-head .s{display:block;font-size:12px;margin-top:3px}
.track-budget input[type=number]{width:70px;min-width:62px;max-width:35%;margin:0;text-align:center;font-size:16px;min-height:42px;padding:7px}
.track-countries{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px 18px;margin-top:10px;border-top:1px solid var(--line);padding-top:10px}
.track-countries label{font-size:14px;margin:0;font-weight:400}
.quota-title{font-weight:650;margin:18px 0 4px}.track-zero{padding-top:8px}
.vol-status:not(:empty){margin-top:8px}.vol-status[data-error]{color:var(--bad)}
.track-zero[hidden],.quota-draft[hidden]{display:none}
.area-edit{font-size:13px;overflow-wrap:anywhere;margin:6px 0}.area-edit summary{cursor:pointer;color:var(--dim)}.area-edit label{display:block;margin:12px 0}.area-edit input:not([type=checkbox]),.area-edit select{display:block;width:100%;max-width:100%;min-width:0;padding:9px;border-radius:8px;color:inherit;background:var(--panel2);border:1px solid var(--line)}
.search-quota>div{min-width:0;flex:1 1 240px}.vol-main{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.vol-out{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}.vol-out>div{background:var(--panel2);border-radius:10px;padding:8px 10px;display:flex;flex-direction:column}.vol-out b{font-size:18px;font-variant-numeric:tabular-nums}
@media(min-width:700px){.kpis{grid-template-columns:repeat(4,1fr)}.kpis-2{grid-template-columns:repeat(2,minmax(0,1fr))}.kpis-home{grid-template-columns:repeat(4,minmax(0,1fr))}.grid2{grid-template-columns:1fr 1fr}.filters{display:flex;gap:10px}.filters .seg{flex:1}.inbox-head{flex-direction:row;align-items:flex-start;justify-content:space-between;gap:12px}.inbox-head .seg{flex:0 1 360px}}
@media(min-width:900px){
 .layout{display:grid;grid-template-columns:232px 1fr}
 .side{display:flex;flex-direction:column;position:sticky;top:0;height:100vh;background:var(--panel);border-right:1px solid var(--line);padding:18px 12px}
 .side .brand{padding:0 10px 18px}
 .side nav{display:flex;flex-direction:column;gap:2px}
 .side nav a{position:relative;display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;color:var(--dim);font-size:14.5px}
 .side nav a:hover{background:var(--panel2);color:var(--text)}.side nav a.on{background:var(--accent2);color:var(--text)}
 .side nav .badge{position:static;margin-left:auto}
 .side .foot-v{margin-top:auto;padding:0 12px;color:var(--dim);font-size:12px}
 .bnav{display:none}.topbar .brand{display:none}.topbar h1{display:block}.topbar{padding:0 24px}
 main{padding:24px 28px 40px}
}`;

export function app(tab, d) {
  if (!VIEWS[tab]) tab = 'principal';
  d = { apps: [], months: 3, track: '', ...d };
  if(['reglages','amis'].includes(tab)) d={...d,track:'',chapter:''};
  const c = d.counts || {};
  const unread = c.unread ?? (d.notifs || []).filter((n) => !n.read).length;
  const todo = (c.needs ?? (d.needs || []).filter((n) => n.status === 'ouvert').length) + (c.pending ?? (d.pending || []).length);
  const badge = (n) => n ? `<span class="badge">${n > 99 ? '99+' : n}</span>` : '';
  const navLinks = (cls) => NAV.map(([k, l, icon, tabs]) => `<a data-tour="${k}" class="${tabs.includes(tab) ? 'on' : ''}" href="/?tab=${k}"${tabs.includes(tab) ? ' aria-current="page"' : ''}>${icon}<span>${l}</span>${k === 'besoin' ? badge(todo) : ''}</a>`).join('');
  const inboxOn = tab === 'notifications';
  const msgView = inboxOn && d.view === 'messages';
  const museName = d.settings?.agent_muse_name || 'Muse';
  const bar = !['reglages','amis'].includes(tab) && d.tracks?.length > 1 ? `<nav class="domains" aria-label="Domaines de recherche">${d.tracks.map(name =>
    `<a href="/${qs({tab,track:name,view:d.view,months:d.months})}"${name === d.track ? ' aria-current="page"' : ''}>${esc(name)}</a>`).join('')}</nav>` : '';
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">${PWA_HEAD}<title>JobBot · ${TITLES[tab]}</title>
<style>${CSS}${tab==='amis'?friendsCSS:''}.domains{display:flex;gap:4px;overflow:auto;background:#131820;border:1px solid #293342;padding:4px;border-radius:14px;margin-bottom:14px}
.domains a{flex:1 0 auto;display:grid;place-items:center;min-height:44px;border-radius:10px;color:#bdcadc;padding:0 12px;font-weight:600}
.domains a[aria-current]{background:#204375;color:white}
.brand{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btn,.btn.sm,.icon-btn,.icon-btn.sm,.seg a,.chip{min-height:44px;min-width:44px}
:focus-visible{outline:2px solid #83ceff;outline-offset:2px}
.period{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;margin:12px 0}
.period label{grid-column:1/-1;color:#bfcee0;font-size:13px}
.period select,#chapters input{width:100%;min-height:44px;font-size:16px;border:1px solid #334358;background:#131922;color:white;border-radius:10px;padding:7px;color-scheme:dark}
:focus-visible{outline:3px solid #85c5ff;outline-offset:2px}#sec-acces{padding:12px 4px 20px;overflow-wrap:anywhere}#sec-acces .btn{margin-top:8px}
.replay{display:flex;width:fit-content;min-height:44px;align-items:center;margin-left:auto}
#chapters{scroll-margin-top:66px}#chapters .bd summary{min-height:44px;display:flex;align-items:center;color:#9dcaff;cursor:pointer}
#chapters .bd>details:first-of-type>summary{background:#204375;border-radius:10px;padding:0 12px;color:white}
#chapters label{display:block;margin:10px 0}#chapters button{margin:4px 0}
.chapter-row{border-top:1px solid #303744;padding-top:12px;margin-top:8px;overflow-wrap:anywhere}
#chapters [role=alert]{color:#ffb0a6}
@media(max-width:359px){
  .topbar .brand{font-size:15px;white-space:normal;overflow-wrap:anywhere;line-height:1.15}
  .draft-box .btn,#push-enable{max-width:100%;white-space:normal;overflow-wrap:anywhere;justify-content:center}
  .mini th,.mini td{padding-inline:2px;overflow-wrap:anywhere}
  .mini th{hyphens:auto}
}
</style></head><body>
<div class="layout">
<aside class="side"><div class="brand">Job<b>Bot</b>${d.track ? ' · '+esc(d.track) : ''}</div><nav aria-label="Navigation principale">${navLinks()}</nav><div class="foot-v">JobBot · build ${BUILD}</div></aside>
<div class="content">
<header class="topbar"><div class="brand">Job<b>Bot</b>${d.track ? ' · '+esc(d.track) : ''}${!['reglages','amis'].includes(tab) && d.chapters ? '<small style="display:block;font-size:12px;color:#b9c9de;text-overflow:ellipsis;overflow:hidden">'+esc(d.chapters.find(c=>String(c.id)===d.chapter)?.name || (d.chapter==='all'?'Toutes les périodes':'Recherche en pause'))+'</small>' : ''}</div><h1>${TITLES[tab]}</h1>
<div class="top-actions"><button class="btn ghost" id="install-btn" hidden>Installer</button>
<a class="icon-btn${tab==='amis'?' on':''}" href="/?tab=amis" data-tour="amis" aria-label="Amis" title="Amis"${tab==='amis'?' aria-current="page"':''}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="7" r="3.5"/><path d="M2 20v-1a7 6 0 0 1 14 0v1M16 4a3.5 3.5 0 0 1 0 7M18 14q4 1 4 6"/></svg></a>
<a class="icon-btn${msgView ? ' on' : ''}" href="/?tab=notifications&view=messages" data-tour="messages" aria-label="Messages à ${esc(museName)}">${I.chat}</a>
<a class="icon-btn${inboxOn && !msgView ? ' on' : ''}" href="/?tab=notifications" data-tour="notifications" aria-label="Notifications${unread ? ` (${unread} non lues)` : ''}">${I.bell}${badge(unread)}</a></div></header>
<main>${tab==='principal'&&!d.showTour?'<a class="lnk replay" href="/?tab=principal&tour=1">Visite guidée</a>':''}${bar}${['reglages','amis'].includes(tab)?'':chapterPicker(d)}${tab === 'reglages' && d.timezoneMissing ? '<div class="banner warn">Fuseau horaire non configuré : renseigner JOBBOT_TIME_ZONE avant la mise en service.</div>' : ''}${VIEWS[tab](d)}</main>
</div>
<nav class="bnav" aria-label="Navigation principale">${navLinks()}</nav>
</div>
<div id="nav-progress" aria-hidden="true"></div>

<script>
const VAPID_KEY=${JSON.stringify(String(d.vapidPublicKey || ''))};
const MUSE_NAME=${JSON.stringify(d.settings?.agent_muse_name || 'Muse')};
const sessionGone=()=>{if(document.getElementById('sess-bar'))return;const bar=document.createElement('div');bar.id='sess-bar';bar.style.cssText='background:#f5a524;color:#111;padding:14px 16px;font-weight:600;text-align:center;cursor:pointer';bar.textContent='Session expirée. Touche ici pour te reconnecter.';bar.onclick=()=>location.reload();document.body.appendChild(bar);};
const api=async(u,o)=>{let r;try{r=await fetch(u,Object.assign({redirect:'manual',credentials:'same-origin'},o||{}));}catch(e){return{ok:false,status:0,json:async()=>({})};}if(r.type==='opaqueredirect'||r.status===401){sessionGone();}return r;};
const post=(u,b)=>api(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
${d.chapters ? '('+chapterControls.toString()+')(api);' : ''}
const del=(u)=>api(u,{method:'DELETE'});
const flash=(el,ok,okText,status)=>{let m=el.parentElement.querySelector('.save-msg');if(!m){m=document.createElement('span');m.className='save-msg s';m.style.marginLeft='8px';el.parentElement.appendChild(m);}m.textContent=ok?okText:'Non enregistré ('+status+')';m.style.color=ok?'#3ecf8e':'#f2555a';if(ok)setTimeout(()=>{m.textContent='';},2500);};
// Build 5.15: a thin bar shows at once when a page link is tapped, so the
// app never looks frozen while the next page loads.
document.addEventListener('click',(e)=>{const a=e.target.closest('a[href^="/?"],a[href="/"]');if(!a||a.target==='_blank'||e.ctrlKey||e.metaKey)return;const b=document.getElementById('nav-progress');if(b)b.className='on';});
window.addEventListener('pageshow',()=>{const b=document.getElementById('nav-progress');if(b)b.className='';});
// Chrome fetches a tab in advance when the finger touches its link.
try{if(HTMLScriptElement.supports&&HTMLScriptElement.supports('speculationrules')){const sr=document.createElement('script');sr.type='speculationrules';sr.textContent=JSON.stringify({prefetch:[{where:{href_matches:'/?tab=*'},eagerness:'moderate'}]});document.head.appendChild(sr);}}catch(e){}
// Long text: tap to open / close.
function expandText(c){c.setAttribute('aria-expanded',String(c.classList.toggle('open')));}
document.addEventListener('click',e=>{const c=e.target.closest('[data-clamp]');if(c&&!e.target.closest('a,button'))expandText(c);});
document.addEventListener('keydown',e=>{if(e.target.matches('[data-clamp]')&&['Enter',' '].includes(e.key)){e.preventDefault();expandText(e.target);}});
// Install button (Chrome): shown only when the browser offers it.
let deferredInstall=null;window.addEventListener('beforeinstallprompt',(e)=>{e.preventDefault();deferredInstall=e;const b=document.getElementById('install-btn');if(b){b.hidden=false;b.onclick=async()=>{b.hidden=true;deferredInstall.prompt();deferredInstall=null;};}});
// Inbox: delete one item, mark all read, delete everything.
const afterRemove=(li)=>{const list=li.parentElement;li.remove();if(list&&!list.querySelector('[data-item]')){list.outerHTML='<div class="empty">Rien ici.</div>';}};
document.querySelectorAll('[data-del-notif],[data-del-voice]').forEach((b)=>b.onclick=async(e)=>{e.stopPropagation();b.disabled=true;
 const r=b.dataset.delNotif?await del('/api/notifications/'+b.dataset.delNotif):await del('/api/voice/'+b.dataset.delVoice);
 if(r.ok)afterRemove(b.closest('[data-item]'));else{b.disabled=false;b.title='Erreur ('+r.status+')';}});
document.addEventListener('click',async e=>{const b=e.target.closest('button[data-act]');if(!b)return;
 if(b.dataset.act==='clear-notifs'&&!confirm('Effacer toutes les notifications ? Les notifications « à faire » restent.'))return;
 if(b.dataset.act==='clear-voice'&&!confirm('Effacer tous les messages ? Les messages que Muse n’a pas encore lus seront perdus.'))return;
 if(b.dataset.act==='clear-done-needs'&&!confirm(b.dataset.many==='1'?'Effacer uniquement les réponses propres à '+b.dataset.domain+' ? Les réponses communes et les demandes en attente restent.':'Effacer les réponses déjà données ? Les demandes en attente restent.'))return;
 b.disabled=true;let r;
 if(b.dataset.act==='read') r=await post('/api/notifications/read',{});
 else if(b.dataset.act==='clear-notifs') r=await del('/api/notifications');
 else if(b.dataset.act==='clear-voice') r=await del('/api/voice');
 else if(b.dataset.act==='clear-done-needs') r=await del('/api/needs/answered'+(b.dataset.domain?'?track='+encodeURIComponent(b.dataset.domain):''));
 else if(b.dataset.act==='pause') r=await post('/api/settings',{paused:${d.settings?.paused ? 'false' : 'true'}});
 if(r&&r.ok)location.reload();else{b.disabled=false;b.textContent='Erreur, réessaie';}});
// Build 5.12: manual sends (Envoyé / Réessayer / Abandonner) and Réessayer toutes.
document.querySelectorAll('[data-app-act]').forEach((b)=>b.onclick=async()=>{const act=b.dataset.appAct,id=b.dataset.id;
 if(act==='abandon'&&!confirm('Abandonner cette candidature ? Elle quitte la liste des envois manuels.'))return;
 b.disabled=true;const r=await post('/api/applications/'+id+'/'+act,{});const s=document.querySelector('[data-app-status="'+id+'"]');
 if(r.ok){if(act==='retry'){if(s)s.textContent='Réessai demandé à '+MUSE_NAME+'.';}else{const it=b.closest('[data-item]');if(it)afterRemove(it);}}
 else{b.disabled=false;if(s)s.textContent=r.status===409?'Le dossier a changé. Actualise la page.':'Erreur ('+r.status+'), réessaie.';}});
document.addEventListener('click',async e=>{const b=e.target.closest('button[data-act="retry-all"]');if(!b)return;
 if(!confirm('Demander à '+MUSE_NAME+' de réessayer toutes les candidatures en attente à sa prochaine passe ?'))return;
 b.disabled=true;const r=await post('/api/applications/retry-all',{track:b.dataset.domain});let j={};try{j=await r.json();}catch(x){}
 b.textContent=r.ok?('Réessai demandé pour '+(j.queued??0)+' candidature(s)'):'Erreur, réessaie';if(!r.ok)b.disabled=false;});
// Pass times.
document.querySelectorAll('[data-passtime]').forEach(i=>i.onchange=async()=>{
 const previous=i.defaultValue, key=i.dataset.passtime, row=i.closest('.pass');
 i.disabled=true;
 const r=await post('/api/settings',{[key]:i.value});
 const reply=await r.json().catch(()=>({}));
 i.disabled=false;
 const badge=row.querySelector('[data-applied]');
 if(!r.ok){
   i.value=previous;
   flash(i,false,'',r.status);
   i.parentElement.querySelector('.save-msg').textContent=reply.detail||'Heure non enregistrée';
   return;
 }
 i.defaultValue=i.value;
 const active=badge.dataset.applied, ok=active===i.value;
 badge.className='pill '+(ok?'ok':'warn');
 badge.textContent=ok?'Horaire confirmé':active?'En attente · heure active '+active:'À confirmer par Muse';
 const flow=document.querySelector('[data-flow="'+key+'"]');
 if(flow)flow.textContent=MUSE_NAME+' · '+i.value+(ok?'':' · à confirmer');
 flash(i,true,'Enregistré',r.status);
});
// Agent names.
document.querySelectorAll('[data-agent-name]').forEach((i)=>i.onchange=()=>{const patch={};patch[i.dataset.agentName]=i.value;post('/api/settings',patch).then((r)=>flash(i,r.ok,'Enregistré',r.status));});
// Interview reply drafts: save the corrected text, or ask Muse to send it.
const saveDraft=async(id,requestSend,btn)=>{const ta=document.querySelector('[data-draft="'+id+'"]');const st=document.querySelector('[data-draft-status="'+id+'"]');if(!ta)return;btn.disabled=true;const r=await post('/api/interview-replies',{app_id:+id,draft:ta.value,request_send:!!requestSend});if(r.ok){const j=await r.json().catch(()=>({}));if(st)st.textContent=j.status==='à envoyer'?('À envoyer par '+MUSE_NAME+' à sa prochaine passe ✓'):'Brouillon enregistré';}else{if(st)st.textContent='Non enregistré ('+r.status+')';}btn.disabled=false;};
document.querySelectorAll('[data-save-draft]').forEach((b)=>b.onclick=()=>saveDraft(b.dataset.saveDraft,false,b));
document.querySelectorAll('[data-send-draft]').forEach((b)=>b.onclick=()=>saveDraft(b.dataset.sendDraft,true,b));
// Build 5.13: delete an upcoming interview (X) and pause / resume its mails.
document.querySelectorAll('[data-dismiss-interview]').forEach((b)=>b.onclick=async(e)=>{e.preventDefault();e.stopPropagation();if(!window.confirm('Supprimer cette entrevue ? Elle ne s’affichera plus dans les entrevues à venir.'))return;b.disabled=true;const r=await post('/api/interviews/'+b.dataset.dismissInterview+'/dismiss',{dismissed:1});if(r.ok)location.reload();else{b.disabled=false;b.textContent='Erreur, réessaie';}});
const mailFlag=async(id,patch,btn)=>{btn.disabled=true;const r=await post('/api/interviews/'+id+'/mail',patch);if(r.ok)location.reload();else{btn.disabled=false;btn.textContent='Erreur, réessaie';}};
document.querySelectorAll('[data-mail-pause]').forEach((b)=>b.onclick=()=>mailFlag(b.dataset.mailPause,{mail_paused:1},b));
document.querySelectorAll('[data-mail-resume]').forEach((b)=>b.onclick=()=>mailFlag(b.dataset.mailResume,{mail_paused:0},b));
document.querySelectorAll('[data-mail-show]').forEach((b)=>b.onclick=()=>mailFlag(b.dataset.mailShow,{calendar_accepted:0},b));
const saveToggles=async(sel,attr,cb)=>{const patch={};document.querySelectorAll(sel).forEach((x)=>{patch[x.dataset[attr]]=x.checked;});const r=await post('/api/settings',patch);if(!r.ok)cb.checked=!cb.checked;flash(cb.closest('label').lastElementChild||cb,r.ok,'Enregistré',r.status);};
document.querySelectorAll('[data-notif]').forEach((cb)=>cb.onchange=()=>saveToggles('[data-notif]','notif',cb));
document.querySelectorAll('[data-consent]').forEach((cb)=>cb.onchange=()=>saveToggles('[data-consent]','consent',cb));
// Messages to Muse (typed or dictated).
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
function listen(btn,out,cb){if(!SR){out.textContent='La dictée n’est pas disponible dans ce navigateur.';return;}const r=new SR();r.lang='fr-FR';r.interimResults=true;btn.disabled=true;r.onresult=(ev)=>{let fin='',inter='';for(let i=ev.resultIndex;i<ev.results.length;i++){const t=ev.results[i][0].transcript;if(ev.results[i].isFinal)fin+=t;else inter+=t;}out.textContent=inter?'Écoute : « '+inter+' »':'';cb(fin+inter,fin!=='');};r.onerror=()=>{btn.disabled=false;out.textContent='Je n’ai pas compris, réessaie.';};r.onend=()=>{btn.disabled=false;};r.start();}
${preferenceScript}
document.querySelectorAll('[data-held]').forEach(b=>b.onclick=async()=>{
 b.disabled=true;
 try{const r=await post('/api/applications/response',{application_id:+b.dataset.held,expected_updated_at:+b.dataset.version,attended:b.dataset.value==='1'});
 if(r.ok){location.reload();return;}}catch{}
 b.disabled=false;b.textContent='Actualise la page et réessaie';
});
const vr=document.getElementById('voice-record');if(vr)vr.onclick=()=>listen(vr,document.getElementById('voice-status'),(t)=>{document.getElementById('voice-text').value=t;});
const vt=document.getElementById('voice-text');
const vs=document.getElementById('voice-send');if(vs){const send=async()=>{const t=vt.value.trim();if(!t)return;vs.disabled=true;const r=await post('/api/voice',{text:t});document.getElementById('voice-status').textContent=r.ok?('Envoyé. '+MUSE_NAME+' le lit à sa prochaine passe.'):'Erreur, réessaie.';if(r.ok)setTimeout(()=>location.reload(),500);else vs.disabled=false;};vs.onclick=send;if(vt)vt.onkeydown=(e)=>{if(e.key==='Enter')send();};}
// Build 5.12: linked volume. Same formula as the server (v512.linkVolume);
// the server answer is the one kept on screen.
const VOL={cost:${Number(d.settings?.cost_per_app) || 0.04},r:${JSON.stringify(clampR(d.ratio ? d.ratio.r : null))},max:${OFFERS_MAX}};
const volCalc=(ch,v)=>{v=Math.max(0,+v||0);let cap=ch==='muse_pct'?Math.round(Math.min(100,v)/100/VOL.cost):ch==='daily_search_target'?Math.floor(Math.min(VOL.max,v)*VOL.r):Math.round(v);cap=Math.max(0,Math.min(60,cap));const need=cap>0?Math.ceil(cap/VOL.r):0;return{daily_cap:cap,muse_pct:Math.max(0,Math.min(100,Math.round(cap*VOL.cost*100))),daily_letters:cap,daily_search_target:Math.min(VOL.max,need)};};
const volShow=(o)=>{const note=document.getElementById('vol-note');if(note)note.textContent='Estimation sur sept jours · '+Math.round(VOL.r*100)+' % des offres trouvées aboutissent à un envoi selon le taux retenu. Pour '+o.daily_cap+' candidatures, il faudrait environ '+Math.ceil(o.daily_cap/VOL.r)+' offres. L’objectif de recherche est limité à '+VOL.max+' par jour.';document.querySelectorAll('[data-vol]').forEach((i)=>{if(o[i.dataset.vol]!=null)i.value=o[i.dataset.vol];});const gv=document.getElementById('gv');if(gv)gv.textContent=Math.max(o.muse_pct,Math.round(o.daily_cap*VOL.cost*100))+' %';const ge=document.getElementById('ge');if(ge)ge.textContent=o.daily_cap;const le=document.getElementById('letters');if(le&&o.daily_letters!=null)le.textContent=o.daily_letters;const se=document.getElementById('search_target');if(se&&o.daily_search_target!=null)se.textContent=o.daily_search_target;};
const divideVolume=(${distribute.toString()});
const splitVolume=(${scaleRows.toString()});
let savedPlan=${JSON.stringify(tab==='reglages'?initialPlan(d.settings||{},d.tracks||d.settings?.tracks||[]):{rows:[],countries:[]}).replace(/</g,'\\u003c')};
let lastVol={...volCalc('daily_cap',${Number(d.settings?.daily_cap)||0}),muse_pct:${Number(d.settings?.muse_pct)||0}};
const volumeStatus=(msg,bad=false)=>{const box=document.querySelector('.vol-status');if(box){box.toggleAttribute('data-error',bad);box.textContent=msg;}};
const showRows=rows=>{
 document.querySelectorAll('[data-track-total]').forEach(el=>{
   const row=rows[+el.dataset.trackTotal];el.value=row.total;el.closest('.track-budget').querySelector('.track-zero').hidden=!!row.total;
 });
 document.querySelectorAll('[data-track-country]').forEach(el=>{el.value=rows[+el.dataset.trackCountry].limits[+el.dataset.col];});
};
let volT,flushVol,writing=Promise.resolve(),turn=0;
const saveVolume=(payload,el,delay=0)=>{
 if(!delay&&volT){clearTimeout(volT);volT=null;flushVol();}
 const ticket=++turn;
 volumeStatus('Enregistrement…');
 const write=()=>{writing=writing.then(async()=>{
   const r=await post('/api/settings/volume',payload);let j={};try{j=await r.json();}catch{}
   if(r.ok&&j.ok&&j.daily_cap!=null){
     lastVol=j;
     if(j.application_plan)savedPlan=j.application_plan;
     if(j.jobs_per_country){
       document.querySelectorAll('[data-percountry]').forEach(input=>{input.value=j.jobs_per_country[input.dataset.percountry]||0;});
       const _sqt=document.getElementById('search-quota-total');if(_sqt)_sqt.textContent='Total : '+Object.values(j.jobs_per_country).reduce((n,v)=>n+v,0)+' / jour';
     }
   }
   if(ticket!==turn)return;
   if(!r.ok||!j.ok){
     volShow(lastVol);showRows(savedPlan.rows);
     volumeStatus(j.error==='assign_country_first'?'Choisis d’abord un pays.':j.error==='assign_track_first'?'Donne d’abord un nombre à un métier.':r.status===422?'Ce nombre dépasse le plafond. Ajuste d’abord le total quotidien.':'Non enregistré. Réessaie.',true);return;
   }
   if(j.daily_cap!=null){volShow(j);showRows(savedPlan.rows);}
   const draft=document.querySelector('.quota-draft');if(draft)draft.hidden=true;
   volumeStatus('Enregistré');
 });};
 if(delay){flushVol=write;clearTimeout(volT);volT=setTimeout(()=>{volT=null;write();},delay);}else write();
};
document.querySelectorAll('[data-vol]').forEach(i=>i[i.type==='range'?'oninput':'onchange']=()=>{
 const value=+i.value;
 if(!i.value||!i.checkValidity()){volShow(lastVol);volumeStatus("Entre un total de 0 à 60.",true);return;}
 const ch=i.dataset.vol,v=volCalc(ch,value);
 if(ch==='muse_pct')v.muse_pct=value;
 volShow(v);showRows(splitVolume(v.daily_cap,savedPlan.rows,divideVolume));
 saveVolume({changed:ch,value},i,300);
});
document.querySelectorAll('[data-track-total],[data-track-country]').forEach(i=>i.onchange=()=>{
 const row=savedPlan.rows[+(i.dataset.trackTotal??i.dataset.trackCountry)];
 if(!i.value||!i.checkValidity()){showRows(savedPlan.rows);volumeStatus('Entre un nombre entier de 0 à 60.',true);return;}
 const change={changed:i.hasAttribute('data-col')?'track_country':'track_total',track:row.track,value:+i.value};
 if(i.hasAttribute('data-col'))change.country=savedPlan.countries[+i.dataset.col];
 saveVolume(change,i,0);
});
document.querySelectorAll('[data-country]').forEach((cb)=>cb.onchange=()=>{
 const cs=[...document.querySelectorAll('[data-country]:checked')].map((x)=>x.dataset.country);
 const pc={};document.querySelectorAll('[data-percountry]').forEach((i)=>{if(i.value!=='')pc[i.dataset.percountry]=+i.value;});
 cb.disabled=true;
 post('/api/settings',{countries:cs}).then((r)=>{
 if(!r.ok){cb.disabled=false;cb.checked=!cb.checked;flash(cb,false,'',r.status);return;}
 sessionStorage.setItem('jobbot-open','volume');location.reload();});});
document.querySelectorAll('[data-percountry]').forEach((i)=>i.onchange=()=>{
 const pc={};document.querySelectorAll('[data-percountry]').forEach((x)=>{if(x.value!=='')pc[x.dataset.percountry]=+x.value;});
 post('/api/settings',{jobs_per_country:pc}).then(r=>flash(i,r.ok,'Enregistré',r.status));});
try{if(sessionStorage.getItem('jobbot-open')==='volume'){sessionStorage.removeItem('jobbot-open');const gg=document.getElementById('gauge');if(gg){const sec=gg.closest('details');if(sec){sec.open=true;sec.scrollIntoView();}}}}catch(e){}
if(location.hash){const t=document.getElementById(location.hash.slice(1));if(t&&t.tagName==='DETAILS')t.open=true;}
// Phone notifications (Web Push). In a browser without push (in-app
// browsers), explain that Chrome is needed and offer to open it there.
const pe=document.getElementById('push-enable');
if(pe){
 const supported=!!navigator.serviceWorker&&('PushManager'in window);
 const ps=document.getElementById('push-status');
 if(!supported){pe.textContent='Notifications (dans l’appli seulement)';pe.onclick=()=>{
  let p=document.getElementById('notify-panel');if(p){p.remove();return;}
  p=document.createElement('div');p.id='notify-panel';p.className='card';p.style.cssText='position:fixed;left:12px;right:12px;bottom:84px;z-index:50';
  p.innerHTML='<div class="bd"><b>Les notifications ont besoin de Chrome.</b><div class="s" style="margin-top:6px">Ce navigateur ne peut pas afficher de notifications. Ouvre l’appli dans Chrome pour les activer.</div><div class="actions"><button class="btn" id="notify-open-chrome">Ouvrir dans Chrome</button><button class="btn ghost" id="notify-close">Fermer</button></div></div>';
  document.body.appendChild(p);
  document.getElementById('notify-close').onclick=()=>p.remove();
  document.getElementById('notify-open-chrome').onclick=()=>{const u=location.href;if(/Android/i.test(navigator.userAgent)){location.href='intent://'+(u.split('://')[1]||u)+'#Intent;scheme=https;package=com.android.chrome;end';}else{window.open(u,'_blank');}p.remove();};};}
 else{
  const urlB64ToU8=(s)=>{const pad='='.repeat((4-s.length%4)%4);const b=atob((s.replace(/-/g,'+').replace(/_/g,'/'))+pad);return Uint8Array.from(b,c=>c.charCodeAt(0));};
  navigator.serviceWorker.ready.then((reg)=>reg.pushManager.getSubscription()).then((sub)=>{if(sub&&Notification.permission==='granted'){pe.textContent='Activées sur ce téléphone';ps.textContent='';}}).catch(()=>{});
  pe.onclick=async()=>{
   ps.textContent='Activation…';pe.disabled=true;
   const fail=(m)=>{ps.textContent=m;pe.disabled=false;};
   try{
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub){
     const perm=await Notification.requestPermission();
     if(perm!=='granted'){fail('Permission refusée. Autorise les notifications dans les réglages de Chrome.');return;}
     let key=VAPID_KEY;
     if(!key){const kr=await api('/api/push/public-key');if(!kr.ok){fail('Clé de notification introuvable ('+kr.status+').');return;}key=(await kr.json()).public_key;}
     if(!key){fail('Le serveur n’a pas donné de clé.');return;}
     sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToU8(key)});
    }
    const j=sub.toJSON();
    const r=await post('/api/push/subscribe',{endpoint:j.endpoint,keys:j.keys});
    if(r.ok){ps.textContent='';pe.textContent='Activées sur ce téléphone';pe.disabled=false;}
    else{fail('Non enregistré ('+r.status+'). Réessaie.');}
   }catch(e){fail('Activation impossible ('+(e&&e.name?e.name:'erreur')+'). Réessaie dans Chrome.');}
  };
 }
}
// Needs: answer, upload, approve / refuse.
document.querySelectorAll('form[data-need]').forEach((f)=>f.onsubmit=async e=>{e.preventDefault();const btn=f.querySelector('button');btn.disabled=true;
 const r=await post('/api/need/'+f.dataset.need+'/reply',{answer:new FormData(f).get('answer')});if(r.ok)location.reload();else{btn.disabled=false;btn.textContent='Erreur';}});
document.querySelectorAll('input[data-upload-need]').forEach((inp)=>inp.onchange=async()=>{
 const f=inp.files[0]; if(!f) return;
 const s=document.querySelector('[data-upload-status="'+inp.dataset.uploadNeed+'"]');
 if(f.size>5*1024*1024){if(s)s.textContent='Fichier trop lourd (5 Mo max).';return;}
 if(s)s.textContent='Envoi…';
 const buf=await f.arrayBuffer(); let bin=''; const bytes=new Uint8Array(buf);
 for(let i=0;i<bytes.length;i+=8192){bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+8192));}
 const resp=await post('/api/drive/upload',{name:f.name,mimeType:f.type||'application/octet-stream',content_base64:btoa(bin)});
 const r=await resp.json().catch(()=>({}));
 if(resp.ok&&r.ok){if(s)s.textContent='Déposé dans Drive.';
  const form=document.querySelector('form[data-need="'+inp.dataset.uploadNeed+'"]');
  if(form){form.querySelector('input[name="answer"]').value=r.drive_url;form.requestSubmit();}}
 else{if(s)s.textContent='Échec de l’envoi, réessaie.';}
});
document.querySelectorAll('[data-abandon-need]').forEach((b)=>b.onclick=async()=>{if(!confirm('Abandonner cette question ? Elle ne sera plus posée.'))return;b.disabled=true;const r=await post('/api/need/'+b.dataset.abandonNeed+'/abandon',{});if(r.ok)location.reload();else{b.disabled=false;b.title='Erreur ('+r.status+')';}});
document.querySelectorAll('[data-approve],[data-refuse]').forEach((b)=>b.onclick=async()=>{const id=b.dataset.approve||b.dataset.refuse;const decision=b.dataset.approve?'approved':'refused';b.disabled=true;const r=await post('/api/pending-actions/'+id+'/decision',{decision});if(r.ok)location.reload();else{b.disabled=false;b.textContent='Erreur, réessaie';}});
${tab==='amis'?friendsScript:''}
${d.showTour ? '</script><script>'+TOUR_SCRIPT : ''}
</script></body></html>`;
  // Preserve the domain on ordinary links, including links opened in another tab.
  return html.replace(/href="\/\?([^"#]*)(#[^"]*)?"/g,(link,params,hash='')=>{
    if (/(^|&)tab=(?:reglages|amis)(&|$)/.test(params)) return link;
    if (d.track && !/(^|&)track=/.test(params)) params+='&track='+encodeURIComponent(d.track);
    if (d.chapter && !/(^|&)chapter=/.test(params)) params+='&chapter='+encodeURIComponent(d.chapter);
    return `href="/?${params}${hash}"`;
  });
}
