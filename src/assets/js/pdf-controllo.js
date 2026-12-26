// Controllo del PDF nel browser con pdf.js: facciate, formato, pagine bianche, frontespizio.
// Il file non lascia il dispositivo. pdf.js si carica solo quando serve.

const MAX_CONTROLLO_BIANCHE = 600;

async function caricaPdfjs() {
  const pdfjs = await import("../vendor/pdfjs/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.mjs", import.meta.url).href;
  return pdfjs;
}

async function eUnPdf(file) {
  const testa = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...testa) === "%PDF-";
}

function eA4(w, h) {
  const [a, b] = w < h ? [w, h] : [h, w];
  return Math.abs(a - 595) < 12 && Math.abs(b - 842) < 12;
}

// Una pagina è bianca se non ha testo e, ridotta a miniatura, quasi tutti i pixel sono chiari.
// Il controllo del testo evita di segnalare pagine quasi vuote ma volute, come una dedica.
async function paginaBianca(pagina, canvas) {
  const testo = await pagina.getTextContent();
  if (testo.items.some((it) => (it.str || "").trim())) return false;
  const vista = pagina.getViewport({ scale: 150 / pagina.getViewport({ scale: 1 }).width });
  canvas.width = Math.ceil(vista.width);
  canvas.height = Math.ceil(vista.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let scuri = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] + px[i + 1] + px[i + 2] < 690) scuri++;
  }
  return scuri / (px.length / 4) < 0.0005;
}

// Il frontespizio come maschera: resta quello che è scritto o disegnato, il bianco del foglio diventa trasparente.
// Sul libro dal vivo ci passa sotto la foto della lamina.
async function maschera(pagina) {
  const tela = document.createElement("canvas"), v = pagina.getViewport({ scale: 1 }), vista = pagina.getViewport({ scale: 1000 / v.width });
  tela.width = Math.round(vista.width);
  tela.height = Math.round(vista.height);
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, tela.width, tela.height);
  await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
  const img = ctx.getImageData(0, 0, tela.width, tela.height), px = img.data;
  let x0 = tela.width, x1 = 0, y0 = tela.height, y1 = 0;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] = Math.min(255, (255 - (px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11)) * 1.3);
    if (a < 40) continue;
    const x = (i / 4) % tela.width, y = Math.floor(i / 4 / tela.width);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 <= x0 || y1 <= y0) return ""; // pagina vuota: resta la scritta di esempio
  ctx.putImageData(img, 0, 0);
  // Come in bottega, lo scritto si centra nel piatto: via i margini del foglio, dentro quelli della copertina (620 × 880, qui al doppio).
  const w = x1 - x0 + 1, h = y1 - y0 + 1, spazio = { x: 180, y: 190, w: 950, h: 1390 };
  const scala = Math.min(spazio.w / w, spazio.h / h, 1.5), piatto = document.createElement("canvas");
  piatto.width = 1240;
  piatto.height = 1760;
  piatto.getContext("2d").drawImage(tela, x0, y0, w, h, spazio.x + (spazio.w - w * scala) / 2, spazio.y + (spazio.h - h * scala) / 2, w * scala, h * scala);
  return piatto.toDataURL("image/png");
}

async function analizza(file, avanzamento) {
  turno++; // le miniature del file di prima si fermano
  if (!file.size) return { errore: "vuoto" };
  if (!(await eUnPdf(file))) return { errore: "non-pdf" };
  let pdfjs, doc;
  try { pdfjs = await caricaPdfjs(); } catch { return { errore: "lettore" }; }
  try {
    doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  } catch (e) {
    return { errore: { PasswordException: "protetto", InvalidPDFException: "danneggiato" }[e && e.name] || "illeggibile" };
  }
  const n = doc.numPages;
  const esito = { facciate: n, nonA4: [], orizzontali: [], bianche: [], bianchiControllati: n <= MAX_CONTROLLO_BIANCHE, frontespizio: "" };

  const prima = await doc.getPage(1);
  const v = prima.getViewport({ scale: 1 });
  const fronte = document.getElementById("frontespizio");
  const scala = fronte.width / v.width;
  fronte.height = Math.round(v.height * scala);
  const ctx = fronte.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, fronte.width, fronte.height);
  await prima.render({ canvasContext: ctx, viewport: prima.getViewport({ scale: scala }) }).promise;
  esito.frontespizio = await maschera(prima);

  const tela = document.createElement("canvas");
  for (let i = 1; i <= n; i++) {
    const p = i === 1 ? prima : await doc.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    if (!eA4(vp.width, vp.height)) esito.nonA4.push(i);
    if (vp.width > vp.height) esito.orizzontali.push(i);
    if (esito.bianchiControllati && i > 1 && (await paginaBianca(p, tela))) esito.bianche.push(i);
    p.cleanup();
    if (avanzamento && (i % 10 === 0 || i === n)) avanzamento(i, n);
  }
  if (ultimo) ultimo.destroy();
  ultimo = doc;
  turno++;
  return esito;
}

// Sfoglia: miniature di tutte le pagine, una dopo l'altra, e conteggio delle pagine a colori.
let ultimo = null;
let turno = 0;
function aColori(ctx, w, h) {
  const px = ctx.getImageData(0, 0, w, h).data;
  let colorati = 0;
  for (let i = 0; i < px.length; i += 4) {
    const max = Math.max(px[i], px[i + 1], px[i + 2]), min = Math.min(px[i], px[i + 1], px[i + 2]);
    if (max - min > 45) colorati++;
  }
  return colorati / (px.length / 4) > 0.002;
}

async function sfoglia(contenitore, bianche, suPagina) {
  const mio = turno;
  const doc = ultimo;
  if (!doc) return 0;
  let colori = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    if (mio !== turno) return null;
    const p = await doc.getPage(i);
    const v = p.getViewport({ scale: 1 });
    const scala = 96 / v.width;
    const fig = document.createElement("figure");
    fig.className = "sfoglia__pagina" + (bianche.includes(i) ? " sfoglia__pagina--bianca" : "");
    const tela = document.createElement("canvas");
    tela.width = Math.round(v.width * scala);
    tela.height = Math.round(v.height * scala);
    const ctx = tela.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, tela.width, tela.height);
    await p.render({ canvasContext: ctx, viewport: p.getViewport({ scale: scala }) }).promise;
    p.cleanup();
    const colore = aColori(ctx, tela.width, tela.height);
    if (colore) { colori++; fig.classList.add("sfoglia__pagina--colori"); }
    const cap = document.createElement("figcaption");
    cap.textContent = i;
    fig.appendChild(tela);
    fig.appendChild(cap);
    contenitore.appendChild(fig);
    if (suPagina) suPagina(i, doc.numPages, colori);
  }
  return colori;
}

window.ControlloPDF = { analizza, sfoglia };
window.dispatchEvent(new Event("controllo-pdf-pronto"));
