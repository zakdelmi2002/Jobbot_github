import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,browserReq,authed} from './test-helpers.mjs';
import worker from './src/index.js';
import {checkProposals} from './src/ats-review.js';
import {localDateKey} from './src/installation-time.js';

const offer='https://example.invalid/poste',pdf='https://drive.google.com/file/d/synthetic_cv_12345/view';
const day=()=>new Date().toISOString().slice(0,10);
const profile={application_id:1,profile_facts:[{id:'a',text:'Python'}],negative_profile:['Revit']};
const rendered=cv_text=>({cv_text,pages:1,letter_verified:true,letter_link:'https://drive.google.com/file/d/synthetic_letter_12345/view',document_verified:true,verified_offer_url:offer,cv_link:pdf});
const candidate={action:'add_keyword',keyword:'Python'};
async function setup(t,model=()=>({edits:[]}),budget=10000){
  const {db,env,add}=fixture(),original=globalThis.fetch;
  t.after(()=>{db.close();globalThis.fetch=original;});
  const calls=[];
  const cfg=makeEnv({...env,JOBBOT_APPLY_PROFILE_JSON:JSON.stringify({first_name:'A',last_name:'B',email:'a@example.invalid'}),
    AI:{run:async(_,p)=>{calls.push(JSON.parse(p.messages[0].content));return {response:model(calls.length)};}}});
  db.exec("INSERT OR REPLACE INTO settings(key,value,updated_at) VALUES('paused','0',0),('daily_cap','2',0); INSERT INTO cv_templates VALUES('cv','Excel',1)");
  add(1,'A','en attente');
  db.prepare("UPDATE applications SET title='Python',mandate_text='Python',submitted_at=NULL,cv='cv',offer_url=?").run(offer);
  const request=(path,b,who='muse')=>{
    const opts=b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:{};
    const url='https://test.invalid'+path;
    return worker.fetch(who==='browser'?browserReq(url,opts):authed(url,opts,who,cfg),cfg);
  };
  async function call(path,b,status=200,who){
    const r=await request(path,b,who),data=r.status===204?null:await r.json();
    assert.equal(r.status,status,JSON.stringify(data));return data;
  }
  if(budget!==null)await call('/api/ats/usage',{day:day(),free_neurons_remaining:budget});
  let version=0;
  const step=async(action,b={},status=200)=>{
    const r=await call('/api/ats/edits',{...profile,version,action,...b},status);
    version=r.version??version;return r;
  };
  return {cfg,db,calls,call,step,add,request};
}

