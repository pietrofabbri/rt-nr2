// Verifica della firma di un webhook Stripe, come descritta in https://docs.stripe.com/webhooks (verifica manuale).
// Contano solo le voci t e v1; le altre si ignorano. Il corpo va passato così com'è arrivato.

const TOLLERANZA = 300; // secondi, come le librerie ufficiali

async function hmac(segreto, testo) {
  const cod = new TextEncoder();
  const chiave = await crypto.subtle.importKey("raw", cod.encode(segreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", chiave, cod.encode(testo)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function uguali(a, b) {
  if (a.length !== b.length) return false;
  let diverso = 0;
  for (let i = 0; i < a.length; i++) diverso |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diverso === 0;
}

export async function firma(corpo, segreto, secondi) {
  return `t=${secondi},v1=${await hmac(segreto, `${secondi}.${corpo}`)}`;
}

export async function firmaValida(corpo, intestazione, segreto, adesso) {
  const voci = (intestazione || "").split(",").map((v) => { const i = v.indexOf("="); return [v.slice(0, i).trim(), v.slice(i + 1).trim()]; });
  const t = voci.find(([k]) => k === "t")?.[1];
  if (!segreto || !/^\d+$/.test(t || "")) return false;
  const attesa = await hmac(segreto, `${t}.${corpo}`);
  const trovata = voci.filter(([k, v]) => k === "v1" && uguali(v, attesa)).length > 0;
  return trovata && Math.abs(adesso.getTime() / 1000 - Number(t)) <= TOLLERANZA;
}
