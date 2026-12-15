// Application quotas limit admitted work, not the provider's invoice.
export async function consume(db,key,cap,now,expiry){
 if(!Number.isSafeInteger(cap)||cap<1)return false;
 const r=await db.prepare(`INSERT INTO launch_counters(bucket,uses,expires) VALUES(?,1,?)
 ON CONFLICT(bucket) DO UPDATE SET uses=CASE WHEN expires<=? THEN 1 ELSE uses+1 END,
 expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
 WHERE expires<=? OR uses<?`).bind(key,expiry,now,now,now,cap).run();
 return r.meta.changes===1;
}
export async function admit(env,request,now=Math.floor(Date.now()/1000)){
 const deny=status=>Response.json({error:'request_limit'},{status,headers:{'cache-control':'no-store'}});
 if(request.headers.get('x-jobbot-internal-depth')!==null)return deny(429);
 if(!env.JOBBOT_DAILY_REQUEST_CAP&&!env.JOBBOT_RATE&&!env.JOBBOT_REQUIRE_LIMITS)return null;
 try{
   const cap=Number(env.JOBBOT_DAILY_REQUEST_CAP);
   if(!Number.isSafeInteger(cap)||cap<1||!env.JOBBOT_RATE?.limit)return deny(503);
   if(!(await env.JOBBOT_RATE.limit({key:'jobbot'})).success)return deny(429);
   const next=(Math.floor(now/86400)+1)*86400;
   return await consume(env.DB,'http',cap,now,next)?null:deny(429);
 }catch{return deny(503);}
}
export async function firstTick(env,tick,now=Math.floor(Date.now()/1000)){
 const slot=Math.floor(tick/900000);
 if(!Number.isSafeInteger(slot)||Math.abs(slot-Math.floor(now/900))>1)return false;
 // A persistent watermark also rejects older redeliveries. One per fifteen-minute slot.
 const r=await env.DB.prepare(`INSERT INTO launch_counters(bucket,uses,expires) VALUES('cron',1,?)
 ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires WHERE expires<excluded.expires`).bind(slot).run();
 return r.meta.changes===1;
}
