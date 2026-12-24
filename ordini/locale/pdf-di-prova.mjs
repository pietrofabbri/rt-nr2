// PDF finti per le prove: pesanti, misti, protetti, rotti. Nessuna tesi vera, nessuna libreria.
// Le immagini JPEG le prepara il browser (vedi jpegDiProva in prova-ordine.mjs).

import { createHash } from "node:crypto";

export const A4 = [595, 842], A3 = [842, 1191], A5 = [420, 595];

// Cifratura RC4 a 40 bit dei PDF più vecchi: basta a imitare una tesi protetta da password.
function rc4(chiave, dati) {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i), esce = Buffer.alloc(dati.length);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + chiave[i % chiave.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  for (let k = 0, i = 0, j = 0; k < dati.length; k++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; esce[k] = dati[k] ^ s[(s[i] + s[j]) & 255]; }
  return esce;
}
const md5 = (...b) => createHash("md5").update(Buffer.concat(b)).digest();
const RIEMPI = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");
const riempita = (p) => Buffer.concat([Buffer.from(p, "latin1"), RIEMPI]).subarray(0, 32);

// pagine: [{ formato, testo, jpeg: { byte, w, h, grigio }, colore: [r, g, b], ruota }]
// password: quella che serve per aprirlo («» = si apre, ma è protetto da modifiche)
export function creaPdf(pagine, { password } = {}) {
  const pezzi = [], posti = [];
  let lungo = 0, chiave = null;
  const scrivi = (x) => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, "latin1"); pezzi.push(b); lungo += b.length; };
  const flusso = (n, b) => (chiave ? rc4(md5(chiave, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 10), b) : b);
  const oggetto = (n, testa, corpo) => {
    posti[n] = lungo;
    scrivi(`${n} 0 obj\n${testa}\n`);
    if (corpo) { scrivi("stream\n"); scrivi(flusso(n, corpo)); scrivi("\nendstream\n"); }
    scrivi("endobj\n");
  };
  const id = md5(Buffer.from("prova")), quanti = pagine.length;
  let protezione = "";
  if (password !== undefined) {
    const o = rc4(md5(riempita("capo")).subarray(0, 5), riempita(password)), permessi = Buffer.alloc(4);
    permessi.writeInt32LE(-44);
    chiave = md5(riempita(password), o, permessi, id).subarray(0, 5);
    protezione = `<< /Filter /Standard /V 1 /R 2 /O <${o.toString("hex")}> /U <${rc4(chiave, RIEMPI).toString("hex")}> /P -44 >>`;
  }
  scrivi("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  oggetto(1, "<< /Type /Catalog /Pages 2 0 R >>");
  oggetto(2, `<< /Type /Pages /Count ${quanti} /Kids [${pagine.map((_, i) => `${5 + i * 3} 0 R`).join(" ")}] >>`);
  oggetto(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  pagine.forEach((p, i) => {
    const [w, h] = p.formato || A4, n = 5 + i * 3;
    const testo = (p.testo ?? `Pagina ${i + 1}`).replace(/[()\\]/g, "\\$&");
    const disegno = Buffer.from([
      p.jpeg ? `q ${w - 80} 0 0 ${(h - 160).toFixed(0)} 40 80 cm /I Do Q` : "",
      p.colore ? `${p.colore.join(" ")} rg 60 60 ${w - 120} 200 re f 0 0 0 rg` : "",
      testo ? `BT /F ${i ? 12 : 26} Tf 60 ${h - 50} Td (${testo}) Tj ET` : "",
    ].filter(Boolean).join("\n"), "latin1");
    oggetto(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}]${p.ruota ? ` /Rotate ${p.ruota}` : ""} /Contents ${n + 1} 0 R /Resources << /Font << /F 3 0 R >>${p.jpeg ? ` /XObject << /I ${n + 2} 0 R >>` : ""} >> >>`);
    oggetto(n + 1, `<< /Length ${disegno.length} >>`, disegno);
    if (p.jpeg) oggetto(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.jpeg.w} /Height ${p.jpeg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.byte.length} >>`, p.jpeg.byte);
  });
  if (protezione) oggetto(4, protezione);
  const tabella = lungo, ultimo = 5 + quanti * 3;
  scrivi(`xref\n0 ${ultimo}\n0000000000 65535 f \n`);
  for (let n = 1; n < ultimo; n++) scrivi(posti[n] === undefined ? "0000000000 00000 f \n" : `${String(posti[n]).padStart(10, "0")} 00000 n \n`);
  scrivi(`trailer\n<< /Size ${ultimo} /Root 1 0 R /ID [<${id.toString("hex")}> <${id.toString("hex")}>]${protezione ? " /Encrypt 4 0 R" : ""} >>\nstartxref\n${tabella}\n%%EOF\n`);
  return Buffer.concat(pezzi);
}

// Una tesi pesante: tante pagine con una foto, una su due in bianco e nero, fino al peso chiesto.
export function tesiPesante(facciate, peso, foto) {
  const pagine = Array.from({ length: facciate }, (_, i) => ({ testo: i ? `Pagina ${i + 1}` : "Tesi pesante di prova", jpeg: foto[i % foto.length] }));
  const b = creaPdf(pagine), manca = peso - b.length;
  if (manca < 0) throw new Error(`le foto pesano troppo: ${b.length} byte`);
  if (manca < 60) return b;
  // Il resto del peso sta in un oggetto che nessuna pagina usa, come succede nei PDF salvati più volte.
  const fine = b.lastIndexOf("xref\n0 "), resto = manca - 60;
  const inutile = Buffer.concat([Buffer.from(`999999 0 obj\n<< /Length ${resto} >>\nstream\n`), Buffer.alloc(resto, 65), Buffer.from("\nendstream\nendobj\n")]);
  const coda = Buffer.from(b.subarray(fine).toString("latin1").replace(/startxref\n\d+/, `startxref\n${fine + inutile.length}`), "latin1");
  return Buffer.concat([b.subarray(0, fine), inutile, coda]);
}
