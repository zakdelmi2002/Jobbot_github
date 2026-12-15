import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPairSync, createSign, createHash } from 'node:crypto';
import worker, { authenticate } from './src/index.js';
import { driveIdFromLink, safePdfName } from './src/file-links.js';

const host = 'https://jobbot.example', id = 'synthetic_file_123456';
const pdf = Uint8Array.from([37,80,68,70,45,49,46,55,10,0,255,10]);
const mime = 'application/pdf', docMime = 'application/vnd.google-apps.document';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test' };
const TEAM = 'https://test.cloudflareaccess.com', AUD = 'a'.repeat(64);
function browserCookie() {
  const enc = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  const data = enc({ alg:'RS256', kid:'test' }) + '.' + enc({ iss:TEAM, aud:[AUD], exp:Math.floor(Date.now()/1000)+3600 });
  return 'CF_Authorization=' + data + '.' + createSign('RSA-SHA256').update(data).sign(privateKey).toString('base64url');
}
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE applications(id INTEGER PRIMARY KEY, cv_link TEXT, letter_link TEXT); CREATE TABLE tool_journal(tool,action,detail,result,at,synced)');
  db.exec(readFileSync(new URL('./schema-file-links.sql', import.meta.url), 'utf8'));
  db.prepare('INSERT INTO applications VALUES(?,?,?)').run(1,'https://drive.google.com/file/d/'+id+'/view', 'https://docs.google.com/document/d/'+id+'_letter/edit');
  db.prepare('INSERT INTO applications VALUES(?,?,?)').run(2,'','https://evil.example/file/d/'+id);
  const prepare = (sql, args=[]) => ({
    bind: (...a) => prepare(sql,a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => ({meta: {changes: Number(db.prepare(sql).run(...args).changes)}})
  });
  const env = { DB:{prepare}, MUSE_SERVICE_TOKEN:'muse-test', CLAUDE_SERVICE_TOKEN:'claude-test',
    CHATGPT_SERVICE_TOKEN:'chatgpt-test', ACCESS_TEAM:TEAM, ACCESS_AUD:AUD,
    GOOGLE_CLIENT_ID:'client', GOOGLE_CLIENT_SECRET:'secret', GOOGLE_REFRESH_TOKEN:'refresh', JOBBOT_DISPLAY_NAME:'Élodie Test' };
  const oldFetch = globalThis.fetch;
  const state = { mime, bytes:pdf, metaStatus:200, fileStatus:200, size:null, urls:[] };
  globalThis.fetch = async (url, opts) => {
    url = String(url); state.urls.push(url);
    if (url === TEAM + '/cdn-cgi/access/certs') return Response.json({keys:[jwk]});
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({access_token:'access'});
    assert.equal(opts.headers.authorization, 'Bearer access');
    assert.equal(opts.redirect,'error');
    const base = 'https://www.googleapis.com/drive/v3/files/' + id + (url.startsWith('https://www.googleapis.com/drive/v3/files/'+id+'_letter')?'_letter':'');
    if (url === base + '?fields=mimeType,name,size') return Response.json({mimeType:state.mime,size:state.size ?? state.bytes.length}, {status:state.metaStatus});
    assert.ok([base+'?alt=media',base+'/export?mimeType=application/pdf'].includes(url), url);
    return new Response(state.bytes, {status:state.fileStatus});
  };
  t.after(() => { globalThis.fetch=oldFetch; db.close(); });
  const call = (path, init={}) => worker.fetch(new Request(new URL(path,host),init),env);
  const issue = (kind='cv', application_id=1, who='muse') => call('/api/files/link',{method:'POST',headers:{authorization:'Bearer '+who+'-test','content-type':'application/json'},body:JSON.stringify({application_id,kind})});
  const link = async (kind='cv') => { const r=await issue(kind); assert.equal(r.status,200); return (await r.json()).url; };
  return {db,env,state,call,issue,link};
}
async function error(response,status,code) { assert.equal(response.status,status); assert.equal((await response.json()).error,code); }

