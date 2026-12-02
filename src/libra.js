// Runtastic Libra (same protocol as Beurer BF700/800): Web Bluetooth, one GATT characteristic for writes and notifications.
// Protocol as documented by the openScale project (BeurerSanitasHandler and its "Beurer Sanitas" wiki page).
const SVC = 0xffe0, CHR = 0xffe1, S7 = 0xf7;
export const NAB = "NAB"; // name of Nabooru's profile on the scale

export const libraSupported = () => typeof navigator !== "undefined" && !!navigator.bluetooth;

export class LibraError extends Error { constructor(code, step = 0) { super(code); this.code = code; this.step = step; } }
export const LIBRA_STEPS = 6; // 1 connexion, 2 init, 3 statut, 4 profil, 5 lancement, 6 pesée

const hex = (d, o) => [...d.slice(o, o + 8)].map(b => b.toString(16).padStart(2, "0")).join("");
const uidBytes = h => h.match(/../g).map(x => parseInt(x, 16));
const str3 = (d, o) => String.fromCharCode(...d.slice(o, o + 3).filter(b => b > 0)).trim();
const u16 = (d, o) => (d[o] << 8) | d[o + 1];
const r1 = v => Math.round(v * 10) / 10;

// Picks the scale, connects and runs the init (clock, kg). Returns a session; call close() when done.
// onState: "pick" | "connect".
export async function openLibra({ onState = () => {}, signal } = {}) {
  onState("pick");
  let dev;
  try {
    dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "RT-Libra" }, { namePrefix: "Libra" }], optionalServices: [SVC] });
  } catch (e) { throw new LibraError(e.name === "NotFoundError" ? "cancel" : "bt"); }
  if (signal?.aborted) throw new LibraError("abort");
  onState("connect");
  let gatt;
  try { gatt = await dev.gatt.connect(); } catch { throw new LibraError("connect", 1); }
  const close = () => { try { gatt.disconnect(); } catch { /* already gone */ } };
  const ses = { step: 1, close, get connected() { return gatt.connected; } };
  // every call goes through `run`: a failure closes the link and says at which step it happened
  const run = async (step, fn) => {
    ses.step = step;
    try { return await fn(); }
    catch (e) { const err = e instanceof LibraError ? e : new LibraError(gatt.connected ? "bt" : "lost"); err.step ||= ses.step; close(); throw err; }
  };
  const q = []; let wake = null, ch;
  const take = ms => new Promise((res, rej) => {
    const t = setTimeout(() => { wake = null; rej(new LibraError("timeout")); }, ms);
    const go = () => {
      if (signal?.aborted) { clearTimeout(t); wake = null; return rej(new LibraError("abort")); }
      if (q.length) { clearTimeout(t); wake = null; return res(q.shift()); }
      if (!gatt.connected) { clearTimeout(t); wake = null; return rej(new LibraError("lost")); }
    };
    wake = go; signal?.addEventListener("abort", go, { once: true }); go();
  });
  const write = bytes => ch.writeValueWithResponse(new Uint8Array(bytes));
  const until = async (pred, ms = 8000) => { const end = Date.now() + ms; for (;;) { const d = await take(Math.max(1, end - Date.now())); if (await pred(d)) return d; } };
  const isAck = c => d => d[0] === S7 && d[1] === 0xf0 && d[2] === c;
  const ack = d => write([S7, 0xf1, d[1], d[2], d[3]]);

  await run(1, async () => {
    ch = await (await gatt.getPrimaryService(SVC)).getCharacteristic(CHR);
    ch.addEventListener("characteristicvaluechanged", e => { const v = e.target.value; q.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice()); wake?.(); });
    dev.addEventListener("gattserverdisconnected", () => wake?.());
    await ch.startNotifications();
  });
  await run(2, async () => { await write([0xf6, 0x01]); await until(d => d[0] === 0xf6); });
  await run(3, async () => {
    const t = Math.floor(Date.now() / 1000);
    await write([0xf9, (t >>> 24) & 255, (t >>> 16) & 255, (t >>> 8) & 255, t & 255]);
    await write([S7, 0x4f, 0, 0, 0, 0, 0, 0, 0, 0]);
    const st = await until(isAck(0x4f));
    if (st[7] !== 1) { await write([S7, 0x4d, 1]); await until(isAck(0x4d)); }
  });

  // profiles on the scale: [{ uid, name, year }], plus how many it can hold
  ses.list = () => run(4, async () => {
    await write([S7, 0x33]);
    const users = []; let count = -1, max = 0;
    await until(async d => {
      if (d[0] === S7 && d[1] === 0x34) { users.push({ uid: hex(d, 4), name: str3(d, 12), year: 1900 + d[15] }); await ack(d); }
      else if (isAck(0x33)(d)) { count = d[4]; max = d[5]; }
      return count >= 0 && users.length >= count;
    });
    return { users, max };
  });
  ses.remove = uid => run(4, async () => {
    await write([S7, 0x32, ...uidBytes(uid)]);
    const a = await until(isAck(0x32));
    if (a[3] !== 0) throw new LibraError("delete");
  });
  // add Nabooru's profile (the scale needs sex, age and height for body fat); 01 full, 02 id taken, 03 name used
  ses.add = (users, user) => run(4, async () => {
    let id = users.reduce((m, u) => { const v = BigInt("0x" + u.uid); return v > m ? v : m; }, 99n);
    const year = new Date().getFullYear() - user.age;
    for (let i = 0; i < 3; i++) {
      id += 1n; const uid = id.toString(16).padStart(16, "0");
      await write([S7, 0x31, ...uidBytes(uid), ...[...NAB].map(c => c.charCodeAt(0)), year - 1900, 0, 1, user.h, (user.sex === "h" ? 0x80 : 0) | user.act]); // born Jan 1
      const s = (await until(isAck(0x31)))[3];
      if (s === 0) return uid;
      if (s !== 2) throw new LibraError(s === 1 ? "full" : s === 3 ? "name" : "add");
    }
    throw new LibraError("add");
  });
  // one weighing for this profile. onState: "step" | "live" ({ kg, stable }).
  // Resolves { kg, fat, water, muscle, bone } (body values 0 when the scale couldn't measure them).
  ses.measure = (uid, onLive = () => {}) => run(5, async () => {
    await write([S7, 0x36, ...uidBytes(uid)]); await until(isAck(0x36));
    await write([S7, 0x40, ...uidBytes(uid)]);
    if ((await until(isAck(0x40)))[3] !== 0) throw new LibraError("measure");
    onLive("step"); ses.step = 6;
    // live weight (0x58, acked), then the full record (0x59, in parts: part 1 = user id, the next ones = data)
    let kg = 0, stableAt = 0, buf = [];
    const end = Date.now() + 90000;
    for (;;) {
      const left = stableAt ? Math.min(stableAt + 15000, end) - Date.now() : end - Date.now();
      let d;
      try { d = await take(Math.max(1, left)); }
      catch (e) { if (e.code === "timeout" && kg) return { kg, fat: 0, water: 0, muscle: 0, bone: 0 }; throw e; }
      if (d[0] !== S7) continue;
      if (d[1] === 0x58) {
        await ack(d);
        const w = r1(u16(d, 3) * 0.05), stable = d[2] === 0;
        onLive("live", { kg: w, stable });
        if (stable && w >= 20) { kg = w; stableAt ||= Date.now(); }
      } else if (d[1] === 0x59) {
        await ack(d);
        const n = d[2], cur = d[3];
        if (cur <= 1) buf = []; else buf.push(...d.slice(4));
        if (cur === n && buf.length >= 16) {
          const w = r1(u16(buf, 4) * 0.05), ok = w >= 20 && w <= 300;
          return {
            kg: ok ? w : kg,
            fat: ok ? r1(u16(buf, 8) / 10) : 0, water: ok ? r1(u16(buf, 10) / 10) : 0,
            muscle: ok ? r1(u16(buf, 12) / 10) : 0, bone: ok ? r1(u16(buf, 14) * 0.05) : 0,
          };
        }
      }
    }
  });
  return ses;
}

// Whole weighing: connect, find or add Nabooru's profile, weigh. onState(state, info) as above, plus "uid" (info = uid) as soon as it is known.
export async function weighLibra({ uid, user, onState = () => {}, signal }) {
  const ses = await openLibra({ onState, signal });
  try {
    const { users } = await ses.list();
    // the id Nabooru saved, else a profile already named NAB (e.g. made by an attempt that was cut off), else a new one
    let id = users.find(u => u.uid === uid)?.uid || users.find(u => u.name.toUpperCase() === NAB)?.uid;
    if (!id) id = await ses.add(users, user);
    onState("uid", id);
    const r = await ses.measure(id, onState);
    return { uid: id, ...r };
  } finally { ses.close(); }
}
