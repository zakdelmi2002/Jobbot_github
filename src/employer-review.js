// Muse supplies reviewed, structured employer evidence. No prediction from a job title.
const clean=s=>typeof s==='string' && s.trim().length>0 && s.length<=400;
const fields=['company_activity','role','other_activity','source'];
// Each installation keeps its exclusions private. Use one employer per line.
const employerKey=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
 .toLowerCase().replace(/[^a-z0-9]/g,'');
export function classify(company,input,exclusions=''){
 const key=employerKey(company);
 if(key && String(exclusions).split(/\r?\n/).some(name=>employerKey(name)===key))return 'excluded';
 if(!input||typeof input!=='object')return 'missing';
 const {activity,relationship}=input;
 if(['excluded','harmful','restricted_support'].includes(activity) ||
    ['restricted_military_client','targeted_military_distribution'].includes(relationship))return 'excluded';
 if(!fields.every(k=>clean(input[k])))return 'missing';
 try{const u=new URL(input.source);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return 'missing';}
 catch{return 'missing';}
 if(!['civil','generic_component','protection','unknown'].includes(activity)||
    !['none','civil','general_distribution','unknown'].includes(relationship))return 'missing';
 return activity==='unknown'||relationship==='unknown'?'uncertain':'allowed';
}
export const eligibleEmployer=`EXISTS(SELECT 1 FROM employer_reviews er
 WHERE er.app_id=a.id AND er.company=a.company AND er.title=a.title AND er.url=a.offer_url
 AND er.checked_at=c.verified_open_at AND (er.classification='allowed' OR
 (er.classification='uncertain' AND (er.decision='oui' OR
 (er.decision IS NULL AND COALESCE((SELECT value FROM settings WHERE key='uncertain_review'),'1')='0')))))`;
export async function employerCheck(db,a,input,now,ask,exclusions){
 const classification=classify(a.company,input,exclusions);
 const evidence=Object.fromEntries(['activity','relationship',...fields].map(k=>[k,clean(input?.[k])?input[k].trim():'']));
 if(classification==='missing')evidence.source='';
 if(!/^https:\/\/[^?#@ ]+$/.test(evidence.source))evidence.source='';
 const proof=JSON.stringify(evidence);
 const bytes=new TextEncoder().encode(JSON.stringify([a.company,a.title,a.offer_url,classification,proof]));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 const old=await db.prepare('SELECT decision FROM employer_reviews WHERE app_id=? AND fingerprint=?').bind(a.id,hash).first();
 const uncertain=classification==='uncertain';
 const reason=classification==='excluded'?'employer_excluded':classification==='missing'?'evidence_missing':
   uncertain&&old?.decision==='non'?'owner_declined':uncertain&&ask&&old?.decision!=='oui'?'owner_review':null;
 // Run immediately after the conditional offer_checks write, within its D1 transaction.
 const writes=[db.prepare(`INSERT INTO employer_reviews(app_id,company,title,url,fingerprint,classification,evidence,checked_at)
 SELECT id,company,title,offer_url,?,?,?,? FROM applications WHERE id=? AND changes()=1 AND company=? AND title=?
 ON CONFLICT(app_id) DO UPDATE SET company=excluded.company,title=excluded.title,url=excluded.url,
 fingerprint=excluded.fingerprint,classification=excluded.classification,evidence=excluded.evidence,checked_at=excluded.checked_at,
 decision=CASE WHEN fingerprint=excluded.fingerprint THEN decision END,
 decided_at=CASE WHEN fingerprint=excluded.fingerprint THEN decided_at END,
 need_id=CASE WHEN fingerprint=excluded.fingerprint AND ? THEN need_id END`)
 .bind(hash,classification,proof,now,a.id,a.company,a.title,+!!ask)];
 const ids=JSON.stringify([a.id]);
 writes.push(db.prepare(`UPDATE need_items SET status='abandonne',answered_at=? WHERE kind='employer_review' AND app_ids=? AND status='ouvert'
 AND NOT EXISTS(SELECT 1 FROM employer_reviews WHERE need_id=need_items.id)`).bind(now,ids));
 if(reason==='owner_review'){
   const detail=[a.company+' · '+a.title,'Activité de l’entreprise — '+evidence.company_activity,
     'Poste — '+evidence.role,'Autres activités — '+evidence.other_activity,
     'Source — '+evidence.source,'Le lien avec la défense reste incertain. Veux-tu retenir cette offre ?'].join('\n');
   writes.push(db.prepare(`INSERT INTO need_items(title,detail,app_ids,kind,created_at)
     SELECT ?,?,?,'employer_review',? FROM employer_reviews WHERE app_id=? AND fingerprint=?
     AND decision IS NULL AND need_id IS NULL`).bind('Vérifier cette offre · '+a.company,detail,ids,now,a.id,hash));
   writes.push(db.prepare('UPDATE employer_reviews SET need_id=last_insert_rowid() WHERE app_id=? AND fingerprint=? AND changes()=1').bind(a.id,hash));
 }
 return {writes,reason,classification};
}
export async function decideEmployer(db,id,answer,now){
 if(!['oui','non'].includes(answer))return Response.json({error:'oui_ou_non'},{status:400});
 const [result]=await db.batch([
   db.prepare(`UPDATE employer_reviews SET decision=?,decided_at=? WHERE need_id=? AND decision IS NULL
   AND classification='uncertain' AND EXISTS(SELECT 1 FROM need_items WHERE id=? AND status='ouvert')
   AND EXISTS(SELECT 1 FROM applications a WHERE a.id=app_id AND a.company=employer_reviews.company
    AND a.title=employer_reviews.title AND a.offer_url=employer_reviews.url AND a.submitted_at IS NULL)`).bind(answer,now,id,id),
   db.prepare("UPDATE need_items SET status='repondu',answer=?,answered_at=? WHERE id=? AND changes()=1").bind(answer,now,id),
   db.prepare(`UPDATE offer_checks SET send_checked_at=NULL,block_reason='recheck_required'
     WHERE app_id=(SELECT app_id FROM employer_reviews WHERE need_id=?) AND changes()=1`).bind(id)
 ]);
 return result.meta.changes?Response.json({ok:true}):Response.json({error:'stale_review'},{status:409});
}
