// Conta le facciate di un PDF sul server, senza librerie, leggendo l'indice delle pagine.
// Regge i PDF normali, quelli con oggetti compressi e quelli salvati più volte.
// Se non è sicuro restituisce null: in quel caso il conto lo fa una persona in bottega.

export function ePdf(byte) {
  return byte.length > 5 && String.fromCharCode(...byte.subarray(0, 5)) === "%PDF-";
}

const MAX_GONFIO = 20 * 1024 * 1024;

async function gonfia(byte) {
  const lettore = new Blob([byte]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const pezzi = [];
  let peso = 0;
  try {
    for (;;) {
      const { done, value } = await lettore.read();
      if (done) break;
      peso += value.length;
      if (peso > MAX_GONFIO) { await lettore.cancel(); return null; } // pochi byte che ne diventano milioni: ci pensa una persona
      pezzi.push(value);
    }
  } catch { /* byte in più dopo i dati compressi: quello che serve è già uscito */ }
  return new TextDecoder("latin1").decode(await new Blob(pezzi).arrayBuffer());
}

export async function contaFacciate(byte) {
  if (!ePdf(byte)) return null;
  const tutto = new TextDecoder("latin1").decode(byte);
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(tutto)) return null;

  // Numero dell'oggetto -> contenuto. In un PDF aggiornato vince l'ultima versione.
  const oggetti = new Map();
  const inizio = /(?:^|[\r\n\s])(\d+)\s+\d+\s+obj\b/g;
  // Le parole cercate più volte si ricordano: ricominciare ogni volta renderebbe lentissimo un PDF fatto apposta.
  const cerca = (parola) => { let dove = -2; return (da) => { if (dove !== -1 && dove < da) dove = tutto.indexOf(parola, da); return dove; }; };
  const flussoDa = cerca("stream"), fineDa = cerca("endobj"), chiusuraDa = cerca("endstream");
  let m, gonfiati = 0;
  while ((m = inizio.exec(tutto))) {
    const da = inizio.lastIndex;
    const flusso = flussoDa(da);
    const fine = fineDa(da);
    if (fine === -1) break;
    if (flusso === -1 || flusso > fine) {
      oggetti.set(Number(m[1]), tutto.slice(da, fine));
      inizio.lastIndex = fine;
      continue;
    }
    const testa = tutto.slice(da, flusso);
    const primo = flusso + 6 + (tutto[flusso + 6] === "\r" ? 2 : 1);
    const lungo = testa.length < 100000 && testa.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    let ultimo = lungo ? primo + Number(lungo[1]) : chiusuraDa(primo);
    if (ultimo === -1 || ultimo > tutto.length) return null;
    inizio.lastIndex = ultimo;
    if (/\/Type\s*\/ObjStm\b/.test(testa)) {
      if (!/\/FlateDecode\b/.test(testa) || /\/DecodeParms\b/.test(testa)) return null;
      const dentro = await gonfia(byte.subarray(primo, ultimo));
      if (dentro === null || (gonfiati += dentro.length) > 4 * MAX_GONFIO) return null;
      const n = Number(testa.match(/\/N\s+(\d+)/)?.[1]), salto = Number(testa.match(/\/First\s+(\d+)/)?.[1]);
      const indice = dentro.slice(0, salto).trim().split(/\s+/).map(Number);
      if (!(n >= 0 && n * 2 <= indice.length)) return null;
      for (let i = 0; i < n; i++) {
        const a = salto + indice[i * 2 + 1], b = i + 1 < n ? salto + indice[i * 2 + 3] : dentro.length;
        oggetti.set(indice[i * 2], dentro.slice(a, b));
      }
    } else {
      oggetti.set(Number(m[1]), testa);
    }
  }

  const radice = [...tutto.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)].at(-1);
  const catalogo = radice && oggetti.get(Number(radice[1]));
  const pagine = catalogo?.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  const nodo = pagine && oggetti.get(Number(pagine[1]));
  if (!nodo || !/\/Type\s*\/Pages\b/.test(nodo)) return null;
  const rinvio = nodo.match(/\/Count\s+(\d+)\s+\d+\s+R/);
  const conto = rinvio ? oggetti.get(Number(rinvio[1]))?.trim() : nodo.match(/\/Count\s+(\d+)/)?.[1];
  return /^\d+$/.test(conto || "") && Number(conto) > 0 ? Number(conto) : null;
}
