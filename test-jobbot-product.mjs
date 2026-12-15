import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,browserReq} from './test-helpers.mjs';
import worker from './src/index.js';
import {syncPassSchedule,requestSendCards} from './scripts/muse-passes.mjs';

function setup(t){
  const f=fixture();
  t.after(()=>f.db.close());
  f.api=async(path,body)=>{
    const r=await f.request(path,body);
    assert.equal(r.status,200,path);
    return r.json();
  };
  return f;
}

test('Anciennes heures conservées, un seul assistant et le bon modèle par métier',async t=>{
  const {env,db,api,request}=setup(t);
  env.JOBBOT_MANAGED_AI='1';
  env.JOBBOT_CV_PROFILES_JSON=JSON.stringify([{track:'Ingénierie',cv:'CV technique',profile_facts:[{id:'fact',text:'Python'}],negative_profile:[]}]);
  db.exec(`INSERT INTO cv_templates VALUES('CV technique','Texte confidentiel',1);
    INSERT INTO settings VALUES('tracks','["Ingénierie","Enseignement"]',1),
    ('pass_claude_validation_time','06:25',1),('daily_cap_updated_by','Claude',1),('daily_cap_updated_at','5',1)`);
  const settings=await api('/api/settings');
  assert.equal(settings.pass_validation_time,'06:25');
  assert.doesNotMatch(JSON.stringify(settings),/claude/i);
  const page=await (await request('/?tab=reglages')).text();
  assert.match(page,/Ingénierie<\/strong> · CV de base — CV technique/);
  assert.match(page,/Enseignement<\/strong> · CV de base — À configurer/);
  assert.doesNotMatch(page,/claude|Texte confidentiel|Python/i);
  assert.match(page,/data-send-slot.*pass_send_time/);
  assert.match(page,/approuve chaque candidature/);
  assert.equal((await api('/api/ats/usage')).fallback,'Muse');
});

test('Les réponses partagées restent et la portée réelle de la relance est visible',async t=>{
  const {add,db,request}=setup(t);
  add(1,'Ingénierie','envoi manuel');add(2,'Enseignement','envoi manuel');
  db.exec(`INSERT INTO need_items(id,title,status,app_ids,created_at) VALUES
    (1,'A','repondu','[1]',1),(2,'B','repondu','[2]',1),(3,'AB','repondu','1,2',1),
    (4,'Tous','ouvert','*',1),(5,'Général','repondu',NULL,1),(6,'Autre','ouvert','[1]',1)`);
  const page=await (await request('/?tab=besoin&track=Ingénierie')).text();
  assert.match(page,/toutes les candidatures en attente \(2\) · tous métiers/);
  assert.match(page,/Entreprise2 – Poste2 \(Enseignement\)/);
  const clear=q=>request('/api/needs/answered'+q,undefined,'DELETE');
  assert.equal((await clear('')).status,400);
  assert.equal((await clear('?track=X')).status,400);
  assert.equal((await (await clear('?track=Ingénierie')).json()).needs,1);
  assert.deepEqual(db.prepare('SELECT id FROM need_items ORDER BY id').all().map(r=>r.id),[2,3,4,5,6]);
});

test('Horaire modifié, calendrier relu, conflit et changement pendant la confirmation',async t=>{
  const {api,request}=setup(t);
  const path='/api/passes/schedule';
  const initial=await api(path);
  let actual={times:initial.times,time_zone:initial.time_zone};
  const cal={read:async()=>actual,replace:async val=>{actual=val;}};
  await syncPassSchedule(api,cal);
  await api('/api/settings',{pass_send_time:'10:45'});
  await api('/api/settings',{pass_send_time:'10:55'});
  assert.equal((await api('/api/voice')).voice.length,1);
  assert.equal((await request(path,initial)).status,409);
  assert.equal((await request('/api/settings',{pass_send_time:'13:61'})).status,400);
  await assert.rejects(syncPassSchedule(api,{...cal,replace:async()=>{}}),/not_applied/);
  const send=async()=>(await api('/api/passes/health')).passes.find(r=>r.pass==='send');
  assert.equal((await send()).time,'10:00');
  assert.equal((await send()).pending,true);
  await syncPassSchedule(api,cal);
  assert.equal(actual.times.send,'10:55');
  assert.equal(actual.time_zone,'America/Toronto');
  assert.equal((await send()).pending,false);
  assert.equal((await send()).time,'10:55');
  assert.equal((await api('/api/voice')).voice.length,0);
});

