// Rimette in un archivio vuoto una copia fatta da ogniGiorno (copie/AAAA-MM-GG.json).
//
//   node ordini/ripristina.mjs copia.json > ripristino.sql
//
// Il file contiene dati personali: si cancella appena finito. Passi completi in docs/guida-lancio.md.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const valore = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function archivioDaCopia(copia) {
  const righe = [];
  for (const tabella of ["ordini", "eventi", "caricamenti", "pezzi", "posta"]) { // prima gli ordini: gli altri li citano
    for (const r of copia[tabella] || []) {
      const nomi = Object.keys(r).filter((n) => /^[a-z_]+$/.test(n));
      righe.push(`INSERT INTO ${tabella} (${nomi.join(", ")}) VALUES (${nomi.map((n) => valore(r[n])).join(", ")});`);
    }
  }
  return righe.join("\n") + "\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(archivioDaCopia(JSON.parse(readFileSync(process.argv[2], "utf8"))));
