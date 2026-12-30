// One in-memory PGlite built from the migrations in argv[2]; queries arrive as JSON lines.
import readline from "node:readline";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
const pg = await PGlite.create({ extensions: { btree_gist } });
const M = process.argv[2];
for (const f of fs.readdirSync(M).filter((f) => f.endsWith(".sql")).sort()) await pg.exec(fs.readFileSync(M + "/" + f, "utf8"));
console.log("ready");
const text = Object.fromEntries([1082, 1114, 1184].map((o) => [o, (x) => x]));
for await (const l of readline.createInterface({ input: process.stdin })) {
  const { q, a } = JSON.parse(l);
  let out;
  try {
    const r = await pg.query(q, a ?? [], { rowMode: "array", parsers: text });
    out = { rows: r.rows, f: r.fields.map((x) => [x.name, x.dataTypeID]) };
  } catch (e) {
    out = { err: String(e.message) };
  }
  // eslint-disable-next-line -- fixture bridge only: golden.py compares these as decimals it parses itself
  console.log(JSON.stringify(out, (_, v) => (typeof v === "bigint" ? Number(v) : v)));
}