test('Accord de création réservé au propriétaire, par site, adresse et usage',async t=>{
  const {env,api,request}=setup(t);
  const previous=globalThis.fetch;
  t.after(()=>globalThis.fetch=previous);
  const payload={site:'https://example.invalid',email:'test@example.invalid'};
  const base='/api/pending-actions';
  await api('/api/settings',{blanket_consent:true});
  const grant=await api(base,{kind:'account_create',preview:'Masquer le site',payload});
  assert.equal(grant.auto_approved,false);
  const path=base+'/'+grant.id;
  const page=await (await request('/?tab=besoin')).text();
  assert.match(page,/Créer un compte sur https:\/\/example.invalid avec test@example.invalid/);
  assert.doesNotMatch(page,/Masquer le site/);
  assert.equal((await request(path+'/decision',{decision:'approved'})).status,403);
  const owner=browserReq('https://test.invalid'+path+'/decision',{method:'POST',body:JSON.stringify({decision:'approved'})});
  assert.equal((await worker.fetch(owner,makeEnv(env))).status,200);
  const take=p=>request(path+'/consume',p);
  assert.equal((await take({...payload,site:'https://other.invalid'})).status,409);
  assert.equal((await take({...payload,email:'other@example.invalid'})).status,409);
  assert.equal((await take(payload)).status,200);
  assert.equal((await take(payload)).status,409);
});

test('Réservation avec métier, pays et documents distincts, sans réexpédier',async t=>{
  const {db,env,add,request,api}=setup(t);
  env.JOBBOT_APPLY_PROFILE_JSON=JSON.stringify({first_name:'A',last_name:'B',email:'a@example.invalid'});
  db.exec("INSERT INTO settings VALUES('daily_cap','10',1),('paused','0',1)");
  for(let id=1;id<=5;id++)add(id,'Ingénierie','envoyable');
  db.exec(`UPDATE applications SET country='Canada',offer_url='https://example.invalid/poste',ats_score=87,
    submitted_at=NULL,cv_link='synthetic_cv_12345',letter_link='synthetic_letter_12345';
    UPDATE applications SET cv_link=NULL WHERE id=1;
    UPDATE applications SET letter_link=cv_link WHERE id=2;
    UPDATE applications SET submitted_at=unixepoch() WHERE id=3;
    INSERT INTO application_events(app_id,new_status,at) VALUES(4,'envoyé',unixepoch());`);
  const queue=await api('/api/ats/queue');
  assert.deepEqual(queue.items.map(x=>x.id),[1,2]);
  for(let i=1;i<=4;i++)assert.equal((await request('/api/apply/next?application_id='+i)).status,204);
  const job=await api('/api/apply/next');
  assert.deepEqual([job.application_id,job.track,job.country],[5,'Ingénierie','Canada']);
  assert.equal(job.approval.required,true);
  await api('/api/apply/result',{application_id:5,outcome:'manual',reason:'approval_refused'});
  assert.equal((await request('/api/apply/next')).status,204);
});

test('Les demandes partent ensemble, chaque paire de fichiers reste dans son dossier',async()=>{
  const at=Date.parse('2026-12-13T15:00:00Z');
  const api=async()=>({time_zone:'America/Toronto',times:{send:'10:00'},confirmed:{send:'10:00'},paused:false});
  const jobs=[1,2].map(application_id=>({application_id,approval:{scope:'application',required:true},
    single_upload_action:application_id===1,offer_url:'https://example.invalid/'+application_id,files:{cv:true,letter:true}}));
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const seen=[];
  const present=item=>{seen.push(item);return pending;};
  await assert.rejects(requestSendCards(api,jobs,present,at-60000),/outside_confirmed/);
  await assert.rejects(requestSendCards(api,[jobs[0],jobs[0]],present,at),/invalid_application/);
  assert.equal(seen.length,0);
  const cards=requestSendCards(api,jobs,present,at);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(seen.map(x=>[x.application_id,x.documents]),[[1,['cv','letter']],[2,['cv']],[2,['letter']]]);
  release('refused');await cards;
});
