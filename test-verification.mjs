// No external traffic or production credentials. Install Chromium with npx playwright install chromium.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {app} from './src/ui-app.js';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const docs=readFileSync(new URL('./docs/VERIFICATION.md',import.meta.url),'utf8');
const hasFriends=existsSync(new URL('./src/friends-ui.js',import.meta.url));
const active={id:2,name:'Recherche actuelle',started_at:1684108800};
const past={id:1,name:'Recherche passée',started_at:1670000000,ended_at:1684000000};
const base={
 aiUsage:{day:'2026-12-13',configured:true,calls:58,retries:21,questions:30,reserved:8700,ceiling:9000,limits:{calls:60,retries:30,questions:40}},
 settings:{countries:['Canada','France'],jobs_per_country:{Canada:12,France:8},daily_cap:18,muse_pct:47,
  pass_validation_time:'08:30',pass_validation_applied:'07:00',pass_ats_time:'17:50'},
 tracks:['Enseignement','Ingénierie','Administration et gestion de projets'],track:'Ingénierie',chapter:'2',chapters:[active,past],timeZone:'America/Toronto',
 counts:{unread:2,needs:2,manual:1,pending:1},months:0,google:{connected:true},
 sheetUrl:'https://example.invalid/tableau',driveUrl:'https://example.invalid/drive',accountEmail:'compte@example.invalid',
 apps:[{id:1,company:'Atelier',title:'Gestion de projet',status:'entretien',had_interview:1,country:'Canada',ats_score:78,date_found:'2026-10-01'},
 {id:2,company:'Fabrication',title:'Responsable de production',date_found:'2026-10-02',status:'envoi manuel',
 offer_url:'https://example.invalid/poste',cv_link:'https://example.invalid/cv',letter_link:'https://example.invalid/lettre',reason:'Accès au formulaire requis.'}],
 upcoming:[1,2,3].map(id=>({id,company:'Entreprise '+id,title:'Conception',when:'Demain',interview_mail_paused:id===2,interview_calendar_accepted:id===3})),
 passHealth:[{state:'failed',label:'Vérification du CV',who:'muse',time:'07:00'}],
 notifs:[{id:1,kind:'info',text:'Rappel de suivi',at:1700000000,read:false}],
 voice:[{id:1,text:'Ma question',answer:'Réponse',status:'traite',at:1700000000}],
 needs:[{id:98,status:'ouvert',kind:'ats_fact',title:'Vérifier une information du CV',detail:'Peux-tu confirmer cette compétence ?'}, {id:1,status:'ouvert',kind:'upload-doc',title:'Ajouter un document',question:'Document demandé'},
 {id:2,status:'traite',title:'Terminée',question:'Question précédente'}],
 pending:[{id:1,kind:'gmail_send',preview:'Envoi à approuver'}],total:81,pages:3,page:2
};
const cases=[['principal',{}],
 ['principal',{upcoming:Array.from({length:18},(_,i)=>({id:i+1,company:'Atelier '+i,title:'Projet'})),homeList:'upcoming'}],
 ['principal',{apps:[],upcoming:[],counts:{},passHealth:[],chapters:[],tracks:[]}],['besoin',{}],['manuels',{}],['analyses',{}],
 ['analyses',{apps:Array.from({length:12},(_,i)=>({...base.apps[0],id:i+1,place:'Royaume-Uni',country:'Royaume-Uni',status:i%3?'envoyée':'entretien'})),
  ats:[{company:'Atelier',title:'Technicien',score:78,covered:'Maintenance',missing:'Conception'}],
  calibration:[{company:'Atelier',title:'Technicien',our_score:78,tool_score:84,week:'Semaine 4'}]}],['reglages',{}],
 ['notifications',{}],['notifications',{view:'messages'}],['principal',{showTour:true,google:{oauth_ready:true}}],
 ['reglages',{google:{oauth_ready:true},chapters:[past],settings:{...base.settings,paused:true}}],
 ...(hasFriends?[['amis',{}]]:[])];
