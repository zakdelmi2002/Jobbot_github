import {installationTimeZone,localDateKey} from './installation-time.js';

const dateAt=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+86400000*n).toISOString().slice(0,10);
const read=(db,key)=>db.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
const write=(db,key,value,at)=>db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
  .bind(key,typeof value==='object'?JSON.stringify(value):String(value),at);
const response=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});

// Saturday local closes the previous seven full calendar days, including DST changes.
export function weeklyWindow(date){
  const dow=new Date(date+'T12:00:00Z').getUTCDay();
  const end=dateAt(date,-(1+(dow+1)%7));
  return {start:dateAt(end,-6),end};
}
export function estimate(samples){
  const applications=samples.reduce((n,x)=>n+x.applications,0);
  const tokens=samples.reduce((n,x)=>n+x.tokens,0);
  const anchored=samples.length===7&&samples.every(x=>x.daily_budget>0);
  const fractions=anchored?samples.reduce((n,x)=>n+x.tokens/x.daily_budget,0):0;
  const ready=samples.length===7&&tokens>0&&applications>0;
  return {days:samples.length,applications,tokens,
    tokens_per_application:ready?Math.round(tokens/applications):null,
    measured_pct:anchored?Math.round(fractions*1000/samples.length)/10:null,
    cost:ready&&anchored?fractions/applications:null,
    state:ready?(anchored?'measured':'relative'):samples.length<7?'incomplete':'insufficient'};
}

// Called by the existing watchdog. A period is finalized once, with late data accepted
// for an incomplete window. An absent report is never interpreted as zero consumption.
export async function weeklyReview(env,ms=Date.now(),late=false){
  const db=env.DB,today=localDateKey(ms,installationTimeZone(env)),window=weeklyWindow(today);
  const last=JSON.parse((await read(db,'muse_week'))?.value||'null');
  if(last?.end===window.end&&(!late||last.state==='measured'))return last;
  const rows=await db.prepare("SELECT value FROM settings WHERE key BETWEEN ? AND ? ORDER BY key")
    .bind('muse_day:'+window.start,'muse_day:'+window.end).all();
  const at=Math.floor(ms/1000);
  const report={...window,...estimate(rows.results.map(r=>JSON.parse(r.value))),at};
  const writes=[write(db,'muse_week',report,at)];
  if(last&&last.end!==report.end)writes.push(write(db,'muse_previous_week',last,at));
  if(report.cost){
    // Preserve the owner's chosen caps, only recalibrate the estimate.
    writes.push(write(db,'cost_per_app',report.cost,at));
    writes.push(db.prepare(`INSERT INTO settings(key,value,updated_at)
      VALUES('muse_pct',CAST(MIN(100,ROUND(?*COALESCE((SELECT CAST(value AS INTEGER)
      FROM settings WHERE key='daily_cap'),0)*100)) AS INTEGER),?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`).bind(report.cost,at));
  }
  writes.push(db.prepare("DELETE FROM settings WHERE key GLOB 'muse_day:*' AND key<?").bind('muse_day:'+dateAt(today,-21)));
  await db.batch(writes);
  return report;
}

export async function usageReport(req,env,who,ms=Date.now()){
  const db=env.DB,today=localDateKey(ms,installationTimeZone(env));
  if(req.method==='GET')return response({today,window:weeklyWindow(today),review:JSON.parse((await read(db,'muse_week'))?.value||'null')});
  if(req.method!=='POST'||who!=='muse')return response({error:'muse_only'},403);
  const sample=await req.json().catch(()=>null);
  const {day,tokens,daily_budget,applications}=sample||{};
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>=today||day<dateAt(today,-14)||
    !Number.isFinite(Date.parse(day))||dateAt(day,0)!==day||
    ![tokens,applications].every(n=>Number.isSafeInteger(n)&&n>=0)||
    (daily_budget!=null&&(!Number.isSafeInteger(daily_budget)||daily_budget<=0))||applications>60||(!tokens&&applications))
    return response({error:'invalid_completed_day'},422);
  const last=JSON.parse((await read(db,'muse_week'))?.value||'null');
  if(last?.state==='measured'&&day<=last.end)return response({error:'week_closed'},409);
  await write(db,'muse_day:'+day,{day,tokens,daily_budget,applications},Math.floor(ms/1000)).run();
  return response({ok:true,review:await weeklyReview(env,ms,true)});
}
