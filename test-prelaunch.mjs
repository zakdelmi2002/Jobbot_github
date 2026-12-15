import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './test-jobbot-fixture.mjs';
import {admit,firstTick} from './src/launch-guards.js';
import {runPass,readPages,byAccount} from './scripts/muse-passes.mjs';
import {missing} from './scripts/prelaunch.mjs';
import worker from './src/index.js';
const read=p=>readFileSync(new URL('./'+p,import.meta.url),'utf8');
function fresh(t){
 const f=fixture();t.after(()=>f.db.close());
 f.db.exec(read('schema-operations.sql'));return f;
}
test('Limite de requêtes atomique, retour à zéro, arrêt si configuration partielle',async t=>{
 const {env}=fresh(t),req=new Request('https://example.invalid/');
 env.JOBBOT_DAILY_REQUEST_CAP='2';
 assert.equal((await admit(env,req,1)).status,503);
 env.JOBBOT_RATE={limit:async()=>({success:true})};
 const results=await Promise.all([1,2,3].map(()=>admit(env,req,1)));
 assert.equal(results.filter(r=>r===null).length,2);
 assert.equal((await admit(env,req,2)).status,429);
 assert.equal(await admit(env,req,86400),null);
 env.JOBBOT_RATE.limit=async()=>({success:false});
 assert.equal((await admit(env,req,86401)).status,429);
 assert.equal((await admit(env,new Request(req,{headers:{'x-jobbot-internal-depth':'1'}}))).status,429);
});
test('Rediffusion planifiée et relance récursive',async t=>{
 const {env}=fresh(t);
 assert.equal(await firstTick(env,900000,900),true);
 assert.equal(await firstTick(env,900000,900),false);
 assert.equal(await firstTick(env,1800000,1800),true);
 assert.equal(await firstTick(env,900000,1800),false);
 const api=async()=>({});
 const run=work=>runPass(api,'send',work,async()=>true,null,'event-1');
 await assert.rejects(run(()=>run(()=>{})),/nested/);
 await run(async()=>({sent:0}));
 assert.deepEqual(await run(()=>assert.fail()),{duplicate:true});
 await assert.rejects(readPages(async()=>({applications:[],next_offset:1}),'applications'),/incomplete/);
 await assert.rejects(byAccount(Array(1001),()=>{}),/batch_limit/);
});
test('Accès aux tables recensées, accès anonyme refusé et SMS inactifs',async t=>{
 const {db,env}=fresh(t);
 const groups={
   owner:'google_auth oauth_state push_subscriptions settings pending_actions',
   scoped:'friends friend_invites share_levels file_links',
   internal:'launch_counters employer_reviews offer_checks interview_attendance ats_usage ats_review ats_rejection',
   app:'jobs applications application_events notifications documents voice_requests need_items ats_scores ats_calibration tool_journal daily_counts interview_prep interview_replies pipeline_reports pass_runs pass_alerts cv_templates chapters'
 };
 const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(x=>x.name);
 assert.deepEqual(names.sort(),Object.values(groups).join(' ').split(' ').sort());
 for(const path of [...names.map(n=>'/api/'+n),'/','/api/status','/api/queue','/api/needs','/api/applications','/api/share','/api/need/1/reply','/api/friends']){
  const r=await worker.fetch(new Request('https://test.invalid'+path),env);
  assert.ok([401,403].includes(r.status),path);
 }
 assert.equal((await worker.fetch(new Request('https://test.invalid/api/sms',{method:'POST'}),env)).status,403);
});
test('Un modèle incomplet bloque les cinq familles de risque',()=>{
 const template=JSON.parse(read('templates/pilot-prelaunch.json'));
 assert.equal(missing(template).length,6);
 const proof='référence d’essai fictive';
 const record={pilot:'test',spending:{providerStop:true,requestsPerDay:1,rateLimit:true,aiCallsPerDay:0,proof},
 accessibility:{keyboard:true,images:true,proof},data:{allTablesReviewed:true,isolationTest:true,proof},
 texts:{enabled:false,proof},loops:{depth:1,iterations:1,deduplication:true,proof}};
 assert.deepEqual(missing(record),[]);
 record.texts.enabled=true;assert.equal(missing(record).length,1);
 record.texts.writtenOptIn=true;record.texts.withdrawalTest=true;assert.deepEqual(missing(record),[]);
 record.spending.providerStop=false;assert.equal(missing(record).length,1);
});
test('Le préréglage privé est isolé et ne remplace pas un choix ultérieur',t=>{
 const a=fresh(t),b=fresh(t),sql=read('scripts/owner-review-off.sql');
 const value=db=>db.prepare("SELECT value FROM settings WHERE key='uncertain_review'").get()?.value;
 a.db.exec(sql);assert.equal(value(a.db),'0');assert.equal(value(b.db),undefined);
 a.db.exec("UPDATE settings SET value='1' WHERE key='uncertain_review'");a.db.exec(sql);
 assert.equal(value(a.db),'1');
});
