import {test} from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeEnv, browserReq, authed } from './test-helpers.mjs';
import worker from './src/index.js';
import {app} from './src/ui-app.js';

function open(html) {
  const calls=[];
  const dom=new JSDOM(html,{url:'https://test.invalid/',runScripts:'dangerously',beforeParse(w){
    w.fetch=async (url,opts)=>{ calls.push({url,...opts}); return {ok:true,json:async()=>({})}; };
  }});
  const doc=dom.window.document;
  return {doc,calls,key:key=>doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true}))};
}
test('Tour, clavier, cible absente, focus et clôture unique',()=>{
  const html=app('principal',{settings:{},google:{connected:true},showTour:true,apps:[],counts:{}});
  const {doc,calls,key}=open(html);
  for(const id of ['todo','today','besoin','analyses','amis','messages','notifications','reglages'])
    assert.ok(doc.querySelector('[data-tour="'+id+'"]'),id);
  assert.match(doc.querySelector('.guide small').textContent,/1 \/ 9/);
  assert.equal(doc.activeElement.getAttribute('role'),'dialog');
  key('ArrowRight');assert.equal(doc.querySelector('.guide h2').textContent,'Pour toi');
  key('ArrowLeft');key('Escape');key('Escape');
  assert.equal(doc.querySelector('.guide'),null);
  assert.equal(calls.filter(x=>x.url==='/api/settings').length,1);
  const full=open(html.replace('<main>','<main><nav class="domains"></nav>'));
  full.key('ArrowRight');
  assert.equal(full.doc.querySelector('.guide small').textContent,'2 / 10');
  full.doc.querySelector('.skip').click();
  const save=full.calls.find(x=>x.url==='/api/settings');
  assert.equal(save.method,'POST');assert.ok(JSON.parse(save.body).tour_done_at);
});
test('Première ouverture navigateur, réglage persistant, reprise et jetons de service',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema-generic.sql',import.meta.url),'utf8'));
  const env=makeEnv({DB:{prepare(sql){
    const s=db.prepare(sql);
    const bind=(...args)=>({bind,async all(){return {results:s.all(...args)};},async first(){return s.get(...args);},async run(){return {meta:s.run(...args)};}});
    return bind();
  }}});
  const home='https://test.invalid/';
  const read=async req=>{const res=await worker.fetch(req,env);const html=await res.text();assert.equal(res.status,200,html.slice(0,100));return html;};
  for(const who of ['muse','chatgpt']) assert.doesNotMatch(await read(authed(home+'?tour=1',{},who,env)),/jobbot-tour/);
  assert.match(await read(browserReq(home)),/jobbot-tour/);
  const write=await worker.fetch(browserReq(home+'api/settings',{method:'POST',body:JSON.stringify({tour_done_at:1}),headers:{'content-type':'application/json'}}),env);
  assert.equal(write.status,200);
  assert.doesNotMatch(await read(browserReq(home)),/jobbot-tour/);
  const settings=await read(browserReq(home+'?tab=reglages'));
  assert.match(settings,/Revoir la visite guidée/);
  assert.match(await read(browserReq(home+'?tab=principal&tour=1')),/jobbot-tour/);
  db.close();
});

test('Google avant Pour toi, puis aucune demande en double',()=>{
  const data={settings:{},apps:[],showTour:true,google:{oauth_ready:true,gmail_send_allowed:true},sheetUrl:'https://example.invalid/'};
  const {doc,key}=open(app('principal',data));
  key('ArrowRight');
  assert.equal(doc.querySelector('.guide h2').textContent,'Ton compte Google');
  assert.equal(doc.querySelectorAll('a[href="/api/google/auth"]').length,1);
  assert.match(doc.body.textContent,/remplir ton Sheet, ranger tes CV dans ton Drive et envoyer tes courriels/);
  key('ArrowRight');assert.equal(doc.querySelector('.guide h2').textContent,'Pour toi');
  key('Escape');
  data.google.connected=true;
  assert.doesNotMatch(app('principal',data),/href="\/api\/google\/auth"/);
  const settings=new JSDOM(app('reglages',{...data,accountEmail:'test@example.invalid'})).window.document;
  assert.match(settings.body.textContent,/✓ Google connecté \(test@example.invalid\)/);
  assert.doesNotMatch(settings.body.innerText || settings.querySelector('main').textContent,/Cloudflare|OAuth|jeton|refresh token|\bAccess\b/i);
  assert.ok(settings.querySelector('a[href="/cdn-cgi/access/logout"]'));
  assert.ok(settings.querySelector('a[href="https://myaccount.google.com/connections"]'));
});

