import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './src/index.js';
import {platformOf,applyAnswers} from './src/apply-queue.js';
import {localDateKey} from './src/installation-time.js';

const host='https://jobbot.example', now=()=>Math.floor(Date.now()/1000);
const ready='envoyable par muse', sent='envoyé', manual='envoi manuel';
const profile={first_name:'Test',last_name:'Candidate',email:'test@example.invalid',work_authorization:true};
function fixture(t,cap=2){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema-generic.sql',import.meta.url),'utf8'));
  const stmt=(sql,args=[])=>{
    const run=()=>{const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}}};
    return {bind:(...a)=>stmt(sql,a),run:async()=>run(),_run:run,first:async()=>db.prepare(sql).get(...args)??null,
      all:async()=>({results:db.prepare(sql).all(...args)})};
  };
  const DB={prepare:s=>stmt(s),batch:async list=>{db.exec('BEGIN');try{const result=list.map(s=>s._run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
  const env={DB,MUSE_SERVICE_TOKEN:'muse-test',CLAUDE_SERVICE_TOKEN:'claude-test',
    CHATGPT_SERVICE_TOKEN:'chatgpt-test',JOBBOT_TIME_ZONE:'America/Toronto',JOBBOT_APPLY_PROFILE_JSON:JSON.stringify(profile)};
  t.after(()=>db.close());
  const setting=(key,value)=>db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,String(value),now());
  setting('paused','0');setting('daily_cap',cap);
  const add=(id,score=80,status=ready)=>db.prepare('INSERT INTO applications(id,track,date_found,company,title,status,ats_score,offer_url,cv_link,letter_link,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,'Ingénierie','2026-12-11','TestCo','TestRole',status,score,'https://boards.greenhouse.io/test/jobs/'+id,'synthetic_cv_12345','synthetic_letter_12345',id);
  const call=(path,method='GET',body,agent='muse')=>worker.fetch(new Request(host+path,{method,headers:{...(agent?{authorization:'Bearer '+agent+'-test'}:{}),...(body && !(body instanceof FormData)?{'content-type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined}),env);
  const next=agent=>call('/api/apply/next','GET',undefined,agent);
  const result=(application_id,outcome,extra={},agent='muse')=>call('/api/apply/result','POST',{application_id,outcome,...extra},agent);
  const day=()=>localDateKey(Date.now(),env.JOBBOT_TIME_ZONE);
  const get=id=>db.prepare('SELECT * FROM applications WHERE id=?').get(id);
  return {db,env,setting,add,call,next,result,day,get};
}
async function expect(r,status,code){const body=status===204?null:await r.json();assert.equal(r.status,status,JSON.stringify(body));if(code)assert.equal(body.error,code);return body;}
const proof={confirmation_text:'Application received',screenshot_drive_link:'https://drive.google.com/file/d/synthetic_proof_12345/view'};

test('next respects score, status, ordering, pause, cap and expired lease',async t=>{
  const f=fixture(t,1);f.add(1,69);f.add(2,90,'vérification claude');f.add(3);f.add(4);
  f.setting('paused',1);await expect(await f.next(),204);f.setting('paused',0);
  const a=await expect(await f.next(),200);assert.equal(a.application_id,3);assert.equal(a.platform,'greenhouse');
  assert.deepEqual(a.answers,profile);assert.deepEqual(a.files,{cv:'/api/files/link',letter:'/api/files/link'});
  await expect(await f.next(),204);
  f.db.prepare('UPDATE applications SET claimed_at=? WHERE id=3').run(now()-1801);
  assert.equal((await expect(await f.next('chatgpt'),200)).application_id,3);assert.equal(f.get(3).claimed_by,'chatgpt');
  assert.equal(f.get(1).claimed_at,null);assert.equal(f.get(2).claimed_at,null);
});
test('simultaneous claims are distinct; shared cap blocks old jobs route too',async t=>{
  const f=fixture(t,2);for(let i=1;i<=3;i++)f.add(i);
  const res=await Promise.all([f.next(),f.next(),f.next('chatgpt')]);
  assert.deepEqual(res.map(r=>r.status).sort(),[200,200,204]);
  const ids=await Promise.all(res.filter(r=>r.ok&&r.status===200).map(async r=>(await r.json()).application_id));
  assert.equal(new Set(ids).size,2);
  f.db.prepare("INSERT INTO jobs(board,board_token,board_job_id,company,title,title_norm,url,status,created_at,updated_at) VALUES('greenhouse','test','1','C','T','t','https://example.invalid','en file',?,?)").run(now(),now());
  await expect(await f.call('/api/jobs/1/claim','POST',{}),409,'cap_reached');
  assert.equal((await expect(await f.call('/api/cap'),200)).remaining,0);
});
test('submitted is idempotent and quota, event, notification are counted once',async t=>{
  const f=fixture(t,3);f.add(1);f.add(2);
  f.db.prepare("INSERT INTO daily_counts(date,sent,manual,source,updated_at) VALUES(?,1,0,'sheet',?)").run(f.day(),now());
  await expect(await f.next(),200);
  await expect(await f.result(1,'submitted',proof,'chatgpt'),409,'not_claimed');
  await expect(await f.result(1,'submitted'),400,'confirmation_required');
  const results=await Promise.all([f.result(1,'submitted',proof),f.result(1,'submitted',proof)]);
  for(const r of results)await expect(r,200);
  assert.equal(f.get(1).status,sent);assert.ok(f.get(1).submitted_at>0);assert.match(f.get(1).notes,/Application received/);
  assert.equal(f.get(1).screenshot_drive_link,proof.screenshot_drive_link);
  assert.equal(f.db.prepare('SELECT sent FROM daily_counts').get().sent,2);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM application_events WHERE app_id=1').get().n,1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM notifications WHERE app_id=1').get().n,1);
  assert.equal((await expect(await f.call('/api/cap'),200)).used,2);
  await expect(await f.next(),200);await expect(await f.next(),204);
});
test('manual reasons are strict; failures retry once and then become manual',async t=>{
  const f=fixture(t,3);f.add(1);f.add(2);
  await expect(await f.result(99,'failed'),404,'application_not_found');
  await expect(await f.next(),200);
  await expect(await f.result(1,'manual',{reason:'other'}),400,'invalid_manual_reason');
  await expect(await f.result(1,'manual',{reason:'captcha'}),200);assert.equal(f.get(1).status,manual);
  await expect(await f.next(),200);await expect(await f.result(2,'failed',{reason:'network'}),200);
  assert.equal(f.get(2).attempts,1);assert.equal(f.get(2).status,ready);assert.equal(f.get(2).claimed_at,null);
  await expect(await f.result(2,'failed'),409,'not_claimed');
  await expect(await f.next(),200);await expect(await f.result(2,'failed'),200);
  assert.equal(f.get(2).status,manual);assert.equal(f.get(2).attempts,2);
  assert.equal((await expect(await f.call('/api/cap'),200)).used,0);
});
test('prior legacy sends consume quota even when no daily snapshot exists',async t=>{
  const f=fixture(t,2);f.add(1);f.add(2);
  f.db.prepare("INSERT INTO jobs(board,board_token,board_job_id,company,title,title_norm,url,status,created_at,updated_at) VALUES('greenhouse','test','old','C','T','t','https://example.invalid','envoye',?,?)").run(now(),now());
  await expect(await f.next(),200);await expect(await f.result(1,'submitted',proof),200);
  assert.equal(f.db.prepare('SELECT sent FROM daily_counts').get().sent,2);
  await expect(await f.next(),204);
});
test('authentication, missing profile, platform matching and upload fixture',async t=>{
  const f=fixture(t);f.add(1);
  await expect(await f.call('/api/apply/next','GET',undefined,null),401,'unauthorized');
  delete f.env.JOBBOT_APPLY_PROFILE_JSON;await expect(await f.next(),409,'profile_not_configured');assert.equal(f.get(1).claimed_at,null);
  assert.equal(applyAnswers({JOBBOT_APPLY_PROFILE_JSON:'not json'}),null);
  for(const [domain,platform] of [['boards.greenhouse.io','greenhouse'],['jobs.lever.co','lever'],['jobs.ashbyhq.com','ashby'],['apply.workable.com','workable'],['jobs.smartrecruiters.com','smartrecruiters'],['careers.teamtailor.com','teamtailor']])assert.equal(platformOf('https://'+domain+'/job'),platform);
  assert.equal(platformOf('https://greenhouse.io.evil.invalid/'),'other');
  assert.equal((await f.call('/test/upload-form','GET',undefined,null)).status,401);
  const page=await f.call('/test/upload-form');assert.equal(page.status,200);const html=await page.text();
  assert.equal((html.match(/type="file"/g)||[]).length,1);assert.match(html,/multipart\/form-data/);
  const form=new FormData();form.append('document',new Blob(['%PDF-test'],{type:'application/pdf'}),'sample.pdf');
  const r=await f.call('/test/upload-form','POST',form);assert.equal(r.status,200,await r.clone().text());
  assert.match(await r.text(),/sample\.pdf[\s\S]*9 octets/);
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM documents').get().n,0);
  await expect(await f.call('/test/upload-form','POST',new FormData()),400,'invalid_upload');
});

test('ATS minimum follows settings, rejects invalid writes, and defaults to 70',async t=>{
  const f=fixture(t,10);f.add(1,69);f.add(2,70);f.add(3,80);f.add(4,100);f.add(5,0);
  assert.equal((await expect(await f.call('/api/settings'),200)).ats_min,70);
  assert.equal((await expect(await f.next(),200)).application_id,2);
  await expect(await f.call('/api/settings','POST',{ats_min:80}),200);
  assert.equal((await expect(await f.call('/api/settings'),200)).ats_min,80);
  assert.equal((await expect(await f.next(),200)).application_id,3);
  for(const value of [null,'',false,-1,101,70.5,'070','70x',' 70 ']) {
    await expect(await f.call('/api/settings','POST',{ats_min:value}),400,'invalid_ats_min');
  }
  assert.equal((await expect(await f.call('/api/settings'),200)).ats_min,80);
  await expect(await f.call('/api/settings','POST',{ats_min:100}),200);
  assert.equal((await expect(await f.next(),200)).application_id,4);
  await expect(await f.next(),204);
  f.setting('ats_min','invalid');
  assert.equal((await expect(await f.call('/api/settings'),200)).ats_min,70);
  await expect(await f.next(),204);
  await expect(await f.call('/api/settings','POST',{ats_min:0}),200);
  assert.equal((await expect(await f.next(),200)).application_id,1);
  assert.equal((await expect(await f.next(),200)).application_id,5);
});
