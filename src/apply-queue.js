import {SEND_CHECK} from './offer-checks.js';
import {CELL_SQL} from './volume.js';
import { installationTimeZone, localDayBounds } from './installation-time.js';
import { ATS_MINIMUM } from './ats.js';
import { driveIdFromLink } from './file-links.js';

export const UNSENT_SQL = "submitted_at IS NULL AND NOT EXISTS (SELECT 1 FROM application_events history "+
  "WHERE history.app_id=applications.id AND history.new_status='envoyé')";
// Compare Drive identities, not two spellings of a URL. No network access.
export function distinctDocuments(row) {
  const cv=driveIdFromLink(row.cv_link),letter=driveIdFromLink(row.letter_link);
  return Boolean(cv && letter && cv!==letter);
}
export const LEASE = 1800;
const READY = "lower(trim(status)) IN ('envoyable','envoyable par muse')";
// Read the setting inside the atomic reservation, not from a stale snapshot.
// Canonical decimal integers 0..100 match parseAtsMinimum in ats.js.
export const APPLY_ATS_SQL = "COALESCE((SELECT CASE WHEN value=CAST(CAST(value AS INTEGER) AS TEXT) "+
  "AND CAST(value AS INTEGER) BETWEEN 0 AND 100 THEN CAST(value AS INTEGER) END "+
  "FROM settings WHERE key='ats_min'),?)";
export const UNCERTAIN='envoi manuel · réception à vérifier';
const MANUAL = new Set(['closed','waiting_user','submission_uncertain','approval_refused','approval_expired','approval_unavailable','captcha','login_required','unknown_required_question','automation_forbidden']);
const response = (data, status=200) => Response.json(data,{status,headers:{'cache-control':'no-store'}});
const error = (code,status) => response({error:code},status);
const empty = () => new Response(null,{status:204,headers:{'cache-control':'no-store'}});
const service = agent => ['muse','chatgpt'].includes(agent);
const str = (v,max) => typeof v === 'string' ? v.trim().slice(0,max) : '';

// The Sheet daily count, old jobs and application event history overlap.
// Use the greatest confirmed count, plus live reservations, not their sum.
const SENT_SQL = "MAX(COALESCE((SELECT sent FROM daily_counts WHERE date=?),0),"+
  "(SELECT COUNT(*) FROM jobs WHERE status='envoye' AND updated_at>=? AND updated_at<?),"+
  "(SELECT COUNT(DISTINCT app_id) FROM application_events WHERE new_status='envoyé' AND at>=? AND at<?))";
const sentArgs=day=>[day.date,day.start,day.end,day.start,day.end];
export const APPLY_QUOTA_SQL = "("+SENT_SQL+"+"+
  "(SELECT COUNT(*) FROM jobs WHERE status='pris en charge' AND updated_at>=? AND updated_at<?)+"+
  "(SELECT COUNT(*) FROM applications WHERE "+READY+" AND claimed_at>?))";
