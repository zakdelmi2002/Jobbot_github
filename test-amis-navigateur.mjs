// Deux bases SQLite vides, deux identités de test. Aucune sortie vers Internet.
import {createRequire} from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './src/index.js';
import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,TEST_GOOGLE_KEY,browserReq} from './test-helpers.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');

test('Première ouverture et partage par domaine entre deux installations à 360 px',
 {timeout:90000},async t=>{
  const sites=new Map(),errors=[];
  const original=globalThis.fetch;
  const browser=await chromium.launch({executablePath:process.env.JOBBOT_CHROMIUM_PATH||undefined});
  t.after(async()=>{
    globalThis.fetch=original;
    await browser.close();
    for(const site of sites.values())site.db.close();
  });
  const [a,b]=['alpha','beta'].map(name=>{
    const site=fixture();
    site.name=name;
    site.env=makeEnv({...site.env,GOOGLE_TOKEN_ENCRYPTION_KEY:TEST_GOOGLE_KEY,GOOGLE_CLIENT_ID:name});
    const url='https://jobbot.'+name+'.workers.dev';
    sites.set(url,site);
    return url;
  });
  globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),site=sites.get(new URL(req.url).origin);
    if(!site)throw Error('Requête externe refusée');
    return worker.fetch(req,site.env);
  };
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:360,height:800}});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  // Les appels de page ont une identité de navigateur. Les appels entre pairs
  // passent par fetch ci-dessus, sans recevoir cette identité.
  await page.route('**/*',async route=>{
    const req=route.request(),site=sites.get(new URL(req.url()).origin);
    if(!site)return route.abort();
    try{
      const request=browserReq(req.url(),{
        method:req.method(),body:req.postDataBuffer()??undefined,
        headers:{'content-type':req.headers()['content-type']||'application/json'}
      },site.name+'@example.invalid');
      const res=await worker.fetch(request,site.env);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    }catch(e){errors.push(e.message);await route.abort();}
  });
  const open=async url=>assert.equal((await page.goto(url)).status(),200);
  const click=s=>page.locator(s).first().click();
  const wait=s=>page.locator(s).first().waitFor({state:'visible'});
  for(const url of [a,b]){
    await open(url+'/');
    await wait('.guide');
    await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api/settings')&&r.status()===200),
      click('.guide .skip')
    ]);
    await open(url+'/');
    assert.equal(await page.locator('.guide').count(),0);
    await click('.top-actions [data-tour="amis"]');
    await wait('#friend-list:has-text("Aucun ami")');
    const {db,add}=sites.get(url);
    assert.equal(db.prepare("UPDATE chapters SET started_at=1000 WHERE ended_at IS NULL").run().changes,1);
    add(1,'Ingénierie','entretien');
    add(2,'Enseignement','envoyé');
  }
  const friends=async url=>{
    await open(url+'/?tab=amis');
    await page.locator('#friend-list').filter({hasNotText:'Chargement'}).waitFor();
  };
  await friends(a);
  await click('#friends summary:has-text("Inviter")');
  await page.fill('[data-action=invite] input','Bêta');
  await click('[data-action=invite] button');
  await wait('#invitation input');
  const link=await page.inputValue('#invitation input');
  assert.ok(link.startsWith(a+'/#ami='));
  await friends(b);
  await click('#friends summary:has-text("Ajouter")');
  await page.fill('[data-action=add] [name=link]',link);
  await page.fill('[data-action=add] [name=name]','Alpha');
  await click('[data-action=add] button');
  await wait('#friend-list h3');
  assert.equal(await page.locator('.domain').count(),0);
  for(const level of ['counts','companies','none']){
    await friends(a);
    await click('#friend-list summary:has-text("Mes partages")');
    assert.equal(await page.locator('label:has-text("Enseignement") select').inputValue(),'none');
    await page.locator('label:has-text("Ingénierie") select').selectOption(level);
    await wait('#friend-list [role=status]:has-text("Enregistré")');
    await friends(b);
    assert.equal(await page.locator('.domain').count(),level==='none'?0:1);
    if(level!=='none'){
      const data=await page.locator('.domain').textContent();
      assert.match(data,/Ingénierie/);
      assert.doesNotMatch(data,/Enseignement|Entreprise2/);
      assert.equal(data.includes('Entreprise1'),level==='companies');
    }else await wait('#friend-list:has-text("Aucun domaine partagé")');
  }
  await friends(a);
  await click('#friend-list button.danger');
  await wait('#friends-note:has-text("retiré")');
  await friends(b);
  await wait('#friend-list:has-text("Aucun ami")');
  assert.deepEqual(errors,[]);
});