test('Réglages communs, compte visible et sections repliables',()=>{
  const data={tracks:['Ingénierie','Enseignement'],track:'Enseignement',chapter:'1',chapters:[{id:1,started_at:1}],settings:{},google:{connected:true}};
  const {doc}=open(app('reglages',data));
  assert.equal(doc.querySelector('nav.domains,#chapter-select,.brand small'),null);
  assert.doesNotMatch(doc.querySelector('.topbar').textContent,/Enseignement/);
  assert.equal(doc.querySelector('main > :first-child summary').textContent,'Comment fonctionne JobBot');
  assert.equal(doc.querySelector('#sec-acces').closest('details,.card'),null);
  const sections=doc.querySelectorAll('main details.sec');
  assert.equal(sections.length,10);
  for(const s of sections){
    const initial=s.open,header=s.querySelector('summary');
    header.click();assert.equal(s.open,!initial,header.textContent);
    header.click();assert.equal(s.open,initial);
  }
  const home=open(app('principal',data)).doc;
  assert.equal(home.querySelector('[data-tour=reglages]').getAttribute('href'),'/?tab=reglages');
  assert.ok(home.querySelector('a[href*="tour=1"]'));
});

test('Visite dans le Worker compilé par Wrangler (JOBBOT_BUNDLE) ou source',async()=>{
  const entry=process.env.JOBBOT_BUNDLE ? (await import(process.env.JOBBOT_BUNDLE)).default : worker;
  const {fixture}=await import('./test-jobbot-fixture.mjs');
  const {db,env,add}=fixture();
  try {
    add(1,'Domaine A');add(2,'Domaine B');
    const r=await entry.fetch(browserReq('https://test.invalid/?tour=1'),makeEnv(env));
    const html=await r.text();
    assert.equal(html.includes('__name('),false);
    const {doc,calls}=open(html);
    assert.match(doc.querySelector('.guide h2').textContent,/Bienvenue/);
    for(let i=0;i<15 && doc.querySelector('.guide');i++) doc.querySelector('.guide .next').click();
    assert.equal(doc.querySelector('.guide'),null);
    assert.equal(calls.filter(c=>c.url==='/api/settings').length,1);
  } finally {db.close();}
});

test('La visite distingue le titre, les actions réelles, la navigation et la cloche',()=>{
  for(const manual of [0,2]){
    const {doc,key}=open(app('principal',{showTour:true,counts:{needs:1,pending:1,manual},settings:{},google:{connected:true}}));
    const target=id=>doc.querySelector('[data-tour="'+id+'"]');
    assert.equal(target('todo').textContent,'Pour toi');
    assert.ok(target('todo').closest('.todo').querySelector('a[href*="tab=besoin"]'));
    assert.equal(target('manual')!==null,!!manual);
    assert.ok(target('besoin').closest('nav'));
    assert.equal(target('notifications').getAttribute('href'),'/?tab=notifications');
    const titles=[];
    while(doc.querySelector('.guide') && titles.length<12){
      titles.push(doc.querySelector('.guide h2').textContent);
      key('ArrowRight');
    }
    assert.deepEqual(titles,['Bienvenue sur JobBot','Pour toi',...(manual?['Envois manuels']:[]),'Aujourd’hui','À faire','Analyses','Amis','Messagerie','Notifications','Réglages']);
  }
});

test('Périodes de recherche sur l’accueil et dans les réglages',()=>{
  const data={settings:{},chapters:[{id:7,name:'Automne',started_at:1}],chapter:'7',google:{connected:true}};
  const home=open(app('principal',data)).doc;
  assert.match(home.querySelector('.period label').textContent,/Période en cours/);
  assert.equal(home.querySelector('#chapter-select').value,'7');
  const settings=open(app('reglages',data)).doc;
  assert.equal(settings.querySelector('#chapters summary').textContent,'Périodes de recherche');
  assert.match(settings.querySelector('#chapters').textContent,/Ajouter une période passée/);
  assert.doesNotMatch(settings.querySelector('#chapters').textContent,/chapitre/i);
});

test('Première visite par compte, y compris sur un lien direct et après migration',async()=>{
  const {fixture}=await import('./test-jobbot-fixture.mjs');
  const {db,env}=fixture();
  const cfg=makeEnv(env);
  const home='https://test.invalid/';
  const read=async(email,path='')=>{
    const res=await worker.fetch(browserReq(home+path,{},email),cfg);
    assert.equal(res.status,200);
    return res.text();
  };
  try {
    db.exec("INSERT OR REPLACE INTO settings(key,value,updated_at) VALUES('tour_done_at','100',100)");
    const first='one@example.invalid',second='two@example.invalid';
    const {doc,key,calls}=open(await read(first,'?tab=reglages'));
    assert.match(doc.querySelector('.guide h2').textContent,/Bienvenue/);
    key('ArrowRight');assert.equal(doc.querySelector('.guide h2').textContent,'Accueil');
    doc.querySelector('.guide .skip').click();
    const {url,method,body,headers}=calls.find(c=>c.url==='/api/settings');
    const result=await worker.fetch(browserReq(new URL(url,home),{method,body,headers},first),cfg);
    assert.equal(result.status,200);
    assert.ok((await result.json()).saved.tour_done_at);
    assert.doesNotMatch(await read(first.toUpperCase()),/jobbot-tour/);
    assert.match(await read(second),/jobbot-tour/);
    assert.match(await read(first,'?tour=1'),/jobbot-tour/);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM settings WHERE key LIKE '%@%'").get().n,0);
  } finally {db.close();}
});
