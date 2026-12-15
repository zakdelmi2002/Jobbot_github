import {eligibleEmployer,employerCheck} from './employer-review.js';
import {locationReason} from './preferences.js';
const pending=`a.submitted_at IS NULL AND lower(trim(a.status)) IN
  ('envoyable','envoyable par muse','en attente','validation ats','réécriture muse','vérification claude')
  AND NOT EXISTS(SELECT 1 FROM application_events e WHERE e.app_id=a.id AND e.new_status='envoyé')`;
const noQuestion=`NOT EXISTS(SELECT 1 FROM need_items n WHERE n.status IN ('ouvert','open','abandoned') AND COALESCE(n.kind,'')!='employer_review'
  AND (n.app_ids='*' OR EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(n.app_ids) THEN n.app_ids
    WHEN json_valid('['||n.app_ids||']') THEN '['||n.app_ids||']' ELSE '[]' END)
    WHERE CAST(value AS TEXT) IN (CAST(a.id AS TEXT),'*'))))`;
const valid=`c.block_reason IS NULL
  AND a.country IN (SELECT value FROM json_each((SELECT value FROM settings WHERE key='countries')))
  AND a.track IN (SELECT value FROM json_each((SELECT value FROM settings WHERE key='tracks')))
  AND EXISTS(SELECT 1 FROM json_each((SELECT value FROM settings WHERE key='jobs_per_country')) WHERE key=a.country AND value>0)
  AND (NOT EXISTS(SELECT 1 FROM settings WHERE key='application_plan') OR EXISTS(
    SELECT 1 FROM settings plan,json_each(plan.value,'$.rows') r,json_each(r.value,'$.limits') q,json_each(plan.value,'$.countries') k
    WHERE plan.key='application_plan' AND k.key=q.key AND k.value=a.country AND q.value>0 AND json_extract(r.value,'$.track')=a.track))
  AND NOT EXISTS(SELECT 1 FROM applications other WHERE other.id<>a.id AND other.offer_url=a.offer_url
    AND (other.submitted_at IS NOT NULL OR other.status IN ('envoyé','entretien','refusé'))) AND c.verified_open_at>unixepoch()-86400 AND c.verified_open_at<=unixepoch()
  AND c.url=a.offer_url AND c.track=a.track AND c.country=a.country
  AND c.location_policy=COALESCE((SELECT value FROM settings WHERE key='locations'),'[]')
  AND ${noQuestion} AND ${eligibleEmployer}`;
const source=' FROM applications a LEFT JOIN offer_checks c ON a.id=c.app_id WHERE '+pending;
const ranked=`SELECT a.id,a.offer_url,c.verified_open_at,row_number() OVER(PARTITION BY a.offer_url
  ORDER BY c.verified_open_at,a.id) pos`+source+' AND '+valid;
const counted='SELECT id FROM ('+ranked+') WHERE pos=1 ORDER BY verified_open_at,id LIMIT COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key=\'queue_limit\'),30)';
export const SEND_CHECK=`id IN (${counted}) AND EXISTS(SELECT 1 FROM offer_checks c WHERE c.app_id=applications.id
  AND c.send_checked_at>unixepoch()-300 AND c.checked_attempts=applications.attempts)`;
