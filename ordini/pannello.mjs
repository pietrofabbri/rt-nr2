// Pannello del laboratorio. Lo serve worker.mjs, solo a chi è entrato con Cloudflare Access.
// I dati dei clienti si scrivono sempre come testo, mai come HTML.

export const CSP_PANNELLO = "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const pagina = `<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Laboratorio | rilegaretesi</title>
<style>
:root{color-scheme:light}body{font:16px/1.45 system-ui,sans-serif;margin:0 auto;padding:1rem;max-width:60rem;color:#221d18;background:#faf8f4}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:2rem}
.strumenti{display:flex;flex-wrap:wrap;gap:.75rem;align-items:end}label{display:grid;gap:.2rem;font-size:.9rem}
input,button{font:inherit;min-height:44px;padding:.4rem .8rem;border:1px solid #8a7f73;border-radius:6px;background:#fff;color:inherit}
button{cursor:pointer}button.primo{background:#5b1a24;border-color:#5b1a24;color:#fff}button.no{border-color:#a3202c;color:#a3202c}
:focus-visible{outline:3px solid #1b5fae;outline-offset:2px}
article{background:#fff;border:1px solid #d9d1c5;border-radius:8px;padding:1rem;margin:.75rem 0}
article h3{margin:0 0 .4rem;font-size:1.05rem}article p{margin:.25rem 0;overflow-wrap:anywhere;white-space:pre-line}
.avviso{background:#fdecc8;border-left:4px solid #b56a00;padding:.4rem .6rem}.azioni{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem}
#messaggio:empty{display:none}
</style></head><body>
<h1>Laboratorio</h1>
<div class="strumenti">
<form id="cerca"><label>Numero d'ordine<input id="numero" inputmode="numeric" size="8"></label></form>
<label>Ordini pagati nel mese<input id="mese" type="month" placeholder="2027-01"></label><button id="scarica" type="button">Scarica il foglio</button>
<button id="ricarica" type="button">Aggiorna</button>
</div>
<p id="messaggio" class="avviso" role="status"></p>
<h2 id="titolo-ordini">Da fare, in ordine di laurea</h2><div id="ordini"></div>
<h2 id="titolo-altri">Non pagati, consegnati e annullati</h2><div id="altri"></div>
<script src="/laboratorio/pannello.js" defer></script></body></html>`;

// Le funzioni che girano nel browser. Scritte qui come funzione, così l'editor le controlla.
function nelBrowser() {
  const $ = (id) => document.getElementById(id);
  const crea = (nome, testo, classe) => { const e = document.createElement(nome); e.textContent = testo; if (classe) e.className = classe; return e; };
  const NOMI = { in_lavorazione: "Inizia la lavorazione", spedito: "Segna spedito", pronto: "Pronto per il ritiro", consegnato: "Consegnato", annullato: "Annulla" };
  const euro = (c) => (c / 100).toFixed(2).replace(".", ",") + " €";
  const giorno = (iso) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
  const dici = (t) => { $("messaggio").textContent = t || ""; };

  async function chiedi(via, opzioni) {
    const r = await fetch("/api/laboratorio/" + via, opzioni).catch(() => null);
    if (!r) throw new Error("La connessione non va, oppure l'accesso è scaduto. Ricarica la pagina.");
    const d = await r.json().catch(() => ({ errore: "Risposta non leggibile. Ricarica la pagina." }));
    if (!r.ok || d.errore) throw new Error(d.errore || "Qualcosa non ha funzionato.");
    return d;
  }

  function scheda(o) {
    const c = o.configurazione, chi = o.cliente, a = crea("article", ""), i = chi.indirizzo, f = chi.fattura;
    a.append(crea("h3", `Ordine ${o.numero} · ${o.nome_stato} · ${o.laurea ? "laurea " + giorno(o.laurea) : "laurea non indicata"}`));
    for (const e of o.eventi) if (e.tipo === "attenzione") a.append(crea("p", e.nota, "avviso"));
    a.append(crea("p", `${c.copie} × ${c.copertina.nome}${c.copertina.codice ? " (" + c.copertina.codice + ")" : ""}, scritta ${c.scritta.nome}${c.decoro ? ", con cornice" : ""}`));
    a.append(crea("p", `${c.senza_pdf ? "PDF per email" : c.facciate + " facciate"}, ${c.lati === "fronte" ? "solo fronte" : "fronte e retro"} · ${euro(o.totale_centesimi)}`));
    if (c.note) a.append(crea("p", "Richieste: " + c.note));
    a.append(crea("p", chi.nome ? [chi.nome, chi.email, chi.telefono].filter(Boolean).join(" · ") : "Dati del cliente cancellati"));
    a.append(crea("p", i ? `Corriere: ${i.via}, ${i.cap} ${i.citta} (${i.provincia})` : o.consegna === "ritiro" ? "Ritiro in bottega" : "Corriere"));
    if (o.tracking) a.append(crea("p", "Codice del pacco: " + o.tracking));
    if (f) a.append(crea("p", `Fattura: ${f.nome}, ${f.codice_fiscale}, ${f.recapito}, ${f.indirizzo}`));
    const azioni = crea("div", "", "azioni");
    if (o.pdf_caricato && !o.pdf_cancellato) {
      const b = crea("button", "Scarica il PDF");
      b.onclick = () => { location.href = `/api/laboratorio/ordini/${o.numero}/pdf`; };
      azioni.append(b);
      a.append(crea("p", "Il PDF si cancella il " + giorno(new Date(+new Date(o.pdf_caricato) + 30 * 86400000)) + "."));
    }
    for (const stato of o.prossimi) {
      const b = crea("button", NOMI[stato] || stato, stato === "annullato" ? "no" : "primo");
      b.onclick = async () => {
        let tracking;
        if (stato === "spedito" && !(tracking = prompt("Codice per seguire il pacco"))) return;
        if (["annullato", "consegnato", "pronto"].includes(stato) && !confirm(`Ordine ${o.numero}: ${NOMI[stato].toLowerCase()}?`)) return;
        azioni.querySelectorAll("button").forEach((x) => { x.disabled = true; });
        try {
          await chiedi(`ordini/${o.numero}/stato`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stato, tracking }) });
          dici("");
        } catch (e) { dici(e.message); }
        carica(true);
      };
      azioni.append(b);
    }
    a.append(azioni);
    return a;
  }

  function riempi(id, ordini, vuoto) { $(id).replaceChildren(...(ordini.length ? ordini.map(scheda) : [crea("p", vuoto)])); }
  async function carica(tieniMessaggio) {
    if (!tieniMessaggio) dici("");
    const numero = $("numero").value.trim();
    try {
      const d = await chiedi("ordini" + (numero ? "?numero=" + encodeURIComponent(numero) : ""));
      $("titolo-ordini").textContent = numero ? "Risultato" : "Da fare, in ordine di laurea";
      riempi("ordini", d.ordini, numero ? "Nessun ordine con questo numero." : "Niente da fare.");
      $("titolo-altri").hidden = $("altri").hidden = Boolean(numero);
      if (d.altri) riempi("altri", d.altri, "Nessuno.");
    } catch (e) { dici(e.message); }
  }
  $("cerca").addEventListener("submit", (e) => { e.preventDefault(); carica(); });
  $("ricarica").onclick = () => carica();
  $("scarica").onclick = () => {
    const mese = $("mese").value;
    if (!/^\d{4}-\d{2}$/.test(mese)) return dici("Scegli prima il mese. Se devi scriverlo, così: 2027-01.");
    location.href = "/api/laboratorio/ordini.csv?mese=" + mese;
  };
  carica();
}
export const programma = `(${nelBrowser})();`;
