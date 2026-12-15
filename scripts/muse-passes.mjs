import {audit} from './pass-audit.mjs';
// Private Muse adapter. Callbacks are injected by the authenticated installation.
// No auth tokens, submission handlers, default external transports or automatic cron.
// Only the Muse adapter owns the calendar. Read back the actual installed times,
// including the IANA time zone, before marking any change as applied.
export async function syncPassSchedule(api,calendar){
  const path='/api/passes/schedule';
  const {time_zone,times,confirmed}=await api(path);
  const matches=actual=>actual?.time_zone===time_zone&&actual.times&&
    Object.keys(times).length===Object.keys(actual.times).length&&
    Object.entries(times).every(([pass,time])=>actual.times[pass]===time);
  let actual=await calendar.read();
  const previous=actual;
  if(!matches(actual)){
    await calendar.replace({time_zone,times:{...times}});
    actual=await calendar.read();
    if(!matches(actual))throw Error('schedule_not_applied');
  }
  if(!matches({time_zone,times:confirmed}))await api(path,{time_zone:actual.time_zone,times:actual.times});
  const saved=await api(path);
  if(!matches(saved)||!matches({time_zone:saved.time_zone,times:saved.confirmed}))throw Error('schedule_not_confirmed');
  return {previous,current:actual};
}

// Rule 14/12/2026, all users: during a pass, update JobBot on that pass's
// subject at the same moment it changes. Email pass: responses, interviews,
// refusals, contacts as found. Send pass: sent count after each confirmed
// send. Search: found. Validation/ATS: validated/letters. Messages:
// messages/questions handled. A partial update never marks the pass done.
export async function reportPassUpdate(api,pass,counts){
  return api('/api/pipeline/report',{...counts,pass,partial:true});
}

const executing=new WeakSet();
const completed=new WeakMap();
// Supply a stable occurrence ID from the scheduler. Reuse one adapter per installation.
export async function runPass(api,pass,work,verify,readCompletedDay,occurrence){
  if(executing.has(api))throw Error('nested_or_concurrent_pass');
  const key=occurrence==null?null:pass+'/'+String(occurrence);
  const seen=completed.get(api)||new Set();
  if(key && seen.has(key))return {duplicate:true};
  executing.add(api);
  try{
    const result=await performPass(api,pass,work,verify,readCompletedDay);
    if(key){
      seen.add(key);
      if(seen.size>128)seen.delete(seen.values().next().value);
      completed.set(api,seen);
    }
    return result;
  }finally{executing.delete(api);}
}
async function performPass(api,pass,work,verify,readCompletedDay){
  if(api.calendar){
    const {previous,current}=await syncPassSchedule(api,api.calendar);
    if(previous?.time_zone!==current.time_zone||previous?.times?.[pass]!==current.times[pass])
      return {rescheduled:true}; // an old timer must not start the moved pass
  }
  const heartbeat=(event,note)=>api('/api/passes/heartbeat',{pass,event,note});
  await heartbeat('start');
  try{
    if(pass==='sweep_morning'&&readCompletedDay){
      const {today}=await api('/api/muse/usage');
      const date=new Date(today+'T12:00:00Z');
      date.setUTCDate(date.getUTCDate()-1);
      const day=date.toISOString().slice(0,10);
      const sample=await readCompletedDay(day);
      if(sample?.complete===true)await syncMuseDay(api,{...sample,day});
    }
    const reading=['read_midnight','read_noon'].includes(pass);
    const queue=pass==='search'?(await api('/api/status')).offer_queue:null;
    const skip=queue&&!queue.search;
    const counts=skip?null:await work({update:counts=>reportPassUpdate(api,pass,counts),
      queue,check:(application_id,evidence)=>api('/api/search/check',{...evidence,application_id,stage:pass==='send'?'send':'search'})});
    const review=reading?await audit(verify):null;
    if(review?!review.complete:!skip&&await verify()!==true)throw Error(review?.note||'verification_incomplete');
    const note=skip?(queue.free?'Pause ou volume nul':'File pleine · '+queue.counted+' postes · '+queue.days+' jour(s) couverts'):review?.note;
    if(counts)await api('/api/pipeline/report',{...counts,pass,partial:false,note});
    if(!counts||counts.track)await heartbeat('end',note);
    return counts;
  }catch(err){
    await heartbeat('failed',err.message?.startsWith('Vérifié ·')?err.message:'Vérification incomplète ou passe interrompue');
    throw err;
  }
}

export async function prepareCv(api,application_id,profile,{review,render,muse}){
  const endpoint='/api/ats/edits';
  let state=await api(endpoint,{application_id,action:'status'});
  const step=async(action,payload={})=>api(endpoint,{...profile,...payload,application_id,action,version:state.version});
  // Re-read the persisted phase on each pass. No polling while awaiting the owner.
  for(let i=0;i<32;i++){
    switch(state.phase){
      case 'suggest': state=await step('suggest');break;
      case 'review': state=await step('review',{answers:await review(state.pending)});break;
      case 'waiting':
        state=await step('resume');
        if(state.phase==='waiting')return state;
        break;
      case 'fallback':
        state=await step('fallback',muse?{muse:await muse(state)}:{without_ai:true});
        break;
      case 'render': state=await step('rendered',await render(state.draft,state.attempts+1));break;
      case 'ready': case 'rewrite':return state;
      default: throw Error('unknown_phase');
    }
  }
  throw Error('too_many_transitions');
}

