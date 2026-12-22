import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../style.css", import.meta.url), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\{[^}]*\}/g, "");
const values = (re) => [...css.matchAll(re)].map((m) => m[1]);

test("margins, paddings and gaps are multiples of 8", () => {
  const bad = values(/(?:^|[;{\s])((?:margin|padding|gap|row-gap|column-gap)[\w-]*:[^;}]+)/g)
    .filter((d) => [...d.matchAll(/(-?[\d.]+)px/g)].some((n) => Number(n[1]) % 8));
  assert.deepEqual(bad, []);
});

test("the spacing tokens are multiples of 8", () => {
  const steps = values(/--s\d:(\d+)px/g).map(Number);
  assert.ok(steps.length >= 5 && steps.every((n) => n % 8 === 0));
});

test("text rows are multiples of 8", () => {
  const all = (re) => values(re).map((v) => (v.endsWith("rem") ? parseFloat(v) * 16 : parseFloat(v)));
  const rows = [...all(/font:[^;}]*?\/([\d.]+(?:px|rem))/g), ...all(/line-height:([\d.]+(?:px|rem))/g)];
  assert.ok(rows.length && rows.every((n) => n % 8 === 0), String(rows));
});

test("only two font weights, no forced capitals", () => {
  const w = new Set([...values(/font-weight:(\w+)/g), ...values(/font:(\d{3}) /g)]);
  assert.deepEqual([...w].sort(), ["400", "600"]);
  assert.ok(!css.includes("uppercase"));
});

test("no gradients, blurred shadows or glow", () => {
  assert.ok(!/gradient\(|blur\(|text-shadow/.test(css));
  for (const s of values(/box-shadow:([^;}]+)/g))
    assert.ok(s === "none" || /^(inset )?0 -?\d+(px)? ?(var|rgba)|^(inset )?0 0 0 1px /.test(s), s);
});
