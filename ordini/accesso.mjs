// Chi entra nel laboratorio. Cloudflare Access chiede email e codice, poi firma ogni richiesta:
// qui si controlla la firma, così un errore nella configurazione di Access lascia chiuso, non aperto.
// Senza squadra o applicazione configurate non entra nessuno.

const deBase64 = (t) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const leggi = (t) => JSON.parse(new TextDecoder().decode(deBase64(t)));
let chiavi = { squadra: null, scade: 0, lista: [] };

async function chiaveDi(kid, squadra, ora, fetcher) {
  const trova = () => chiavi.squadra === squadra && chiavi.lista.find((k) => k.kid === kid);
  if (chiavi.squadra !== squadra || chiavi.scade < ora || (!trova() && chiavi.scade < ora + 3540)) { // una chiave ignota si richiede al massimo una volta al minuto
    const r = await fetcher(`https://${squadra}/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error("chiavi di Access non disponibili: " + r.status);
    chiavi = { squadra, scade: ora + 3600, lista: (await r.json()).keys || [] };
  }
  return trova();
}

export async function entrato(richiesta, { squadra, applicazione, adesso, fetcher = fetch }) {
  const gettone = richiesta.headers.get("Cf-Access-Jwt-Assertion") || "";
  if (!squadra || !applicazione || !/^[\w-]+\.cloudflareaccess\.com$/.test(squadra)) return false;
  try {
    const [testa, corpo, firma, altro] = gettone.split(".");
    if (!firma || altro !== undefined) return false;
    const t = leggi(testa), c = leggi(corpo), ora = Math.floor(adesso().getTime() / 1000);
    if (t.alg !== "RS256" || !t.kid) return false;
    const jwk = await chiaveDi(t.kid, squadra, ora, fetcher);
    if (!jwk) return false;
    const chiave = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chiave, deBase64(firma), new TextEncoder().encode(`${testa}.${corpo}`)))) return false;
    return c.iss === `https://${squadra}` && [].concat(c.aud).includes(applicazione) && c.exp > ora && !(c.nbf > ora + 60);
  } catch (e) {
    console.error("accesso al laboratorio non verificato:", e?.message);
    return false;
  }
}
