import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,authed} from './test-helpers.mjs';
import {initialPlan,distribute,scaleRows,editPlan} from './src/volume.js';
import {weeklyReview,usageReport,weeklyWindow,estimate} from './src/muse-week.js';
import {provision} from './scripts/setup-muse-ai.mjs';
import {syncMuseDay} from './scripts/muse-passes.mjs';
import worker from './src/index.js';

const tracks=['Ingénierie','Enseignement'];
const countries=['Canada','Irlande','États-Unis','France'];
const prefs={tracks,countries,jobs_per_country:{Canada:20,Irlande:3,'États-Unis':4,France:3},
  daily_cap:30,cost_per_app:0.0259,muse_pct:78,paused:false};
const total=arr=>arr.reduce((a,b)=>a+b,0);
async function setup(t,extra={}){
  const {db,env,add}=fixture();
  t.after(()=>db.close());
  const cfg=makeEnv({...env,JOBBOT_APPLY_PROFILE_JSON:JSON.stringify({first_name:'Test',last_name:'Exemple',email:'test@example.invalid'}),...extra});
  const request=(path,body,who='muse')=>worker.fetch(authed('https://test.invalid'+path,
    body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{},who,cfg),cfg);
  const call=async(path,body,status=200,who)=>{
    const r=await request(path,body,who),data=r.status===204?null:await r.json();
    assert.equal(r.status,status,JSON.stringify(data)?.slice(0,180));return data;
  };
  const settings=b=>call('/api/settings',b);
  const change=(changed,value,track,country,status)=>call('/api/settings/volume',{changed,value,track,country},status);
  await settings(prefs);
  return {add,db,cfg,call,change,settings,request};
}

