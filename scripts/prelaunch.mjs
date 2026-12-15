// Deploy only after the independent checks recorded in this private manifest.
// No deployment or automatic consent on a successful result.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const pos=x=>Number.isSafeInteger(x)&&x>0;
const proof=x=>typeof x?.proof==='string'&&x.proof.trim().length>=8;
export function missing(record={}){
 const {pilot,spending:s,accessibility:a,data:d,texts:t,loops:l}=record;
 const errors=[];
 if(!pilot?.trim())errors.push('Nom du projet');
 if(!proof(s)||s.providerStop!==true||!pos(s.requestsPerDay)||s.rateLimit!==true||
    !(s.aiCallsPerDay===0||pos(s.aiCallsPerDay)))errors.push('Plafonds et arrêt effectif des dépenses');
 if(!proof(a)||a.keyboard!==true||a.images!==true)errors.push('Clavier et images');
 if(!proof(d)||d.allTablesReviewed!==true||d.isolationTest!==true)errors.push('Tables et séparation des comptes');
 if(!proof(t)||!(t.enabled===false||(t.enabled===true&&t.writtenOptIn===true&&t.withdrawalTest===true)))errors.push('SMS et consentement');
 if(!proof(l)||!pos(l.depth)||!pos(l.iterations)||l.deduplication!==true)errors.push('Boucles et doublons');
 return errors;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const r=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const failed=missing(r);
  if(failed.length){console.error('Lancement suspendu\n- '+failed.join('\n- '));process.exitCode=1;}
  else console.log('Justificatifs renseignés. Vérifier les preuves avant la décision de lancement.');
 }catch{console.error('Fiche de contrôle absente ou illisible.');process.exitCode=1;}
}
