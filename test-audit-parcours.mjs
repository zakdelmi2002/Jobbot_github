import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './test-jobbot-fixture.mjs';
import {requestSendCards} from './scripts/muse-passes.mjs';
import {localDayBounds} from './src/installation-time.js';
import {weeklyReview,weeklyWindow} from './src/muse-week.js';

function fresh(t){
  const f=fixture(),{db,env,request}=f;
  t.after(()=>db.close());
  env.JOBBOT_APPLY_PROFILE_JSON=JSON.stringify({first_name:'Test',last_name:'Exemple',email:'test@example.invalid'});
  db.exec(`INSERT INTO settings VALUES ('paused','0',1),('daily_cap','2',1),('countries','["Canada"]',1),
    ('tracks','["Design"]',1),('jobs_per_country','{"Canada":2}',1);
    INSERT INTO cv_templates VALUES('Design','Illustration',1),('Langues','Traduction',1)`);
  f.api=async(path,body,status=200)=>{
    const r=await request(path,body);
    assert.equal(r.status,status,path);
    return r.status===204?null:r.json();
  };
  f.addRow=(id,status='envoyable')=>{
    f.add(id,'Design',status);
    db.prepare(`UPDATE applications SET submitted_at=NULL, cv='Design', mandate_text='Illustration', country='Canada',
      ats_score=80, offer_url='https://test.invalid/'||id, cv_link='synthetic_cv_12345',
      letter_link='synthetic_letter_12345', updated_at=? WHERE id=?`).run(id,id);
  };
  f.row=id=>db.prepare('SELECT * FROM applications WHERE id=?').get(id);
  return f;
}

test('Deux pages ouvertes : une ancienne action ne remplace pas un envoi confirmé',async t=>{
  const {api,addRow,row,db}=fresh(t);
  addRow(1,'envoi manuel');
  await api('/api/applications/1/sent',{});
  await api('/api/applications/1/abandon',{},409);
  await api('/api/applications/1/retry',{},409);
  assert.equal(row(1).status,'envoyé');
  assert.equal(db.prepare('SELECT count(*) n FROM application_events').get().n,1);
});

test('Double clic simultané sur Envoyé : un seul événement',async t=>{
  const {request,addRow,db}=fresh(t);
  addRow(1,'envoi manuel');
  await Promise.all([1,2].map(()=>request('/api/applications/1/sent',{})));
  assert.equal(db.prepare('SELECT count(*) n FROM application_events').get().n,1);
});

test('Une relance tardive ne remet pas un dossier abandonné en circulation',async t=>{
  const {api,addRow,row}=fresh(t);
  addRow(1,'envoi manuel');
  await api('/api/applications/1/retry',{});
  await api('/api/applications/1/abandon',{});
  await api('/api/applications/1/retry-done',{outcome:'sent'},409);
  assert.equal(row(1).status,'abandoned');
});

test('Échec avec accent : la liste visible correspond aux dossiers réellement relancés',async t=>{
  const {request,api,addRow}=fresh(t);
  addRow(1,'échec');addRow(2,'echec');addRow(3,'envoi manuel');
  const page=await (await request('/?tab=manuels&track=Design')).text();
  assert.equal((await api('/api/applications/retry-all',{track:'Design'})).queued,3);
  assert.equal((page.match(/data-app-act="retry"/g)||[]).length,3);
});

test('Même document Drive sous deux adresses : aucune place bloquée, le suivant reste accessible',async t=>{
  const {api,addRow,row,db}=fresh(t);
  addRow(1);addRow(2);
  db.exec("UPDATE applications SET letter_link='https://drive.google.com/file/d/synthetic_cv_12345/view' WHERE id=1");
  assert.equal((await api('/api/apply/next')).application_id,2);
  assert.equal(row(1).claimed_at,null);
  assert.deepEqual((await api('/api/ats/queue')).items.map(x=>x.id),[1]);
});

test('Lien de lettre inutilisable : la réservation ciblée ne consomme aucune place',async t=>{
  const {api,addRow,row,db}=fresh(t);
  addRow(1);
  db.exec("UPDATE applications SET letter_link='https://test.invalid/lettre.pdf'");
  await api('/api/apply/next?application_id=1',undefined,204);
  assert.equal(row(1).claimed_at,null);
});

test('Seuil ATS relevé après préparation : dossier visible pour révision, sans quatrième tentative',async t=>{
  const {api,addRow,db}=fresh(t);
  for(const id of [1,2]){
    addRow(id);
    db.prepare('INSERT INTO ats_review(app_id,state) VALUES(?,?)').run(id,JSON.stringify({
      id,track:'Design',phase:'ready',score:80,attempts:id===1?1:3,approved:[],pending:[],waiting:[]}));
  }
  await api('/api/settings',{ats_min:85});
  await api('/api/apply/next',undefined,204);
  const queue=await api('/api/ats/queue');
  assert.deepEqual(queue.items.map(x=>x.id),[1,2]);
  for(const id of [1,2]){
    const state=await api('/api/ats/edits',{action:'status',application_id:id});
    assert.equal(state.phase,id===1?'suggest':'rewrite');
    assert.equal(state.next,undefined);
  }
});

