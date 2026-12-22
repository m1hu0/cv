// Doar pentru probe pe calculator: servește site-ul și imită serverul, cu un CV inventat.
//   node test/mock-server.mjs   apoi  http://localhost:8787/#pair=proba-proba-proba-1   (PIN 123456)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const WWW = path.join(import.meta.dirname, ".."), PORT = 8787;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".css": "text/css",
  ".svg": "image/svg+xml", ".mp3": "audio/mpeg", ".woff2": "font/woff2" };

// Forma în care salva site-ul înainte de șabloane și limbi: fără design, lang, tr sau tkey.
const entry = (id, role, en, employer, o = {}) => {
  const ro = { role, employer, place: "Brașov, România", subtitle: "", lines: ["Montaj tablouri electrice", "Punere în funcțiune"] };
  return { id, sm: 3, sy: 2015, em: 6, ey: 2019, current: false, ro, sig: JSON.stringify(ro),
    en: { role: en, employer, place: "Brasov, Romania", subtitle: "", lines: ["Installed electrical panels.", "Commissioned systems."] }, ...o };
};
const person = { name: "Ion Exemplu", birth: "01/01/1970", nationality: "Română", phone: "(+40) 700 000 000", email: "ion@exemplu.example", address: "România" };
export const oldCv = () => ({
  version: 1,
  personal: { ro: person, en: { ...person, nationality: "Romanian", address: "Romania" }, sig: JSON.stringify(person), photo: null },
  work: [entry("w1", "Tehnician sisteme de securitate", "Security Systems Technician", "SC Exemplu SRL", { sm: 7, sy: 2019, em: 0, ey: 0, current: true }), entry("w2", "Electrician", "Electrician", "SC Alt Exemplu SRL")],
  education: [entry("e1", "Electrician în instalații energetice", "Power Installations Electrician", "Liceul Tehnologic Exemplu", { sm: 0, sy: 1988, em: 0, ey: 0 })],
  languages: { mother: "Română", foreign: [{ name: "Engleză", listening: "B1", reading: "B1", production: "A2", interaction: "A2", writing: "A2" }] },
  driving: ["B"],
});

const versions = [];                                   // { id, rev, createdAt, updatedAt, device, kind, data }
const add = (data, kind, device) => { const t = Date.now(), v = { id: versions.length + 1, rev: 1, createdAt: t, updatedAt: t, device, kind, data }; versions.push(v); return v; };
let latest = process.argv.includes("--gol") ? null : add(oldCv(), "import", "admin");
let failTranslate = "", expire = false, seen = [];
const payload = () => (latest ? { id: latest.id, rev: latest.rev, data: latest.data } : { id: null, data: null });

function save(data, basedOn, kind) {
  const fresh = basedOn ? latest && latest.id === basedOn.id && latest.rev === basedOn.rev : !latest;
  if (fresh && kind === "auto" && latest && latest.kind === "auto") { Object.assign(latest, { data, rev: latest.rev + 1, updatedAt: Date.now() }); return { id: latest.id, rev: latest.rev, latest: true }; }
  const v = add(data, kind, "Telefon");
  if (!fresh) return { id: v.id, rev: 1, latest: false, current: payload() };
  latest = v; return { id: v.id, rev: 1, latest: true };
}

function answer(method, p, b, auth) {
  if (p === "/mock") {                                 // comenzi pentru probe
    if ("fail" in b) failTranslate = b.fail;
    if (b.expire) expire = true;
    if (b.other) latest = add({ ...structuredClone(latest.data), ...b.other }, "manual", "Tabletă");   // salvare de pe alt dispozitiv
    const s = seen; seen = []; return [200, { seen: s, latest }];
  }
  if (p === "/pair") return b.pin === "123456" ? [200, { deviceId: "proba", contact: "" }] : [403, { error: "bad_pin", left: 4 }];
  if (p === "/challenge") return [200, { nonce: "n" }];
  if (p === "/login") return b.pin === "123456" ? [200, { session: "S" }] : [403, { error: "bad_pin", left: 3 }];
  if (auth !== "Bearer S" || expire) { expire = false; return [401, { error: "session" }]; }
  if (p === "/logout") return [200, {}];
  if (p === "/translate") {
    seen.push(b);
    if (failTranslate) return [503, { error: failTranslate }];
    const t = (v) => (v ? `[${b.to}] ${v}` : v);
    return [200, Object.fromEntries(Object.entries(b.input).map(([k, v]) => [k, Array.isArray(v) ? v.map(t) : t(v)]))];
  }
  if (p === "/cv") return [200, method === "GET" ? payload() : save(b.data, b.basedOn, b.kind)];
  if (p === "/versions") return [200, [...versions].reverse().map(({ data, ...v }) => ({ ...v, latest: v.id === latest.id }))];
  const m = p.match(/^\/versions\/(\d+)(\/restore)?$/), v = m && versions[m[1] - 1];
  if (!v) return [404, { error: "not_found" }];
  return [200, m[2] ? save(v.data, b.basedOn, "restore") : v];
}

http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (req.method === "POST" || /^\/(cv|versions)(\/|$)/.test(p)) {
    let s = "";
    req.on("data", (c) => { s += c; }).on("end", () => {
      const [st, o] = answer(req.method, p, s ? JSON.parse(s) : {}, req.headers.authorization);
      res.writeHead(st, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(o));
    });
    return;
  }
  const f = path.join(WWW, p === "/" ? "index.html" : path.normalize(p));
  if (!f.startsWith(WWW) || !TYPES[path.extname(f)] || !fs.existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(f)], "cache-control": "no-store" }).end(fs.readFileSync(f));
}).listen(PORT, "127.0.0.1", () => console.log("http://localhost:" + PORT));
