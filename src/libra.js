// Runtastic Libra (same protocol as Beurer BF700/800): Web Bluetooth, one GATT characteristic for writes and notifications.
// Protocol as documented by the openScale project (BeurerSanitasHandler).
const SVC = 0xffe0, CHR = 0xffe1, S7 = 0xf7;

export const libraSupported = () => typeof navigator !== "undefined" && !!navigator.bluetooth;

export class LibraError extends Error { constructor(code, step = 0) { super(code); this.code = code; this.step = step; } }
export const LIBRA_STEPS = 6; // 1 connexion, 2 init, 3 statut, 4 profil, 5 lancement, 6 pesée

const hex = (d, o) => [...d.slice(o, o + 8)].map(b => b.toString(16).padStart(2, "0")).join("");
const uidBytes = h => h.match(/../g).map(x => parseInt(x, 16));
const u16 = (d, o) => (d[o] << 8) | d[o + 1];
const r1 = v => Math.round(v * 10) / 10;

// user: { sex: "h"|"f", age, h (cm), act: 1..5 }; uid: the scale profile Nabooru made last time (hex), if any.
// onState(state, info): "pick" | "connect" | "step" | "live" ({ kg, stable }).
// Resolves { uid, kg, fat, water, muscle, bone } (body values 0 when the scale couldn't measure them).
export async function weighLibra({ uid, user, onState = () => {}, signal }) {
  onState("pick");
  let dev;
  try {
    dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "RT-Libra" }, { namePrefix: "Libra" }], optionalServices: [SVC] });
  } catch (e) { throw new LibraError(e.name === "NotFoundError" ? "cancel" : "bt"); }
  if (signal?.aborted) throw new LibraError("abort");
  onState("connect");
  let gatt, step = 1;
  try { gatt = await dev.gatt.connect(); } catch { throw new LibraError("connect", 1); }
  try {
    const ch = await (await gatt.getPrimaryService(SVC)).getCharacteristic(CHR);
    const q = []; let wake = null;
    ch.addEventListener("characteristicvaluechanged", e => { const v = e.target.value; q.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()); wake?.(); });
    dev.addEventListener("gattserverdisconnected", () => wake?.());
    await ch.startNotifications();
    const write = bytes => ch.writeValueWithResponse(new Uint8Array(bytes));
    // next notification, or throw after `ms`
    const take = ms => new Promise((res, rej) => {
      const t = setTimeout(() => { wake = null; rej(new LibraError("timeout")); }, ms);
      const go = () => {
        if (signal?.aborted) { clearTimeout(t); wake = null; return rej(new LibraError("abort")); }
        if (q.length) { clearTimeout(t); wake = null; return res(q.shift()); }
        if (!gatt.connected) { clearTimeout(t); wake = null; return rej(new LibraError("lost")); }
      };
      wake = go; signal?.addEventListener("abort", go, { once: true }); go();
    });
    const until = async (pred, ms = 8000) => { const end = Date.now() + ms; for (;;) { const d = await take(Math.max(1, end - Date.now())); if (await pred(d)) return d; } };
    const isAck = c => d => d[0] === S7 && d[1] === 0xf0 && d[2] === c;
    const ack = d => write([S7, 0xf1, d[1], d[2], d[3]]);

    // init, clock, status, unit = kg
    step = 2;
    await write([0xf6, 0x01]); await until(d => d[0] === 0xf6);
    step = 3;
    const t = Math.floor(Date.now() / 1000);
    await write([0xf9, (t >>> 24) & 255, (t >>> 16) & 255, (t >>> 8) & 255, t & 255]);
    await write([S7, 0x4f, 0, 0, 0, 0, 0, 0, 0, 0]);
    const st = await until(isAck(0x4f));
    if (st[7] !== 1) { await write([S7, 0x4d, 1]); await until(isAck(0x4d)); }

    // profiles stored on the scale
    step = 4;
    await write([S7, 0x33]);
    const users = []; let count = -1;
    await until(async d => {
      if (d[0] === S7 && d[1] === 0x34) { users.push(hex(d, 4)); await ack(d); }
      else if (isAck(0x33)(d)) count = d[4];
      return count >= 0 && users.length >= count;
    });

    // Nabooru's own profile: reuse it, or add it (the scale needs sex, age and height for body fat)
    let id = uid && users.includes(uid) ? uid : null;
    if (!id) {
      const max = users.reduce((m, u) => { const v = BigInt("0x" + u); return v > m ? v : m; }, 99n);
      id = (max + 1n).toString(16).padStart(16, "0");
      const year = new Date().getFullYear() - user.age;
      await write([S7, 0x31, ...uidBytes(id), 0x4e, 0x41, 0x42, year - 1900, 0, 1, user.h, (user.sex === "h" ? 0x80 : 0) | user.act]); // "NAB", born Jan 1
      const a = await until(isAck(0x31));
      if (a[3] !== 0) throw new LibraError("full");
    }
    await write([S7, 0x36, ...uidBytes(id)]); await until(isAck(0x36));
    step = 5;
    await write([S7, 0x40, ...uidBytes(id)]);
    const m = await until(isAck(0x40));
    if (m[3] !== 0) throw new LibraError("measure");
    onState("step"); step = 6;

    // live weight (0x58), then the full record (0x59, in parts: part 1 = user id, the next ones = data)
    let kg = 0, stableAt = 0, buf = [];
    const end = Date.now() + 90000;
    for (;;) {
      const left = stableAt ? Math.min(stableAt + 15000, end) - Date.now() : end - Date.now();
      let d;
      try { d = await take(Math.max(1, left)); }
      catch (e) { if (e.code === "timeout" && kg) return { uid: id, kg, fat: 0, water: 0, muscle: 0, bone: 0 }; throw e; }
      if (d[0] !== S7) continue;
      if (d[1] === 0x58) {
        const w = r1(u16(d, 3) * 0.05), stable = d[2] === 0;
        onState("live", { kg: w, stable });
        if (stable && w >= 20) { kg = w; stableAt ||= Date.now(); }
      } else if (d[1] === 0x59) {
        await ack(d);
        const n = d[2], cur = d[3];
        if (cur <= 1) buf = []; else buf.push(...d.slice(4));
        if (cur === n && buf.length >= 16) {
          const w = r1(u16(buf, 4) * 0.05), ok = w >= 20 && w <= 300;
          return {
            uid: id, kg: ok ? w : kg,
            fat: ok ? r1(u16(buf, 8) / 10) : 0, water: ok ? r1(u16(buf, 10) / 10) : 0,
            muscle: ok ? r1(u16(buf, 12) / 10) : 0, bone: ok ? r1(u16(buf, 14) * 0.05) : 0,
          };
        }
      }
    }
  } catch (e) {
    const err = e instanceof LibraError ? e : new LibraError(gatt.connected ? "bt" : "lost");
    err.step ||= step; throw err;
  } finally {
    try { gatt.disconnect(); } catch { /* already gone */ }
  }
}