test('Compte géré : modèle du mauvais métier rejeté avant de consommer le quota',async t=>{
  const {api,db,env}=fresh(t);
  env.JOBBOT_MANAGED_AI='1';
  env.JOBBOT_CV_PROFILES_JSON=JSON.stringify([{track:'Design',cv:'Design',profile_facts:[{id:'f',text:'Illustration'}],negative_profile:[]}]);
  const url='https://test.invalid/annonce';
  const offer={track:'Design',company:'Atelier',title:'Illustration',country:'Canada',cv:'Langues',source:'site',
    mandate_text:'Illustration',offer_url:url,verified_url:url,distance:'near',mode:'onsite',degree_met:true,
    permit_met:true,languages_met:true,salary_met:true,experience_met:true,closed:false,full_mandate_read:true,
    senior:false,years_required:2,chance:'high'};
  const profile={max_years:3,allow_senior:false};
  await api('/api/search/intake',{profile,offer},409);
  assert.equal(db.prepare('SELECT count(*) n FROM applications').get().n,0);
  await api('/api/search/intake',{profile,offer:{...offer,cv:'Design'}},201);
});

test('Retrait du dernier pays puis réactivation : la répartition et le plafond restent cohérents',async t=>{
  const {api}=fresh(t);
  const change=(changed,value)=>api('/api/settings/volume',{changed,value,track:'Design'});
  await change('daily_cap',2);
  await api('/api/settings',{countries:[]});
  const r=await api('/api/settings/volume',{changed:'daily_cap',value:5},422);
  assert.ok(r.error);
  assert.equal((await api('/api/settings')).daily_cap,0);
  await api('/api/settings',{countries:['Canada'],jobs_per_country:{Canada:4}});
  assert.equal((await change('track_total',3)).daily_cap,3);
});

test('Samedi : le premier bilan crée la jauge même si ce réglage était absent',async t=>{
  const {env,db,api}=fresh(t);
  const ms=Date.parse('2026-12-12T16:00Z'),{start}=weeklyWindow('2026-12-12');
  for(let i=0;i<7;i++){
    const day=new Date(Date.parse(start)+86400000*i).toISOString().slice(0,10);
    db.prepare('INSERT INTO settings VALUES(?,?,1)').run('muse_day:'+day,
      JSON.stringify({day,applications:2,tokens:200,daily_budget:1000}));
  }
  assert.equal((await weeklyReview(env,ms)).state,'measured');
  assert.equal((await api('/api/settings')).muse_pct,20);
});

test('Cartes : ne rien présenter si la pause ou le fuseau est inconnu',async()=>{
  const now=Date.parse('2026-12-14T15:00Z');
  const slot={time_zone:'America/Toronto',times:{send:'10:00'},confirmed:{send:'10:00'},paused:false};
  const item={application_id:1,approval:{scope:'application',required:true},offer_url:'https://test.invalid/1',files:{cv:true,letter:true}};
  let calls=0;
  for(const extra of [{paused:undefined},{paused:true},{confirmed:null},{time_zone:undefined,times:{send:'15:00'},confirmed:{send:'15:00'}}]){
    await assert.rejects(requestSendCards(async()=>({...slot,...extra}),[item],()=>calls++,now));
  }
  assert.equal(calls,0);
});

test('Toronto : jours de 23 et 25 heures, minuit appartient au jour suivant',()=>{
  for(const [date,hours] of [['2026-03-08',23],['2026-11-01',25]]){
    const bounds=ms=>localDayBounds(ms,'America/Toronto');
    const {start,end}=bounds(Date.parse(date+'T12:00Z'));
    assert.equal(end-start,hours*3600);
    assert.equal(bounds(end*1000-1).date,date);
    assert.notEqual(bounds(end*1000).date,date);
  }
});

test('Un refus de carte ne doit pas être annulé par une réponse sur un autre sujet',async t=>{
  const {api,addRow}=fresh(t);
  addRow(1);addRow(2,'envoi manuel');
  await api('/api/apply/next');
  await api('/api/apply/result',{application_id:1,outcome:'manual',reason:'approval_refused'});
  const question=await api('/api/needs',{title:'Disponibilité ?',app_ids:'*'});
  const reply=await api('/api/need/'+question.id+'/reply',{answer:'Lundi'});
  assert.equal(reply.queued,1);
  assert.deepEqual((await api('/api/retry-queue')).queue.map(r=>r.id),[2]);
  await api('/api/applications/1/retry',{});
  assert.equal((await api('/api/retry-queue')).queue.length,2);
});

