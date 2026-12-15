const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const short=x=>typeof x==='string'&&x.trim().length>0&&x.length<=80;
const normalize=x=>String(x||'').normalize('NFC').trim().toLowerCase();
export const profileFields={salary:'Salaire',modes:'Modes de travail',exclusions:'Exclusions',chance:'Grille de chance'};
export function preferences(s){
  const read=(k,fallback)=>s[k]===undefined?fallback:JSON.parse(s[k]);
  const locations=read('locations',[]);
  return {operations_v1:s.operations_v1==='1',queue_limit:read('queue_limit',30),
    retry_policy:read('retry_policy',{attempts:3,days:2}),followup_days:read('followup_days',null),
    search_profile:read('search_profile',{}),locations,location_summaries:locations.map(summary),
    review_passes:read('review_passes',null)};
}
export function encodePrefs(p,countries){
  const out={};
  for(const k of ['queue_limit','followup_days','retry_policy','search_profile','locations','review_passes']){
    if(!(k in p))continue;
    const v=p[k];
    if(k==='queue_limit'&&!integer(v,1,30))return null;
    if(k==='followup_days'&&v!==null&&!integer(v,1,365))return null;
    if(k==='retry_policy'&&(!integer(v?.attempts,1,10)||!integer(v?.days,1,30)||Object.keys(v).length!==2))return null;
    if(k==='review_passes'&&(!Array.isArray(v)||v.some(x=>!['contacts','ats','validation'].includes(x))))return null;
    if(k==='search_profile'&&(!v||typeof v!=='object'||Array.isArray(v)||Object.entries(v).some(([key,x])=>
      !Object.hasOwn(profileFields,key)||typeof x!=='string'||x.length>300)))return null;
    if(k==='locations'){
      if(!Array.isArray(v)||new Set(v.map(x=>x?.country)).size!==v.length)return null;
      for(const x of v){
        if(!x||!countries.includes(x.country)||!['any','cities','major_metros'].includes(x.scope)||
          !Array.isArray(x.cities)||x.cities.length>60||!x.cities.every(short)||x.scope==='cities'&&!x.cities.length||
          typeof x.periphery_ok!=='boolean'||typeof x.remote_ok!=='boolean'||
          x.radius_km!=null&&!integer(x.radius_km,0,2000)||x.min_population!=null&&!integer(x.min_population,1,100000000)||
          Object.keys(x).some(f=>!['country','scope','cities','periphery_ok','radius_km','remote_ok','min_population'].includes(f)))return null;
      }
    }
    out[k]=JSON.stringify(v);
  }
  return out;
}
export function summary(x){
  const label=x.scope==='any'?'tout le pays':x.scope==='major_metros'?'grandes villes':x.cities.join(', ');
  const zone=x.scope==='any'?'':x.periphery_ok?(x.radius_km!=null?' + '+x.radius_km+' km':' et périphéries'):' · ville seulement';
  const suffix=zone+(x.remote_ok?' · télétravail OK':'');
  const head=x.country+' · '+label;
  return (head.length+suffix.length>90?head.slice(0,89-suffix.length)+'…':head)+suffix;
}
// Muse supplies the official mapping after looking up the actual municipality.
// Never infer a metropolitan area from a substring in the job title.
export function locationReason(policy,place){
  const unknown='location_unverified',no='location_mismatch';
  if(!place?.country)return unknown;
  if(!policy||policy.country!==place.country)return no;
  if(place.remote===true)return policy.remote_ok?null:no;
  if(policy.scope==='any')return null;
  if(!short(place.city))return unknown;
  const names=policy.cities.map(normalize);
  if(policy.scope==='cities'&&names.includes(normalize(place.city)))return null;
  if(policy.scope==='cities'&&!policy.periphery_ok)return no;
  const registry={'France':'INSEE-AAV2020','Canada':'StatCan-CMA','États-Unis':'OMB-MSA'}[policy.country];
  if(!registry||place.source!==registry||!short(place.metro)||typeof place.core!=='boolean')return unknown;
  if(policy.scope==='major_metros'){
    if(!integer(place.population,0,100000000))return unknown;
    if(place.population<(policy.min_population??700000))return no;
  }else if(!names.includes(normalize(place.metro)))return no;
  if(!place.core&&!policy.periphery_ok)return no;
  if(!place.core&&policy.radius_km!=null){
    if(!Number.isFinite(place.distance_km)||place.distance_km<0)return unknown;
    if(place.distance_km>policy.radius_km)return no;
  }
  return null;
}
