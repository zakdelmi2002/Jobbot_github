import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker,{ensureInterviewDraftNotifs} from './src/index.js';
import {fixture} from './test-jobbot-fixture.mjs';
import {alertText} from './src/v512.js';
import {localDateKey} from './src/installation-time.js';

function setup(t){
 const f=fixture();
 t.after(()=>f.db.close());
 f.db.exec(readFileSync(new URL('./schema-operations.sql',import.meta.url),'utf8'));
 const api=async(path,b)=>{
   const r=await f.request(path,b);
   assert.equal(r.status,200,path);
   return r.json();
 };
 return {...f,api};
}

test('Les mises à jour partielles ne terminent pas la passe et les compteurs ne s’additionnent pas',async t=>{
 const {db,api,request}=setup(t);
 await api('/api/settings',{paused:false,daily_cap:20});
 await api('/api/passes/heartbeat',{pass:'send',event:'start'});
 for(const sent of [7,5,7])await api('/api/pipeline/report',{pass:'send',partial:true,sent});
 const state=async()=>(await api('/api/passes/health')).passes.find(x=>x.pass==='send').state;
 assert.equal(await state(),'running');
 await api('/api/daily-counts',{sent:4,manual:1});
 assert.equal((await api('/api/status')).cap.used,7);
 await api('/api/pipeline/report',{pass:'send',sent:8});
 assert.equal(await state(),'done');
 assert.equal((await api('/api/status')).cap.used,8);
 assert.equal(db.prepare("SELECT count(*) n FROM pass_runs WHERE event='end'").get().n,1);
 assert.match(await (await request('/')).text(),/class="v">8<\/div><div class="l">Envoyées aujourd’hui/);
});

test('ATS · rejeter un autre agent, un dossier envoyé et une version périmée',async t=>{
 const {env,db,add,request,api}=setup(t);
 await api('/api/settings',{paused:false});
 add(1,'A','envoyé');
 const path='/api/ats/edits',body={application_id:1,action:'suggest',version:1};
 const other=await worker.fetch(new Request('https://test.invalid'+path,{method:'POST',headers:{authorization:'Bearer fixture2'},body:JSON.stringify(body)}),{...env,CHATGPT_SERVICE_TOKEN:'fixture2'});
 assert.equal(other.status,403);
 assert.equal((await (await request(path,body)).json()).error,'not_eligible');
 db.exec("INSERT INTO cv_templates VALUES('cv','Excel',1); UPDATE applications SET status='en attente',submitted_at=NULL,cv='cv',mandate_text='Excel'");
 assert.equal((await (await request(path,body)).json()).error,'phase_or_version_conflict');
 assert.equal(db.prepare('SELECT count(*) n FROM ats_review').get().n,0);
});

test('Un changement d’heure laisse une seule demande en attente de confirmation',async t=>{
 const {api,request,db}=setup(t);
 const path='/api/passes/schedule',initial=await api(path);
 await api(path,initial);
 for(const hour of ['10:35','11:00'])await api('/api/settings',{pass_send_time:hour});
 assert.equal(db.prepare("SELECT count(*) n FROM voice_requests WHERE kind='schedule' AND status='nouveau'").get().n,1);
 assert.equal((await request(path,initial)).status,409);
 const pending=await api(path);
 assert.equal(pending.times.send,'11:00');
 assert.equal(pending.confirmed.send,initial.times.send);
 await api(path,pending);
 assert.equal((await api(path)).confirmed.send,'11:00');
 assert.equal((await api('/api/voice')).voice.length,0);
});

test('Notifications courtes sans extrait du brouillon sur les deux chemins de création',async t=>{
 const {db,add,request,env}=setup(t);
 add(1,'A');add(2,'A');
 db.exec('UPDATE applications SET interview_at=unixepoch()+3600');
 await ensureInterviewDraftNotifs(env,[{id:1,company:'Test',title:'Exemple',when:'demain'}]);
 for(let i=0;i<2;i++)assert.equal((await request('/')).status,200);
 const notes=db.prepare("SELECT text FROM notifications WHERE kind='interview-draft'").all();
 assert.equal(notes.length,2);
 for(const n of notes){
   assert.match(n.text,/Brouillon prêt dans Accueil/);
   assert.doesNotMatch(n.text,/Bonjour|Merci pour|«/);
   assert.ok(n.text.length<160);
 }
 assert.equal(db.prepare("SELECT count(*) n FROM interview_replies WHERE draft LIKE '%Bonjour%'").get().n,2);
 assert.equal(alertText('missing',{label:'Envoi',time:'10:00'}),'Passe « Envoi » (10:00) : pas démarrée.');
});

test('Migration en double sur historique fictif, aucune présence déduite d’une invitation',t=>{
 const {db,add}=fixture();t.after(()=>db.close());
 const date=localDateKey(Date.now(),'America/Toronto');
 add(1,'A','refusé');add(2,'A');add(3,'B');
 db.exec('UPDATE applications SET interview_at=unixepoch()-600; UPDATE applications SET had_interview=1 WHERE id=1; UPDATE applications SET interview_calendar_accepted=1 WHERE id=2; UPDATE applications SET interview_at=unixepoch()+3600 WHERE id=3');
 db.prepare("INSERT INTO daily_counts VALUES(?,5,2,'sheet',1)").run(date);
 const original=db.prepare('SELECT * FROM applications ORDER BY id').all();
 const migration=readFileSync(new URL('./schema-operations.sql',import.meta.url),'utf8');
 db.exec(migration);db.exec(migration);
 assert.deepEqual(db.prepare('SELECT * FROM applications ORDER BY id').all(),original);
 assert.deepEqual(db.prepare('SELECT app_id FROM interview_attendance').all().map(x=>x.app_id),[1]);
 assert.equal(db.prepare('SELECT sent FROM daily_counts').get().sent,5);
 assert.equal(db.prepare('SELECT count(*) n FROM offer_checks').get().n,0);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});
