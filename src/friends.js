// This installation belongs to one owner. Only a verified browser can manage it.
import {timingSafeEqual} from 'node:crypto';
import {sealRefreshToken,openRefreshToken,tokenEncryptionReady} from './google-security.js';
import {domains} from './domains.js';
import {byChapter} from './chapters.js';
import {stage,STAGE_LABEL} from './analytics.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(status=400)=>json({error:'Demande refusée.'},status);
const enc=new TextEncoder();
const bytes=()=>crypto.getRandomValues(new Uint8Array(32));
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const token=()=>hex(bytes());
const valid=t=>typeof t==='string' && /^[a-f0-9]{64}$/.test(t);
const hash=async t=>hex(await crypto.subtle.digest('SHA-256',enc.encode(t)));
const same=(a,b)=>valid(a)&&valid(b)&&timingSafeEqual(enc.encode(a),enc.encode(b));
const name=s=>typeof s==='string' && s.trim().length<=50 && !/[\x00-\x1f]/.test(s) && s.trim();
// No arbitrary host, port, path, redirect, IP or owner credentials on peer requests.
const originOK=s=>typeof s==='string' && /^https:\/\/[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.workers\.dev$/.test(s);
const secret=(env,id)=>({...env,GOOGLE_CLIENT_ID:'jobbot-friend:'+id+':'+env.GOOGLE_CLIENT_ID});
const run=(db,q,...args)=>args.length?db.prepare(q).bind(...args):db.prepare(q);
async function body(r,max=4096){
  if(!r.body || !r.headers.get('content-type')?.startsWith('application/json')) throw Error();
  const reader=r.body.getReader(),decoder=new TextDecoder();
  let text='';
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    if((max-=value.length)<0){await reader.cancel();throw Error();}
    text+=decoder.decode(value,{stream:true});
  }
  const parsed=JSON.parse(text+decoder.decode());
  if(!parsed || typeof parsed!=='object'||Array.isArray(parsed))throw Error();
  return parsed;
}
async function peer(base,bearer,data){
  if(!originOK(base)||(!valid(bearer)&&!data?.code))throw Error();
  const url=base+(data?'/api/friends/accept':'/api/share');
  const res=await fetch(url,{method:data?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{'content-type':'application/json',...(bearer?{authorization:'Bearer '+bearer}:{})},
    body:data?JSON.stringify(data):undefined});
  if(res.status===401 && bearer)return {removed:true};
  if(!res.ok)throw Error();
  return body(res,512*1024);
}
async function lookup(req,db){
  const raw=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization')||'')?.[1];
  if(!raw)return null;
  const key=await hash(raw);
  const f=await run(db,'SELECT * FROM friends WHERE token_hash_in=? AND revoked_at IS NULL',key).first();
  return same(key,f?.token_hash_in)?f:null;
}
async function revoke(db,id,now){
  await db.batch([
    run(db,'UPDATE friends SET revoked_at=?,cached=NULL,revision=revision+1 WHERE id=?',now,id),
    run(db,'DELETE FROM share_levels WHERE friend_id=?',id)
  ]);
}
async function forget(db,id){
  await run(db,'UPDATE friends SET token_out_enc=NULL WHERE id=? AND revoked_at IS NOT NULL',id).run();
}
async function exchange(req,env,now,input){
  const db=env.DB;
  if(['remove','invalidate'].includes(input.action)){
    const f=await lookup(req,db);
    if(!f)return fail(401);
    if(input.action==='remove'){await revoke(db,f.id,now);await forget(db,f.id);}
    else await run(db,'UPDATE friends SET revision=revision+1,cached=NULL,refresh_after=0 WHERE id=?',f.id).run();
    return json({ok:true});
  }
  if(!valid(input.code)||!valid(input.key)||!originOK(input.base)||input.base===new URL(req.url).origin)return fail();
  const digest=await hash(input.code);
  const invitation=await run(db,'SELECT * FROM friend_invites WHERE code_hash=? AND used_at IS NULL AND expires_at>?',digest,now).first();
  if(!same(digest,invitation?.code_hash))return fail(410);
  const key=token(),id=invitation.id;
  const sealed=await sealRefreshToken(secret(env,id),input.key);
  // Consume and insert in a single D1 transaction. A concurrent loser inserts zero rows.
  const [added]=await db.batch([
    run(db,`INSERT INTO friends(id,display_name,their_base_url,token_hash_in,token_out_enc,created_at)
      SELECT id,display_name,?,?,?,? FROM friend_invites WHERE id=? AND used_at IS NULL AND expires_at>?`,
      input.base,await hash(key),sealed,now,id,now),
    run(db,'UPDATE friend_invites SET used_at=? WHERE id=? AND used_at IS NULL',now,id)
  ]);
  return added.meta.changes?json({key}):fail(410);
}
// Never include free-form notes, links, raw status, addresses or compensation fields.
function publicText(value){
  const s=String(value||'').trim();
  if(s.length>150 || /@|https?:|[$€£]|\b(?:CAD|USD|EUR|salaire|salary)\b|\d[\d ()+.-]{7,}\d/i.test(s))return 'Non affiché';
  return s;
}
async function share(req,env,now){
  const db=env.DB,f=await lookup(req,db);
  if(!f)return fail(401);
  const quota=await run(db,`UPDATE friends SET hits=CASE WHEN window_start<=? THEN 1 ELSE hits+1 END,
    window_start=CASE WHEN window_start<=? THEN ? ELSE window_start END
    WHERE id=? AND revoked_at IS NULL AND (window_start<=? OR hits<12)`,now-60,now-60,now,f.id,now-60).run();
  if(!quota.meta.changes)return fail(429);
  const chapter=await run(db,'SELECT * FROM chapters WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1').first();
  if(!chapter)return json({domains:[]});
  const period=byChapter({sql:'1',args:[]},[chapter],String(chapter.id));
  // Exact match only. No first-domain fallback for unclassified or removed rows.
  const rows=(await run(db,`SELECT a.track,a.status,a.had_interview,
    CASE WHEN l.level='companies' THEN a.company END AS company,
    CASE WHEN l.level='companies' THEN a.title END AS title
    FROM applications a JOIN share_levels l ON l.track=a.track
    WHERE l.friend_id=? AND l.level!='none' AND ${period.sql} ORDER BY a.id DESC`,f.id,...period.args).all()).results;
  const levels=(await run(db,"SELECT track,level FROM share_levels WHERE friend_id=? AND level!='none'",f.id).all()).results;
  const result=levels.map(l=>{
    const item={track:publicText(l.track),sent:0,answers:0,interviews:0};
    if(l.level==='companies')item.companies=[];
    for(const r of rows){
      if(r.track!==l.track)continue;
      const state=stage(r.status);
      if(['envoyee','entretien','acceptee','refusee'].includes(state))item.sent++;
      if(['entretien','acceptee','refusee'].includes(state))item.answers++;
      if(r.had_interview||state==='entretien'||state==='acceptee')item.interviews++;
      if(item.companies && r.company!=null && item.companies.length<50)
        item.companies.push({company:publicText(r.company),title:publicText(r.title),status:STAGE_LABEL[state]});
    }
    return item;
  });
  const live=await run(db,'SELECT id FROM friends WHERE id=? AND revision=? AND revoked_at IS NULL',f.id,f.revision).first();
  return live?json({domains:result}):fail(401);
}
function project(remote){
  if(!Array.isArray(remote.domains)||remote.domains.length>40)throw Error();
  return remote.domains.map(({track,sent,answers,interviews,companies})=>{
    if(typeof track!=='string'||![sent,answers,interviews].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error();
    const data={track:publicText(track),sent,answers,interviews};
    if(Array.isArray(companies))data.companies=companies.slice(0,50).map(c=>({
      company:publicText(c.company),title:publicText(c.title),status:publicText(c.status)}));
    return data;
  });
}
async function sync(env,f,now){
  const db=env.DB;
  const lock=await run(db,'UPDATE friends SET refresh_after=? WHERE id=? AND revision=? AND refresh_after<=? AND revoked_at IS NULL',now+900,f.id,f.revision,now).run();
  if(lock.meta.changes){
    let data=null;
    try{
      const response=await peer(f.their_base_url,await openRefreshToken(secret(env,f.id),f.token_out_enc));
      if(response.removed){await revoke(db,f.id,now);await forget(db,f.id);return null;}
      data=JSON.stringify(project(response));
    }catch{ /* no stale data after a failed refresh */ }
    await run(db,'UPDATE friends SET cached=? WHERE id=? AND revision=? AND revoked_at IS NULL',data,f.id,f.revision).run();
  }
  const current=await run(db,'SELECT cached FROM friends WHERE id=? AND revoked_at IS NULL',f.id).first();
  return current?.cached?JSON.parse(current.cached):null;
}
async function notify(env,f,action){
  try{
    const t=await openRefreshToken(secret(env,f.id),f.token_out_enc);
    const reply=await peer(f.their_base_url,t,{action});
    if(action==='remove'&&(reply.ok||reply.removed))await forget(env.DB,f.id);
    return Boolean(reply.ok||reply.removed);
  }catch{return false;}
}
export async function friendsRoute(req,env,now,settings){
  const db=env.DB,url=new URL(req.url),p=url.pathname;
  try{
    if(p==='/api/share')return req.method==='GET'?await share(req,env,now):fail(405);
    if(!tokenEncryptionReady(env)||!originOK(url.origin))return fail(503);
    if(p==='/api/friends/accept')return req.method==='POST'?await exchange(req,env,now,await body(req)):fail(405);
    if(!settings)return fail(403);
    const tracks=await domains(db,settings);
    if(req.method==='GET' && p==='/api/friends'){
      const rows=(await run(db,'SELECT * FROM friends WHERE revoked_at IS NULL OR token_out_enc IS NOT NULL ORDER BY created_at DESC').all()).results;
      // Bound simultaneous peer requests and preserve the order of the cards.
      const friends=new Array(rows.length);
      const queue=rows.entries();
      async function refresh(){
        for(const [index,f] of queue){
          if(f.revoked_at!=null){await notify(env,f,'remove');continue;}
          const levels=(await run(db,'SELECT track,level FROM share_levels WHERE friend_id=?',f.id).all()).results;
          friends[index]={id:f.id,name:f.display_name,levels,data:await sync(env,f,now)};
        }
      }
      await Promise.all(Array.from({length:Math.min(3,rows.length)},refresh));
      return json({friends:friends.filter(Boolean),tracks});
    }
    if(req.method!=='POST')return fail(405);
    const input=await body(req);
    if(p==='/api/friends/invite' && name(input.name)){
      const code=token();
      await run(db,'DELETE FROM friend_invites WHERE expires_at<=?',now).run();
      await run(db,'INSERT INTO friend_invites(id,display_name,code_hash,expires_at) VALUES(?,?,?,?)',
        crypto.randomUUID(),name(input.name),await hash(code),now+604800).run();
      return json({link:url.origin+'/#ami='+code});
    }
    if(p==='/api/friends/add' && name(input.name)){
      const [base,code]=String(input.link).trim().split('/#ami=');
      if(!originOK(base)||base===url.origin||!valid(code)||input.link.trim()!==base+'/#ami='+code)return fail();
      const id=crypto.randomUUID(),key=token();
      const reply=await peer(base,null,{code,base:url.origin,key});
      if(!valid(reply.key))return fail();
      await run(db,'INSERT INTO friends(id,display_name,their_base_url,token_hash_in,token_out_enc,created_at) VALUES(?,?,?,?,?,?)',
        id,name(input.name),base,await hash(key),await sealRefreshToken(secret(env,id),reply.key),now).run();
      return json({ok:true});
    }
    const f=await run(db,'SELECT * FROM friends WHERE id=? AND revoked_at IS NULL',String(input.id)).first();
    if(!f)return fail(404);
    if(p==='/api/friends/remove'){
      await revoke(db,f.id,now);
      return json({ok:true,notified:await notify(env,f,'remove')});
    }
    if(p==='/api/friends/level' && tracks.includes(input.track)&&['none','counts','companies'].includes(input.level)){
      await db.batch([
        run(db,'UPDATE friends SET revision=revision+1 WHERE id=? AND revoked_at IS NULL',f.id),
        run(db,`INSERT INTO share_levels(friend_id,track,level) VALUES(?,?,?)
          ON CONFLICT(friend_id,track) DO UPDATE SET level=excluded.level`,f.id,input.track,input.level)
      ]);
      return json({ok:true,notified:await notify(env,f,'invalidate')});
    }
    return fail();
  }catch{return fail(400);}
}
