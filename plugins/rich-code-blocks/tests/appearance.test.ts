import test from "node:test";
import assert from "node:assert/strict";
import { adaptivePaint, darkShare, toOklch } from "../src/appearance.ts";

// TikZ colors under a dark color scheme (owner, 2026-12-11): each keeps, on the
// dark page, the contrast it had with white. The browser half (light-dark()
// resolving, theme variables) is in tests/browser.mjs.

test("the share of theme Text: white is the page, black is Text, pale washes stay near the page", () => {
  assert.equal(darkShare([255, 255, 255]), 0);
  assert.equal(darkShare([0, 0, 0]), 1);
  assert.ok(darkShare([230, 230, 255]) < 0.15, "blue!10 stays a dark wash");
  assert.ok(darkShare([255, 255, 204]) < 0.1, "yellow!20 too");
  assert.ok(darkShare([0, 0, 255]) > 0.7, "pure blue, dark on white, turns light");
  const red = darkShare([255, 0, 0]);
  assert.ok(red > 0.4 && red < 0.7, `pure red stays mid-tone (${red})`);
  assert.ok(darkShare([0, 0, 255]) > darkShare([255, 0, 0]), "what stood out more on white stands out more on the page");
});

test("OKLCH of the sRGB primaries", () => {
  const [L, C, H] = toOklch([0, 0, 255]);
  assert.ok(Math.abs(L - 0.452) < 0.002 && Math.abs(C - 0.313) < 0.002 && Math.abs(H - 264.05) < 0.1, `${L} ${C} ${H}`);
  assert.ok(Math.abs(toOklch([255, 255, 255])[0] - 1) < 1e-6);
});

test("a color keeps its paint in light, and its hue in the dark variant", () => {
  const blue = adaptivePaint("rgb(0, 0, 255)")!;
  assert.match(blue, /^light-dark\(rgb\(0, 0, 255\), oklch\(from color-mix\(in oklch, var\(--rich-code-blocks-black, #000000\) \d+\.\d\d%, var\(--rich-code-blocks-white, #ffffff\)\) l 0\.31\d\d 264\.\d\d\)\)$/);
  const translucent = adaptivePaint("rgba(255, 0, 0, 0.5)")!;
  assert.match(translucent, /^light-dark\(rgba\(255, 0, 0, 0\.5\), oklch\(from color-mix\(.*\) l [\d.]+ [\d.]+ \/ 0\.5\)\)$/);
});

test("a gray becomes the theme's own gray; nothing else is touched", () => {
  assert.match(adaptivePaint("rgb(128, 128, 128)")!, /^light-dark\(rgb\(128, 128, 128\), color-mix\(in oklch, [^)]*\) [\d.]+%, [^)]*\)\)\)$/);
  assert.match(adaptivePaint("rgba(128, 128, 128, 0.25)")!, /rgb\(from color-mix\(.*\) r g b \/ 0\.25\)\)$/);
  assert.equal(adaptivePaint("rgba(0, 0, 0, 0)"), undefined, "transparent stays transparent");
  for (const paint of ["none", "currentcolor", "url(#a)", "", "oklch(0.5 0.1 20)"]) assert.equal(adaptivePaint(paint), undefined, paint);
});