test('Réception inconnue : isoler le dossier, même après expiration, puis confirmer manuellement',async t=>{
  const {api,addRow,row,db,request}=fresh(t);
  addRow(1);
  await api('/api/apply/next');
  await api('/api/apply/result',{application_id:1,outcome:'manual',reason:'submission_uncertain'});
  db.exec('UPDATE applications SET claimed_at=claimed_at-3600');
  await api('/api/apply/next',undefined,204);
  assert.equal((await api('/api/applications/retry-all',{track:'Design'})).queued,0);
  await api('/api/applications/1/retry',{},409);
  assert.equal((await api('/api/retry-queue')).queue.length,0);
  const page=await (await request('/?tab=manuels')).text();
  assert.match(page,/Vérifie la réception/);
  assert.doesNotMatch(page.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),/data-app-act="retry"|data-act="retry-all"/);
  await api('/api/applications/1/sent',{});
  assert.equal(row(1).status,'envoyé');
});

test('Longue file : 65 dossiers invalides ne masquent pas les dossiers valides et inversement',async t=>{
  const {api,addRow,db}=fresh(t);
  for(let id=1;id<=131;id++)addRow(id);
  db.exec("UPDATE applications SET letter_link='invalide' WHERE id<=65 OR id=131");
  assert.equal((await api('/api/apply/next')).application_id,66);
  const first=await api('/api/ats/queue'),next=await api('/api/ats/queue?after='+first.items.at(-1).id);
  assert.equal(first.items.length,50);
  assert.equal(next.items.length,16);
  assert.equal(next.items.at(-1).id,131);
  assert.ok(!JSON.stringify(next).includes('synthetic_cv_'));
});

test('Même instant, deux installations : une pause locale ne bloque que son propre compte',async t=>{
  const a=fresh(t),b=fresh(t);
  a.addRow(1);b.addRow(1);
  await a.api('/api/settings',{paused:true});
  await a.api('/api/apply/next',undefined,204);
  assert.equal((await b.api('/api/apply/next')).application_id,1);
  assert.equal(a.row(1).claimed_at,null);
  assert.equal(b.row(1).claimed_by,'muse');
});

test('Une réservation expirée ne cache pas un dossier passé sous le nouveau seuil',async t=>{
  const {api,db,addRow}=fresh(t);
  addRow(1);
  await api('/api/apply/next');
  await api('/api/settings',{ats_min:90});
  assert.equal((await api('/api/ats/queue')).items.length,0);
  db.exec('UPDATE applications SET claimed_at=unixepoch()-1801');
  assert.deepEqual((await api('/api/ats/queue')).items.map(x=>x.id),[1]);
  assert.equal((await api('/api/ats/edits',{action:'status',application_id:1})).phase,'suggest');
});

test('Une réponse explicite à une question ne réactive pas un accord expiré',async t=>{
  const {api,addRow}=fresh(t);
  addRow(1);
  await api('/api/apply/next');
  await api('/api/apply/result',{application_id:1,outcome:'manual',reason:'approval_expired'});
  const q=await api('/api/needs',{title:'Mobilité ?',app_ids:[1]});
  const reply=await api('/api/need/'+q.id+'/reply',{answer:'Oui'});
  assert.equal(reply.queued,0);
  assert.equal((await api('/api/applications/retry-all',{track:'Design'})).queued,0);
  assert.equal((await api('/api/retry-queue')).queue.length,0);
});

test('Grand import : reprendre la vérification au curseur renvoyé même si la page est vide',async t=>{
  const {api,addRow,db}=fresh(t);
  db.exec('BEGIN');
  for(let id=1;id<=601;id++)addRow(id);
  db.exec("UPDATE applications SET cv_link=NULL WHERE id=601; COMMIT");
  const start=await api('/api/ats/queue');
  assert.equal(start.next_after,600);
  assert.equal(start.items.length,0);
  const rest=await api('/api/ats/queue?after='+start.next_after);
  assert.deepEqual(rest.items.map(x=>x.id),[601]);
  assert.equal(rest.next_after,undefined);
});

test('Cartes : aucune demande quand la passe a été déplacée sans confirmation',async()=>{
  let cards=0;
  const slot={time_zone:'America/Toronto',times:{send:'10:00'},confirmed:{send:'09:30'},paused:false};
  const job={application_id:3,approval:{scope:'application',required:true},offer_url:'https://test.invalid/3',files:{cv:true,letter:true}};
  await assert.rejects(requestSendCards(async()=>slot,[job],()=>cards++,Date.parse('2026-12-14T15:00Z')),/outside_confirmed/);
  assert.equal(cards,0);
});
