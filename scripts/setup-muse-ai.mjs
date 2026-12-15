// Run from the fresh Worker directory before the first deployment, on private input only.
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {profileBank} from '../src/ats-review.js';

export function provision(privateDir,config){
  if(!privateDir||!config.includes('[ai]')||!config.includes('binding = "AI"')||
    !config.includes('JOBBOT_MANAGED_AI = "1"'))throw Error('Liaison IA absente du Worker');
  const path=join(privateDir,'secrets.json');
  const secrets=JSON.parse(readFileSync(path,'utf8'));
  const raw=JSON.stringify(JSON.parse(readFileSync(join(privateDir,'cv-profiles.json'),'utf8')));
  const bank=profileBank(raw);
  if(!bank)throw Error('Vérifie les métiers, les modèles, les faits et les exclusions du profil privé');
  if(!secrets.MUSE_SERVICE_TOKEN)throw Error('Accès de Muse absent');
  if(secrets.JOBBOT_CV_PROFILES_JSON&&secrets.JOBBOT_CV_PROFILES_JSON!==raw)throw Error('Profil privé déjà configuré');
  secrets.JOBBOT_CV_PROFILES_JSON=raw;
  writeFileSync(path+'.new',JSON.stringify(secrets),{flag:'wx',mode:0o600});
  renameSync(path+'.new',path);
  return bank.size;
}
