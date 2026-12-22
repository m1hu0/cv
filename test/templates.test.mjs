import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { ACCENTS, TEMPLATES, datesOf, drawFitted, languageText } from "../cv-templates.js";
import { TARGETS } from "../cv-langs.js";
const cv = (name, o = {}) => ({ version: 1, lang: "en", personal: { ro: { name, birth: "", nationality: "", phone: "", email: "", address: "" }, en: null, photo: null }, work: [], education: [], languages: { mother: "Română", foreign: [] }, driving: [], ...o });
globalThis.window = globalThis.self = globalThis;
vm.runInThisContext(fs.readFileSync(new URL("../lib/jspdf.umd.min.js", import.meta.url), "utf8"));
const { jsPDF } = globalThis.jspdf;
const font = (f) => fs.readFileSync(new URL("../fonts/" + f, import.meta.url)).toString("base64");
const F = [["OS", "normal", font("OpenSans-Regular.ttf")], ["OS", "bold", font("OpenSans-Bold.ttf")], ["PT", "normal", font("PTSerif-Regular.ttf")], ["PT", "bold", font("PTSerif-Bold.ttf")]];
// Ține minte fiecare text scris: pagina, locul și lățimea.
function recorder() {
  const doc = new jsPDF({ unit: "pt", format: "a4" }), out = [];
  for (const [n, w, d] of F) { doc.addFileToVFS(n + w, d); doc.addFont(n + w, n, w); }
  const text = doc.text;
  doc.text = function (s, x, y, o = {}) { const w = doc.getTextWidth(s); out.push({ s, y, size: doc.getFontSize(), page: doc.getCurrentPageInfo().pageNumber, x: o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x, w }); return text.call(this, s, x, y, o); };
  doc.out = out; return doc;
}
const long = "Coordinated the installation and maintenance of equipment in several locations, keeping strict quality standards and deadlines agreed with the client. ";
const entry = (i, lines = 6) => { const ro = { role: `Senior Maintenance Technician and Team Coordinator number ${i}`, employer: "Exemplu International Services Company Ltd", place: "Bristol, United Kingdom", subtitle: i % 3 ? "" : "Technical execution", lines: Array.from({ length: lines }, (_, k) => `${i}.${k} ` + long.repeat(1 + k % 2)) }; return { id: "" + i, ro, en: null, sm: 1, sy: 2024 - i, em: 12, ey: 2024 - i, current: i === 0 }; };
const big = cv("Maximilian-Alexandru Constantinescu-Exemplu", { work: Array.from({ length: 13 }, (_, i) => entry(i)), education: [entry(20, 0), entry(21, 1)],
  languages: { mother: "Română", foreign: ["Engleză", "Japoneză", "Germană"].map((name) => ({ name, listening: "B2", reading: "B1", production: "A2", interaction: "B1", writing: "" })) }, driving: ["AM", "B"] });
const P = { ...big.personal.ro, phone: "+40 700 111 222", email: "o.adresa.de.email.foarte.lunga.pentru.test@domeniu-exemplu.example.ro", address: "Bristol, United Kingdom", birth: "01/01/1980", nationality: "Romanian" };

for (const { id } of TEMPLATES.filter((t) => t.id !== "europass")) {
  test(`${id}: all text present, inside the page, no overlaps, readable order`, () => {
    let doc; doc = drawFitted(() => (doc = recorder()), big, P, id, "petrol");
    const o = doc.out;
    for (const t of o) assert.ok(t.x >= 15 && t.x + t.w <= 595.3 - 20 && t.y >= 20 && t.y + t.size <= 842 - 18, `${id} iese din pagină: ${JSON.stringify(t)}`);
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
      const a = o[i], b = o[j];
      if (a.page === b.page && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.size * .8 && b.y < a.y + a.size * .8) assert.fail(`${id} suprapunere: ${a.s} / ${b.s}`);
    }
    const all = o.map((t) => t.s).join(" ").replace(/\s+/g, " ");
    for (const e of [...big.work, ...big.education]) { assert.ok(all.includes(e.ro.role), e.ro.role); for (const l of e.ro.lines) assert.ok(all.includes(l.trim()), l); }
    assert.ok(all.replace(/ /g, "").includes(P.email));
    assert.ok(all.indexOf("number 0 ") < all.indexOf("number 1 ") && all.indexOf("Work experience") < all.indexOf("Education and training"));
    assert.match(all, /Japanese: listening B2, reading B1, spoken production A2, spoken interaction B1/);
  });
  test(`${id}: German, Greek and Hungarian stay inside the page`, () => {
    for (const lang of ["de", "el", "hu", "bg"]) {
      let doc; drawFitted(() => (doc = recorder()), { ...big, lang }, P, id, "petrol");
      for (const t of doc.out) assert.ok(t.x >= 15 && t.x + t.w <= 595.3 - 20, `${id}/${lang}: ${JSON.stringify(t)}`);
      assert.ok(doc.out.some((t) => t.s === TARGETS[lang].labels.work));
    }
  });
  test(`${id}: an almost empty CV and every accent work`, () => {
    for (const a of Object.keys(ACCENTS)) assert.equal(drawFitted(recorder, cv("Ana"), { name: "Ana" }, id, a).getNumberOfPages(), 1);
    assert.equal(drawFitted(recorder, cv(""), { name: "" }, id, "nu exista").getNumberOfPages(), 1);
  });
}
test("dates and language levels", () => {
  assert.equal(datesOf({ sm: 5, sy: 2019, current: true }), "May 2019 – Present");
  assert.equal(datesOf({ sm: 0, sy: 2008, em: 0, ey: 2011 }), "2008 – 2011");
  assert.equal(datesOf({ sm: 8, sy: 2020, em: 8, ey: 2020 }), "Aug 2020"); assert.equal(datesOf({}), "");
  const l = (v) => ({ name: "Engleză", listening: v, reading: v, production: v, interaction: v, writing: v });
  assert.equal(languageText(l("B2")), "English: B2"); assert.equal(languageText(l("")), "English");
  assert.equal(languageText({ ...l("B1"), listening: "B2" }), "English: listening B2, reading B1, speaking B1, writing B1");
});
