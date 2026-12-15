import {queueState} from './offer-checks.js';
import {sheetRow,sheetLayout} from './records.js';
import {profileBank} from './ats-review.js';

// Decisions use explicit evidence supplied by Muse after reading the full listing.
// Unknown constraints go back for clarification. No outbound action from this module.
export const SOURCES=['newsletters','alertes emploi','sites d’emploi','employeurs directs',
  'agences','contacts directs autorisés','enseignement','programmes étudiants et jeunes diplômés'];
const required=['degree_met','permit_met','languages_met','salary_met','experience_met'];
const positive=n=>Number.isSafeInteger(n)&&n>0?n:0;
export function evaluateOffer(o,p){
  if(!o||!o.full_mandate_read||o.full_mandate_read!==true||!o.mandate_text?.trim()||
    !o.verified_url||o.verified_url!==o.offer_url||!/^https:\/\/[^/\s@]+\//.test(o.offer_url))return 'verify_offer';
  if(o.closed===true||o.senior===true&&!p.allow_senior||o.years_required>p.max_years||
    required.some(k=>o[k]===false))return 'ineligible';
  if(o.distance==='far'&&o.mode==='onsite')return 'too_far';
  if(!['near','far'].includes(o.distance)||!['onsite','hybrid','remote','rotation'].includes(o.mode)||
    o.closed!==false||o.senior!==false&&o.senior!==true||
    !Number.isFinite(o.years_required)||o.years_required<0||required.some(k=>o[k]!==true))return 'clarify';
  if(o.distance==='far'&&o.mode==='hybrid'&&![2,3].includes(o.hybrid_days))return 'check_commute';
  if(!['high','medium'].includes(o.chance))return 'low_or_unknown_chance';
  return 'eligible';
}
function activeCell(s,o){
  const p=s.application_plan;
  return !p||p.rows.find(r=>r.track===o.track)?.limits[p.countries.indexOf(o.country)]>0;
}
export function selectOffers(offers,profile,settings,used={}){
  const selected=[],excluded=[],seen=new Set(),countries=settings.countries||[];
  const budget=new Map(countries.map(c=>[c,Math.max(0,positive(settings.jobs_per_country?.[c])-positive(used[c]))]));
  const rank=o=>(o.distance==='near'?0:2)+(o.chance==='high'?0:1);
  for(const o of [...offers].sort((a,b)=>rank(a)-rank(b))){
    let reason=evaluateOffer(o,profile);
    if(reason==='eligible'){
      if(seen.has(o.offer_url))reason='duplicate';
      else if(!activeCell(settings,o))reason='inactive_track_country';
      else if(!budget.get(o.country))reason='country_limit';
      else{
        budget.set(o.country,budget.get(o.country)-1);seen.add(o.offer_url);
        selected.push(o.id);continue;
      }
    }
    excluded.push({id:o.id,reason});
  }
  return {selected,excluded};
}
export async function strategyRoute(req,env,agent,settings){
  if(agent!=='muse')return Response.json({error:'muse_only'},{status:403});
  const queue=await queueState(env.DB,settings);
  if(req.method==='GET')return Response.json({queue,locations:settings.locations,profile:settings.search_profile,sources:SOURCES,countries:settings.countries,
    quotas:settings.jobs_per_country,application_plan:settings.application_plan,minimum:settings.ats_min,paused:settings.paused,max_parallel:10});
  const b=await req.json().catch(()=>null);
  if(req.method!=='POST'||!Array.isArray(b?.offers)||b.offers.length>200||
    b.offers.some(o=>!o||typeof o.id!=='string'||typeof o.mandate_text!=='string'||typeof o.offer_url!=='string')||
    new Set(b.offers.map(o=>o.id)).size!==b.offers.length||
    !Number.isSafeInteger(b.profile?.max_years)||b.profile.max_years<0||typeof b.profile.allow_senior!=='boolean'||
    (b.used!==undefined&&(!b.used||typeof b.used!=='object'||Object.values(b.used).some(n=>!Number.isSafeInteger(n)||n<0))))
    return Response.json({error:'invalid_batch'},{status:422});
  const result=selectOffers(b.offers,b.profile,settings,b.used);
  if(queue)for(const id of result.selected.splice(queue.search?queue.free:0))result.excluded.push({id,reason:'queue_limit'});
  return Response.json({...result,queue,paused:settings.paused});
}

// Compare the same tracks, including historical rows. Never equate row offsets or totals with identities.
const normal=v=>String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
const group=status=>{
  const v=normal(status);
  if(v.startsWith('reecriture'))return 'reecriture';
  if(v.startsWith('refus'))return 'refuse';
  if(v.startsWith('entretien'))return 'entretien';
  if(v.includes('manuel')||v.includes('echec'))return 'manuel';
  if(['envoye','envoyee'].includes(v))return 'envoye';
  return v;
};
const stableId=r=>String(r.sheet_id??'').trim();
const identity=r=>[normal(r.track),normal(r.company),normal(r.title)];
const offer=r=>/^https?:\/\//i.test(r.offer_url?.trim()||'')?r.offer_url.trim():'';
function indexRows(rows,joinIds){
  const index=new Map(),totals=new Map();
  for(const r of rows){
    const id=stableId(r);
    const key=id&&joinIds.has(id)?'id:'+id:JSON.stringify([...identity(r),offer(r)]);
    const status=group(r.status);
    totals.set(status,(totals.get(status)||0)+1);
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(r);
  }
  return {index,totals:Object.fromEntries(totals)};
}
export function compareSheet(apps,sheet){
  const seen=new Set(),joinIds=new Set();
  // Join IDs present on both sides and isolate duplicates even if the URLs differ.
  for(const r of [...apps,...sheet]){
    const id=stableId(r);
    if(id&&seen.has(id))joinIds.add(id);
    if(id)seen.add(id);
  }
  const a=indexRows(apps,joinIds),b=indexRows(sheet,joinIds),differences=[];
  for(const key of new Set([...a.index.keys(),...b.index.keys()])){
    const left=a.index.get(key)||[],right=b.index.get(key)||[];
    const [app]=left,[row]=right;
    let reason=null;
    if(left.length>1||right.length>1)reason='ambiguous';
    else if(!app||!row)reason=key.startsWith('id:')||offer(app||row)?(app?'only_app':'only_sheet'):'verify_identity';
    else if(identity(app).some((v,i)=>v!==identity(row)[i])||
      (stableId(app)&&stableId(row)&&stableId(app)!==stableId(row))||
      (offer(app)&&offer(row)&&offer(app)!==offer(row))||
      (!key.startsWith('id:')&&!offer(app)))reason='verify_identity';
    else if(group(app.status)!==group(row.status))reason='status';
    if(reason)differences.push({reason,applications:left.map(r=>({id:r.id,status:r.status})),
      sheet:right.map(r=>({line:r.line,track:r.track,status:r.status}))});
  }
  return {app:a.totals,sheet:b.totals,differences};
}
export async function reconcileRoute(req,env,agent){
  if(agent!=='muse'||req.method!=='POST')return Response.json({error:'muse_only'},{status:403});
  const body=await req.json().catch(()=>null);
  const layouts=new Map();
  if(Array.isArray(body?.rows)&&body.rows.length<=10000){
    try{
      if(body.headers!==undefined){
        if(!body.headers||typeof body.headers!=='object'||Array.isArray(body.headers))throw Error('invalid_sheet_headers');
        for(const [track,headers] of Object.entries(body.headers))layouts.set(track,sheetLayout(headers));
      }
      body.rows=body.rows.map(r=>{
        if(body.headers&&r?.cells&&!layouts.has(r.track))throw Error('missing_track_headers');
        return sheetRow(r,layouts.get(r?.track));
      });
    }catch(e){return Response.json({error:e.message},{status:422});}
  }
  if(!Array.isArray(body?.rows)||body.rows.length>10000||body.complete!==true||
    body.rows.some(r=>!r||!Number.isSafeInteger(r.line)||r.line<1||
      ['track','title','company','status'].some(k=>typeof r[k]!=='string'||!r[k].trim())||
      (r.offer_url!=null&&typeof r.offer_url!=='string')))return Response.json({error:'complete_snapshot_required'},{status:422});
  const apps=await env.DB.prepare('SELECT id,track,company,title,offer_url,status,sheet_id FROM applications ORDER BY id').all();
  const report=compareSheet(apps.results,body.rows);
  if(layouts.size)report.columns=Object.fromEntries([...layouts].map(([track,m])=>[track,{
    status:m.status+1,reply:m.reply==null?null:m.reply+1,ats_score:m.ats_score==null?null:m.ats_score+1
  }]));
  return Response.json(report,{headers:{'cache-control':'private, no-store'}});
}

// Single, reviewed offer. Create only a preparation row, never a sent event.
export async function intake(req,env,agent,settings,today){
  const fail=(error,status=422)=>Response.json({error},{status});
  if(agent!=='muse'||req.method!=='POST')return fail('muse_only',403);
  if(settings.paused)return fail('paused',409);
  const queue=await queueState(env.DB,settings);
  if(queue&&!queue.search)return fail('queue_full_or_no_volume',409);
  const b=await req.json().catch(()=>null),o=b?.offer,p=b?.profile;
  if(!Number.isSafeInteger(p?.max_years)||p.max_years<0||typeof p.allow_senior!=='boolean'||
    !o||['company','title','track','country','offer_url','cv','source','mandate_text'].some(k=>
      typeof o[k]!=='string'||!o[k].trim()||o[k].length>(k==='mandate_text'?50000:k==='offer_url'?2048:200))||
    !settings.tracks.includes(o.track)||!settings.countries.includes(o.country))return fail('profile_or_offer_incomplete');
  if(env.JOBBOT_MANAGED_AI==='1'||env.JOBBOT_CV_PROFILES_JSON!==undefined){
    const entry=profileBank(env.JOBBOT_CV_PROFILES_JSON)?.get(o.track);
    if(!entry||entry.cv!==o.cv)return fail('track_profile_missing_or_wrong_cv',409);
  }
  const reason=evaluateOffer(o,p);
  if(reason!=='eligible')return fail(reason);
  let url;
  try{url=new URL(o.offer_url);}catch{return fail('verify_offer');}
  if(url.username||url.password||url.protocol!=='https:')return fail('verify_offer');
  url.hash='';
  if(!activeCell(settings,o))return fail('inactive_track_country',409);
  const quota=positive(settings.jobs_per_country?.[o.country]);
  if(!quota)return fail('country_quota_not_configured',409);
  const created=await env.DB.prepare(`INSERT INTO applications(track,date_found,company,title,place,country,mode,status,
    source,cv,chance,offer_url,mandate_text,updated_at)
    SELECT ?,?,?,?,?,?,?,'en attente',?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM cv_templates WHERE label=?)
    AND NOT EXISTS (SELECT 1 FROM applications WHERE offer_url=?)
    AND (SELECT COUNT(*) FROM applications WHERE date_found=? AND country=? ${queue?
      "AND id IN (SELECT app_id FROM offer_checks WHERE block_reason IS NULL AND verified_open_at>unixepoch()-86400)":''})<?
    AND COALESCE((SELECT value FROM settings WHERE key='paused'),'1') IN ('0','false') RETURNING id`)
    .bind(o.track,today,o.company,o.title,String(o.place||'').slice(0,200),o.country,o.mode,o.source,o.cv,
      (o.chance==='high'?'haute':'moyenne'),url.href,o.mandate_text,Math.floor(Date.now()/1000),o.cv,url.href,today,o.country,quota).first();
  if(!created)return fail('duplicate_quota_pause_or_template',409);
  return Response.json({application_id:created.id,phase:'suggest'},{status:201});
}
