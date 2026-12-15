import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { applySchema, migrateExisting } from './scripts/migrate-existing.mjs';
import { scoreAts } from './src/ats.js';
const schema=readFileSync(new URL('./schema-generic.sql',import.meta.url),'utf8');
const templates={a:'Python Git embedded firmware',b:'PLC automation',c:'Electrical engineering',d:'Technical support'};
const env={GOOGLE_CLIENT_ID:'fixture',GOOGLE_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64url')};
test('actual schema and ATS scorer: migrate 50 synthetic legacy applications',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const cut=schema.indexOf('CREATE TABLE IF NOT EXISTS cv_templates');
  assert.ok(cut>0);
  applySchema(db,schema.slice(0,cut));
  const insert=db.prepare('INSERT INTO applications(id,track,date_found,company,title,status,cv,mandate_text,ats_score,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
  for(let i=1;i<=50;i++){
    const title='Firmware developer',mandate='Python Git embedded firmware';
    const score=scoreAts({title,company:'Synthetic company',mandate,cvText:templates.a}).score;
    assert.ok(Number.isInteger(score));
    insert.run(i,'Ingénierie','2026-12-01','Synthetic company',title,'envoyé','a',mandate,score,i);
  }
  db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?)').run('daily_cap','12',1);
  const opts={schema,templates,env,score:scoreAts,now:100};
  const r=await migrateExisting(db,opts);
  assert.equal(r.committed,true);
  assert.deepEqual(r.ats,{sampled:50,matched:50,required:50});
  assert.equal(r.rows_preserved,true);
  assert.equal(r.settings_preserved,true);
  const repeat=await migrateExisting(db,{...opts,now:200});
  assert.equal(repeat.committed,true);
  assert.equal(repeat.cv_added,0);
  assert.equal(repeat.encrypted_grants,0);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='tour_done_at'").get().value,"100");
});
test('CLI without key-file refuses before opening the existing copy',t=>{
  const dir=mkdtempSync(join(tmpdir(),'jobbot-migration-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'copy.sqlite');
  writeFileSync(path,'untouched');
  const r=spawnSync(process.execPath,['--experimental-sqlite','scripts/migrate-existing.mjs','--offline-copy',path],{encoding:'utf8'});
  assert.notEqual(r.status,0);
  assert.equal(readFileSync(path,'utf8'),'untouched');
});
