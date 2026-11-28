// Live barcode scanning (Chrome Android's built-in BarcodeDetector)
// and product lookup in the Open Food Facts database.

export const canScanLive = () => "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

export async function startScanner(video, onCode) {
  // eslint-disable-next-line no-undef
  const detector = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  await video.play();
  let stopped = false, last = "", hits = 0;
  const loop = async () => {
    if (stopped) return;
    try {
      const codes = await detector.detect(video);
      const v = codes[0]?.rawValue;
      // require two identical reads in a row to avoid misreads
      if (v) { hits = v === last ? hits + 1 : 1; last = v; if (hits >= 2) { stop(); onCode(v); return; } }
    } catch (e) { /* frame not ready */ }
    setTimeout(loop, 120);
  };
  const stop = () => { if (stopped) return; stopped = true; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  loop();
  const track = stream.getVideoTracks()[0];
  const torch = !!track.getCapabilities?.().torch;
  return { stop, torch, setTorch: on => track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}) };
}

const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };

export async function lookupBarcode(code) {
  const clean = String(code).replace(/\D/g, "");
  if (clean.length < 8) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${clean}.json?fields=product_name,product_name_fr,generic_name_fr,brands,nutriments,serving_quantity,quantity`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("off_" + res.status);
  const j = await res.json();
  if (j.status !== 1 || !j.product) return null;
  const p = j.product, n = p.nutriments || {};
  let kcal = num(n["energy-kcal_100g"]);
  if (!kcal && n["energy_100g"]) kcal = num(n["energy_100g"]) / 4.184; // kJ → kcal
  const name = [p.product_name_fr || p.product_name || p.generic_name_fr, (p.brands || "").split(",")[0].trim()].filter(Boolean).join(" · ");
  return {
    ean: clean,
    name: name || "Produit " + clean,
    kcal, p: num(n.proteins_100g), g: num(n.carbohydrates_100g), l: num(n.fat_100g),
    portion: Math.round(num(p.serving_quantity)) || 100,
    complete: !!kcal && n.proteins_100g != null,
    source: "off",
  };
}