export function applyQuotaArgs(day,now) {
  return [...sentArgs(day),day.start,day.end,now-LEASE];
}
export async function applySchemaReady(env) {
  const cols = await env.DB.prepare('PRAGMA table_info(applications)').all();
  return (cols.results||[]).some(r=>r.name==='apply_result_id');
}
export function platformOf(value) {
  try {
    const u=new URL(value);
    if(u.protocol!=='https:' || u.username || u.password) return 'other';
    const h=u.hostname.toLowerCase();
    for(const [domain,platform] of [['greenhouse.io','greenhouse'],['lever.co','lever'],
      ['ashbyhq.com','ashby'],['workable.com','workable'],['smartrecruiters.com','smartrecruiters'],['teamtailor.com','teamtailor']])
      if(h===domain || h.endsWith('.'+domain)) return platform;
  } catch {}
  return 'other';
}
// This base has no validated profile table. Use a dedicated per-installation
// JSON configuration until the reviewed onboarding/profile migration lands.
export function applyAnswers(env) {
  let data;
  try { data=JSON.parse(env.JOBBOT_APPLY_PROFILE_JSON||'{}'); } catch { return null; }
  if(!data || Array.isArray(data) || typeof data!=='object') return null;
  const out=Object.create(null);
  for(const [key,value] of Object.entries(data)) {
    if(!/^[a-z][a-z0-9_]{0,63}$/.test(key)) continue;
    if(typeof value==='string' && value.length<=2000) out[key]=value;
    else if(typeof value==='boolean' || (typeof value==='number' && Number.isFinite(value))) out[key]=value;
  }
  if(!['first_name','last_name','email'].every(k=>typeof out[k]==='string' && out[k].trim())) return null;
  return out;
}
export async function nextApplication(env,agent,{nowSec,getSettings,requestedId=null}) {
  if(!service(agent)) return error('forbidden',403);
  if(requestedId!==null && (!/^[1-9]\d*$/.test(requestedId)||!Number.isSafeInteger(Number(requestedId))))return error('invalid_application_id',400);
  const s=await getSettings(env);
  if(s.paused || !s.daily_cap) return empty();
  const answers=applyAnswers(env);
  if(!answers) return error('profile_not_configured',409);
  const now=nowSec(),day=localDayBounds(now*1000,installationTimeZone(env));
  // Check a bounded page of document identities before claiming. Repeat all
  // eligibility checks in the atomic write and pin both links against concurrent edits.
  const eligible=(s.operations_v1?'('+SEND_CHECK+') AND ':'')+READY+" AND ats_score>="+APPLY_ATS_SQL+" AND offer_url LIKE 'https://%' "+
    "AND "+UNSENT_SQL+" AND (claimed_at IS NULL OR claimed_at<=?) AND "+CELL_SQL+" "+
    "AND NOT EXISTS(SELECT 1 FROM ats_review candidate JOIN ats_review other ON "+
    "json_extract(candidate.state,'$.account_key')=json_extract(other.state,'$.account_key') "+
    "JOIN applications busy ON busy.id=other.app_id WHERE candidate.app_id=applications.id AND busy.claimed_at>?) ";
  const criteria=[ATS_MINIMUM,now-LEASE,day.start,day.end,now-LEASE,day.start,day.end,now-LEASE];
  let row, cursor=null, pages=0;
  do {
    // Leave D1 headroom even if an entire import has unusable documents.
    if(++pages>12)return error('check_document_backlog',409);
    const where=requestedId!==null?'id=? AND ':cursor?'(updated_at,id)>(?,?) AND ':'';
    const bounds=requestedId!==null?[Number(requestedId)]:cursor?[cursor.updated_at,cursor.id]:[];
    const {results}=await env.DB.prepare('SELECT id,updated_at,cv_link,letter_link FROM applications WHERE '+
      where+eligible+' ORDER BY updated_at,id LIMIT 32').bind(...bounds,...criteria).all();
    const pairs=results.filter(distinctDocuments).map(r=>[r.id,r.cv_link,r.letter_link]);
    if(pairs.length){
      row=await env.DB.prepare(
        "UPDATE applications SET claimed_by=?,claimed_at=? WHERE id=("+
        "SELECT id FROM applications WHERE (id,cv_link,letter_link) IN "+
        "(SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?)) AND "+
        eligible+"ORDER BY updated_at,id LIMIT 1) "+
        "AND (SELECT COUNT(*) FROM applications WHERE claimed_at>?)<10 "+
        "AND "+APPLY_QUOTA_SQL+"<MIN(?,MAX(0,MIN(60,CAST(COALESCE((SELECT value FROM settings WHERE key='daily_cap'),'0') AS INTEGER)))) "+
        "AND COALESCE((SELECT value FROM settings WHERE key='paused'),'1') NOT IN ('1','true') "+
        "RETURNING id,track,country,cv,attempts,company,title,offer_url,claimed_at")
        .bind(agent,now,JSON.stringify(pairs),...criteria,now-LEASE,...applyQuotaArgs(day,now),s.daily_cap).first();
      // A full quota or a pause applies to later pages as well.
      if(row || results.length===32 && pairs.length===32)break;
    }
    cursor=results.length===32?results.at(-1):null;
  }while(cursor);
  if(!row) return empty();
  return response({application_id:row.id,track:row.track,country:row.country,cv:row.cv,attempts:row.attempts,company:row.company,title:row.title,offer_url:row.offer_url,
    platform:platformOf(row.offer_url),answers,
    approval:{required:true,scope:'application',group_if_supported:['cv','letter'],time_zone:installationTimeZone(env),
      send_time:s.pass_send_time,confirmed_time:s.confirmed_times?.send??null},files:{cv:'/api/files/link',letter:'/api/files/link'}});
}
export async function applicationResult(req,env,agent,{nowSec,getSettings}) {
  if(!service(agent)) return error('forbidden',403);
  const b=await req.json().catch(()=>null);
  if(!b || !Number.isSafeInteger(b.application_id) || b.application_id<=0 ||
    !['submitted','manual','failed'].includes(b.outcome)) return error('invalid_request',400);
  if(b.outcome==='manual' && !MANUAL.has(b.reason)) return error('invalid_manual_reason',400);
  const evidence=str(b.confirmation_text,4000), reason=str(b.reason,500);
  const screenshot=str(b.screenshot_drive_link,1000);
  if(screenshot && !driveIdFromLink(screenshot)) return error('invalid_screenshot_link',400);
  const id=b.application_id, now=nowSec(), day=localDayBounds(now*1000,installationTimeZone(env));
  const row=await env.DB.prepare('SELECT id,status,claimed_by,claimed_at,attempts,submitted_at FROM applications WHERE id=?').bind(id).first();
  if(!row) return error('application_not_found',404);
  if(row.submitted_at!==null || row.status==='envoyé') return response({ok:true,id,status:'envoyé',already_submitted:true});
  if(row.claimed_by!==agent || row.claimed_at===null) return error('not_claimed',409);
  const submitted=b.outcome==='submitted', failed=b.outcome==='failed';
  if(submitted && !evidence) return error('confirmation_required',400);
  const uncertain=b.outcome==='manual'&&reason==='submission_uncertain';
  const prefs=await getSettings(env);
  const limit=prefs.operations_v1?prefs.retry_policy.attempts:2;
  if(failed&&prefs.operations_v1&&(b.technical!==true||!reason||MANUAL.has(reason)))return error('technical_failure_required',422);
  const next=submitted?'envoyé':uncertain?UNCERTAIN:
    b.outcome==='manual'||(failed && row.attempts+1>=limit)?'envoi manuel':row.status;
  const marker=crypto.randomUUID();
  const note=submitted?evidence:failed&&prefs.operations_v1?
    `[${day.date.slice(8)}/${day.date.slice(5,7)}] essai ${row.attempts+1}/${limit} · ${reason}`:reason||'failed';
  const statements=[env.DB.prepare(
    "UPDATE applications SET status=?,attempts=attempts+?,claimed_by=NULL,claimed_at=NULL,updated_at=?,retry_requested_at=NULL,retry_reason=NULL,"+
    "submitted_at=CASE WHEN ? THEN ? ELSE submitted_at END,apply_result_id=?, "+
    "screenshot_drive_link=COALESCE(NULLIF(?,''),screenshot_drive_link),"+
    "notes=CASE WHEN ?='' THEN notes ELSE trim(COALESCE(notes,'')||char(10)||?) END "+
    "WHERE id=? AND "+READY+" AND claimed_by=? AND claimed_at=? AND submitted_at IS NULL")
    .bind(next,failed?1:0,now,submitted?1:0,now,marker,screenshot,note,note,id,agent,row.claimed_at)];
  // D1 batch is atomic; all side effects are conditioned on the unique winning
  // update, so retries/concurrent reports cannot double count or notify.
  if(prefs.operations_v1) statements.push(env.DB.prepare(`UPDATE offer_checks SET send_checked_at=NULL,
    first_failure=CASE WHEN ? THEN COALESCE(first_failure,?) ELSE first_failure END, block_reason=?
    WHERE app_id=? AND EXISTS(SELECT 1 FROM applications WHERE id=? AND apply_result_id=?)`)
    .bind(failed?1:0,now,failed?'check_receipt':submitted?'submitted':reason,id,id,marker));
  if(submitted) {
    statements.push(env.DB.prepare(
      "INSERT INTO daily_counts(date,sent,manual,source,updated_at) "+
      "SELECT ?,"+SENT_SQL+"+1,0,'apply',? FROM applications WHERE id=? AND apply_result_id=? "+
      "ON CONFLICT(date) DO UPDATE SET sent=excluded.sent,updated_at=excluded.updated_at")
      .bind(day.date,...sentArgs(day),now,id,marker));
    statements.push(env.DB.prepare(
      "INSERT INTO notifications(kind,text,app_id,at,read) SELECT 'info', 'Candidature envoyée : '||company||' / '||title,id,?,0 "+
      "FROM applications WHERE id=? AND apply_result_id=?").bind(now,id,marker));
  }
  if(next!==row.status) statements.push(env.DB.prepare(
    'INSERT INTO application_events(app_id,old_status,new_status,at) SELECT id,?,?,? FROM applications WHERE id=? AND apply_result_id=?')
    .bind(row.status,next,now,id,marker));
  const results=await env.DB.batch(statements);
  if(!results[0].meta.changes) {
    const latest=await env.DB.prepare('SELECT status,submitted_at FROM applications WHERE id=?').bind(id).first();
    if(latest && (latest.submitted_at!==null || latest.status==='envoyé'))
      return response({ok:true,id,status:'envoyé',already_submitted:true});
    return error('not_claimed',409);
  }
  return response({ok:true,id,status:next,attempts:row.attempts+(failed?1:0)});
}
// The private test form uses a real multipart POST, with no persistent storage.
const testHeaders={'content-type':'text/html; charset=utf-8','cache-control':'no-store',
  'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const htmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function uploadTestPage() {
  return new Response('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Test de fichier JobBot</title>'+
    '<h1>Test de téléversement</h1><form method="post" enctype="multipart/form-data" action="/test/upload-form">'+
    '<label>Document PDF <input type="file" name="document" accept="application/pdf" required></label>'+
    '<button type="submit">Vérifier le fichier</button></form></html>',{headers:testHeaders});
}
export async function uploadTestResult(req) {
  if(!req.headers.get('content-type')?.startsWith('multipart/form-data;')) return error('invalid_upload',400);
  const max=10*1024*1024+65536, reader=req.body?.getReader();
  if(!reader) return error('invalid_upload',400);
  const chunks=[];let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>max){await reader.cancel();return error('too_large',422);}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const fd=await new Response(new Blob(chunks),{headers:{'content-type':req.headers.get('content-type')}}).formData().catch(()=>null);
  const file=fd?.get('document');
  if(!file || typeof file==='string' || fd.getAll('document').length!==1) return error('invalid_upload',400);
  if(file.size>10*1024*1024) return error('too_large',422);
  return new Response('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Fichier reçu</title>'+
    '<h1>Fichier reçu</h1><p id="filename">'+htmlEscape(file.name)+'</p><p id="size">'+file.size+
    ' octets</p><p>Aucun fichier conservé.</p></html>',{headers:testHeaders});
}
