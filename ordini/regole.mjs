// Regole di un ordine: che cosa è ammesso e quanto costa. Nessuna rete, nessun archivio.
// Il prezzo del browser serve solo a mostrarlo: quello che vale si calcola qui.

export const MAX_COPIE = 50;

export class Errore extends Error {
  constructor(stato, messaggio, campo) { super(messaggio); this.stato = stato; this.campo = campo; }
}

const testo = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "");
// Per i campi di una riga sola: senza a capo, che nelle email potrebbero fingere altre righe.
const riga = (v, max) => testo(typeof v === "string" ? v.replace(/\s+/g, " ") : v, max);
const esige = (ok, messaggio, campo) => { if (!ok) throw new Errore(422, messaggio, campo); };

// Il pannello aggiunge e toglie materiali: si ordinano solo quelli non nascosti e con un prezzo.
const inVendita = (f) => Boolean(f) && !f.nascosta && typeof f.prezzo === "number";
const materiale = (dati, nome) => { const f = dati.finiture.find((x) => x.nome === nome); return inVendita(f) ? f : null; };
const tipo = (f) => f.tipo ?? "rigida";
// Il colore esatto si stampa sul materiale base; se è stato tolto, sulla prima copertina rigida che resta (come in strumenti/build.py).
const baseEsatta = (dati) => {
  const conColori = dati.finiture.filter((f) => inVendita(f) && dati.copertine.some((c) => c.finitura === f.nome && c.disponibile));
  return conColori.find((f) => f.nome === dati.abbinamento.finitura_base_hex) ?? conColori.find((f) => tipo(f) === "rigida") ?? conColori[0];
};

export function configurazione(dati, c) {
  esige(c && typeof c === "object", "Manca la configurazione della tesi.");
  // Senza PDF la stampa ha un prezzo fisso e le facciate non si conoscono: il file arriva per email dopo il pagamento.
  const senzaPdf = c.senza_pdf === true && Boolean(dati.senza_pdf);
  const facciate = senzaPdf ? null : c.facciate, copie = c.copie;
  const max = dati.stampa.at(-1).a;
  esige(senzaPdf || Number.isInteger(facciate) && facciate >= 1, "Manca il numero di facciate.", "facciate");
  esige(senzaPdf || facciate <= max, `Oltre ${max} facciate facciamo un preventivo su misura.`, "facciate");
  esige(Number.isInteger(copie) && copie >= 1 && copie <= MAX_COPIE, `Le copie vanno da 1 a ${MAX_COPIE}.`, "copie");
  esige(["fronte", "fronte-retro"].includes(c.lati), "Scegli solo fronte o fronte e retro.", "lati");
  const tipologia = dati.tipologie.find((t) => t.id === c.tipologia && t.attiva);
  esige(tipologia, "Questa rilegatura non è disponibile.", "tipologia");
  const consegna = dati.consegna.find((x) => x.id === c.consegna);
  esige(consegna, "Scegli come ricevere la tesi.", "consegna");
  if (c.laurea) {
    const d = new Date(c.laurea + "T12:00:00Z");
    esige(typeof c.laurea === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.laurea) && !Number.isNaN(+d) && d.toISOString().startsWith(c.laurea), "La data di laurea non è valida.", "laurea");
  }

  const esadecimale = /^#[0-9a-f]{6}$/i;
  let copertina, scritta;
  if (c.copertina_esatta) {
    esige(typeof c.copertina_esatta === "string" && esadecimale.test(c.copertina_esatta), "Il colore della copertina non è valido.", "copertina");
    copertina = { esatta: c.copertina_esatta.toUpperCase(), nome: "Colore esatto " + c.copertina_esatta.toUpperCase(), finitura: baseEsatta(dati).nome };
  } else {
    const trovata = dati.copertine.find((x) => x.codice === c.copertina && x.disponibile && materiale(dati, x.finitura));
    esige(trovata, "Questa copertina non è disponibile.", "copertina");
    copertina = { codice: trovata.codice, nome: trovata.nome, finitura: trovata.finitura };
  }
  if (c.scritta_esatta) {
    esige(typeof c.scritta_esatta === "string" && esadecimale.test(c.scritta_esatta), "Il colore della scritta non è valido.", "scritta");
    scritta = { esatta: c.scritta_esatta.toUpperCase(), nome: "Stampata " + c.scritta_esatta.toUpperCase() };
  } else {
    const trovata = dati.colori_testo.find((x) => x.nome === c.scritta);
    esige(trovata, "Scegli il colore della scritta.", "scritta");
    scritta = { nome: trovata.nome };
  }
  return { tipologia: materiale(dati, copertina.finitura).tipo ?? tipologia.id, copertina, scritta, decoro: c.decoro === true, note: testo(c.note, 500),
    ...(senzaPdf ? { senza_pdf: true } : {}), facciate, lati: c.lati, copie, consegna: consegna.id, laurea: c.laurea || null };
}

