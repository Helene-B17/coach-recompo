// Reads a "Mes recettes Recompo" Markdown file (format: public/recettes-modele.md). No AI, no network.
// Returns plain data; main.js turns it into dishes (and fills missing values from the base foods).

const numFr = s => { const m = String(s ?? "").replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const clean = s => String(s ?? "").replace(/\*\*|__|`/g, "").trim();

const TYPE_WORDS = [[/petit[\s-]?d[ée]j|pdj|breakfast/i, "pdj"], [/plat|repas|principal|main/i, "repas"], [/entr[ée]e|starter/i, "entree"],
  [/dessert/i, "dessert"], [/go[uû]ter|en-?cas|snack/i, "gouter"], [/autre|other|sauce|accompagnement/i, "autre"]];
export function parseTypes(s) {
  const out = [];
  for (const part of String(s).split(/[,;/+]|\bet\b/)) { const t = TYPE_WORDS.find(([re]) => re.test(part)); if (t && !out.includes(t[1])) out.push(t[1]); }
  return out.slice(0, 2);
}

// "250 g", "20 cl", "1,5 l", "1 kg", "3 œufs (165 g)", "1 oignon (100 g)", "2 c. à soupe (30 g)"
export function parseQty(s) {
  const t = clean(s).toLowerCase().replace(",", ".");
  const paren = t.match(/\((\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l)\)/);
  const unitMul = { kg: 1000, g: 1, ml: 1, cl: 10, l: 1000 };
  if (paren) {
    const total = parseFloat(paren[1]) * unitMul[paren[2]], ml = /ml|cl|^l$/.test(paren[2]);
    const head = t.slice(0, paren.index).trim(), cm = head.match(/^(\d+(?:\.\d+)?|½|¼)\s*(.*)$/);
    const count = cm ? (cm[1] === "½" ? 0.5 : cm[1] === "¼" ? 0.25 : parseFloat(cm[1])) : 0;
    let n = cm ? cm[2].replace(/^(de |d')/, "").trim() : "";
    if (!ml && count > 0 && n && !/^(g|ml)$/.test(n)) {
      n = n.split(/\s+(de|d')\s+/)[0].trim();
      if (count > 1) n = n.replace(/aux$/, "au").replace(/([^s])s$/, "$1");
      return { amount: total, u: { n: n.slice(0, 30), g: Math.round(total / count * 10) / 10 } };
    }
    return { amount: total, ml };
  }
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l)(?![a-zà-ÿœ])/);
  if (m) return { amount: parseFloat(m[1]) * unitMul[m[2]], ml: /ml|cl|^l$/.test(m[2]) };
  return null;
}

// "- Ajout : 30 g de graines de courge (+9 g prot.) — croquant…" / "- Remplacement : crème → skyr (+6 g prot.) — …"
export function parseTip(line) {
  let t = clean(line.replace(/^\s*[-*•]\s*/, ""));
  if (!t) return null;
  let type = "astuce";
  const tm = t.match(/^(ajout|ajouter|remplacement|remplacer)\s*:\s*/i);
  if (tm) { type = /^aj/i.test(tm[1]) ? "ajout" : "remplacement"; t = t.slice(tm[0].length); }
  let pourquoi = "";
  const why = t.split(/\s+[—–]\s+|\s+-\s+/);
  if (why.length > 1) { pourquoi = why.slice(1).join(" — ").trim(); t = why[0]; }
  let gainP = 0;
  const g = t.match(/\(\s*\+?\s*(\d+(?:[.,]\d+)?)\s*g[^)]*\)/i);
  if (g) { gainP = numFr(g[1]); t = (t.slice(0, g.index) + t.slice(g.index + g[0].length)).trim(); }
  let avant = "", apres = t;
  if (type === "remplacement") { const p = t.split(/\s*(?:→|->|=>|par)\s*/); if (p.length > 1) { avant = p[0].trim(); apres = p.slice(1).join(" ").trim(); } }
  return { type: type === "astuce" ? "ajout" : type, avant: avant.slice(0, 120), apres: apres.slice(0, 160), pourquoi: pourquoi.slice(0, 200), gainP };
}

const COLS = [["name", /ingr|aliment|nom/i], ["qty", /quant|poids|qt/i], ["kcal", /kcal|calor/i], ["p", /prot/i], ["g", /gluc|carb/i], ["l", /lip|gras|fat/i], ["fv", /fruit|l[ée]g|f\s*&\s*l|fl\b/i]];
const cells = line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());

export function parseRecipes(text) {
  const lines = String(text).replace(/\r/g, "").split("\n"), out = [];
  let cur = null, mode = "info", cols = null;
  const finish = () => { if (cur && cur.rows.length) out.push(cur); };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = line.match(/^##\s+(.+?)\s*#*\s*$/);
    if (h && !/^###/.test(line)) {
      finish();
      const name = clean(h[1]);
      cur = /^consigne|^mode d'emploi|^instructions?/i.test(name) ? null : { name: name.slice(0, 120), serv: 1, portion: "", types: [], url: "", photo: "", tips: [], rows: [], warn: [] };
      mode = "info"; cols = null; continue;
    }
    if (!cur) continue;
    if (/^\s*\|/.test(line)) {
      const c = cells(line);
      if (c.every(x => /^:?-{2,}:?$/.test(x) || x === "")) continue; // separator row
      if (!cols) {
        const map = {};
        c.forEach((x, i) => { const k = COLS.find(([, re]) => re.test(x)); if (k && map[k[0]] == null) map[k[0]] = i; });
        if (map.name != null && map.qty != null) { cols = map; mode = "table"; continue; }
        cols = { name: 0, qty: 1, kcal: 2, p: 3, g: 4, l: 5, fv: 6 }; // no header: default order
      }
      const name = clean(c[cols.name]); if (!name) continue;
      const qtyText = clean(c[cols.qty]), q = parseQty(qtyText);
      const v = k => cols[k] != null ? numFr(c[cols[k]]) : NaN;
      const vals = ["kcal", "p", "g", "l"].every(k => !isNaN(v(k))) ? { kcal: v("kcal"), p: v("p"), g: v("g"), l: v("l"), fv: isNaN(v("fv")) ? null : v("fv") } : null;
      cur.rows.push({ name: name.slice(0, 80), qtyText, q, vals });
      if (!q) cur.warn.push(`quantité illisible pour « ${name} » (${qtyText || "vide"})`);
      mode = "table"; continue;
    }
    if (mode === "tips" && /^\s*[-*•]\s+\S/.test(line)) { const tp = parseTip(line); if (tp && cur.tips.length < 6) cur.tips.push(tp); continue; }
    const kv = line.match(/^\s*(?:[-*]\s*)?(?:\*\*)?([A-Za-zÀ-ÿ' .-]+?)(?:\*\*)?\s*:\s*(.*)$/);
    if (kv) {
      const key = kv[1].toLowerCase().trim(), val = clean(kv[2]);
      if (/^portions?|^parts?$|^nombre de parts/.test(key)) { const n = numFr(val); if (n > 0) cur.serv = Math.min(50, Math.round(n)); mode = "info"; continue; }
      if (/^une part|^portion$|^part$/.test(key)) { cur.portion = val.slice(0, 80); mode = "info"; continue; }
      if (/^types?$|^cat[ée]gorie/.test(key)) { cur.types = parseTypes(val); mode = "info"; continue; }
      if (/^lien|^source|^url/.test(key)) { cur.url = (val.match(/https?:\/\/\S+/) || [""])[0].replace(/[)>]+$/, ""); mode = "info"; continue; }
      if (/^photo|^image/.test(key)) { cur.photo = (val.match(/https:\/\/\S+/) || [""])[0].replace(/[)>]+$/, ""); mode = "info"; continue; }
      if (/^astuces?|^conseils?|^am[ée]lior/.test(key)) { mode = "tips"; if (val) { const tp = parseTip(val); if (tp) cur.tips.push(tp); } continue; }
      if (/^[ée]tapes?|^pr[ée]paration|^notes?/.test(key)) { mode = "skip"; continue; }
      continue;
    }
  }
  finish();
  return out;
}
