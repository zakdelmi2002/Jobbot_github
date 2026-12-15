// Allocate whole applications by largest remainders. This pure function also runs in the page.
export function distribute(total,weights) {
  const sum=weights.reduce((a,b)=>a+b,0);
  const out=weights.map(w=>sum?Math.floor(total*w/sum):0);
  if(!sum)return out;
  const order=weights.map((w,i)=>({i,r:total*w%sum})).sort((a,b)=>b.r-a.r||a.i-b.i);
  const left=total-out.reduce((a,b)=>a+b,0);
  for(let i=0;i<left;i++)out[order[i].i]++;
  return out;
}

export function scaleRows(total,rows,divide=distribute) {
  const totals=divide(total,rows.map(row=>row.weights.reduce((a,b)=>a+b,0)));
  return rows.map((row,i)=>({...row,total:totals[i],limits:divide(totals[i],row.weights)}));
}

// A legacy installation has no allocation by track. Present a draft only. Never change a
// reservation by reading the settings. New tracks start at zero until explicitly funded.
export function initialPlan(s,tracks) {
  const countries=s.countries||[],saved=s.application_plan;
  const basis=countries.map(c=>Math.max(0,Math.round(Number(s.jobs_per_country?.[c])||0)));
  if(basis.length&&!basis.some(Boolean))basis[0]=1;
  const rows=tracks.map((track,i)=>{
    const old=saved?.rows.find(r=>r.track===track);
    const weights=countries.map((c,j)=>old?.weights[saved.countries.indexOf(c)]??(!saved&&!i?basis[j]:0));
    return {track,weights};
  });
  return {countries,rows:scaleRows(s.daily_cap,rows),search:saved?.search||
    {cap:s.daily_cap,weights:countries.map(c=>s.jobs_per_country?.[c]||0)}};
}

export function editPlan(current,tracks,change) {
  const plan=initialPlan(current,tracks);
  const row=plan.rows.find(r=>r.track===change.track);
  const col=plan.countries.indexOf(change.country);
  if(!row||!plan.countries.length||!Number.isInteger(change.value)||change.value<0||change.value>60)return null;
  if(change.value>current.daily_cap&&current.daily_cap>0)return null;
  if(change.changed==='track_country'){
    if(col<0)return null;
    const others=row.weights.map((v,j)=>j===col?0:v);
    row.limits=distribute(Math.max(0,row.total-change.value),others);
    row.limits[col]=change.value;
  }else if(change.changed==='track_total'){
    const shares=row.weights.some(Boolean)?row.weights:initialPlan({...current,application_plan:null},[row.track]).rows[0].weights;
    row.limits=distribute(change.value,shares);
  }else return null;
  // Use the remaining capacity among already active tracks only. Never activate
  // an inactive track to absorb unused places or exceed the owner's global cap.
  const remainder=Math.max(0,current.daily_cap-row.limits.reduce((a,b)=>a+b,0));
  const others=plan.rows.filter(r=>r!==row&&r.total>0);
  const resized=scaleRows(remainder,others);
  others.forEach((r,i)=>{r.limits=resized[i].limits;});
  let cap=0;
  for(const r of plan.rows){
    r.total=r.limits.reduce((a,b)=>a+b,0);
    cap+=r.total;
    r.weights=[...r.limits];
  }
  return cap<=60?{plan,cap}:null;
}

export function remapPlan(s,tracks,countries) {
  const old=s.application_plan;
  const rows=tracks.map((track,i)=>{
    // Keep exact names, or preserve a renamed track in the same position as domains.reassign.
    const row=old.rows.find(r=>r.track===track)||
      (old.rows[i]&&!tracks.includes(old.rows[i].track)?old.rows[i]:null);
    const limits=countries.map(c=>row?.limits[old.countries.indexOf(c)]??0);
    return {track,weights:[...limits],limits,total:limits.reduce((a,b)=>a+b,0)};
  });
  return {countries,rows};
}

// Reservation runs inside the same SQLite UPDATE as the global cap. Every send event is
// counted once even after a refusal. In-flight leases consume one place until they expire.
export const CELL_SQL=`(NOT EXISTS (SELECT 1 FROM settings WHERE key='application_plan') OR
  (SELECT COUNT(*) FROM applications used
   WHERE used.track=applications.track AND used.country=applications.country AND
   ((used.submitted_at>=? AND used.submitted_at<?) OR used.claimed_at>? OR
     EXISTS(SELECT 1 FROM application_events e WHERE e.app_id=used.id AND e.new_status='envoyé' AND e.at>=? AND e.at<?)))
   < COALESCE((SELECT CAST(q.value AS INTEGER)
      FROM settings plan, json_each(plan.value,'$.rows') r,
        json_each(r.value,'$.limits') q, json_each(plan.value,'$.countries') c
      WHERE plan.key='application_plan' AND c.key=q.key AND c.value=applications.country
      AND json_extract(r.value,'$.track')=applications.track LIMIT 1),0))`;

// Keep discovery quotas separate from send ceilings. Scale from the last explicit
// country choices, so repeated slider changes do not accumulate rounding error.
export function searchQuotas(plan,cap){
  const {weights,cap:base}=plan.search;
  const sum=weights.reduce((a,b)=>a+b,0);
  const limits=base>0?distribute(Math.round(sum*cap/base),weights):weights;
  if(!base&&cap)plan.search.cap=cap;
  return Object.fromEntries(plan.countries.map((c,i)=>[c,Math.min(30,limits[i])]));
}
