import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './src/index.js';
export function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema-generic.sql',import.meta.url),'utf8'));
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const build = args => ({
        bind: (...args) => build(args),
        async all(){ return { results:stmt.all(...args) }; },
        async first(){ return stmt.get(...args) ?? null; },
        async run(){ const meta=stmt.run(...args); return {meta:{...meta,last_row_id:meta.lastInsertRowid}}; }
      });
      return build([]);
    },
    async batch(stmts) {
      db.exec('BEGIN');
      try { const result = []; for(const s of stmts) result.push(await s.run()); db.exec('COMMIT'); return result; }
      catch(e){db.exec('ROLLBACK');throw e;}
    }
  };
  const env = {DB, MUSE_SERVICE_TOKEN:'fixture',JOBBOT_TIME_ZONE:'America/Toronto'};
  function request(path,body,method=body?'POST':'GET',cookie='') {
    return worker.fetch(new Request('https://test.invalid'+path,{method,headers:{authorization:'Bearer fixture',cookie,'content-type':'application/json'},body:JSON.stringify(body)}),env);
  }
  function add(id,track,status='entretien',time=Math.floor(Date.now()/1000)-600) {
    db.prepare('INSERT INTO applications(id,track,company,title,status,date_found,submitted_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id,track,'Entreprise'+id,'Poste'+id,status,new Date(time*1000).toISOString().slice(0,10),time,time);
  }
  return {db,env,request,add};
}
