import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ZOOM, clampView, zoomAt } from "../crop.js";

const inside = (w, h, v) => v.cx - v.side / 2 >= -1e-6 && v.cy - v.side / 2 >= -1e-6 && v.cx + v.side / 2 <= w + 1e-6 && v.cy + v.side / 2 <= h + 1e-6;

test("the crop never leaves the photo, whatever the zoom or drag", () => {
  for (const [w, h] of [[3000, 4000], [4000, 3000], [500, 500], [100, 2000]])
    for (const zoom of [.2, 1, 2.5, 99]) for (const cx of [-9999, 0, w / 2, 9999]) for (const cy of [-9999, h / 2, 9999]) {
      const v = clampView(w, h, { zoom, cx, cy });
      assert.ok(inside(w, h, v)); assert.ok(v.zoom >= 1 && v.zoom <= MAX_ZOOM); assert.equal(v.side, Math.min(w, h) / v.zoom);
    }
});

test("zooming keeps the point under the finger in place", () => {
  const w = 3000, h = 4000, v = clampView(w, h, { zoom: 2, cx: 1500, cy: 2000 });
  const at = (x, p, c) => x[c] + x.side * (p - .5), n = zoomAt(w, h, v, 3, .7, .4);
  assert.ok(Math.abs(at(v, .7, "cx") - at(n, .7, "cx")) < 1e-6); assert.ok(Math.abs(at(v, .4, "cy") - at(n, .4, "cy")) < 1e-6);
  assert.ok(inside(w, h, zoomAt(w, h, n, .1, 0, 0)));
});