// Prezzi in centesimi, per non sommare numeri con la virgola.
export function prezzo(dati, conf) {
  const cent = (euro) => Math.round(euro * 100);
  const copertina = cent(dati.finiture.find((f) => f.nome === conf.copertina.finitura).prezzo);
  const stampa = conf.senza_pdf ? cent(dati.senza_pdf.prezzo) : cent(dati.stampa.find((s) => conf.facciate >= s.da && conf.facciate <= s.a).prezzo);
  // La cornice costa di più sulla prima copia: qui è la somma di tutto l'ordine.
  const decoro = conf.decoro ? cent(dati.decoro.prezzo) + cent(dati.decoro.prezzo_altre) * (conf.copie - 1) : 0;
  const esatto = conf.copertina.esatta || conf.scritta.esatta ? cent(dati.abbinamento.prezzo_hex) : 0;
  const consegna = cent(dati.consegna.find((c) => c.id === conf.consegna).prezzo);
  const copia = copertina + stampa + esatto;
  return { copertina, stampa, decoro, esatto, copia, consegna, totale: copia * conf.copie + decoro + consegna };
}

const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/;

// Cifra di controllo della partita IVA: ferma quasi tutti gli errori di battitura.
export function partitaIva(v) {
  if (!/^\d{11}$/.test(v)) return false;
  let somma = 0;
  for (let i = 0; i < 11; i++) {
    let n = Number(v[i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    somma += n;
  }
  return somma % 10 === 0;
}

export function cliente(dati, d, consegna) {
  esige(d && typeof d === "object", "Mancano i tuoi dati.");
  const esito = { nome: riga(d.nome, 100), email: riga(d.email, 200), telefono: riga(d.telefono, 30) };
  esige(esito.nome.length >= 2, "Scrivi nome e cognome.", "nome");
  esige(EMAIL.test(esito.email), "Controlla l'indirizzo email: ti serve per seguire l'ordine.", "email");
  // Facoltativo, ma se c'è deve essere un numero.
  esige(!esito.telefono || (/^\+?[\d\s./()-]+$/.test(esito.telefono) && esito.telefono.replace(/\D/g, "").length >= 6), "Controlla il numero di telefono.", "telefono");
  if (consegna === "corriere") {
    const i = d.indirizzo || {};
    esito.indirizzo = { via: riga(i.via, 150), cap: riga(i.cap, 10), citta: riga(i.citta, 80), provincia: riga(i.provincia, 40).toUpperCase() };
    esige(esito.indirizzo.via.length >= 4, "Scrivi via e numero civico.", "via");
    esige(/^\d{5}$/.test(esito.indirizzo.cap), "Il CAP ha 5 cifre.", "cap");
    esige(esito.indirizzo.citta.length >= 2, "Scrivi la città.", "citta");
    esige(Object.hasOwn(dati.province, esito.indirizzo.provincia), "Scegli la provincia.", "provincia");
  }
  if (d.fattura) {
    const f = d.fattura;
    const codice = riga(f.codice_fiscale, 40).replace(/\s/g, "").toUpperCase();
    const recapito = riga(f.recapito, 200);
    esito.fattura = { nome: riga(f.nome, 150), codice_fiscale: codice, recapito: EMAIL.test(recapito) ? recapito : recapito.toUpperCase(), indirizzo: riga(f.indirizzo, 250) };
    esige(esito.fattura.nome.length >= 2, "Per la fattura serve la ragione sociale o il nome.", "f-nome");
    esige(partitaIva(codice) || /^[A-Z0-9]{16}$/.test(codice), "Controlla la partita IVA o il codice fiscale.", "f-piva");
    esige(EMAIL.test(recapito) || /^[A-Z0-9]{6,7}$/i.test(recapito), "Scrivi il codice destinatario o la PEC.", "f-sdi");
    esige(esito.fattura.indirizzo.length >= 6, "Per la fattura serve l'indirizzo completo.", "f-indirizzo");
  }
  return esito;
}
