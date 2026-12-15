// The caller keeps a private progress record. No personal answers, network calls or model output.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const read=name=>readFileSync(new URL('../docs/'+name+'.md',import.meta.url),'utf8').trim();
const sections=name=>read(name).split(/^## /m).slice(1).map(block=>block.trim());
const steps=sections('MESSAGES-MUSE');
const responses=new Map(sections('REPONSES-MUSE').map(section=>{
  const [key,...body]=section.split('\n');return [key,body.join('\n').trim()];
}));
export const count=steps.length;
if(count!==6||steps.some((s,i)=>!s.startsWith('Message '+(i+1)+' sur '+count+' — ')))throw Error('Numérotation incorrecte');
export function message(state={}){
  const {ordre,terminees=[],reponse}=state;
  if(ordre===undefined)return read('ACCORD-MUSE');
  if(ordre!=='oui')return responses.get(ordre==='non'?'ordre':'confirmer');
  if(state.version!==7)return read('ACCORD-MUSE');
  if(!Array.isArray(terminees)||terminees.length>count||Array.from(terminees).some((n,i)=>n!==i+1))
    throw Error('Historique incomplet');
  const n=terminees.length+1;
  if(n>count)return '';
  if(reponse!==undefined){
    if(!responses.has(reponse))throw Error('Réponse inconnue');
    return responses.get(reponse);
  }
  // No consent is inferred from the preference about question order.
  if(n<5)return steps[n-1];
  if(state.sourcesVerifiees!==true)return responses.get('sources');
  if(n===5)return steps[4];
  if(state.creation!==true || state.publication!==true)return responses.get('refus');
  if(state.priveVerifie!==true || state.pauseActive!==true || state.bilanValide!==true)
    return responses.get('installation');
  if(state.accordEssai!==true || state.essaiReussi!==true || state.blocages!==false)return responses.get('test');
  const address=state.adresse;
  const worker=/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev\/?$/;
  if(typeof address!=='string' || !worker.test(address))throw Error('Adresse privée à vérifier');
  return steps[5].replace('{{lien_jobbot}}',new URL(address).href);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.argv.length>3 || (process.argv[2] && process.argv[2]!=='--etat'))throw Error();
    const state=process.argv[2]?JSON.parse(readFileSync(0,'utf8')):{};
    const output=message(state);
    if(output)console.log(output);
  }catch{console.error('Vérifie la progression et les données confirmées. Aucun message généré.');process.exitCode=1;}
}