export async function queueState(db,s){
  if(!s.operations_v1)return null;
  const {total,n}=await db.prepare('SELECT (SELECT count(*)'+source+') total,(SELECT count(*) FROM ('+counted+')) n').first();
  const free=s.queue_limit-n;
  return {limit:s.queue_limit,counted:n,blocked:total-n,free,days:s.daily_cap?Math.ceil(n/s.daily_cap):null,
    search:!s.paused&&free>0&&s.daily_cap>0};
}
export async function checkOffer(req,env,agent,s){
  const fail=(error,status=422)=>Response.json({error},{status});
  if(agent!=='muse'||req.method!=='POST')return fail('muse_only',403);
  if(!s.operations_v1)return fail('migration_required',503);
  const b=await req.json().catch(()=>null);
  if(!Number.isSafeInteger(b?.application_id)||!['search','send'].includes(b.stage))return fail('invalid_check');
  const db=env.DB,now=Math.floor(Date.now()/1000);
  const a=await db.prepare('SELECT a.*,c.first_failure,'+noQuestion+' clear'+source+' AND a.id=?').bind(b.application_id).first();
  if(!a||a.offer_url!==b.verified_url||!/^https:\/\//.test(a.offer_url))return fail('different_or_inactive_offer',409);
  const cell=s.application_plan?.rows.find(r=>r.track===a.track)?.limits[s.application_plan.countries.indexOf(a.country)];
  const policy=s.locations.find(x=>x.country===a.country);
  const duplicate=await db.prepare(`SELECT id FROM applications WHERE id<>? AND offer_url=? AND
    (id<? OR submitted_at IS NOT NULL OR status IN ('envoyé','refusé','entretien')) LIMIT 1`).bind(a.id,a.offer_url,a.id).first();
  const send=b.stage==='send';
  if(send&&a.claimed_at&&a.claimed_by!==agent&&a.claimed_at>now-1800)return fail('already_claimed',409);
  let reason=b.open===false?'closed':b.open!==true?'unverified':b.form!==true?'form_unavailable':
    b.account!==true?'account_unavailable':!a.clear?'question':duplicate||b.duplicate!==false?'duplicate':
    !s.countries.includes(a.country)||!s.tracks.includes(a.track)||!(s.jobs_per_country[a.country]>0)||
    s.application_plan&&!(cell>0)||b.quota_ok!==true?'quota':
    (b.place?.country!==a.country?'location_unverified':locationReason(policy,b.place));
  if(!reason&&send&&a.attempts){
    if(!a.first_failure||a.attempts>=s.retry_policy.attempts||now-a.first_failure>=86400*s.retry_policy.days)reason='retry_expired';
    else if(b.receipt_checked!==true||b.already_received!==false)reason='check_receipt';
    else if(b.same_action_approved!==true)reason='approval_required';
  }
  const employer=await employerCheck(db,a,b.employer,now,s.uncertain_review,env.JOBBOT_EXCLUDED_EMPLOYERS);
  reason=reason||employer.reason;
  const manual=send&&['closed','retry_expired'].includes(reason);
  const writes=[db.prepare(`INSERT INTO offer_checks(app_id,url,verified_open_at,block_reason,send_checked_at,checked_attempts,track,country,location_policy)
    SELECT id,offer_url,?,?,?,?,track,country,? FROM applications WHERE id=? AND offer_url=? AND status=? AND attempts=? AND submitted_at IS NULL AND company=? AND title=?
    ON CONFLICT(app_id) DO UPDATE SET url=excluded.url,verified_open_at=excluded.verified_open_at,block_reason=excluded.block_reason,
    send_checked_at=excluded.send_checked_at,checked_attempts=excluded.checked_attempts,track=excluded.track,country=excluded.country,location_policy=excluded.location_policy`)
    .bind(b.open===true?now:null,reason,send&&!reason?now:null,a.attempts,JSON.stringify(s.locations),a.id,a.offer_url,a.status,a.attempts,a.company,a.title)];
  writes.push(...employer.writes);
  if(manual){
    writes.push(db.prepare(`UPDATE applications SET status='envoi manuel',claimed_at=NULL,claimed_by=NULL,
      retry_reason=?,updated_at=? WHERE id=? AND status=? AND offer_url=? AND submitted_at IS NULL AND attempts=? AND EXISTS(SELECT 1 FROM offer_checks WHERE app_id=applications.id AND block_reason=?)`).bind(reason,now,a.id,a.status,a.offer_url,a.attempts,reason));
    writes.push(db.prepare("INSERT INTO application_events(app_id,old_status,new_status,at) SELECT ?,?,'envoi manuel',? WHERE changes()=1").bind(a.id,a.status,now));
  }
  const result=await db.batch(writes);
  if(!result[0].meta.changes)return fail('offer_changed',409);
  const queue=await queueState(db,s);
  if(!queue.free&&queue.days){
    const note='File pleine · '+queue.counted+' postes vérifiés. Recherche suspendue pour environ '+queue.days+' jour(s), sous réserve des prochaines vérifications.';
    await db.prepare(`INSERT INTO notifications(kind,text,at)
      SELECT 'info',?,? WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE kind='info' AND text=? AND at>?)`)
      .bind(note,now,note,now-86400).run();
  }
  const included=!!await db.prepare('SELECT id FROM ('+counted+') WHERE id=?').bind(a.id).first();
  return Response.json({queue,included,classification:employer.classification,block_reason:reason||(!included?'queue_or_question':null),manual});
}
