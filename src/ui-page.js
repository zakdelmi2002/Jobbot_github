// JobBot web v0.7 — professional dark UI (drop-in replacement for page()).
// Usage in index.js: import { page } from './ui-page.js';
//   page(rows, statusFilter, { used, cap })  — cap object optional.
// Rows need: id, company, title, location, url, status, board, created_at.
// "Mettre en file" posts {status:'en file'} to /api/jobs/:id/status (nouveau -> en file).

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUSES = ['nouveau', 'en file', 'pris en charge', 'envoye', 'manuel', 'echec', 'doublon'];
const LABEL = { 'nouveau': 'Nouveau', 'en file': 'En file', 'pris en charge': 'En cours', 'envoye': 'Envoyée', 'manuel': 'À vérifier', 'echec': 'Échec', 'doublon': 'Doublon' };
const TONE = { 'nouveau': 'neutral', 'en file': 'info', 'pris en charge': 'warn', 'envoye': 'ok', 'manuel': 'warn', 'echec': 'bad', 'doublon': 'muted' };

function fmtDate(sec) {
  if (!sec) return '';
  return new Date(sec * 1000).toLocaleDateString('fr-CA', { timeZone: 'America/Toronto', day: '2-digit', month: 'short' });
}

export function page(jobs, q = '', cap = null) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const j of jobs) if (counts[j.status] !== undefined) counts[j.status]++;
  const used = cap?.used ?? counts['envoye'];
  const max = cap?.cap ?? 10;

  const rows = jobs.map((j) => `
    <tr>
      <td class="co">${esc(j.company)}</td>
      <td><a class="title" href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>
        <div class="sub">${esc(j.location || '—')} · ${esc(j.board)}</div></td>
      <td><span class="pill ${TONE[j.status] || 'neutral'}">${esc(LABEL[j.status] || j.status)}</span></td>
      <td class="num">${esc(fmtDate(j.created_at))}</td>
      <td class="act">${j.status === 'nouveau' ? `<button class="btn ghost" data-id="${Number(j.id)}">Mettre en file</button>` : ''}</td>
    </tr>`).join('');

  const tabs = ['', ...STATUSES].map((s) => {
    const n = s ? counts[s] : jobs.length;
    return `<a class="tab ${q === s ? 'on' : ''}" href="/${s ? `?status=${encodeURIComponent(s)}` : ''}">${s ? LABEL[s] : 'Toutes'}<span>${n}</span></a>`;
  }).join('');

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>JobBot</title>
<style>
:root{--bg:#0b0d10;--panel:#111418;--line:#1f242b;--text:#e6e8eb;--dim:#8a919c;--accent:#4f8cff;
--ok:#3ecf8e;--warn:#f5a524;--bad:#f2555a;--info:#4f8cff}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);
font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 28px;border-bottom:1px solid var(--line)}
.brand{font-weight:600;letter-spacing:-.01em}.brand b{color:var(--accent)}
.links a{color:var(--dim);margin-left:18px;font-size:13px}.links a:hover{color:var(--text)}
main{max-width:1180px;margin:0 auto;padding:28px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px}
.kpi{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.kpi .l{color:var(--dim);font-size:12px}.kpi .v{font-size:22px;font-weight:600;margin-top:2px;font-variant-numeric:tabular-nums}
.bar{height:4px;background:var(--line);border-radius:2px;margin-top:8px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent)}
.toolbar{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
.tabs{display:flex;gap:4px;flex-wrap:wrap}
.tab{padding:6px 10px;border-radius:6px;color:var(--dim);font-size:13px}.tab span{margin-left:6px;font-size:12px;opacity:.7}
.tab:hover{color:var(--text)}.tab.on{background:var(--panel);color:var(--text);border:1px solid var(--line)}
form.search{display:flex;gap:8px}
select,input{background:var(--panel);border:1px solid var(--line);color:var(--text);border-radius:6px;padding:7px 10px;font:inherit}
input:focus,select:focus{outline:none;border-color:var(--accent)}
.btn{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:7px 12px;font:inherit;font-weight:500;cursor:pointer}
.btn.ghost{background:transparent;border:1px solid var(--line);color:var(--text);padding:5px 10px;font-size:12px}
.btn.ghost:hover{border-color:var(--accent)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.twrap{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{width:100%;border-collapse:collapse;min-width:620px}
th:first-child,td:first-child{position:sticky;left:0;background:var(--panel);z-index:1}
th{text-align:left;font-weight:500;color:var(--dim);font-size:12px;padding:10px 16px;border-bottom:1px solid var(--line)}
td{padding:12px 16px;border-bottom:1px solid var(--line);vertical-align:top}tr:last-child td{border-bottom:0}
tbody tr:hover{background:#151a20}
.co{font-weight:500;white-space:nowrap}.title:hover{color:var(--accent)}.sub{color:var(--dim);font-size:12px;margin-top:2px}
.num{color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums}.act{text-align:right}
.pill{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid;white-space:nowrap}
.pill.neutral{color:var(--text);border-color:var(--line)}.pill.muted{color:var(--dim);border-color:var(--line)}
.pill.info{color:var(--info);border-color:#4f8cff55}.pill.ok{color:var(--ok);border-color:#3ecf8e55}
.pill.warn{color:var(--warn);border-color:#f5a52455}.pill.bad{color:var(--bad);border-color:#f2555a55}
.empty{padding:48px;text-align:center;color:var(--dim)}
@media(max-width:760px){header,main{padding:14px 16px}.kpis{grid-template-columns:repeat(2,1fr)}
td,th{padding:10px}
form.search{width:100%;flex-wrap:wrap}form.search input{flex:1;min-width:0}}
</style></head><body>
<header><div class="brand">Job<b>Bot</b></div>
<nav class="links"><a href="/api/jobs.csv">Export CSV</a><a href="/api/queue">File (JSON)</a></nav></header>
<main>
<section class="kpis">
  <div class="kpi"><div class="l">Offres suivies</div><div class="v">${jobs.length}</div></div>
  <div class="kpi"><div class="l">En file</div><div class="v">${counts['en file']}</div></div>
  <div class="kpi"><div class="l">Candidatures aujourd'hui</div><div class="v">${used} / ${max}</div><div class="bar"><i style="width:${Math.min(100, Math.round(used / max * 100))}%"></i></div></div>
  <div class="kpi"><div class="l">À vérifier</div><div class="v">${counts['manuel']}</div></div>
</section>
<div class="toolbar">
  <nav class="tabs">${tabs}</nav>
  <form class="search" method="post" action="/api/fetch">
    <select name="board" aria-label="Source"><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="ashby">Ashby</option></select>
    <input name="token" required placeholder="Entreprise (ex. gitlab)" aria-label="Entreprise">
    <button class="btn">Rechercher</button>
  </form>
</div>
<div class="card">${rows ? `<div class="twrap"><table><thead><tr><th>Entreprise</th><th>Poste</th><th>Statut</th><th>Ajoutée</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
  : '<div class="empty">Aucune offre pour l’instant. Lancez une recherche ci-dessus.</div>'}</div>
</main>
<script>
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-id]'); if (!b) return;
  b.disabled = true; b.textContent = '…';
  const r = await fetch('/api/jobs/' + b.dataset.id + '/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'en file' }) });
  if (r.ok) location.reload(); else { b.disabled = false; b.textContent = 'Erreur'; }
});
</script>
</body></html>`;
}
