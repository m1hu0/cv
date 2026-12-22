import { test } from "node:test";
import assert from "node:assert/strict";
import { entryCore, reapplyEdits } from "../cv-merge.js";
import { withLang } from "../cv-langs.js";
import { sig } from "../cv-model.js";

const clone = (o) => JSON.parse(JSON.stringify(o));
const ro = (role) => ({ role, employer: "X", place: "", subtitle: "", lines: [] });
const entry = (id, role, en) => ({ id, sm: 0, sy: 2020, em: 0, ey: 0, current: false, ro: ro(role), en: en ? ro(en) : null, sig: en && sig(ro(role)) });
const person = { name: "Ana", birth: "", nationality: "Română", phone: "1", email: "", address: "" };
const cv = () => clone({ lang: "en", personal: { ro: person, en: null, photo: null }, work: [entry("a", "Bucătar", "Cook"), entry("b", "Ospătar", "Waiter")], education: [],
  languages: { mother: "Română", foreign: [] }, driving: [], design: { template: "europass", accent: "petrol", photo: true, details: true } });
const german = (c) => { c = withLang(c, "de"); for (const e of c.work) { e.en = ro("DE " + e.ro.role); e.sig = sig(e.ro); } return clone(c); };

test("nothing changed here: the other device's CV stays as it is", () => {
  const t = cv(); t.work[0].ro.role = "Bucătar șef";
  const r = reapplyEdits(cv(), cv(), t);
  assert.equal(r.n, 0); assert.equal(r.cv.work[0].ro.role, "Bucătar șef");
});

test("edits, additions, deletions and design made here are kept", () => {
  const mine = cv(), t = cv();
  mine.work[0].ro.role = "Bucătar șef"; mine.work.splice(1, 1); mine.work.push(entry("c", "Șofer")); mine.design.template = "clar"; mine.driving = ["B"];
  t.personal.ro.phone = "2";
  const r = reapplyEdits(cv(), mine, t);
  assert.deepEqual(r.cv.work.map((e) => e.ro.role), ["Bucătar șef", "Șofer"]);
  assert.equal(r.cv.design.template, "clar"); assert.deepEqual(r.cv.driving, ["B"]); assert.equal(r.cv.personal.ro.phone, "2");
});

test("language changed and translated here does not undo text changed there", () => {
  const t = cv(); t.work[0].ro.role = "Bucătar șef"; t.personal.ro.phone = "2"; t.work.push(entry("n", "Barman", "Bartender"));
  const { cv: c, n } = reapplyEdits(cv(), german(cv()), t);
  assert.ok(n > 0); assert.equal(c.lang, "de");
  assert.equal(c.work[0].ro.role, "Bucătar șef"); assert.equal(c.personal.ro.phone, "2");
  assert.equal(c.work[1].en.role, "DE Ospătar");       // traducerea făcută aici rămâne
  assert.equal(c.work[2].en, null); assert.equal(c.work[2].tr.en.en.role, "Bartender");
});

test("language changed there: an edit made here lands in that language, no mixed translations", () => {
  const mine = cv(); mine.work[1].ro.role = "Ospătar șef"; mine.work[1].en = ro("Head Waiter"); mine.work[1].sig = sig(mine.work[1].ro);
  const { cv: c } = reapplyEdits(cv(), mine, german(cv()));
  assert.equal(c.lang, "de"); assert.equal(c.work[0].en.role, "DE Bucătar");
  assert.equal(c.work[1].ro.role, "Ospătar șef"); assert.equal(c.work[1].en, null); assert.equal(c.work[1].tr.en.en.role, "Head Waiter");
});

test("an entry deleted there is not brought back by a translation made here", () => {
  const t = cv(); t.work.splice(0, 1);
  assert.deepEqual(reapplyEdits(cv(), german(cv()), t).cv.work.map((e) => e.id), ["b"]);
});

test("inputs are not changed; entryCore ignores translations", () => {
  const b = cv(), m = german(cv()), t = cv(), before = JSON.stringify([b, m, t]);
  reapplyEdits(b, m, t);
  assert.equal(JSON.stringify([b, m, t]), before);
  assert.equal(entryCore(b.work[0]), entryCore(m.work[0]));
});
