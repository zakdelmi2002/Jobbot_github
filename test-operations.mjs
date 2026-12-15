import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fixture} from './test-jobbot-fixture.mjs';
import {browserReq,makeEnv} from './test-helpers.mjs';
import worker from './src/index.js';
import {locationReason,summary} from './src/preferences.js';
import {runPass,changePassTime,readPages} from './scripts/muse-passes.mjs';
import {auditList,dailyChecklist} from './scripts/pass-audit.mjs';
import {sheetColumns} from './src/records.js';
const place={country:'France',city:'Villeurbanne',metro:'Lyon',core:false,source:'INSEE-AAV2020',population:1000000,distance_km:5};
const rule={country:'France',cities:[],scope:'major_metros',periphery_ok:true,remote_ok:false,radius_km:null};
const now=()=>Math.floor(Date.now()/1000);
export async function sample(){
 const f=fixture(),{db,env,request}=f;
 const migration=readFileSync(new URL('./schema-operations.sql',import.meta.url),'utf8');
 db.exec(migration);db.exec(migration);
 env.JOBBOT_APPLY_PROFILE_JSON=JSON.stringify({first_name:'Test',last_name:'Demo',email:'test@example.invalid'});
 const api=async(path,b,expected=200)=>{
   const r=await request(path,b),v=r.status===204?null:await r.json();
   assert.equal(r.status,expected,path+' '+JSON.stringify(v)?.slice(0,180));return v;
 };
 await api('/api/settings',{paused:false,daily_cap:10,tracks:['A','B'],countries:['France'],jobs_per_country:{France:10},locations:[rule],queue_limit:10});
 const add=(id,track='A')=>db.prepare(`INSERT INTO applications(id,track,country,date_found,company,title,status,offer_url,cv_link,letter_link,ats_score,updated_at)
 VALUES(?,?,'France',date('now'),'Test','Poste','envoyable par muse',?,'synthetic_cv_12345','synthetic_ltr_12345',90,1)`).run(id,track,'https://example.invalid/'+id);
 const check=(id,other={})=>api('/api/search/check',{employer:{activity:'civil',relationship:'none',source:'https://example.invalid/profile',company_activity:'Livraison',role:'Suivi',other_activity:'Stockage'},application_id:id,stage:'search',verified_url:'https://example.invalid/'+id,open:true,form:true,account:true,quota_ok:true,duplicate:false,place,...other});
 return {...f,api,add,check};
}
test('10 dossiers, 5 bloqués, ouverture, 24 h, question, réouverture et changement de zone',async()=>{
 const {api,add,check,db}=await sample();
 for(let i=1;i<=10;i++){add(i);await check(i,{open:i>5});}
 const state=async()=>(await api('/api/status')).offer_queue;
 assert.deepEqual(await state(),{counted:5,free:5,blocked:5,limit:10,days:1,search:true});
 await check(1);await check(1);assert.equal((await state()).counted,6);
 db.exec("UPDATE offer_checks SET verified_open_at=unixepoch()-86400 WHERE app_id=1; INSERT INTO need_items(title,app_ids,created_at) VALUES('Q','[6]',1)");
 assert.equal((await state()).counted,4);
 await api('/api/settings',{queue_limit:31},422);
 await api('/api/settings',{queue_limit:4});assert.equal((await state()).search,false);
 await api('/api/settings',{location:{...rule,scope:'cities',cities:['Paris']}});
 assert.equal((await state()).counted,0);
 assert.equal((await check(1)).block_reason,'location_mismatch');
});
test('Envoi revérifié, fermeture, accord et trois essais contrôlés sans envoi réel',async()=>{
 const {api,db,add,check}=await sample();add(1);add(2);
 await check(1);await api('/api/apply/next',undefined,204);
 assert.ok((await check(1,{stage:'send',open:false})).manual);
 assert.equal(db.prepare('SELECT status FROM applications WHERE id=1').get().status,'envoi manuel');
 for(let i=1;i<=3;i++){
   if(i>1){
     assert.equal((await check(2,{stage:'send'})).block_reason,'check_receipt');
     await api('/api/apply/next',undefined,204);
   }
   await check(2,{stage:'send',receipt_checked:true,already_received:false,same_action_approved:true});
   assert.equal((await api('/api/apply/next')).application_id,2);
   const state=await api('/api/apply/result',{application_id:2,outcome:'failed',technical:true,reason:'timeout'});
   assert.equal(state.attempts,i);
   if(i===3)assert.equal(state.status,'envoi manuel');
 }
 assert.equal(db.prepare("SELECT count(*) n FROM application_events WHERE new_status='envoyé'").get().n,0);
});
test('Attente utilisateur, expiration des essais et doublons',async()=>{
 const {api,db,add,check}=await sample();add(1);add(2);add(3);
 await check(1,{stage:'send'});await api('/api/apply/next');
 assert.equal((await api('/api/apply/result',{application_id:1,outcome:'manual',reason:'waiting_user'})).attempts,0);
 await check(2);
 db.exec("UPDATE applications SET attempts=1 WHERE id=2; UPDATE offer_checks SET first_failure=unixepoch()-172800 WHERE app_id=2");
 assert.equal((await check(2,{stage:'send'})).block_reason,'retry_expired');
 assert.equal((await check(3,{duplicate:true})).block_reason,'duplicate');
});
test('Lieux, rayon, télétravail, grande ville et résumé court par pays',()=>{
 const city={...rule,scope:'cities',cities:['Lyon'],radius_km:5};
 assert.equal(locationReason(rule,place),null);
 assert.equal(locationReason(city,place),null);
 assert.equal(locationReason({...city,radius_km:4},place),'location_mismatch');
 assert.equal(locationReason({...city,periphery_ok:false},place),'location_mismatch');
 assert.equal(locationReason(rule,{}),'location_unverified');
 assert.equal(locationReason({...city,scope:'any'},{country:'France'}),null);
 assert.equal(locationReason({...city,remote_ok:true},{country:'France',remote:true}),null);
 const lines=['France','Canada','États-Unis'].map(country=>summary({...city,country,cities:['A'.repeat(80),'B'.repeat(80)]}));
 assert.equal(new Set(lines).size,3);assert.ok(lines.every(x=>x.length<=90));
});
test('Rapports par domaine et global sans double compte, récapitulatif 00/12, heures relues',async()=>{
 const {api,request}=await sample();
 for(const [track,sent] of [['A',2],['B',3],['A',2],[undefined,5]])await api('/api/pipeline/report',{pass:'send',track,sent,letters:sent});
 const pipe=await api('/api/pipeline');assert.equal(pipe.sent,5);assert.equal(pipe.letters,5);
 let current=await api('/api/passes/schedule');
 await changePassTime(api,{read:async()=>current,replace:async v=>{current=v;}},'send','11:00');
 assert.equal((await api('/api/passes/schedule')).confirmed.send,'11:00');
 assert.equal(dailyChecklist(await api('/api/settings')).length,6);
 assert.equal((await api('/api/passes/health')).passes.some(p=>p.state==='unknown'),false);
 assert.equal(auditList().length,25);
 await assert.rejects(runPass(api,'read_midnight',async()=>null,async()=>true),/signalements/);
 await runPass(api,'read_noon',async()=>({updates:{messages:1}}),async()=>({ok:true,evidence:'fixture'}));
 const html=await (await request('/')).text();
 assert.match(html,/7\/7 sections/);assert.match(html,/Lettres/);assert.match(html,/Mis à jour pendant les passes/);
});
test('Concordance A–W, courriel, statut, confirmation par la personne et filtrage de la période',async()=>{
 const {db,api,add,env,request}=await sample();add(1);add(2,'B');add(3);add(4);
 db.exec(`UPDATE applications SET submitted_at=unixepoch()-1000,status='envoyé',updated_at=1;
 UPDATE applications SET status='entretien',had_interview=1,interview_at=unixepoch()-500 WHERE id IN (2,3);
 UPDATE applications SET submitted_at=unixepoch()-100000 WHERE id=3;
 UPDATE applications SET interview_at=unixepoch()+500,status='entretien',interview_calendar_accepted=1 WHERE id=4;
 INSERT INTO chapters(name,started_at,ended_at) VALUES('Avant',unixepoch()-200000,unixepoch()-50000),('Actuelle',unixepoch()-50000,NULL)`);
 const v=await api('/api/applications/response',{application_id:1,expected_updated_at:1,status:'ENTRETIEN',interview_at:now()-200,evidence_verified:true});
 const count=async(query='A&chapter=2')=>{
   const html=await (await request('/?track='+query)).text();
   return Number(html.match(/class="kpi held [^"]*"><div class="v">(\d+)/)?.[1]);
 };
 assert.equal(await count(),0);assert.equal(await count('B&chapter=2'),1);assert.equal(await count('A&chapter=1'),1);
 const body={application_id:1,expected_updated_at:v.updated_at,attended:true};
 await api('/api/applications/response',body,403);
 const confirm=async()=>worker.fetch(browserReq('https://test.invalid/api/applications/response',{method:'POST',body:JSON.stringify(body)}),makeEnv(env));
 const saved=await confirm();assert.equal(saved.status,200);
 assert.equal((await confirm()).status,409);assert.equal(await count(),1);
 await api('/api/applications/response',{application_id:1,expected_updated_at:(await saved.json()).updated_at,status:'Refusé',evidence_verified:true});
 assert.equal(await count(),1);assert.equal(await count('A&chapter=all'),2);
 const rows=db.prepare('SELECT * FROM applications').all().map(a=>({track:a.track,line:a.id+1,cells:sheetColumns.map(k=>a[k])}));
 assert.equal(sheetColumns[9],'status');assert.equal(sheetColumns[20],'reply');
 assert.deepEqual((await api('/api/applications/reconcile',{complete:true,rows})).differences,[]);
 rows[0].cells[9]='envoyé';assert.equal((await api('/api/applications/reconcile',{complete:true,rows})).differences[0].reason,'status');
});
test('Réponses UTF-8 volumineuses, reprise des deux listes après coupure',async()=>{
 const {db,api,add}=await sample();
 for(let i=1;i<=11;i++)add(i);
 const notes='à Montréal ✦ '.repeat(1000);
 db.prepare("UPDATE applications SET status='entretien',notes=?").run(notes);
 for(const key of ['applications','interviews']){
  let attempt=0;
  const data=await readPages(async path=>{if(!attempt++)throw Error('IncompleteRead');return api(path);},key);
  assert.equal(new Set(data[key].map(x=>x.id)).size,11);
  if(key==='interviews')assert.ok(data[key].every(x=>x.notes===notes));
 }
});
test('File de 30, couverture de trois jours et suspension de la recherche',async()=>{
 const {api,db,add,check}=await sample();
 await api('/api/settings',{queue_limit:30});
 for(let i=1;i<=30;i++){add(i);await check(i);}
 const q=(await api('/api/status')).offer_queue;
 assert.equal(q.days,3);assert.equal(q.free,0);
 let worked=false;
 await runPass(api,'search',async()=>{worked=true;},async()=>true);
 assert.equal(worked,false);
 assert.equal(db.prepare("SELECT count(*) n FROM notifications WHERE text LIKE 'File pleine%'").get().n,1);
 await api('/api/settings',{countries:[]});
 assert.equal((await api('/api/status')).offer_queue.counted,0);
});
test('Consommation et volume quotidien varient ensemble sans changer la limite de file',async()=>{
 const {api}=await sample();
 const a=await api('/api/settings/volume',{changed:'daily_cap',value:5});
 const b=await api('/api/settings/volume',{changed:'daily_cap',value:20});
 assert.equal(b.muse_pct,4*a.muse_pct);
 assert.equal((await api('/api/status')).offer_queue.limit,10);
});
test('Anciens onglets A–S, A–V et nouveau modèle A–W, aucune écriture dans un score',async()=>{
 const {api,db,add}=await sample();
 add(1);add(2,'B');
 db.exec("UPDATE applications SET sheet_id='id'||id");
 const common=['Date trouvée','Entreprise','Poste','Ville / Pays','Mode','Salaire','Score','Chance','Médical','Statut','Source','Offre','CV','Lettre','Mandat','Contact','Mail envoyé','Notes','ID'];
 const headers={A:[...common,'Date envoi','Score ATS (/100)','Détail score ATS (source, couvert / manquant)'],B:common};
 const rows=['A','B'].map((track,i)=>{
   const cells=[];cells[1]='Test';cells[2]='Poste';cells[9]='envoyable par muse';cells[11]='Postuler';cells[18]='id'+(i+1);
   if(i===0)cells[20]=93;
   return {line:2,track,cells};
 });
 const path='/api/applications/reconcile';
 const report=await api(path,{complete:true,headers,rows});
 assert.deepEqual(report.differences,[]);
 assert.deepEqual(report.columns,{A:{status:10,reply:null,ats_score:21},B:{status:10,reply:null,ats_score:null}});
 headers.A.splice(20,0,'Réponse');
 rows[0].cells.splice(20,0,'Confirmation');
 const next=await api(path,{complete:true,headers,rows});
 assert.deepEqual(next.columns.A,{status:10,reply:21,ats_score:22});
 assert.equal(db.prepare('SELECT ats_score FROM applications WHERE id=1').get().ats_score,90);
 headers.A.push('Réponse');
 await api(path,{complete:true,headers,rows},422);
 delete headers.B;headers.A.pop();
 await api(path,{complete:true,headers,rows},422);
});
test('En-têtes déplacés, lien réel, ID en double ou incohérent et libellés sans destination',async()=>{
 const {api,db,add}=await sample();add(1);
 const path='/api/applications/reconcile';
 const headers={A:['Statut','Poste','Entreprise','Offre','ID']};
 const row={track:'A',line:2,cells:['envoyable par muse','Poste','Test',{hyperlink:'https://example.invalid/1'},'id1']};
 const check=async(rows=[row])=>(await api(path,{complete:true,headers,rows})).differences;
 assert.deepEqual(await check(),[]);
 db.exec("UPDATE applications SET sheet_id='id1'");
 row.cells[3]='https://example.invalid/different';
 assert.equal((await check())[0].reason,'verify_identity');
 assert.equal((await check([row,{...row,line:3}]))[0].reason,'ambiguous');
 row.cells[3]='Offre';row.cells[4]='';
 assert.ok((await check()).some(d=>d.reason==='verify_identity'));
});

const companyProof={activity:'unknown',relationship:'none',source:'https://example.invalid/entreprise',
 company_activity:'Logiciel',role:'Soutien civil',other_activity:'Marché de la défense à confirmer'};
function owner(env,path,body){
 return worker.fetch(browserReq('https://test.invalid'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),makeEnv(env));
}
test('Préférences individuelles, preuve obligatoire et refus prioritaire',async t=>{
 const f=await sample(),{db,env,api,check,add}=f;
 t.after(()=>db.close());
 add(1);
 assert.equal((await check(1,{employer:null})).block_reason,'evidence_missing');
 assert.equal((await check(1,{employer:companyProof})).included,false);
 const q=db.prepare("SELECT * FROM need_items WHERE kind='employer_review'").get();
 for(const text of ['Test','Poste',...Object.values(companyProof).slice(2)])assert.ok(q.detail.includes(text));
 await check(1,{employer:companyProof});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM need_items').get().n,1);
 const path='/api/need/'+q.id+'/reply';
 await api(path,{answer:'oui'},403);
 await api('/api/settings',{uncertain_review:false},403);
 assert.equal((await owner(env,path,{answer:'non'})).status,200);
 assert.equal((await owner(env,'/api/settings',{uncertain_review:false})).status,200);
 assert.equal((await check(1,{employer:companyProof,stage:'send'})).included,false);
 await api('/api/apply/next',undefined,204);
 add(2);
 assert.equal((await check(2,{employer:companyProof,stage:'send'})).included,true);
 assert.equal((await api('/api/apply/next')).application_id,2);
 assert.equal(db.prepare('SELECT classification FROM employer_reviews WHERE app_id=2').get().classification,'uncertain');
 add(3);
 env.JOBBOT_EXCLUDED_EMPLOYERS='Exemple Nord\nAtelier Démo';
 db.exec("UPDATE applications SET company='ATELIER-DEMO' WHERE id=3");
 assert.equal((await check(3,{stage:'send'})).block_reason,'employer_excluded');
 assert.equal(db.prepare('SELECT status FROM applications WHERE id=3').get().status,'envoyable par muse');
});
test('Réponse du propriétaire liée au poste et à la preuve, nouvelle vérification avant envoi',async t=>{
 const {db,env,check,api,add}=await sample();t.after(()=>db.close());add(1);
 await check(1,{employer:companyProof});
 const question=()=>db.prepare("SELECT id FROM need_items WHERE status='ouvert' AND kind='employer_review'").get().id;
 const first=question(),url='/api/need/'+first+'/reply';
 assert.equal((await owner(env,url,{answer:'peut-être'})).status,400);
 assert.equal((await owner(env,url,{answer:'oui'})).status,200);
 assert.equal((await owner(env,url,{answer:'oui'})).status,409);
 await api('/api/apply/next',undefined,204);
 assert.equal((await check(1,{employer:companyProof,stage:'send'})).included,true);
 db.exec("UPDATE applications SET title='Nouvelle fonction' WHERE id=1");
 await api('/api/apply/next',undefined,204);
 assert.equal((await check(1,{employer:{...companyProof,source:'https://example.invalid/2'},stage:'send'})).included,false);
 assert.notEqual(question(),first);
});
test('Exclusion confirmée prioritaire et distribution générale distincte',async()=>{
 const {classify}=await import('./src/employer-review.js');
 for(const activity of ['generic_component','civil','protection']){
  const data={...companyProof,activity,relationship:'general_distribution'};
  assert.equal(classify('Exemple',data),'allowed');
  assert.equal(classify('Exemple',data,'EXEMPLE'),'excluded');
  assert.equal(classify('Exemple',data,'Exemple Sud'),'allowed');
  for(const relationship of ['restricted_military_client','targeted_military_distribution'])
   assert.equal(classify('Exemple',{...data,relationship}),'excluded');
 }
 assert.equal(classify('Exemple',{...companyProof,activity:'restricted_support'}),'excluded');
});