test('Répartition en nombres entiers, aucun cumul des erreurs d’arrondi et zéro respecté',()=>{
 const plan=initialPlan(prefs,tracks);
 assert.deepEqual(plan.rows.map(r=>r.limits),[[20,3,4,3],[0,0,0,0]]);
 assert.deepEqual(distribute(2,[1,1,1]),[1,1,0]);
 for(let i=0;i<=60;i++){
   const rows=scaleRows(i,plan.rows);
   assert.equal(total(rows.map(r=>r.total)),i);
   assert.equal(rows[1].total,0);
   for(const r of rows)assert.equal(total(r.limits),r.total);
   assert.deepEqual(scaleRows(30,rows),plan.rows);
 }
 const three=editPlan(prefs,[...tracks,'Autre'],{changed:'track_total',value:2,track:tracks[1]});
 assert.deepEqual(three.plan.rows.map(r=>r.total),[28,2,0]);
});
test('Plafond conservé, lecture après sauvegarde, jauge et pays dans les deux sens',async t=>{
 const {settings,change,request}=await setup(t);
 assert.equal((await settings()).application_plan,null);
 const page=await (await request('/?tab=reglages')).text();
 assert.match(page,/Ingénierie[\s\S]*data-track-total="0" value="30"/);
 assert.match(page,/Enseignement[\s\S]*data-track-total="1" value="0"/);
 assert.equal((await settings()).application_plan,null);
 const split=await change('track_total',2,tracks[1]);
 assert.deepEqual(split.application_plan.rows.map(r=>r.total),[28,2]);
 await change('track_country',2,tracks[1],'Canada');
 const start=await settings();
 assert.deepEqual(start.application_plan.rows[1].limits,[2,0,0,0]);
 const reduced=await change('muse_pct',70);
 assert.equal(reduced.muse_pct,70);assert.equal(reduced.daily_cap,27);
 assert.deepEqual(reduced.application_plan.rows.map(r=>r.total),[25,2]);
 assert.equal(total(Object.values(reduced.jobs_per_country)),27);
 await change('muse_pct',0);
 assert.equal((await settings()).daily_cap,0);
 await change('muse_pct',78);
 assert.deepEqual((await settings()).application_plan,start.application_plan);
 assert.deepEqual((await settings()).jobs_per_country,prefs.jobs_per_country);
 await change('track_total',31,tracks[0],undefined,422);
 await change('track_country',2,tracks[1],'Inconnu',422);
 await change('track_total',1,'Inconnu',undefined,422);
 await change('track_total',2.5,tracks[0],undefined,400);
 await settings({tracks:['Automatisation','Enseignement','Autre']});
 const after=await settings();
 assert.deepEqual(after.application_plan.rows.map(r=>[r.track,r.total]),[['Automatisation',28],[tracks[1],2],['Autre',0]]);
 await settings({countries:['Canada']});
 const only=await settings();
 assert.deepEqual(only.application_plan.countries,['Canada']);
 assert.equal(only.daily_cap,total(only.application_plan.rows.map(r=>r.total)));
});
test('Une candidature réservée ou déjà envoyée consomme exactement une place du bon métier et pays',async t=>{
 const {change,db,call,add}=await setup(t);
 await change('track_total',1,tracks[1]);
 for(let id=1;id<=5;id++){
   add(id,id<=3?tracks[1]:tracks[0],'envoyable');
   db.prepare("UPDATE applications SET country=?,submitted_at=NULL,offer_url='https://example.invalid/'||id,ats_score=90,cv_link='synthetic_cv_12345',letter_link='synthetic_letter_12345' WHERE id=?").run(id===3?'France':'Canada',id);
 }
 const prefix='/api/apply/next?application_id=';
 await call(prefix+'3',undefined,204);
 const a=await call(prefix+'1');
 assert.equal(a.application_id,1);
 await call(prefix+'2',undefined,204);
 db.exec("UPDATE applications SET claimed_at=NULL,status='refusé',submitted_at=unixepoch() WHERE id=1;INSERT INTO application_events(app_id,new_status,at) VALUES (1,'envoyé',unixepoch())");
 await call(prefix+'2',undefined,204);
 await change('track_total',2,tracks[1]);
 await change('track_country',2,tracks[1],'Canada');
 assert.equal((await call(prefix+'2')).application_id,2);
 assert.equal((await call('/api/apply/next')).application_id,4);
});
test('Samedi local, sept jours clos, pas de fausse mesure et cumul par passe dédoublonné',async t=>{
 const {cfg,settings}=await setup(t);
 const sat=Date.parse('2026-12-12T05:10:00Z');
 assert.deepEqual(weeklyWindow('2026-12-12'),{start:'2026-12-05',end:'2026-12-11'});
 assert.equal((await weeklyReview(cfg,sat-3600000)).end,'2026-12-04');
 assert.equal((await weeklyReview(cfg,sat)).state,'incomplete');
 const api=async(_,body)=>{
   const r=await usageReport(new Request('https://test.invalid/',{method:'POST',body:JSON.stringify(body)}),cfg,'muse',sat);
   const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j;
 };
 for(let i=5;i<=11;i++){
   const day='2026-12-'+String(i).padStart(2,'0');
   const runs=[{id:'1',tokens:30,day},{id:'1',tokens:40,day},{id:'2',tokens:10,day}];
   await syncMuseDay(api,{complete:true,day,runs,daily_budget:100,applications:20});
 }
 const s=await settings();
 assert.equal(s.muse_week.tokens,350);assert.equal(s.muse_week.measured_pct,50);
 assert.equal(s.muse_week.tokens_per_application,3);assert.equal(s.cost_per_app,.025);
 assert.equal(s.muse_pct,75);assert.equal(s.daily_cap,30);
 assert.deepEqual(await weeklyReview(cfg,sat+3600000),s.muse_week);
 const rel=estimate(Array(7).fill({tokens:600,applications:4}));
 assert.equal(rel.state,'relative');assert.equal(rel.measured_pct,null);assert.equal(rel.cost,null);
 await assert.rejects(syncMuseDay(api,{complete:false}),/incomplete_meter/);
});
test('Provisionnement privé par métier, modèle lié, contrôle IA en pause et sans vrai CV',async t=>{
 const temp=mkdtempSync(join(tmpdir(),'jobbot-'));
 t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const bank=tracks.map((track,i)=>({track,cv:'principal',profile_facts:[{id:'a',text:i?'Enseigner':'Excel'}],negative_profile:['Revit']}));
 writeFileSync(join(temp,'cv-profiles.json'),JSON.stringify(bank));
 writeFileSync(join(temp,'secrets.json'),JSON.stringify({MUSE_SERVICE_TOKEN:'synthetic'}));
 assert.throws(()=>provision(temp,''),/Liaison/);
 assert.equal(provision(temp,'[ai]\nbinding = "AI"\nJOBBOT_MANAGED_AI = "1"'),2);
 const secret=JSON.parse(readFileSync(join(temp,'secrets.json'))).JOBBOT_CV_PROFILES_JSON;
 const prompts=[];
 const {cfg,db,settings,call,add}=await setup(t,{JOBBOT_MANAGED_AI:'1',JOBBOT_CV_PROFILES_JSON:secret,CLAUDE_SERVICE_TOKEN:'',
   AI:{run:async(_,input)=>{prompts.push(JSON.parse(input.messages[0].content));return {response:{edits:[{action:'add_keyword',keyword:'Excel'}]}};}}});
 const path='/api/ats/setup';
 assert.equal((await call(path)).ready,false);
 db.exec("INSERT INTO cv_templates VALUES('principal','Programmation',1)");
 const info=await call(path);assert.equal(info.ready,true);assert.ok(!JSON.stringify(info).includes('Enseigner'));
 await call(path,{test:true},409);await settings({paused:true});await call(path,{test:true},409);
 await call('/api/ats/usage',{day:new Date().toISOString().slice(0,10),free_neurons_remaining:8000});
 assert.equal((await call(path,{test:true})).test,true);
 assert.equal(prompts[0].mandate.profile_facts[0].id,'test');
 await settings({paused:false});add(1,tracks[1],'en attente');
 db.exec("UPDATE applications SET cv='principal',submitted_at=NULL,mandate_text='Excel',title='Excel'");
 await call('/api/ats/edits',{application_id:1,negative_profile:[],profile_facts:[{id:'x',text:'Excel'}]});
 assert.deepEqual(prompts[1].mandate.profile_facts,bank[1].profile_facts);
 assert.deepEqual(prompts[1].mandate.negative_profile,['Revit']);
 delete cfg.AI;assert.equal((await call(path)).ready,false);
});
