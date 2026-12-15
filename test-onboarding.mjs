import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {message,count} from './scripts/message-muse.mjs';
const read=file=>readFileSync(new URL('./docs/'+file+'.md',import.meta.url),'utf8').trim();
const done=n=>Array.from({length:n},(_,i)=>i+1);
const ready={version:7,ordre:'oui',publication:true,priveVerifie:true,pauseActive:true,adresse:'https://jobbot.demo.workers.dev',
 sourcesVerifiees:true,creation:true,bilanValide:true,accordEssai:true,essaiReussi:true,blocages:false};
test('Accord sur le rythme hors série, sans autorisation implicite',()=>{
 assert.equal(message(),read('ACCORD-MUSE'));
 assert.doesNotMatch(message(),/Message 1|autorises|donnes-tu accès|Cloudflare/);
 assert.match(message({ordre:'non'}),/arrête/);
 for(const ordre of ['',true,'ok',null])assert.doesNotMatch(message({ordre}),/Message 1 sur/);
 assert.match(message({version:7,ordre:'oui'}),/^Message 1 sur 6/);
 assert.throws(()=>message({version:7,ordre:'oui',terminees:[1,3]}));
 assert.throws(()=>message({version:7,ordre:'oui',terminees:[1,1]}));
 for(const version of [undefined,16,6,'7',0])assert.equal(message({...ready,version,terminees:done(4)}),message());
 assert.throws(()=>message({...ready,terminees:done(7)}));
});
test('Un texte exact par étape, reprise, aucune invention et fin sans boucle',()=>{
 const blocks=read('MESSAGES-MUSE').split(/^## /m).slice(1);
 assert.equal(blocks.length,count);
 for(let i=0;i<count;i++){
   const state={...ready,terminees:done(i)};
   const value=message(state);
   assert.equal(value,blocks[i].trim().replace('{{lien_jobbot}}',ready.adresse+'/'));
   assert.equal(value.match(/^Message /gm).length,1);
   assert.ok(value.split(/\s+/).length<=155);
   assert.match(message({...state,reponse:'pause'}),/Reprendre/);
   assert.equal(message(state),value);
 }
 assert.equal(message({...ready,terminees:done(count)}),'');
 for(const section of read('REPONSES-MUSE').split(/^## /m).slice(1)){
   const [reponse,...lines]=section.split('\n');
   assert.equal(message({version:7,ordre:'oui',reponse}),lines.join('\n').trim());
 }
 assert.throws(()=>message({version:7,ordre:'oui',reponse:'libre'}));
});
test('Les sources précèdent la création et aucun succès ne peut être annoncé par défaut',()=>{
 const at=n=>({...ready,terminees:done(n-1)});
 for(const n of [5,6]){
   for(const value of [false,undefined,'oui'])assert.doesNotMatch(message({...at(n),sourcesVerifiees:value}),/^Message /);
 }
 assert.match(message({version:7,ordre:'oui',terminees:done(4),sourcesVerifiees:true}),/^Message 5/);
 for(const k of ['creation','publication','priveVerifie','pauseActive','bilanValide','accordEssai','essaiReussi','blocages'])
   for(const value of [!ready[k],undefined,'oui'])assert.doesNotMatch(message({...at(6),[k]:value}),/^Message /);
 for(const adresse of [undefined,'http://jobbot.demo.workers.dev','https://example.invalid','https://user@jobbot.demo.workers.dev',
      ...['/?code=secret','/../','/path',':8443','#info','.example.org'].map(x=>ready.adresse+x)])
   assert.throws(()=>message({...at(6),adresse}));
});
test('Six groupes en puces, comptes dédiés et autorisations distinctes',()=>{
 assert.equal(count,6);
 const texts=done(count).map(i=>message({...ready,terminees:done(i-1)}));
 for(const text of texts){
   const questions=text.split('\n').filter(line=>line.includes('?'));
   assert.ok(questions.length>=3 && questions.length<=6);
   assert.ok(questions.every(line=>line.startsWith('- ')));
 }
 assert.match(texts[0],/nouvelle adresse Gmail.*Cloudflare gratuit avec cette même adresse/);
 for(const name of ['Gmail','Google Drive','Google Docs','Google Sheets','Cloudflare'])assert.ok(texts[0].includes('- '+name+' — Puis-je'));
 assert.match(texts[0],/toute la boîte/);
 assert.match(texts[1],/réinitialiser.*recrutement/);
 assert.match(texts[1],/retirer un accord/);
 assert.match(texts[1],/chaque candidature avant son envoi/);
 assert.match(texts[4],/M’autorises-tu à créer/);
 assert.match(texts[4],/m’autorises-tu à mettre/);
 assert.match(texts[5],/Créer un raccourci/);
});
test('Même parcours dans le guide et sa copie operations',()=>{
 for(const file of ['ACCORD-MUSE','CONDUITE-MUSE','MESSAGES-MUSE','REPONSES-MUSE','ACCES-API','ONBOARDING','INSTALLER-JOBBOT'])
   assert.equal(read(file),read('operations/'+file).replaceAll('](../../','](../').replaceAll('](../passes/','](passes/').replaceAll('](../PASSES-MUSE.md)','](PASSES-MUSE.md)'));
 assert.match(read('ACCES-API'),/api\/google\/callback/);
});