const controls='button,input,textarea,select,a[href],summary,[data-clamp],[role=button],[contenteditable=true]';
function checkInventory(keys){
 const lines=docs.split('\n').filter(l=>l.startsWith('- [ ] '));
 const unknown=keys.filter(key=>!lines.some(line=>line.includes('`'+key+'`')));
 assert.deepEqual(unknown,[],'Contrôles absents de VERIFICATION.md : '+unknown.join(', '));
}
test('Un contrôle absent de la liste arrête la vérification',()=>{
 assert.throws(()=>checkInventory(['nouvelle-action-non-documentee']));
});
// Check templates too, including controls that only appear after a failure or a user action.
function inventory(source){
 const counts={};
 for(const [,tag] of source.matchAll(/(?:<|createElement\(\s*['"]|\bel\([^,]+,\s*['"])(button|input|textarea|select|summary|a)\b/gi)){
   counts[tag]=(counts[tag]||0)+1;
 }
 return Object.entries(counts).sort().map(([tag,n])=>tag+'='+n).join(' ');
}
test('Les contrôles conditionnels restent inventoriés',()=>{
 for(const file of ['ui-app.js','tour.js',...(hasFriends?['friends-ui.js']:[])]){
  const source=readFileSync(new URL('./src/'+file,import.meta.url),'utf8');
  const line=file+(hasFriends&&file==='ui-app.js'?'+amis':'')+' '+inventory(source);
  assert.ok(docs.split('\n').includes(line),'Réviser les lignes du registre puis mettre à jour '+line);
  if(file==='ui-app.js'){
   const views=source.match(/const VIEWS\s*=\s*\{([^}]+)\}/)[1];
   const routes=[...views.matchAll(/(\w+)\s*:/g)].map(m=>m[1]).sort();
   assert.deepEqual([...new Set(cases.map(([key])=>key))].sort(),routes);
  }
 }
});
test('Noms des agents échappés une seule fois dans les deux listes',()=>{
 const {JSDOM}=require('jsdom');
 const settings={...base.settings,agent_muse_name:'A & B',pass_contacts_time:'11:15'};
 const dom=new JSDOM(app('reglages',{...base,settings}));
 try{
  assert.equal(dom.window.document.querySelectorAll('.flow .who')[3].textContent,'A & B matin et soir · relances à 11:15 · à confirmer');
  for(const selector of ['.pass b','.flow .who']){
   const labels=[...dom.window.document.querySelectorAll(selector)].map(e=>e.textContent);
   for(const name of ['A & B'])assert.ok(labels.some(label=>label.startsWith(name)));
  }
 }finally{dom.window.close();}
});
test('Les neuf horaires conservent les descriptions approuvées',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM(app('reglages',base));
 const expected=[
  [["pass_search_time"],"Cherche de nouvelles offres, calcule tes chances d'être accepté, lit le mandat et prépare un CV ciblé pour chaque poste."],
  [["pass_validation_time"],"L'IA Cloudflare propose les changements, Muse vérifie les faits, puis lettres et CV sont optimisés pour le score ATS."],
  [["pass_send_time"],"À l’heure prévue, ouvre Muse. Vérifie le poste et les fichiers, puis approuve chaque candidature avant l’envoi."],
  [["pass_sweep_morning_time", "pass_sweep_evening_time"],"Muse classe les réponses, les refus et les invitations, puis note les échéances et les contacts."],
  [["pass_read_midnight_time", "pass_read_noon_time"],"Muse répond à tes messages et vérifie les onglets, les compteurs et les horaires."],
  [["pass_ats_time"],"Relances à faire et entrevues à venir, préparées à l'avance."],
  [["pass_contacts_time"],"Noter ou récupérer les contacts reçus, les ajouter et préparer les relances."],
 ];
 try{
  assert.equal(dom.window.document.querySelectorAll('.flow .who')[3].textContent,'Muse matin et soir · relances à 09:00 · à confirmer');
  const flow=dom.window.document.querySelectorAll('.flow li > span:last-child');
  assert.deepEqual([...flow].map(row=>row.textContent),expected.slice(0,6).map(([,text])=>text));
  assert.equal(expected.flatMap(([keys])=>keys).length,9);
  for(const [keys,text] of expected)for(const key of keys){
   const input=dom.window.document.querySelector('[data-passtime="'+key+'"]');
   assert.equal(input.closest('.pass').querySelector('small').textContent,text,key);
  }
 }finally{dom.window.close();}
});
test('Toutes les vues, contrôles et largeurs', {timeout:120000},async()=>{
 const browser=await chromium.launch({executablePath:process.env.JOBBOT_CHROMIUM_PATH||undefined});
 const errors=[],seen=new Set();
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  await page.addInitScript(()=>{delete window.PushManager;});
  page.on('pageerror',err=>errors.push(err.message));
  let html='',posts=[];
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!=='https://test.invalid')return route.abort();
   if(req.method()==='POST'){
     const body=req.postDataJSON();
     posts.push([url.pathname,body]);
     if(body.agent_muse_name==='Erreur test')return route.fulfill({status:400,json:{error:'Test'}});
   }
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   return route.fulfill({json:url.pathname==='/api/friends'?{tracks:['Ingénierie'],friends:[{id:'abc',name:'Sam',data:[{track:'Ingénierie',sent:43,answers:12,interviews:2,companies:[{company:'Atelier',title:'Analyste',status:'Entretien'}]}],levels:[]}]}:{ok:true}});
  });
  for(const width of [320,360,412,1280]){
   await page.setViewportSize({width,height:800});
   for(const [tab,state] of cases){
    html=app(tab,{...base,...state});
    await page.goto('https://test.invalid/?tab='+tab);
    if(tab==='amis')await page.locator('#friends select').waitFor({state:'attached'});
    assert.equal(await page.locator('.bnav a').count(),4);
    assert.equal(await page.locator("img:not([alt])").count(),0);
    const toggle=page.locator("[data-clamp]:visible").first();
    if(!state.showTour && await toggle.count()){
      await toggle.focus();await page.keyboard.press("Enter");
      assert.equal(await toggle.getAttribute("aria-expanded"),"true");
      await page.keyboard.press("Space");assert.equal(await toggle.getAttribute("aria-expanded"),"false");
    }
    const section=page.locator('main details.sec > summary').first();
    if(await section.count()&&!state.showTour){
      const opened=await section.evaluate(s=>s.parentElement.open);
      await section.click();
      assert.equal(await section.evaluate(s=>s.parentElement.open),!opened);
    }
    await page.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));
    if(tab==='reglages'){
      await page.locator('#push-enable').click();
      await page.locator('#notify-close').waitFor();
    }
    const keys=await page.locator(controls).evaluateAll(els=>els.map(e=>{
      const tag=e.localName;
      if(tag==='button'&&e.closest('form[data-need]'))return 'répondre';
      if(tag==='summary')return 'volets';
      if(e.hasAttribute('data-clamp'))return 'texte-complet';
      if(e.closest('#jobbot-tour'))return 'visite-'+e.className;
      if(e.closest('#friends'))return 'amis-'+tag;
      if(e.hasAttribute('data-tour'))return 'accès-'+e.dataset.tour;
      if(e.closest('.domains'))return 'choix-domaine';
      if(tag==='a'){
        const u=new URL(e.href);
        if(u.origin!==location.origin)return 'externe-'+u.hostname;
        if(u.pathname!=='/')return u.pathname;
        if(u.searchParams.has('tour'))return 'revoir';
        if(e.classList.contains('chip'))return 'filtre-pays';
        if(u.searchParams.has('page')&&!u.hash)return 'pagination';
        if(u.hash)return 'ancre-'+u.hash;
        return 'onglet-'+u.searchParams.get('tab');
      }
      if(e.closest('[data-period]'))return 'période-'+(e.name||e.value||e.textContent.trim());
      if(e.dataset.act)return 'action-'+e.dataset.act;
      if(e.dataset.appAct)return 'manuel-'+e.dataset.appAct;
      for(const k of ['passtime','notif','agentName','consent','vol'])if(e.dataset[k])return e.dataset[k];
      if(e.hasAttribute('data-track-total'))return 'trackTotal';
      if(e.id&&!e.id.startsWith('draft-'))return e.id;
      if(e.closest('form[data-zone]'))return 'lieu-'+(e.name||tag);
      if(e.closest('#rules-form'))return 'file-'+(e.name||tag);
      if(e.name)return e.name;
      const key=Object.keys(e.dataset)[0];
      return key||('inconnu-'+tag+'-'+e.textContent.trim());
    }));
    for(const key of keys)seen.add(key);
    const inspect=()=>page.evaluate(()=>{
      const items=[document.documentElement,...document.querySelectorAll('body,body *')];
      return items.filter(e=>e.clientWidth>0&&e.getClientRects().length&&e.scrollWidth>e.clientWidth)
        .map(e=>e.localName+'.'+e.className+' '+e.clientWidth+'/'+e.scrollWidth+' '+e.textContent.trim().slice(0,22));
    });
    const overflow=await inspect();
    if(overflow.length)errors.push([width,tab,overflow]);
    if(tab==='reglages'){
      await page.locator('#notify-close').click();
      assert.equal(await page.locator('#notify-panel').count(),0);
      assert.equal(await page.locator('.domains').count(),0);
      assert.equal(await page.locator('#chapter-select').count(),0);
    }
    if(tab==='reglages'&&!state.settings){
      assert.equal(await page.locator('.pass small').count(),9);
      assert.equal(await page.locator('.flow li').count(),6);
      assert.ok(await page.locator('.pass .pill.warn').count());
      const country=page.locator('[data-country="Canada"]');
      // Reject at the network layer. The common api() wrapper converts this to status 0.
      await page.route('**/api/settings',route=>route.abort('internetdisconnected'),{times:1});
      const wasChecked=await country.isChecked();
      await country.click();
      await page.locator('.save-msg').filter({hasText:'Non enregistré (0)'}).waitFor();
      assert.equal(await country.isChecked(),wasChecked);
      assert.ok(await country.isEnabled());
      const name=page.locator('#name-muse');
      await name.fill('Erreur test');
      await name.blur();
      await page.locator('.save-msg').filter({hasText:'Non enregistré (400)'}).waitFor();
      const update=async(selector,value)=>{
        const response=page.waitForResponse(r=>r.url().includes('/api/settings')&&r.request().method()==='POST');
        await page.locator(selector).evaluate((el,v)=>{
          if(el.type==='checkbox')el.checked=!el.checked;
          else el.value=v;
          el.dispatchEvent(new Event(el.type==='range'?'input':'change',{bubbles:true}));
        },value);
        return (await response).request().postDataJSON();
      };
      for(const attr of ['notif','consent','passtime','agent-name']){
        const controls=page.locator('[data-'+attr+']');
        for(const field of await controls.all()){
          const key=await field.getAttribute('data-'+attr);
          const value=attr==='passtime'?'05:15':attr==='agent-name'?'Assistant':!(await field.isChecked());
          const patch=await update('[data-'+attr+'="'+key+'"]',value);
          assert.equal(patch[key],value);
        }
      }
      assert.equal(await page.locator('.track-budget').count(),base.tracks.length);
      assert.equal(await page.locator('[data-track-total="1"]').inputValue(),'0');
      assert.deepEqual(await update('[data-track-total="1"]','2'),{changed:'track_total',track:base.tracks[1],value:2});
      assert.deepEqual(await update('[data-track-country="1"][data-col="0"]','1'),{changed:'track_country',track:base.tracks[1],country:'Canada',value:1});
      assert.deepEqual(await update('#gauge','48'),{changed:'muse_pct',value:48});
      assert.deepEqual(await update('#cap','15'),{changed:'daily_cap',value:15});
      assert.equal(await page.locator('[data-percountry]').count(),0);
      assert.equal(await page.locator('form[data-zone="Canada"]').count(),1);
      await page.waitForLoadState('networkidle');
      assert.ok(posts.some(([url,b])=>url==='/api/settings'&&b.pass_search_time==='05:15'));
      const afterSave=await inspect();
      if(afterSave.length)errors.push([width,tab,'messages',afterSave]);
      posts=[];
    }
    if(tab==='reglages'){
      const request=page.waitForRequest(r=>r.url().endsWith('/api/settings')&&r.method()==='POST');
      await Promise.all([page.waitForEvent('load'),page.locator('[data-act="pause"]').click()]);
      assert.equal((await request).postDataJSON().paused,!state.settings?.paused);
      await page.waitForLoadState('networkidle');
    }
    if(state.showTour){
      let steps=0;
      while(await page.locator('.guide').count()&&steps++<15){
        const box=await page.locator('.guide').boundingBox();
        assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=801);
        const duringTour=await inspect();
        if(duringTour.length)errors.push([width,tab,steps,duringTour]);
        await page.locator('.guide .next').click();
      }
      assert.ok(steps>=8&&steps<15);
    }
   }
  }
  if(errors.length)console.error(JSON.stringify(errors));
  checkInventory([...seen].sort());
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
