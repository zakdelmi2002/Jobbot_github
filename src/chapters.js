import {localDayBounds,localDateKey} from './installation-time.js';

// Half-open intervals [start,end). Legacy imports have date_found rather than created_at.
// Keep this expression identical to the index in schema-generic.sql.
const stamp = "COALESCE(submitted_at,unixepoch(date_found),unixepoch(substr(date_found,7,4)||'-'||substr(date_found,4,2)||'-'||substr(date_found,1,2)),updated_at)";
export const seedChapter = `INSERT INTO chapters(name,started_at)
 SELECT 'Depuis le début',min(?,coalesce((SELECT min(${stamp}) FROM applications),?))
 WHERE NOT EXISTS (SELECT 1 FROM chapters)
 AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name='chapters' AND seq>0)`;

export async function readChapters(db,now) {
  const list = () => db.prepare('SELECT * FROM chapters ORDER BY started_at DESC').all();
  let rows = (await list()).results || [];
  if (!rows.length) {
    await db.prepare(seedChapter).bind(now,now).run();
    rows = (await list()).results || [];
  }
  return rows;
}
export function byChapter(filter, chapters, choice) {
  if (!chapters) return filter;
  if (choice === 'all') {
    return { sql:`(${filter.sql}) AND EXISTS (SELECT 1 FROM chapters c WHERE ${stamp} >= c.started_at AND (c.ended_at IS NULL OR ${stamp} < c.ended_at))`,args:filter.args };
  }
  const c = chapters.find(x=>choice ? String(x.id)===choice : x.ended_at==null);
  if (!c) return {sql:'0',args:[]};
  return {sql:`(${filter.sql}) AND ${stamp} >= ?`+(c.ended_at==null?'':` AND ${stamp} < ?`),
    args:[...filter.args,c.started_at,...(c.ended_at==null?[]:[c.ended_at])]};
}
function dateValue(input,zone,end=false) {
  if (Number.isSafeInteger(input)) return input;
  if (typeof input!=='string' || !/^\d{4}-\d\d-\d\d$/.test(input)) return NaN;
  const noon = Date.parse(input+'T12:00Z');
  if (!Number.isFinite(noon) || new Date(noon).toISOString().slice(0,10)!==input) return NaN;
  let bounds = localDayBounds(noon,zone);
  if (bounds.date!==input) bounds=localDayBounds(noon+(bounds.date>input?-86400000:86400000),zone);
  return end ? bounds.end : bounds.start;
}
export function season(now,zone) {
  const [y,m]=localDateKey(now*1000,zone).split('-');
  return ['Hiver','Printemps','Été','Automne'][Math.floor((Number(m)-1)/3)]+' '+y;
}
const fail=(error,status=400)=>Response.json({error},{status});
const ok=()=>Response.json({ok:true});
const conflict=name=>fail('Cette période chevauche « '+name+' ». Ajuste d’abord les dates de la période existante.',409);
export async function chapterRoute(req,db,path,now,zone) {
  const rows=await readChapters(db,now);
  const current=rows.find(c=>c.ended_at==null) || null;
  const suffix=path.slice('/api/chapters'.length);
  const method=req.method;
  if (!suffix && method==='GET') return Response.json({chapters:rows,current},{headers:{'Cache-Control':'no-store'}});
  const body=method==='DELETE'?{}:await req.json().catch(()=>null);
  if (!body || typeof body!=='object') return fail('Données invalides.');
  const old=/^\/\d+$/.test(suffix)?rows.find(c=>c.id===Number(suffix.slice(1))):null;
  // D1 batch rolls back both writes together. A lost race must not flip paused.
  async function change(statement,pause) {
    const flag=db.prepare(`INSERT INTO settings(key,value,updated_at)
      SELECT 'paused',?,? WHERE changes()>0 ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).bind(String(pause),now);
    const [result]=await db.batch([statement,flag]);
    return result.meta.changes ? ok() : fail('La période a changé. Actualise la page.',409);
  }
  if (suffix==='/end' && method==='POST') {
    if (!current) return fail('Aucune période en cours.',409);
    if (!['emploi','pause','etudes','autre'].includes(body.reason)) return fail('Choisis une raison.');
    return change(db.prepare('UPDATE chapters SET ended_at=max(?,started_at+1),end_reason=? WHERE id=? AND ended_at IS NULL').bind(now,body.reason,current.id),1);
  }
  if (method==='DELETE' && old) {
    const stmt=db.prepare('DELETE FROM chapters WHERE id=? AND started_at=? AND ended_at IS ?').bind(old.id,old.started_at,old.ended_at);
    if (old.ended_at==null) return change(stmt,1);
    return (await stmt.run()).meta.changes ? ok() : fail('Période modifiée.',409);
  }
  const start=method==='POST' && suffix==='/start';
  const edit=method==='PATCH' && old;
  if (!start && !edit && !(method==='POST' && !suffix)) return fail('Période introuvable.',404);
  if (start && current) return fail('Termine la période en cours avant d’en commencer une autre.',409);
  const name=body.name===undefined ? old?.name : typeof body.name==='string'?body.name.trim():'';
  if (!name || name.length>80) return fail('Choisis un nom de 1 à 80 caractères.');
  // Closing and restarting during the very same second must remain possible.
  const a=start?Math.max(now,rows[0]?.ended_at || 0):body.started_at===undefined?old?.started_at:dateValue(body.started_at,zone);
  const b=start?null:edit && body.ended_at===undefined?old.ended_at:dateValue(body.ended_at,zone,true);
  if (!Number.isSafeInteger(a) || a<0 || a>now+(start?1:0) ||
      (b!==null && (!Number.isSafeInteger(b) || b<=a || b>now)) ||
      (edit && old.ended_at===null && b!==null) ||
      (typeof body.started_at==='string' && body.started_at===body.ended_at))
    return fail('Choisis une date de début antérieure à la fin, sans date future.');
  const overlap=rows.find(c=>c.id!==old?.id && a<(c.ended_at??Infinity) && (b??Infinity)>c.started_at);
  if (overlap) return conflict(overlap.name);
  const guard='NOT EXISTS (SELECT 1 FROM chapters WHERE id<>? AND started_at<? AND (ended_at IS NULL OR ended_at>?))';
  const args=[old?.id??-1,b??Number.MAX_SAFE_INTEGER,a];
  const stmt=edit
    ? db.prepare('UPDATE chapters SET name=?,started_at=?,ended_at=? WHERE id=? AND started_at=? AND ended_at IS ? AND '+guard).bind(name,a,b,old.id,old.started_at,old.ended_at,...args)
    : db.prepare('INSERT INTO chapters(name,started_at,ended_at) SELECT ?,?,? WHERE '+guard).bind(name,a,b,...args);
  if(start) return change(stmt,0);
  return (await stmt.run()).meta.changes ? ok() : fail('Cette période n’est plus disponible.',409);
}
