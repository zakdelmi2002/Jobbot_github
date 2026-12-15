// Offline only: run on a private disposable copy, never on live D1.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, realpathSync, statSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sealRefreshToken,openRefreshToken,tokenEncryptionReady} from '../src/google-security.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
function external(path){
  const p=realpathSync(path), rel=relative(root,p);
  if(!rel || (!rel.startsWith('..'+(process.platform==='win32'?'\\':'/')) && rel!=='..' && !isAbsolute(rel)))throw Error('private_path_inside_repository');
  if(!statSync(p).isFile())throw Error('not_file');
  return p;
}
export function validateTemplates(value){
  if(!Array.isArray(value)||value.length!==4)throw Error('expected_four_cv_templates');
  const seen=new Set();
  return value.map(x=>{
    if(!x||typeof x.label!=='string'||x.label!==x.label.trim()||!x.label||x.label.length>200||seen.has(x.label)||typeof x.cv_text!=='string'||!x.cv_text.trim()||x.cv_text.length>100000)throw Error('invalid_cv_template');
    seen.add(x.label);return {label:x.label,cv_text:x.cv_text};
  });
}
export async function migrateCopy(db,templates,env,now=Math.floor(Date.now()/1000)){
  const rows=validateTemplates(templates);
  if(!tokenEncryptionReady(env))throw Error('missing_google_encryption_config');
  db.exec('BEGIN IMMEDIATE');
  try{
    db.exec('CREATE TABLE IF NOT EXISTS cv_templates(label TEXT PRIMARY KEY NOT NULL,cv_text TEXT NOT NULL CHECK(length(cv_text) BETWEEN 1 AND 100000),updated_at INTEGER NOT NULL)');
    const up=db.prepare('INSERT INTO cv_templates(label,cv_text,updated_at) VALUES(?,?,?) ON CONFLICT(label) DO UPDATE SET cv_text=excluded.cv_text,updated_at=excluded.updated_at');
    for(const x of rows)up.run(x.label,x.cv_text,now);
    let encrypted=0;
    for(const r of db.prepare('SELECT id,refresh_token FROM google_auth WHERE moved_to_secret=0').all()){
      if(r.refresh_token.startsWith('v1.')){
        if(!await openRefreshToken(env,r.refresh_token))throw Error('existing_ciphertext_invalid');
        continue;
      }
      const sealed=await sealRefreshToken(env,r.refresh_token);
      if(await openRefreshToken(env,sealed)!==r.refresh_token)throw Error('roundtrip_failed');
      db.prepare('UPDATE google_auth SET refresh_token=? WHERE id=? AND moved_to_secret=0').run(sealed,r.id);
      encrypted++;
    }
    db.exec('COMMIT');return {templates:rows.length,encrypted};
  }catch(e){db.exec('ROLLBACK');throw e;}
}
async function main(){
  if(process.argv.length!==5||process.argv[2]!=='--offline-copy')throw Error('usage_offline_copy');
  const dbPath=external(process.argv[3]), cvPath=external(process.argv[4]);
  if(dbPath===cvPath)throw Error('distinct_inputs_required');
  const db=new DatabaseSync(dbPath,{open:true});
  try{
    const r=await migrateCopy(db,JSON.parse(readFileSync(cvPath,'utf8')),process.env);
    console.log('Offline copy migrated: '+r.templates+' templates; '+r.encrypted+' staged grants encrypted.');
  }finally{db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Offline migration failed; inspect configuration privately. No values printed.');process.exitCode=1;});