// Only call after authorizing the pass. Each account is reserved for one operation at a time.
// Refill a free slot as soon as a job completes. Keep checking the Worker cap in the callback.
export async function byAccount(items,work){
  if(!Array.isArray(items)||items.length>1000)throw Error('batch_limit');
  if(items.some(i=>typeof i.account_key!=='string'||!i.account_key.trim()))throw Error('account_key_required');
  const todo=items.map((item,i)=>({item,i,key:item.account_key.trim().toLowerCase()}));
  const active=new Map(),results=[];
  while(todo.length||active.size){
    while(active.size<10){
      const pos=todo.findIndex(x=>!active.has(x.key));
      if(pos<0)break;
      const [{item,i,key}]=todo.splice(pos,1);
      active.set(key,Promise.resolve().then(()=>work(item)).then(value=>{results[i]={value};},
        error=>{results[i]={error};}).finally(()=>active.delete(key)));
    }
    if(active.size)await Promise.race(active.values());
  }
  return results;
}

// Feed only completed local days. An empty day must be explicitly certified, not
// inferred from a failed collection. Count the latest cumulative total per run once.
export async function syncMuseDay(api,{day,runs,applications,daily_budget,complete}){
  if(complete!==true||!Array.isArray(runs))throw Error('incomplete_meter');
  const totals=new Map();
  for(const r of runs){
    if(typeof r.id!=='string'||!r.id.trim()||r.day!==day||!Number.isSafeInteger(r.tokens)||r.tokens<0)
      throw Error('invalid_run');
    totals.set(r.id,Math.max(totals.get(r.id)||0,r.tokens));
  }
  const tokens=[...totals.values()].reduce((sum,n)=>sum+n,0);
  return api('/api/muse/usage',{day,tokens,applications,daily_budget});
}

// Start all currently reserved requests together. The adapter must use the
// native approval for the exact recipient and file(s), never a generic grant.
// No submissions, retries or inferred approval happen in this helper.
export async function requestSendCards(api,items,present,now=Date.now()){
  const {paused,time_zone,times,confirmed}=await api('/api/passes/schedule');
  const local=new Intl.DateTimeFormat('en-GB',{timeZone:time_zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  if(paused||confirmed?.send!==times.send||local!==times.send)throw Error('outside_confirmed_send_slot');
  const ids=new Set();
  for(const item of items){
    if(!Number.isSafeInteger(item.application_id)||ids.has(item.application_id)||
      item.approval?.scope!=='application'||item.approval.required!==true||
      !item.offer_url||!item.files?.cv||!item.files?.letter)throw Error('invalid_application');
    ids.add(item.application_id);
  }
  const cards=items.flatMap(item=>{
    const target={application_id:item.application_id,company:item.company,title:item.title,offer_url:item.offer_url};
    // The site adapter must positively identify a single multi-file action.
    const groups=item.single_upload_action===true?[['cv','letter']]:[['cv'],['letter']];
    return groups.map(documents=>({...target,documents}));
  });
  return Promise.allSettled(cards.map(async card=>present(card)));
}

// Called by the calendar editor. Reject stale or incomplete changes, then
// let syncPassSchedule compare and read back the actual calendar.
export async function changePassTime(api,calendar,pass,time){
  const old=await api('/api/passes/schedule');
  if(!Object.hasOwn(old.times,pass))throw Error('unknown_pass');
  await api('/api/settings',{['pass_'+pass+'_time']:time});
  return syncPassSchedule(api,calendar);
}
export async function readPages(api,route){
  if(!['applications','interviews'].includes(route))throw Error('invalid_route');
  const items=[],prep=[];
  let offset=0,pages=0;
  while(offset!==null){
    if(++pages>2000)throw Error('pagination_limit');
    let page;
    for(let limit of [3,1]){
      try{
        page=await api('/api/'+route+'?limit='+limit+'&offset='+offset);
        if(!Array.isArray(page[route])||page[route].length>limit||page.next_offset!==null&&!page[route].length||page.next_offset!==null&&page.next_offset!==offset+limit)throw Error('incomplete_page');
        break;
      }catch(e){if(limit===1)throw e;}
    }
    items.push(...page[route]);
    if(page.prep)prep.push(...page.prep);
    offset=page.next_offset;
  }
  return {[route]:items,prep};
}

// Call immediately before the native submission. This does not submit anything.
export async function verifyBeforeSend(api,item,inspect){
 const info=await inspect(item);
 const result=await api('/api/search/check',{...info,stage:'send',application_id:item.application_id});
 if(result.manual)return {proceed:false,reason:result.block_reason};
 if(!result.included||!result.queue.days||info.same_action_approved!==true){
   return {proceed:false,reason:result.block_reason||'check_approval_or_pause'};
 }
 const slot=await api('/api/passes/schedule');
 return {proceed:!slot.paused&&!!slot.times.send&&slot.confirmed?.send===slot.times.send};
}