test('1. Muse issues a 600s capability; only SHA-256 is stored', async t => {
  const f=fixture(t), r=await f.issue(); assert.equal(r.status,200);
  const b=await r.json(); assert.equal(b.expires_in,600); assert.equal(b.filename,'Elodie_Test_CV.pdf');
  const token=new URL(b.url).pathname.slice(3); assert.match(token,/^[A-Za-z0-9_-]{43}$/);
  const row=f.db.prepare('SELECT * FROM file_links').get();
  assert.equal(row.token_hash,createHash('sha256').update(token).digest('hex'));
  assert.notEqual(row.token_hash,token); assert.equal(row.expires_at-row.created_at,600);
  assert.equal(row.agent,'muse'); assert.equal(row.used_at,null);
  assert.equal(f.db.prepare('SELECT result FROM tool_journal').get().result,'muse');
  assert.equal(r.headers.get('cache-control'),'no-store');
});
test('2. valid browser cookie and other agents cannot issue; no auth stays 401', async t => {
  const f=fixture(t);
  const headers={cookie:browserCookie(),origin:host,'content-type':'application/json'};
  assert.equal(await authenticate(f.env,new Request(host,{headers})),'browser');
  await error(await f.call('/api/files/link',{method:'POST',headers,body:'{"application_id":1,"kind":"cv"}'}),403,'forbidden');
  assert.equal((await f.issue('cv',1,'claude')).status,401);
  await error(await f.issue('cv',1,'chatgpt'),403,'forbidden');
  assert.equal((await f.call('/api/files/link',{method:'POST'})).status,401);
  assert.equal((await f.call('/api/settings')).status,401);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM file_links').get().n,0);
});
test('3. unknown app, missing file, unsafe link, invalid input',async t=>{
  const f=fixture(t);
  await error(await f.issue('cv',99),404,'application_not_found');
  await error(await f.issue('cv',2),409,'no_file_for_kind');
  await error(await f.issue('letter',2),409,'bad_drive_link');
  await error(await f.issue('other'),400,'invalid_request');
  assert.equal(driveIdFromLink('https://drive.google.com/open?id='+id),id);
  assert.equal(driveIdFromLink(id),id);
  assert.equal(driveIdFromLink('https://drive.google.com.evil.example/file/d/'+id),'');
});
test('4. original PDF bytes and attachment headers, public capability only',async t=>{
  const f=fixture(t), url=await f.link(), r=await f.call(url);
  assert.equal(r.status,200); assert.deepEqual(new Uint8Array(await r.arrayBuffer()),pdf);
  assert.equal(r.headers.get('content-type'),mime);
  assert.equal(r.headers.get('content-disposition'),'attachment; filename="Elodie_Test_CV.pdf"');
  assert.equal(r.headers.get('cache-control'),'no-store'); assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.ok(f.state.urls.some(u=>u.endsWith('?alt=media')));
  await error(await f.call('/f/'+'a'.repeat(43)),404,'not_found');
  assert.equal((await f.call(url,{method:'POST'})).status,401);
});
test('5. Google Doc is exported to PDF',async t=>{
  const f=fixture(t); f.state.mime=docMime;
  const r=await f.call(await f.link('letter'));
  assert.equal(r.status,200); assert.deepEqual(new Uint8Array(await r.arrayBuffer()),pdf);
  assert.match(r.headers.get('content-disposition'),/Lettre\.pdf/);
  assert.ok(f.state.urls.some(u=>u.endsWith('/export?mimeType=application/pdf')));
});
test('6. single-use is atomic across simultaneous and repeated requests',async t=>{
  const f=fixture(t), url=await f.link();
  const results=await Promise.all([f.call(url),f.call(url)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,410]);
  await error(results.find(r=>r.status===410),410,'used');
  await error(await f.call(url),410,'used');
});
test('7. expired token after 601 seconds',async t=>{
  const f=fixture(t), url=await f.link();
  f.db.exec('UPDATE file_links SET created_at=created_at-601, expires_at=expires_at-601');
  await error(await f.call(url),410,'expired');
});
test('8. inaccessible Drive and transient failures on both requests',async t=>{
  const f=fixture(t); f.state.metaStatus=404;
  const r=await f.call(await f.link()); assert.equal(r.status,409);
  const b=await r.json(); assert.equal(b.error,'file_not_accessible'); assert.match(b.instruction,/\/api\/drive\/upload/);
  for (const field of ['metaStatus','fileStatus']) {
    f.state.metaStatus=200; f.state.fileStatus=200;
    const url=await f.link(); f.state[field]=503;
    await error(await f.call(url),503,'drive_unavailable');
    f.state[field]=200; assert.equal((await f.call(url)).status,200);
  }
  f.state.fileStatus=403; await error(await f.call(await f.link()),409,'file_not_accessible');
});
test('9. invalid PDF, unsupported type, missing Google connection and size limit',async t=>{
  const f=fixture(t); f.state.bytes=new Uint8Array([1,2,3]);
  await error(await f.call(await f.link()),422,'not_a_pdf');
  f.state.mime='image/png'; await error(await f.call(await f.link()),415,'unsupported_type');
  f.state.mime=mime; f.state.size=10*1024*1024+1;
  await error(await f.call(await f.link()),422,'too_large');
  f.state.mime=docMime; f.state.size=0; f.state.bytes=new Uint8Array(10*1024*1024+1);
  await error(await f.call(await f.link()),422,'too_large');
  const url=await f.link(); delete f.env.GOOGLE_REFRESH_TOKEN;
  await error(await f.call(url),503,'google_not_connected');
  assert.equal(f.db.prepare('SELECT used_at FROM file_links WHERE token_hash=?').get(createHash('sha256').update(new URL(url).pathname.slice(3)).digest('hex')).used_at,null);
  f.env.GOOGLE_REFRESH_TOKEN='refresh';
  f.state.mime=mime; f.state.size=null; f.state.bytes=pdf;
  assert.equal((await f.call(url)).status,200);
  await error(await f.call(url),410,'used');
});
test('10. safe filenames, no user identity hardcoded',()=>{
  assert.equal(safePdfName('Élodie Test','','cv'),'Elodie_Test_CV.pdf');
  assert.equal(safePdfName('','','cv'),'CV.pdf');
  assert.equal(safePdfName('','','letter'),'Lettre.pdf');
  assert.match(safePdfName('À'.repeat(200)+'\r\n/','','cv'),/^[A-Za-z0-9_-]+\.pdf$/);
  assert.ok(safePdfName('A'.repeat(200),'','cv').length<=80);
});
