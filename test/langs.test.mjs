import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TARGETS, labelsOf, languageName, monthYear, withLang } from "../cv-langs.js";
import { LANGS, isTranslated, pdfText, sig } from "../cv-model.js";
import { languageText, datesOf } from "../cv-templates.js";
const cv = (name, o = {}) => ({ version: 1, lang: "en", personal: { ro: { name, birth: "", nationality: "", phone: "", email: "", address: "" }, en: null, photo: null }, work: [], education: [], languages: { mother: "Română", foreign: [] }, driving: [], ...o });

// Literele pe care le știe un font.
function chars(file) {
  const b = fs.readFileSync(new URL("../fonts/" + file, import.meta.url)), out = new Set();
  let o = 0; for (let i = 0; i < b.readUInt16BE(4); i++) if (b.toString("latin1", 12 + i * 16, 16 + i * 16) === "cmap") o = b.readUInt32BE(20 + i * 16);
  for (let i = 0; i < b.readUInt16BE(o + 2); i++) {
    const p = o + b.readUInt32BE(o + 8 + i * 8), n = b.readUInt16BE(p + 6) / 2;
    if (b.readUInt16BE(p) === 4) for (let k = 0; k < n; k++) for (let c = b.readUInt16BE(p + 16 + n * 2 + k * 2); c <= b.readUInt16BE(p + 14 + k * 2) && c < 65535; c++) out.add(c);
  }
  return out;
}
const OS = ["OpenSans-Regular.ttf", "OpenSans-Bold.ttf"].map(chars), PT = ["PTSerif-Regular.ttf", "PTSerif-Bold.ttf"].map(chars);

test("every language: complete labels, dates and language names, all drawable", () => {
  assert.equal(Object.keys(TARGETS).length, 31);
  for (const { code, name, labels } of Object.values(TARGETS)) {
    assert.ok(Object.hasOwn(LANGS, name), name);
    assert.ok(Object.values(labels).every((v) => v && v === v.trim()), code);
    const dates = Array.from({ length: 12 }, (_, m) => monthYear(m + 1, 2020, code));
    assert.equal(new Set(dates).size, 12, code); assert.ok(dates.every((d) => d.includes("2020")));
    const names = Object.keys(LANGS).map((n) => languageName(n, code));
    assert.equal(new Set(names).size, names.length, code + " " + names);
    const all = [...Object.values(labels), ...dates, ...names].join("");
    for (const f of [...OS, ...(["el", "vi"].includes(code) ? [] : PT)]) for (const ch of all) assert.ok(f.has(ch.codePointAt(0)), `${code}: ${ch}`);
  }
});
test("the server offers the same languages", () => {
  const src = fs.readFileSync(new URL("../worker/src/translate.js", import.meta.url), "utf8").split("const TARGETS = {")[1].split("};")[0];
  assert.deepEqual([...src.matchAll(/\b([a-z]{2}): "/g)].map((m) => m[1]).sort(), Object.keys(TARGETS).filter((c) => c !== "ro").sort());   // CV-ul e scris în română: nu se traduce
});
test("names and dates read naturally", () => {
  assert.equal(languageName("Engleză", "de"), "Englisch"); assert.equal(languageName("Norvegiană", "fr"), "Norvégien"); assert.equal(languageName("Engleză", "ro"), "Engleză");
  assert.equal(languageName("Limba mea", "de"), "Limba mea");
  assert.equal(datesOf({ sm: 5, sy: 2019, current: true }, "de"), "Mai 2019 – heute"); assert.equal(monthYear(5, 2019, "lt"), "05/2019"); assert.equal(monthYear(5, 2019, "hu"), "2019. máj.");
  assert.equal(languageText({ name: "Engleză", listening: "B2", reading: "B2", production: "B2", interaction: "B2", writing: "B2" }, "fr"), "Anglais: B2");
  assert.equal(labelsOf({ lang: "constructor" }), TARGETS.en.labels);
});

const ro = { role: "Bucătar", employer: "X", place: "", subtitle: "", lines: [] }, en = { ...ro, role: "Cook" }, de = { ...ro, role: "Koch" };
const one = () => { const c = cv("Ana", { work: [{ id: "a", sm: 0, sy: 2020, em: 0, ey: 0, current: true, ro, en, sig: sig(ro) }] }); return c; };
test("switching language keeps both translations and never shows an old one", () => {
  let c = withLang(one(), "de");
  assert.equal(c.work[0].en, null); assert.equal(isTranslated(c.work[0], "de"), false); assert.equal(pdfText(c.work[0], "de").role, "Bucătar");
  c.work[0].en = de; c.work[0].sig = sig(ro);
  c = withLang(c, "en"); assert.equal(pdfText(c.work[0], "en").role, "Cook");
  c.work[0].ro = { ...ro, role: "Bucătar șef" };
  c = withLang(c, "de"); assert.equal(isTranslated(c.work[0], "de"), false); assert.equal(pdfText(c.work[0], "de").role, "Bucătar șef");
  c = withLang(c, "ro"); assert.equal(isTranslated(c.work[0], "ro"), true); assert.equal(pdfText(c.work[0], "ro").role, "Bucătar șef");
  assert.equal(c.work[0].tr.de.en.role, "Koch");
});
