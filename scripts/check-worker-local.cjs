// Run only against the compiled local bundle with synthetic bindings and an ephemeral database.
const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {readFileSync}=require('node:fs'),assert=require('node:assert/strict');
const options={cf:false,workers:[{name:'test',modules:true,script:readFileSync(process.argv[2],'utf8'),compatibilityDate:'2024-01-01',
  compatibilityFlags:['nodejs_compat'],d1Databases:['DB'],bindings:{JOBBOT_TIME_ZONE:'America/Toronto',MUSE_SERVICE_TOKEN:'synthetic-test',JOBBOT_APPLY_PROFILE_JSON:JSON.stringify({first_name:'Demo',last_name:'Demo',email:'demo@example.invalid'})}}]};
const mf=new Miniflare(convertV4MiniflareOptions?convertV4MiniflareOptions(options):options);
async function main(){
 const db=await mf.getD1Database('DB');
 const execute=async text=>{const parts=text.replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean);for(const sql of parts)await db.prepare(sql).run();};
 await execute(readFileSync('schema-generic.sql','utf8'));
 await execute(readFileSync('schema-ats-review.sql','utf8'));
 await execute("INSERT INTO settings VALUES('paused','0',1),('daily_cap','5',1);INSERT INTO cv_templates VALUES('cv','Excel',1);INSERT INTO applications(track,date_found,company,title,mandate_text,cv,offer_url,status,updated_at) VALUES ('A','2026-12-13','Example','Python','Python','cv','https://example.invalid/test','en attente',1)");
 async function api(path,b){
   const r=await mf.dispatchFetch('https://test.invalid'+path,{method:b?'POST':'GET',headers:{authorization:'Bearer synthetic-test','content-type':'application/json'},body:JSON.stringify(b)});
   const data=await r.json();if(r.status!==200)throw Error(JSON.stringify(data).slice(0,200));return data;
 }
 assert.equal((await api('/api/status')).revision,'ats-review-v1');
 await execute(readFileSync('schema-operations.sql','utf8'));
 await api('/api/settings',{tracks:['A'],countries:['France'],jobs_per_country:{France:5},locations:[{country:'France',scope:'any',cities:[],periphery_ok:false,remote_ok:false}]});
 await db.prepare("UPDATE applications SET country='France' WHERE id=1").run();
 assert.equal((await api('/api/status')).operations_revision,'verified-queue-v1');
 let state={version:0};
 async function step(action,p={}){
   state=await api('/api/ats/edits',{application_id:1,version:state.version,action,profile_facts:[{id:'test',text:'Python'}],negative_profile:[],...p});
   console.log(state.phase,state.version,state.score);
 }
 await step('suggest');assert.equal(state.phase,'fallback');
 await step('fallback',{muse:{edits:[{action:'add_keyword',keyword:'Python'}]}});
 await step('review',{answers:[{term:'Python',answer:'yes',fact_id:'test'}]});
 assert.match(state.draft,/Python/);
 await step('rendered',{cv_text:state.draft,pages:1,document_verified:true,verified_offer_url:'https://example.invalid/test',cv_link:'https://drive.google.com/file/d/synthetic_pdf_123/view',letter_link:'https://drive.google.com/file/d/synthetic_ltr_123/view',letter_verified:true});
 assert.equal(state.phase,'ready');
 const proof=await api('/api/search/check',{employer:{activity:'civil',relationship:'none',source:'https://example.invalid/profile',company_activity:'Livraison',role:'Suivi',other_activity:'Stockage'},application_id:1,verified_url:'https://example.invalid/test',stage:'send',
   open:true,form:true,account:true,duplicate:false,quota_ok:true,place:{country:'France'}});
 assert.equal(proof.included,true);
 assert.equal((await api(state.next)).application_id,1);
 await api('/api/pipeline/report',{pass:'search',found:3,sent:2});
 assert.equal((await api('/api/passes/health')).passes.find(p=>p.pass==='search').state,'done');
 await db.prepare("UPDATE applications SET status='entretien',notes=? WHERE id=1").bind('éàê'.repeat(5000)).run();
 const response=await api('/api/interviews?limit=3');
 assert.equal(response.interviews[0].notes,'éàê'.repeat(5000));
 console.log('Worker D1 simulation OK');
}
main().catch(e=>{console.error(String(e).slice(0,300));process.exitCode=1}).finally(()=>mf.dispose());
