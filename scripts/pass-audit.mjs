// Generate the executable checklist from the same document Muse reads.
import {readFileSync} from 'node:fs';
import {passSchedule} from '../src/v512.js';
export function dailyChecklist(settings){
  return passSchedule(settings).map(({pass,time,label})=>({pass,time,label,proof:null}));
}
export function auditList(){
  const md=readFileSync(new URL('../docs/operations/VERIFICATION.md',import.meta.url),'utf8');
  let section=0;
  const items=[];
  for(const line of md.split(/\r?\n/)){
    const heading=line.match(/^## (\d+)\./);
    if(heading)section=Number(heading[1]);
    if(line.startsWith('- [ ] '))items.push({section,label:line.slice(6)});
  }
  if(new Set(items.map(i=>i.section)).size!==7)throw Error('missing_checklist');
  return items;
}
export async function audit(check){
  const items=auditList(),failed=new Set(),issues=[];
  let fixed=0;
  for(const item of items)for(const width of [360,1280]){
    let proof;
    try{proof=await check({...item,width});}catch{}
    if(proof?.ok!==true||!proof?.evidence?.trim()){
      failed.add(item.section);
      issues.push(item.section+' / '+width+' px · '+String(proof?.reason||'non vérifié').slice(0,80));
    }else if(proof.corrected===true)fixed++;
  }
  return {complete:!issues.length,note:'Vérifié · '+(7-failed.size)+'/7 sections · '+fixed+' corrections · '+issues.length+' signalements. '+issues.slice(0,3).join(' / ')};
}
