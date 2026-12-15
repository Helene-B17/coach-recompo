// Pixel Watch (Google Health API), read only, straight from the browser.
// Google sign-in gives a token valid 1 hour; a new one needs a tap (the browser only opens Google's window after a tap).
const CLIENT_ID = "317685269562-jlcov7ksg5dd033hs45032r13nkutque.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";
const API = "https://health.googleapis.com/v4/users/me";
const TK = "nabooru-watch-token"; // kept apart from the app data: never in backups

let tok = null;
try { tok = JSON.parse(localStorage.getItem(TK) || "null"); } catch { tok = null; }
const keep = t => { tok = t; try { t ? localStorage.setItem(TK, JSON.stringify(t)) : localStorage.removeItem(TK); } catch { /* storage full */ } };
export const hasToken = () => !!tok && tok.exp > Date.now() + 60e3;
export const forget = () => keep(null);

let gisP = null, client = null, pending = null;
// Google's sign-in script, loaded once, before any tap needs it
export function loadGis() {
  if (!gisP) gisP = new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error("gis")); };
    document.head.append(s);
  });
  return gisP;
}
export const gisReady = () => !!window.google?.accounts?.oauth2;

// must be called right inside a tap (no await before it), or the browser blocks Google's window
export function connect(again) {
  if (!gisReady()) return Promise.reject(new Error("notready"));
  client ||= google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: r => { const p = pending; pending = null; if (!p) return; if (r.error || !r.access_token) return p.rej(new Error(r.error || "refused")); keep({ t: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 }); p.res(); },
    error_callback: e => { const p = pending; pending = null; p?.rej(new Error(e?.type || "closed")); },
  });
  return new Promise((res, rej) => { pending = { res, rej }; client.requestAccessToken({ prompt: again ? "" : "consent" }); });
}
export function revoke() { const t = tok?.t; forget(); try { if (t && gisReady()) google.accounts.oauth2.revoke(t, () => {}); } catch { /* already gone */ } }

async function call(path, body) {
  if (!hasToken()) throw Object.assign(new Error("expired"), { code: "expired" });
  const r = await fetch(API + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + tok.t, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { forget(); throw Object.assign(new Error("expired"), { code: "expired" }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || "HTTP " + r.status), { code: /NOT_LINKED/.test(JSON.stringify(j)) ? "notlinked" : "http" });
  return j;
}

// workouts that start between two local days ("2026-12-13"), end day excluded
export async function exercises(fromKey, toKey) {
  const f = `exercise.interval.civil_start_time >= "${fromKey}T00:00:00" AND exercise.interval.civil_start_time < "${toKey}T00:00:00"`;
  const out = []; let page = "";
  for (let i = 0; i < 10; i++) {
    const j = await call("/dataTypes/exercise/dataPoints?filter=" + encodeURIComponent(f) + (page ? "&pageToken=" + encodeURIComponent(page) : ""));
    for (const p of j.dataPoints || []) {
      const x = p.exercise; if (!x?.interval) continue;
      const st = Date.parse(x.interval.startTime), en = Date.parse(x.interval.endTime), off = parseFloat(x.interval.startUtcOffset) || 0;
      const loc = new Date(st + off * 1000), pad = n => String(n).padStart(2, "0");
      out.push({
        wid: String(p.name || p.dataPointName || "").split("/").pop() || String(st),
        day: `${loc.getUTCFullYear()}-${pad(loc.getUTCMonth() + 1)}-${pad(loc.getUTCDate())}`,
        start: st, end: en, type: x.exerciseType || "", name: x.displayName || "",
        min: Math.max(1, Math.round((parseFloat(x.activeDuration) || (en - st) / 1000) / 60)),
        kcal: Math.round(Number(x.metricsSummary?.caloriesKcal) || 0),
      });
    }
    page = j.nextPageToken; if (!page) break;
  }
  return out;
}
// total calories (rest included) and steps between two moments
export async function dayTotals(from, to) {
  const body = { range: { startTime: new Date(from).toISOString(), endTime: new Date(to).toISOString() }, windowSize: Math.max(60, Math.floor((to - from) / 1000)) + "s" };
  const sum = (j, f) => (j.rollupDataPoints || []).reduce((a, p) => a + (Number(f(p)) || 0), 0);
  const [c, s] = await Promise.all([call("/dataTypes/total-calories/dataPoints:rollUp", body), call("/dataTypes/steps/dataPoints:rollUp", body)]);
  return { kcal: Math.round(sum(c, p => p.totalCalories?.kcalSum)), steps: Math.round(sum(s, p => p.steps?.countSum)) };
}
// steps by 5-minute windows between two moments: [{ t (window start, ms), n }], windows with no data left out
export async function stepWindows(from, to) {
  const body = { range: { startTime: new Date(from).toISOString(), endTime: new Date(to).toISOString() }, windowSize: "300s", pageSize: 2000 };
  const out = []; let page = "";
  for (let i = 0; i < 5; i++) {
    const j = await call("/dataTypes/steps/dataPoints:rollUp", page ? { ...body, pageToken: page } : body);
    for (const p of j.rollupDataPoints || []) { const n = Number(p.steps?.countSum) || 0, t = Date.parse(p.startTime); if (n > 0 && t) out.push({ t, n }); }
    page = j.nextPageToken; if (!page) break;
  }
  return out.sort((a, b) => a.t - b.t);
}
