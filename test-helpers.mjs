// Synthetic installation and signed browser requests. No live credentials.
import { generateKeyPairSync, createSign, createECDH } from 'node:crypto';
const TEAM = 'https://jobbot-test.cloudflareaccess.com', AUD = 'a'.repeat(64);
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256'};
const ecdh=createECDH('prime256v1'); ecdh.generateKeys();
export const TEST_VAPID_KEY=ecdh.getPublicKey().toString('base64url');
export const TEST_SHEET_ID='synthetic_sheet_id_12345';
export const TEST_SHEET_URL='https://docs.google.com/spreadsheets/d/'+TEST_SHEET_ID+'/edit';
export const TEST_GOOGLE_KEY=Buffer.alloc(32,7).toString('base64url');
export const makeEnv=(overrides={})=>({ACCESS_TEAM:TEAM,ACCESS_AUD:AUD,JOBBOT_TIME_ZONE:'America/Toronto',
  MUSE_SERVICE_TOKEN:'muse-test',CLAUDE_SERVICE_TOKEN:'claude-test',CHATGPT_SERVICE_TOKEN:'chatgpt-test',
  JOBBOT_SHEET_ID:TEST_SHEET_ID,JOBBOT_FOLDER_ID:'synthetic_folder_12345',VAPID_PUBLIC_KEY:TEST_VAPID_KEY,
  VAPID_SUBJECT:'mailto:test@example.invalid',...overrides});
export function authed(url,init={},who='muse',env=makeEnv()){
  const headers=new Headers(init.headers);headers.set('authorization','Bearer '+env[who.toUpperCase()+'_SERVICE_TOKEN']);
  return new Request(url,{...init,headers});
}
export function browserReq(url,init={},email='test@example.invalid'){
  const prev=globalThis.fetch;
  globalThis.fetch=(input,options)=>String(input)===TEAM+'/cdn-cgi/access/certs'
    ?Promise.resolve(Response.json({keys:[jwk]})):prev(input,options);
  const now=Math.floor(Date.now()/1000), enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const data=enc({alg:'RS256',kid:'test-key'})+'.'+enc({iss:TEAM,aud:[AUD],exp:now+600,nbf:now-1,email});
  const headers=new Headers(init.headers);headers.set('cookie','CF_Authorization='+data+'.'+createSign('RSA-SHA256').update(data).sign(privateKey).toString('base64url'));
  if(!['GET','HEAD'].includes(init.method||'GET'))headers.set('origin',new URL(url).origin);
  return new Request(url,{...init,headers});
}