test('CV vérifié, contrôle du rendu et réservation ciblée dans la même passe',async t=>{
 const {step,call,db,calls}=await setup(t,()=>({edits:[candidate]}));
 assert.equal((await call('/api/ats/queue')).items[0].id,1);
 await call('/api/ats/edits',profile,403,'chatgpt');
 await step('suggest',{profile_facts:'texte libre'},422);
 const first=await step('suggest');
 assert.deepEqual(calls[0].mandate.negative_profile,['Revit']);
 assert.equal(first.phase,'review');assert.deepEqual(first.edits,[]);
 await step('review',{answers:[{term:'Python',answer:'yes',fact_id:'inventé'}]},422);
 const r=await step('review',{answers:[{term:'Python',answer:'yes',fact_id:'a'}]});
 assert.equal(r.draft,'Excel\nCompétences — Python');
 for(const change of [{letter_link:pdf},{letter_verified:false},{pages:2},{cv_link:offer},{verified_offer_url:pdf},{document_verified:false},{cv_text:'Python Revit'}])
   await step('rendered',{...rendered(r.draft),...change},422);
 const ok=await step('rendered',rendered(r.draft));
 assert.equal(ok.phase,'ready');assert.ok(ok.score>=70);
 assert.equal((await call('/api/ats/queue')).items.length,0);
 await step('rendered',rendered(r.draft),409);
 db.exec("UPDATE settings SET value='1' WHERE key='paused'");
 await call(ok.next,undefined,204);
 db.exec("UPDATE settings SET value='0' WHERE key='paused'");
 assert.equal((await call(ok.next)).application_id,1);
 await call(ok.next,undefined,204);
});
test('Questions liées, seul le propriétaire peut confirmer un fait',async t=>{
 const {step,call,db}=await setup(t,()=>({edits:[],questions:['Python']}));
 await step('suggest');
 const r=await step('review',{answers:[{term:'Python',answer:'unknown'}]});
 assert.equal(r.phase,'waiting');
 const id=r.waiting[0].need_id,path='/api/need/'+id;
 assert.equal(db.prepare('SELECT app_ids FROM need_items').get().app_ids,'[1]');
 await call(path+'/reply',{answer:'oui'},403);
 await call(path+'/action',{answer:'oui'},403,'browser');
 await call(path+'/reply',{answer:'peut-être'},400,'browser');
 assert.equal((await step('resume')).phase,'waiting');
 await call(path+'/reply',{answer:'Oui'},200,'browser');
 assert.match((await step('resume')).draft,/Python/);
 assert.equal((await call('/api/ats/usage')).questions,1);
});
test('Un non est journalisé et renvoyé au modèle',async t=>{
 const {step,calls}=await setup(t,n=>({edits:n===1?[candidate]:[]}));
 await step('suggest');
 const r=await step('review',{answers:[{term:'Python',answer:'no'}]});
 assert.equal(r.phase,'render');assert.equal(r.draft,'Excel');
 assert.equal(calls[1].rejected[0].term,'Python');
 assert.ok(calls[1].mandate.negative_profile.includes('Python'));
});
test('Trois renvois maximum, journal par rejet, repli contrôlé puis trois PDF sous le seuil',async t=>{
 const {step,calls,db,call}=await setup(t,()=>({edits:[{action:'add_keyword',keyword:'Revit'}]}));
 const r=await step('suggest');
 assert.equal(r.phase,'fallback');assert.equal(calls.length,4);
 assert.equal(calls[3].rejected[0].reason,'profil_exclu');
 assert.equal(db.prepare('SELECT count(*) n FROM ats_rejection').get().n,4);
 for(let i=1;i<=3;i++){
   if(i>1)await step('suggest');
   const render=await step('fallback',{muse:{edits:[]}});
   assert.equal(render.draft,'Excel');
   const next=await step('rendered',rendered(render.draft));
   assert.equal(next.attempts,i);assert.equal(next.phase,i<3?'suggest':'rewrite');
   await call('/api/apply/next',undefined,204);
 }
 assert.equal((await call('/api/ats/usage')).retries,3);
 assert.equal(db.prepare('SELECT status FROM applications').get().status,'réécriture muse');
 await step('suggest',{},409);
});
test('Plafond UTC non extensible, aucune dépense par défaut, pas de profil partagé',async t=>{
 const {step,calls,call}=await setup(t,undefined,null);
 await call('/api/ats/usage',{day:day(),free_neurons_remaining:10001},422);
 await call('/api/ats/usage',{day:day(),free_neurons_remaining:100},403,'browser');
 assert.equal((await step('suggest')).reason,'budget_or_limit');
 assert.equal(calls.length,0);
 await call('/api/ats/usage',{day:day(),free_neurons_remaining:100});
 assert.equal((await call('/api/ats/usage',{day:day(),free_neurons_remaining:9999})).ceiling,90);
 await step('rendered',{negative_profile:[],...rendered('Excel')},409);
});
test('Rejet des liens, contenus libres, absence de terme, exclusion même si présent',()=>{
 const ctx={terms:new Map(),missing:[],negative:['Revit'],title:'Revit'};
 for(const e of [candidate,null,{action:'set_tagline',tagline:'Revit'},{...candidate,url:offer},{...candidate,keyword:offer}]){
   const r=checkProposals({edits:[e]},ctx);assert.equal(r.rejected.length,1);assert.equal(r.candidates.length,0);
 }
});
test('Rapports concordants, compteurs monotones, heures demandées et réelles',async t=>{
 const {call,db}=await setup(t);
 const date=localDateKey(Date.now(),'America/Toronto');
 await call('/api/pipeline/report',{pass:'search',date,sent:9});
 await call('/api/daily-counts',{date,sent:5,manual:2});
 assert.equal(db.prepare('SELECT sent FROM daily_counts WHERE date=?').get(date).sent,9);
 db.exec("INSERT OR REPLACE INTO settings VALUES('pass_contacts_time','08:00',1)");
 const {passes}=await call('/api/passes/health');
 assert.equal(passes.find(p=>p.pass==='search').state,'done');
 assert.ok(!passes.some(p=>p.pass==='validation'||p.pass==='ats'));
 const p=passes.find(p=>p.pass==='contacts');
 assert.deepEqual([p.requested_time,p.applied_time,p.pending],['08:00','09:00',true]);
});
test('Entrevues UTF-8 entières, pagination sans doublon, sans limite par défaut',async t=>{
 const {request,call,db,add}=await setup(t);
 for(let i=2;i<=12;i++)add(i,'test');
 db.prepare('UPDATE applications SET notes=?').run('éÉÀ ★'.repeat(700));
 const r=await request('/api/interviews');
 const bytes=await r.arrayBuffer();assert.ok(bytes.byteLength>18000);
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));assert.equal(data.interviews.length,11);
 let offset=0;const items=[];
 do{const page=await call('/api/interviews?limit=3&offset='+offset);items.push(...page.interviews);offset=page.next_offset;}while(offset!==null);
 assert.deepEqual(items,data.interviews);
});

