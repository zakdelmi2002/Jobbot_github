import {localDateKey} from './installation-time.js';
const fail=(error,status=422)=>Response.json({error},{status});
export const sheetColumns=['date_found','company','title','place','mode','salary','score','chance','medical','status','source','offer_url','cv','letter','mandate','contact','mail','notes','sheet_id','sent_date','reply','ats_score','ats_detail'];
// A:W describes a new workbook only. For existing tabs resolve labels first.
// Google Sheets may return "Offre" or "Postuler" as the display value of a URL.
const headerNames=['Date trouvée','Entreprise','Poste','Ville / Pays','Mode','Salaire','Score','Chance',
  'Médical','Statut','Source','Offre','CV','Lettre','Mandat','Contact','Mail envoyé','Notes','ID',
  'Date envoi','Réponse','Score ATS','Détail score ATS'];
const label=v=>String(v??'').trim().replace(/\s*\(.*\)$/,'').replace(/\s+/g,' ').toLowerCase().normalize('NFC');
const fields=new Map(headerNames.map((name,i)=>[label(name),sheetColumns[i]]));
export function sheetLayout(headers){
  if(!Array.isArray(headers)||headers.length>512)throw Error('invalid_sheet_headers');
  const layout={};
  for(const [i,h] of headers.entries()){
    const key=fields.get(label(h));
    if(!key)continue;
    if(Object.hasOwn(layout,key))throw Error('duplicate_sheet_header');
    layout[key]=i;
  }
  if(['company','title','status','offer_url'].some(k=>layout[k]==null))throw Error('incomplete_sheet_headers');
  return layout;
}
export function sheetRow(r,layout){
  if(!Array.isArray(r?.cells))return r;
  const row={line:r.line,track:r.track};
  if(layout){
    for(const [key,i] of Object.entries(layout))row[key]=r.cells[i];
  }else{
    // Legacy read-only clients can identify rows with A:S. No assumed position for replies or scores.
    sheetColumns.slice(0,19).forEach((key,i)=>{row[key]=r.cells[i]});
  }
  const value=r.offer_url??row.offer_url;
  const link=typeof value==='string'?value:value?.hyperlink;
  row.offer_url=typeof link==='string'&&/^https?:\/\//i.test(link.trim())?link.trim():'';
  return row;
}
export function normalizedCounts(rows){
  const map=new Map();
  for(const r of rows){
    const k=r.status.trim().toLowerCase();
    map.set(k,(map.get(k)||0)+r.count);
  }
  return Object.fromEntries(map);
}
export async function recordResponse(req,db,agent,zone,enabled){
  if(req.method!=='POST'||!['muse','browser'].includes(agent))return fail('forbidden',403);
  const b=await req.json().catch(()=>null),now=Math.floor(Date.now()/1000);
  if(!Number.isSafeInteger(b?.application_id)||!Number.isSafeInteger(b.expected_updated_at))return fail('revision_required');
  const a=await db.prepare('SELECT id,status,interview_at,had_interview,updated_at FROM applications WHERE id=?').bind(b.application_id).first();
  if(!a)return fail('unknown_application',404);
  if(a.updated_at!==b.expected_updated_at)return fail('stale_record',409);
  const attended=b.attended;
  const status=String(b.status??a.status).trim().toLowerCase();
  if(attended!==undefined){
    if(typeof attended!=='boolean'||agent!=='browser'||!a.interview_at||a.interview_at>now||status!==a.status||
       b.interview_at!==undefined)return fail('owner_confirmation_required',403);
  }else if(agent!=='muse'||!['envoyé','entretien','refusé'].includes(a.status.toLowerCase())||
      !['refusé','entretien'].includes(status)||b.evidence_verified!==true)return fail('check_response');
  const at=b.interview_at??a.interview_at;
  if(b.interview_at!==undefined&&(status!=='entretien'||!Number.isSafeInteger(at)||at<1||at>9999999999))return fail('invalid_date');
  const stamp=Math.max(now,a.updated_at+1);
  const date=localDateKey(now*1000,zone);
  const writes=[db.prepare(`UPDATE applications SET status=?,interview_at=?,had_interview=COALESCE(?,had_interview),
    response_date=COALESCE(?,response_date),updated_at=? WHERE id=? AND updated_at=? AND status=?`)
    .bind(status,at,attended===undefined?null:Number(attended),attended===undefined?date:null,stamp,a.id,a.updated_at,a.status)];
  if(enabled&&attended!==undefined){
    writes.push(db.prepare(`INSERT INTO interview_attendance(app_id,interview_at,attended)
      SELECT ?,?,? WHERE changes()=1 ON CONFLICT(app_id,interview_at) DO UPDATE SET attended=excluded.attended`)
      .bind(a.id,a.interview_at,Number(attended)));
    writes.push(db.prepare('UPDATE applications SET had_interview=EXISTS(SELECT 1 FROM interview_attendance WHERE app_id=? AND attended=1) WHERE id=? AND changes()=1').bind(a.id,a.id));
  }
  if(status!==a.status)writes.push(db.prepare('INSERT INTO application_events(app_id,old_status,new_status,at) SELECT ?,?,?,? WHERE changes()=1').bind(a.id,a.status,status,now));
  if(!(await db.batch(writes))[0].meta.changes)return fail('stale_record',409);
  return Response.json({ok:true,status,updated_at:stamp,interview_at:at});
}
// Stable, bounded service pages. Encoding once also avoids character/byte length mismatches.
export const byteJson=data=>new Response(new TextEncoder().encode(JSON.stringify(data)),{headers:{
  'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, no-transform'}});
