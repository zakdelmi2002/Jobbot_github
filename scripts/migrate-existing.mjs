// Offline migration of a disposable SQLite copy. Never contacts D1 or Google.
import { seedChapter } from '../src/chapters.js';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sealRefreshToken, openRefreshToken, tokenEncryptionReady } from '../src/google-security.js';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const q = s => '"' + String(s).replaceAll('"','""') + '"';
const tables = db => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>r.name);
const cols = (db,t) => db.prepare('PRAGMA table_info('+q(t)+')').all().map(r=>r.name);
const counts = db => Object.fromEntries(tables(db).map(t=>[t,Number(db.prepare('SELECT count(*) n FROM '+q(t)).get().n)]));
const settings = db => tables(db).includes('settings') ? Object.fromEntries(db.prepare('SELECT key,value FROM settings ORDER BY key').all().map(r=>[r.key,r.value])) : {};
function privateFile(path) {
  const p=realpathSync(path), rel=relative(root,p);
  if (!rel || (!rel.startsWith('..' + (process.platform==='win32'?'\\':'/')) && rel!=='..' && !isAbsolute(rel))) throw Error('private_file_inside_repo');
  if (!statSync(p).isFile()) throw Error('not_file');
  return p;
}
export function applySchema(db, schema) {
  for (const s of schema.replace(/^\s*--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean)) {
    const m=s.match(/^ALTER TABLE ([a-z_][a-z0-9_]*) ADD COLUMN ([a-z_][a-z0-9_]*)\s+/i);
    if (m) { if (!cols(db,m[1]).includes(m[2])) db.exec(s); }
    else if (/^CREATE (?:TABLE|(?:UNIQUE )?INDEX) IF NOT EXISTS /i.test(s)) db.exec(s);
    else throw Error('unexpected_schema_statement');
  }
}
function validateTemplates(templates) {
  const entries=Object.entries(templates||{});
  if (entries.length!==4 || entries.some(([label,text])=>!label.trim()||label!==label.trim()||label.length>200||typeof text!=='string'||!text.trim()||text.length>100000)) throw Error('invalid_cv_templates');
  return entries;
}
export async function migrateExisting(db,{schema,templates,env,score,now=Math.floor(Date.now()/1000)}) {
  if (!tokenEncryptionReady(env)) throw Error('missing_google_encryption_config');
  const entries=validateTemplates(templates);
  if (typeof score!=='function') throw Error('missing_ats_scorer');
  const expected=new DatabaseSync(':memory:');
  let shape;
  try { applySchema(expected,schema); shape=tables(expected).map(t=>[t,cols(expected,t)]); } finally { expected.close(); }
  db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
  try {
    const before=counts(db), oldSettings=settings(db);
    applySchema(db,schema);
    const chapterAdded=tables(db).includes('chapters') ? db.prepare(seedChapter).run(now,now).changes : 0;
    for (const [t,required] of shape) if(required.some(c=>!cols(db,t).includes(c))) throw Error('incompatible_existing_schema');
    const insert=db.prepare('INSERT INTO cv_templates(label,cv_text,updated_at) VALUES(?,?,?) ON CONFLICT(label) DO NOTHING');
    let cvAdded=0;
    for(const [label,text] of entries) cvAdded+=Number(insert.run(label,text,now).changes);
    db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING').run('ats_min','70',now);
    let encrypted=0;
    for (const row of db.prepare('SELECT id,refresh_token FROM google_auth').all()) {
      if (!row.refresh_token) continue;
      if (row.refresh_token.startsWith('v1.')) {
        if (!await openRefreshToken(env,row.refresh_token)) throw Error('existing_ciphertext_invalid');
        continue;
      }
      const sealed=await sealRefreshToken(env,row.refresh_token);
      if (await openRefreshToken(env,sealed)!==row.refresh_token) throw Error('encryption_roundtrip_failed');
      db.prepare('UPDATE google_auth SET refresh_token=? WHERE id=?').run(sealed,row.id); encrypted++;
    }
    const sample=db.prepare('SELECT title,company,place,mandate_text,cv,ats_score FROM applications WHERE ats_score IS NOT NULL ORDER BY updated_at DESC,id DESC LIMIT 50').all();
    const lookup=db.prepare('SELECT cv_text FROM cv_templates WHERE label=?');
    const matched=sample.filter(r=>{const t=lookup.get(r.cv||'')?.cv_text;return t && score({title:r.title,company:r.company,place:r.place,mandate:r.mandate_text,cvText:t}).score===r.ats_score;}).length;
    const after=counts(db), current=settings(db);
    const settingsPreserved=Object.entries(oldSettings).every(([k,v])=>current[k]===v);
    const rowsPreserved=Object.entries(before).every(([t,n])=>after[t]===n+(t==='settings'&&!Object.hasOwn(oldSettings,'ats_min')?1:t==='chapters'?chapterAdded:t==='cv_templates'?cvAdded:0));
    const report={committed:false,rows_before:before,rows_after:after,settings_preserved:settingsPreserved,settings_added:Object.keys(current).filter(k=>!Object.hasOwn(oldSettings,k)),rows_preserved:rowsPreserved,cv_added:cvAdded,encrypted_grants:encrypted,ats:{sampled:sample.length,matched,required:50}};
    // Claude 12/12 : les ats_score stockés en production viennent surtout de la notation manuelle de Claude (Sheet), pas de la formule de l'appli :
    // ils ne servent pas d'oracle. Le contrôle ATS est informatif ; la non-régression du calcul se vérifie entre l'ancien et le nouveau code.
    if(!rowsPreserved||!settingsPreserved) {db.exec('ROLLBACK');return report;}
    // An existing owner can always replay the tour from Settings.
    const seen=db.prepare('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO NOTHING').run('tour_done_at',String(now),now);
    if (seen.changes) {
      report.settings_added.push('tour_done_at');
      report.rows_after.settings++;
    }
    db.exec('COMMIT');report.committed=true;return report;
  } catch(e) {db.exec('ROLLBACK');throw e;}
}
export function readKey(path) {
  const raw=readFileSync(privateFile(path),'utf8').trim();
  if(!/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) throw Error('invalid_key');
  const bytes=Buffer.from(raw,'base64');
  if(bytes.length!==32 || bytes.toString('base64url')!==raw.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')) throw Error('invalid_key');
  return bytes.toString('base64url');
}
async function main(args) {
  if(args.length!==4||args[0]!=='--offline-copy'||args[2]!=='--key-file') throw Error('usage_offline_copy_key_required');
  const keyPath=privateFile(args[3]), dbPath=privateFile(args[1]);
  if(keyPath===dbPath) throw Error('distinct_files_required');
  const env={GOOGLE_CLIENT_ID:process.env.GOOGLE_CLIENT_ID,GOOGLE_TOKEN_ENCRYPTION_KEY:readKey(keyPath)};
  if(!tokenEncryptionReady(env)) throw Error('missing_google_encryption_config');
  const {CV_TEXTS}=await import('../src/cv-texts.js');
  const {scoreAts}=await import('../src/ats.js');
  const db=new DatabaseSync(dbPath);
  try { const report=await migrateExisting(db,{schema:readFileSync(resolve(root,'schema-generic.sql'),'utf8'),templates:CV_TEXTS,env,score:scoreAts});console.log(JSON.stringify(report,null,2));if(!report.committed)process.exitCode=1; }
  finally {db.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(()=>{console.error('Migration failed; check private copy, key and configuration. No sensitive values printed.');process.exitCode=1;});