import {runPass,prepareCv,byAccount} from './scripts/muse-passes.mjs';
import {selectOffers,compareSheet} from './src/search-strategy.js';
test('Vrai enchaînement de Muse, l’IA en panne passe par Muse, aucun envoi direct',async t=>{
 const {call,db}=await setup(t,()=>{throw Error('test');});
 let fallback=0;
 const r=await prepareCv(call,1,profile,{
   muse:async()=>{fallback++;return {edits:[candidate]};},
   review:async()=>[{term:'Python',answer:'yes',fact_id:'a'}],
   render:async text=>rendered(text)});
 assert.equal(fallback,1);assert.equal(r.phase,'ready');
 assert.equal(db.prepare('SELECT claimed_at FROM applications').get().claimed_at,null);
});
test('Le refus du propriétaire survit au nettoyage, aucun renvoi mensonger',async t=>{
 const {call,step,db,cfg}=await setup(t,n=>({edits:[],questions:n===1?['Python']:[]}));
 await step('suggest');
 const r=await step('review',{answers:[{term:'Python',answer:'unknown'}]});
 await call('/api/need/'+r.waiting[0].need_id+'/reply',{answer:'non'},200,'browser');
 assert.equal((await worker.fetch(authed('https://test.invalid/api/needs/answered',{method:'DELETE'},'muse',cfg),cfg)).status,200);
 db.exec("UPDATE ats_usage SET questions=40");
 const next=await step('resume');
 assert.equal(next.draft,'Excel');assert.equal(next.rejected[0].reason,'non_confirme_par_utilisateur');
});
test('Concurrence, refus de rejeu, plafond quotidien, aucune question après la limite',async t=>{
 const {call,step,db,calls,request}=await setup(t,()=>({edits:[candidate]}));
 const res=await Promise.all([request('/api/ats/edits',profile),request('/api/ats/edits',profile)]);
 assert.deepEqual(res.map(r=>r.status).sort(),[200,409]);assert.equal(calls.length,1);
 await step('status');
 db.exec("UPDATE ats_usage SET questions=40, calls=60");
 const out=await step('review',{answers:[{term:'Python',answer:'unknown'}]});
 assert.equal(out.draft,'Excel');assert.equal(out.rejected[0].reason,'limite_questions_jour');
 assert.equal(out.phase,'render');assert.equal(calls.length,1);
 assert.equal((await call('/api/ats/usage')).questions,40);
});
test('Passage de Muse avec bilan ou échec du contrôle',async t=>{
 const {call}=await setup(t);
 await runPass(call,'search',async()=>({found:8}),async()=>true);
 assert.equal((await call('/api/passes/health')).passes.find(r=>r.pass==='search').state,'done');
 await assert.rejects(runPass(call,'search',async()=>({found:1}),async()=>false),/verification_incomplete/);
 assert.equal((await call('/api/passes/health')).passes.find(r=>r.pass==='search').state,'failed');
});
test('Sélection des sources, exigences, distance et quotas par pays',async t=>{
 const {call,db}=await setup(t);
 db.exec(`INSERT OR REPLACE INTO settings VALUES('countries','["Canada"]',0),('jobs_per_country','{"Canada":2}',0)`);
 const ok={id:'a',country:'Canada',chance:'medium',distance:'far',mode:'hybrid',hybrid_days:2,
   offer_url:offer,verified_url:offer,mandate_text:'Test',years_required:3,full_mandate_read:true,senior:false,
   closed:false,degree_met:true,permit_met:true,languages_met:true,salary_met:true,experience_met:true};
 const p={max_years:3,allow_senior:false};
 const opts=[ok,{...ok,id:'b',offer_url:offer+'2',verified_url:offer+'2',distance:'near'}];
 const r=await call('/api/search/strategy',{offers:opts,profile:p,used:{Canada:1}});
 assert.deepEqual(r.selected,['b']);assert.equal(r.excluded[0].reason,'country_limit');
 for(const delta of [{mode:'onsite'},{chance:'low'},{senior:true},{years_required:4},{languages_met:false},
    {permit_met:null},{degree_met:false},{full_mandate_read:false},{verified_url:null},{closed:true}]){
   assert.deepEqual(selectOffers([{...ok,...delta}],p,{countries:['Canada'],jobs_per_country:{Canada:1}}).selected,[]);
 }
 assert.ok((await call('/api/search/strategy')).sources.includes('newsletters'));
 db.exec(`INSERT OR REPLACE INTO settings VALUES('tracks','["A"]',0)`);
 const data={profile:p,offer:{...ok,offer_url:offer+'3',verified_url:offer+'3',track:'A',title:'Python',company:'Test',source:'newsletter',cv:'cv'}};
 const intake=await call('/api/search/intake',data,201);
 assert.equal(db.prepare('SELECT status FROM applications WHERE id=?').get(intake.application_id).status,'en attente');
 await call('/api/search/intake',data,409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM application_events').get().n,0);
});
test('Comparaison du tableau et de D1 sans suppression ni écrasement',async t=>{
 const {call,db}=await setup(t);
 const row={track:'A',line:1,company:'Entreprise1',title:'Python',offer_url:offer,status:'Envoyée'};
 const r=await call('/api/applications/reconcile',{complete:true,rows:[row]});
 assert.equal(r.differences[0].reason,'status');assert.equal(r.sheet.envoye,1);
 assert.equal(db.prepare('SELECT status FROM applications').get().status,'en attente');
 assert.equal(compareSheet([row],[row,row]).differences[0].reason,'ambiguous');
 await call('/api/applications/reconcile',{rows:[]},422);
});
test('Dix simultanées au maximum et une seule par compte, même avec plusieurs agents',async t=>{
 const {db,call,add}=await setup(t);
 db.exec("UPDATE settings SET value='30' WHERE key='daily_cap'");
 for(let i=2;i<=14;i++)add(i,'A','envoyable');
 db.prepare("UPDATE applications SET status='envoyable',offer_url=?,ats_score=80,submitted_at=NULL,cv_link='synthetic_cv_12345',letter_link='synthetic_letter_12345'").run(offer);
 for(let i=1;i<=14;i++)db.prepare("INSERT INTO ats_review(app_id,state) VALUES(?,?)").run(i,JSON.stringify({account_key:i===2?'c1':'c'+i}));
 const path='/api/apply/next?application_id=';
 await call(path+'1');await call(path+'2',undefined,204,'chatgpt');
 for(let i=3;i<=11;i++)await call(path+i);
 await call(path+'12',undefined,204);
 const active=new Set();let peak=0;
 const results=await byAccount(Array.from({length:28},(_,i)=>({account_key:'a'+(i%12)})),async item=>{
   assert.ok(!active.has(item.account_key));active.add(item.account_key);peak=Math.max(peak,active.size);
   await new Promise(resolve=>setTimeout(resolve,3));active.delete(item.account_key);return true;
 });
 assert.equal(peak,10);assert.ok(results.every(r=>r.value===true));
});
test('Accueil tous domaines, pas de doublons ni de report de la veille, budget visible',async t=>{
 const {call,request,db,add}=await setup(t);
 const current=async()=> {
   const r=await request('/?tab=principal&track=A');
   assert.equal(r.status,200);return Number((await r.text()).match(/class="v">(\d+)<\/div><div class="l">Envoyées aujourd’hui/)[1]);
 };
 await call('/api/pipeline/report',{date:'2020-01-01',pass:'send',sent:19});
 assert.equal(await current(),0);
 add(2,'B','envoyé');
 db.exec("INSERT INTO application_events(app_id,new_status,at) VALUES(2,'envoyé',unixepoch()),(2,'envoyé',unixepoch())");
 assert.equal(await current(),1);
 await call('/api/pipeline/report',{pass:'send',sent:5});
 await call('/api/daily-counts',{sent:4,manual:1});
 assert.equal(await current(),5);
 assert.match(await (await request('/?tab=reglages')).text(),/Neurones réservés · 0 \/ 9000/);
});

import {normalizeText} from './src/ats-review.js';
test('Sans liaison IA et sans budget, les doutes de Muse arrivent au propriétaire avant le premier budget',async t=>{
 const {step,cfg,call,db}=await setup(t,undefined,null);
 delete cfg.AI;
 assert.equal((await step('suggest')).phase,'fallback');
 await step('fallback',{muse:{edits:[],questions:['Python']}});
 const r=await step('review',{answers:[{term:'Python',answer:'unknown'}]});
 assert.equal(r.phase,'waiting');
 assert.equal(db.prepare("SELECT count(*) n FROM need_items WHERE kind='ats_fact'").get().n,1);
 const usage=await call('/api/ats/usage');
 assert.equal(usage.budget_set,false);assert.equal(usage.questions,1);
 const fixed=await call('/api/ats/usage',{day:day(),free_neurons_remaining:3000});
 assert.equal(fixed.ceiling,2700);assert.equal(fixed.questions,1);
});
test('Installation vierge en pause, premier démarrage explicite et quotas absents',async t=>{
 const {call,db}=await setup(t);
 db.exec("DELETE FROM settings");
 await call('/api/search/intake',{},409);
 assert.equal((await call('/api/search/strategy')).paused,true);
 db.exec("INSERT INTO settings VALUES('paused','false',0),('tracks','[\"A\"]',0),('countries','[\"Canada\"]',0),('jobs_per_country','null',0)");
 const b={profile:{max_years:2,allow_senior:false},offer:{track:'A',company:'Atelier',title:'Python',country:'Canada',
   cv:'cv',source:'site',mandate_text:'Python',offer_url:offer+'4',verified_url:offer+'4',distance:'near',mode:'onsite',
   degree_met:true,permit_met:true,languages_met:true,salary_met:true,experience_met:true,closed:false,full_mandate_read:true,
   senior:false,years_required:2,chance:'high'}};
 await call('/api/search/intake',b,409);
 db.exec("UPDATE settings SET value='{\"Canada\":2}' WHERE key='jobs_per_country'");
 await call('/api/search/intake',b,201);
});
test('Typographie du PDF tolérée sans altérer les compétences, les chiffres ni les liens',async t=>{
 assert.equal(normalizeText('• Eﬃcacité des auto-\nmatismes – C++'),normalizeText('Efficacité des automatismes — C++'));
 for(const a of ['C','C#','C++ 2025','C++ https://fake.invalid'])assert.notEqual(normalizeText(a),normalizeText('C++'));
 const {step}=await setup(t,()=>({edits:[candidate]}));
 await step('suggest');await step('review',{answers:[{term:'Python',answer:'yes',fact_id:'a'}]});
 const r=await step('rendered',rendered('• Excel\nCompéten-\nces – Python'));
 assert.equal(r.phase,'ready');
});
test('Les termes valides survivent au rejet partiel et au renvoi',async t=>{
 const {step,calls}=await setup(t,n=>({edits:n===1?[candidate,{action:'add_keyword',keyword:'Revit'}]:[]}));
 const r=await step('suggest');assert.equal(r.phase,'review');
 assert.deepEqual(calls[1].keep,['Python']);assert.deepEqual(r.pending.map(x=>x.term),['Python']);
});
test('Conflit après une question, aucune demande orpheline ni perte de quota',async t=>{
 const {step,db,cfg,call}=await setup(t,()=>({edits:[candidate]}));
 await step('suggest');
 const batch=cfg.DB.batch;
 let conflict=true;
 cfg.DB.batch=async statements=>{
   if(conflict){conflict=false;db.exec('UPDATE applications SET updated_at=updated_at+5');}
   return batch(statements);
 };
 const b={answers:[{term:'Python',answer:'unknown'}]};
 assert.equal((await step('review',b,409)).error,'application_changed');
 assert.equal(db.prepare('SELECT count(*) n FROM need_items').get().n,0);
 assert.equal((await call('/api/ats/usage')).questions,0);
 assert.equal((await step('review',b)).phase,'waiting');
});
test('Correction explicite réservée à Muse et auditée sans modifier les envois prouvés',async t=>{
 const {call,request,db}=await setup(t);
 await call('/api/pipeline/report',{pass:'send',sent:19});
 const body={correct:true,sent:2,reason:'Double comptage vérifié'};
 await call('/api/daily-counts',body,403,'chatgpt');
 await call('/api/daily-counts',{...body,reason:''},400);
 await call('/api/daily-counts',body);
 assert.equal(db.prepare("SELECT sent FROM daily_counts").get().sent,2);
 assert.match(db.prepare("SELECT detail FROM tool_journal WHERE action='correct'").get().detail,/19 → 2/);
 assert.match(await (await request('/?tab=principal')).text(),/class="v">2<\/div><div class="l">Envoyées aujourd’hui/);
});
