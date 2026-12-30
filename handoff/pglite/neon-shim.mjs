// Stands in for @neondatabase/serverless: every query goes to one in-memory PGlite
// built from the real api/migrations files. One connection, so transactions queue,
// and a test that needs two writers at once proves nothing here (CI `verify` does).
// FS_REPO = absolute path of the repository checkout (run.sh sets it).
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
const REPO = process.env.FS_REPO;
if (!REPO) throw new Error("FS_REPO is not set; start the tests with handoff/pglite/run.sh");
const NM = process.env.FS_NODE_MODULES ?? REPO + "/node_modules";
const real = await import(pathToFileURL(NM + "/@neondatabase/serverless/index.mjs").href);
export const types = real.types;
export const neonConfig = {};
const M = process.env.MIGRATIONS_DIR ?? REPO + "/api/migrations";
const OIDS=[16,17,18,20,21,23,25,26,114,700,701,1000,1005,1007,1009,1014,1015,1016,1021,1022,1042,1043,1082,1083,1114,1115,1182,1184,1185,1186,1187,1231,1700,2950,2951,3802,3807,2278,705,19,1003];
globalThis.__pg ??= (async () => {
  const pg = await PGlite.create({ extensions: { btree_gist } });
  const files = readdirSync(M).filter(f=>f.endsWith(".sql")).sort();
  for (const f of files) await pg.exec(readFileSync(M+"/"+f,"utf8"));
  globalThis.__migrations = files.length;
  return pg;
})();
let tail = Promise.resolve();
function lock(){ let rel; const p=new Promise(r=>rel=r); const prev=tail; tail=prev.then(()=>p); return prev.then(()=>rel); }
const toText = (v) => {
  if (v===null||v===undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return "{"+v.map(x=>x===null?"NULL":Array.isArray(x)?toText(x):'"'+String(x).replace(/\\/g,"\\\\").replace(/"/g,'\\"')+'"').join(",")+"}";
  if (typeof v==="object") return JSON.stringify(v);
  return String(v);
};
const serializers = Object.fromEntries(OIDS.map(o=>[o,x=>x]));
async function run(text, values, rowMode, getParser){
  const pg = await globalThis.__pg;
  const parsers = Object.fromEntries(OIDS.map(o=>[o, getParser(o,"text")]));
  const r = await pg.query(text, (values??[]).map(toText), { rowMode, parsers, serializers });
  return { rows:r.rows, fields:r.fields, rowCount: r.affectedRows || r.rows.length, command:text.trim().split(/\s/)[0].toUpperCase() };
}
const norm=(q,v)=> typeof q==="string" ? [q,v,"object",types.getTypeParser] : [q.text, v??q.values, q.rowMode==="array"?"array":"object", q.types?.getTypeParser ?? types.getTypeParser];
export class Pool {
  async query(q,v){ const rel=await lock(); try { return await run(...norm(q,v)); } finally { rel(); } }
  async connect(){ const rel=await lock(); let done=false; return { query:(q,v)=>run(...norm(q,v)), release(){ if(!done){done=true; rel();} } }; }
  async end(){}
  on(){}
}
export function neon(){
  const f = async (q,v,o={}) => { const rel=await lock(); try { return await run(q,v,o.arrayMode?"array":"object",o.types?.getTypeParser ?? types.getTypeParser); } finally { rel(); } };
  f.query=f; return f;
}
