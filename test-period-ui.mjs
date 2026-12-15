import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fixture} from './test-jobbot-fixture.mjs';
import {readFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright');

test('Accueil et réglages · 320, 360, 412 et 1280 px',async()=>{
 const {db,request,add}=fixture();
 db.exec(readFileSync(new URL('./schema-operations.sql',import.meta.url),'utf8'));
 await request('/api/settings',{tracks:['Génie','Administration'],daily_cap:10,countries:['France','Canada','États-Unis'],
   jobs_per_country:{France:5,Canada:3,'États-Unis':2},tour_done_at:1,locations:[{country:'France',scope:'cities',cities:['Lyon','Paris'],periphery_ok:true,radius_km:30,remote_ok:true}]});
 add(1,'Génie');add(2,'Génie');add(3,'Génie');
 db.exec("UPDATE applications SET interview_at=unixepoch()-900,had_interview=1;UPDATE applications SET interview_at=unixepoch()+900,had_interview=0 WHERE id=1");
 const browser=await chromium.launch({executablePath:process.env.JOBBOT_CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!=='https://test.invalid')return route.abort();
    if(u.pathname!=='/')return route.fulfill({json:{}});
    const res=await request(u.pathname+u.search);
    return route.fulfill({contentType:'text/html',body:await res.text()});
  });
  for(const width of [320,360,412,1280]){
    await page.setViewportSize({width,height:850});
    for(const tab of ['principal','reglages']){
      await page.goto('https://test.invalid/?tab='+tab);
      await page.evaluate(()=>document.querySelectorAll('details').forEach(e=>e.open=true));
      if(tab==='principal'){
       const cards=page.locator('.kpis-home .kpi');
       assert.equal(await cards.count(),4);
       assert.deepEqual(await cards.locator('.v').allTextContents(),['1','2','0','0']);
       const coords=await cards.evaluateAll(els=>els.map(e=>e.getBoundingClientRect().x));
       assert.equal(new Set(coords).size,width<700?2:4);
       if(process.env.JOBBOT_PREVIEW&&width===360)await page.locator('.kpis-home').screenshot({path:process.env.JOBBOT_PREVIEW});
      }else{
        assert.match(await page.locator('body').innerText(),/Périodes de postulation/);
        assert.equal(await page.locator('[data-zone]').count(),3);
        assert.equal(await page.locator('[data-passtime]').count(),6);
        assert.equal(await page.locator('[name=queue]').inputValue(),'30');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,tab+' '+width);
    }
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();db.close();}
});
