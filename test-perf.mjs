import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './src/ui-app.js';
import { splitInterviews, principal } from './src/analytics.js';
import { localDayBounds, installationTimeZone } from './src/installation-time.js';

import {fixture} from './test-jobbot-fixture.mjs';
import {makeEnv,browserReq} from './test-helpers.mjs';
import worker from './src/index.js';
test('Worker complet, 600 entrevues, deux pages sans doublons',async t=>{
  const {db,env,add}=fixture();
  t.after(()=>db.close());
  for(let i=1;i<=600;i++) add(i,'Design');
  db.exec('UPDATE applications SET interview_at=unixepoch()+86400*id,offer_received=1');
  const original=Intl.DateTimeFormat, prepare=env.DB.prepare;
  let calls=0,queries=0;
  env.DB.prepare=(...args)=>{queries++;return prepare(...args);};
  Intl.DateTimeFormat=new Proxy(original,{construct(target,args){calls++;return new target(...args);}});
  try {
    for(const page of [1,75]){
      queries=0;calls=0;
      const res=await worker.fetch(browserReq('https://test.invalid/?list=upcoming&page='+page),makeEnv(env));
      const html=await res.text();
      t.diagnostic([page,Buffer.byteLength(html),calls,queries].join(' / '));
      assert.equal(res.status,200);
      assert.ok(Buffer.byteLength(html)<80000 && calls<=3 && queries<=50);
      assert.match(html,new RegExp('data-draft="'+(page===1?1:600)+'"'));
      for(const table of ['notifications','interview_replies'])
        assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,600);
    }
  } finally {Intl.DateTimeFormat=original;}
});

test('Accueil, 600 candidatures, listes paginées et formats réutilisés', t => {
  let calls = 0;
  const Original = Intl.DateTimeFormat;
  Intl.DateTimeFormat = new Proxy(Original, {
    construct(target, args) { calls++; return new target(...args); }
  });
  try {
    const timeZone = installationTimeZone({ JOBBOT_TIME_ZONE:'America/Toronto' });
    const now = new Date();
    const day = localDayBounds(+now, timeZone);
    const apps = Array.from({length:600}, (_,id) => ({
      id:id+1, company:'Société '+id, title:'Poste '+id, status:'entretien',
      interview_at:day.end + (id - 300)*86400, offer_received:1
    }));
    const { upcoming, past, undated } = splitInterviews(apps,now,timeZone);
    const data = {apps, timeZone, upcoming, pastInterviews:past, undatedInterviews:undated,
      principal:principal(apps), settings:{}, google:{connected:true}};
    const html = app('principal', data);
    t.diagnostic(Buffer.byteLength(html)+' octets, '+calls+' constructeurs');
    assert.ok(Buffer.byteLength(html)<80000);
    assert.ok(calls<=3);
    assert.match(html,/Voir tout/);
    assert.doesNotMatch(html,/Société 599/);
    assert.match(app('principal',{...data,homeList:'upcoming',page:2}),new RegExp(upcoming[8].company+'<'));
  } finally { Intl.DateTimeFormat = Original; }
});

