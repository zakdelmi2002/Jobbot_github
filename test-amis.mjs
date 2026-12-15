import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/index.js';
import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,browserReq,TEST_GOOGLE_KEY,authed} from './test-helpers.mjs';
import {openRefreshToken} from './src/google-security.js';

function setup(t){
  const prev=globalThis.fetch;
  const apps=new Map();
  function install(id){
    const {env,db,add}=fixture(),base='https://jobbot.'+id+'.workers.dev';
    const cfg=makeEnv({...env,GOOGLE_TOKEN_ENCRYPTION_KEY:TEST_GOOGLE_KEY,GOOGLE_CLIENT_ID:id});
    const send=(path,data)=>worker.fetch(browserReq(base+path,data?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}:{}),cfg);
    const action=(name,data)=>send('/api/friends'+(name?'/'+name:''),data);
    const info=async()=> (await (await action('')).json()).friends;
    apps.set(base,cfg);
    db.exec("INSERT INTO chapters(name,started_at) VALUES ('Maintenant',1000)");
    add(1,'Arts','entretien');add(2,'Sciences','refusee');add(3,'Arts','envoyé',500);
    db.exec("UPDATE applications SET notes='privé',cv='CVSecret',cv_link='secret',company='Studio',title='Graphiste' WHERE id=1");
    db.exec("UPDATE applications SET company='Ancien' WHERE id=3");
    return {cfg,base,db,send,action,info};
  }
  const a=install('alpha'),b=install('beta');
  const stats={gets:0,offline:false};
  globalThis.fetch=async(url,init)=>{
    assert.equal(init.redirect,'error');
    if(stats.offline)throw Error();
    const app=apps.get(new URL(url).origin);
    assert.ok(app);
    if(init.method==='GET')stats.gets++;
    return worker.fetch(new Request(url,init),app);
  };
  t.after(()=>{globalThis.fetch=prev;a.db.close();b.db.close();});
  const invite=async()=> (await (await a.action('invite',{name:'Camille'})).json()).link;
  const join=async link=>b.action('add',{link,name:'Sam'});
  const first=x=>x.db.prepare('SELECT * FROM friends').get();
  const pair=async()=>{
    const link=await invite();
    assert.equal((await join(link)).status,200);
    const f=first(b);
    const key=await openRefreshToken({...b.cfg,GOOGLE_CLIENT_ID:'jobbot-friend:'+f.id+':beta'},f.token_out_enc);
    const share=(token=key)=>worker.fetch(new Request(a.base+'/api/share',{headers:{authorization:'Bearer '+token}}),a.cfg);
    const level=async(level,track='Arts')=>a.action('level',{id:first(a).id,track,level});
    return {link,key,share,level};
  };
  return {a,b,invite,join,pair,first,stats};
}
test('Invitation utilisable une seule fois, jetons protégés, refus uniforme',async t=>{
  const {a,b,pair,join,first}=setup(t);
  const {link,key,share}=await pair();
  assert.equal((await join(link)).ok,false);
  assert.ok(!JSON.stringify([first(a),first(b)]).includes(key));
  assert.equal((await share('0'.repeat(64))).status,401);
  assert.equal((await share('bad')).status,401);
  assert.deepEqual(await (await share()).json(),{domains:[]});
  assert.equal((await worker.fetch(authed(a.base+'/api/friends',{},'muse',a.cfg),a.cfg)).status,403);
  assert.equal((await worker.fetch(new Request(a.base+'/api/friends'),a.cfg)).status,401);
});
test('Lien expiré et origine non autorisée',async t=>{
  const {a,invite,join}=setup(t);
  const link=await invite();
  a.db.exec('UPDATE friend_invites SET expires_at=0');
  assert.ok(!(await join(link)).ok);
  assert.ok(!(await join(link.replace(a.base,'https://example.org'))).ok);
  assert.equal(a.db.prepare('SELECT count(*) n FROM friends').get().n,0);
});
test('Deux installations, période active, chiffres seuls, domaine caché, cache et révocation',async t=>{
  const {a,b,pair,first,stats}=setup(t);
  const {level,share}=await pair();
  assert.deepEqual((await b.info())[0].data,[]);
  assert.ok((await level('counts')).ok);
  const data=(await b.info())[0].data;
  assert.deepEqual(data,[{track:'Arts',sent:1,answers:1,interviews:1}]);
  const n=stats.gets;
  await b.info();assert.equal(stats.gets,n);
  assert.ok((await level('companies')).ok);
  const detail=(await b.info())[0].data;
  assert.deepEqual(detail[0].companies,[{company:'Studio',title:'Graphiste',status:'Entretien'}]);
  assert.doesNotMatch(JSON.stringify(detail),/privé|secret|CVSecret|Sciences|Ancien|notes|salary|contact/i);
  await b.action('level',{id:first(b).id,track:'Sciences',level:'counts'});
  assert.equal((await a.info())[0].data[0].track,'Sciences');
  assert.ok((await level('none')).ok);
  assert.deepEqual((await b.info())[0].data,[]);
  const res=await a.action('remove',{id:first(a).id});
  assert.ok((await res.json()).notified);
  assert.equal((await share()).status,401);
  assert.deepEqual(await b.info(),[]);assert.deepEqual(await a.info(),[]);
});
test('Champs sensibles masqués, pause, limitation par jeton',async t=>{
  const {a,pair}=setup(t);const {level,share}=await pair();
  await level('companies');
  a.db.exec("UPDATE applications SET title='Test 95000 $',company='abc@example.org',status='envoyé | note privée' WHERE id=1");
  const res=await share();
  assert.doesNotMatch(await res.text(),/95000|abc@|note privée/);
  a.db.exec('UPDATE chapters SET ended_at=2000');
  assert.deepEqual(await (await share()).json(),{domains:[]});
  for(let i=0;i<10;i++)assert.equal((await share()).status,200);
  assert.equal((await share()).status,429);
});
test('Ami hors ligne, retrait local immédiat et nouvel essai distant',async t=>{
  const {a,b,stats,pair,first}=setup(t);const {share}=await pair();
  stats.offline=true;
  assert.equal((await a.info())[0].data,null);
  assert.equal((await (await a.action('remove',{id:first(a).id})).json()).notified,false);
  assert.equal((await share()).status,401);
  stats.offline=false;await a.info();assert.deepEqual(await b.info(),[]);
});
test('Un ancien domaine ne doit jamais hériter d’une autorisation',async t=>{
  const {a,pair}=setup(t);
  const {share,level}=await pair();await level('companies');
  assert.equal((await a.send('/api/settings',{tracks:['Arts','Langues']})).status,200);
  assert.deepEqual(await (await share()).json(),{domains:[]});
});
test('Deux acceptations simultanées et isolation de deux amis',async t=>{
  const {a,b,join,invite,first}=setup(t);
  const link=await invite();
  const attempts=await Promise.all([join(link),join(link)]);
  assert.equal(attempts.filter(x=>x.ok).length,1);
  const id=first(a).id;
  await a.action('level',{id,track:'Arts',level:'companies'});
  assert.equal((await join(await invite())).status,200);
  const views=await b.info();
  assert.deepEqual(views.map(f=>f.data.length).sort(),[0,1]);
  await a.action('remove',{id});
  assert.deepEqual((await b.info()).map(f=>f.data),[[]]);
});
test('La configuration du Worker autorise node:crypto',async()=>{
  const {readFileSync}=await import('node:fs');
  const config=readFileSync(new URL('./wrangler.toml',import.meta.url),'utf8');
  assert.match(config,/^compatibility_flags\s*=\s*\[[^\]]*"nodejs_compat"[^\]]*\]/m);
});
test('Les sous-chemins et la gestion exigent une session, même sans contrôle en amont',async t=>{
  const {a}=setup(t);
  for(const path of ['/api/share/x','/api/share/','/api/friends/accept/x','/api/friends/accept/','/api/friends']){
    for(const method of ['GET','POST']){
      const response=await worker.fetch(new Request(a.base+path,{method}),a.cfg);
      assert.ok([401,403].includes(response.status),method+' '+path+' → '+response.status);
    }
  }
});
test('Plusieurs amis hors ligne, trois requêtes au plus et cartes ordonnées',async t=>{
  const {a,join}=setup(t);
  for(let i=0;i<5;i++){
    const {link}=await (await a.action('invite',{name:'Ami '+i})).json();
    assert.equal((await join(link)).status,200);
  }
  const expected=a.db.prepare('SELECT display_name FROM friends ORDER BY created_at DESC').all().map(f=>f.display_name);
  let active=0,peak=0,calls=0;
  globalThis.fetch=async()=>{
    calls++;
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,20));
    active--;
    throw Error('Hors ligne');
  };
  const cards=await a.info();
  assert.equal(calls,5);
  assert.equal(peak,3);
  assert.deepEqual(cards.map(x=>x.name),expected);
  assert.ok(cards.every(x=>x.data===null));
  await a.info();
  assert.equal(calls,5);
});
