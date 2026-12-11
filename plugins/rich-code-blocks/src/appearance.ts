import type { Language } from "./contract.ts";

// Distinct variables retain the original paint when a definition is used by a
// mask, while ordinary visible ink inherits the host's theme Text color.
const NEUTRALS = [
  { color: "rgb(0, 0, 0)", original: "#000000", variable: "--rich-code-blocks-black" },
  { color: "rgb(34, 34, 34)", original: "#222222", variable: "--rich-code-blocks-carbon" },
  { color: "rgb(102, 102, 102)", original: "#666666", variable: "--rich-code-blocks-hydrogen" },
] as const;
// Pure white paint (legend boxes, label backgrounds that knock out lines,
// hollow markers) follows the host's theme Background, so theme-colored text
// on it stays readable in dark themes and knock-outs still match the page.
const WHITE = { color: "rgb(255, 255, 255)", original: "#ffffff", variable: "--rich-code-blocks-white" } as const;

// A TikZ figure's other colors were chosen for a white page. Under a dark
// color scheme (owner, 2026-12-11: a pale fill under theme-colored labels,
// and pure blue on the dark page, were unreadable) each one becomes a variant
// of the same hue that stands as far from the page, by WCAG contrast, as the
// original stood from white: pale washes turn dark, dark ink turns light.
// The variant mixes the LIVE theme Text into the live Background, so it
// follows theme changes without a re-render; the share is solved for the
// app's Dark page, where the contrast is exact.
const DARK_PAGE = { background: [0x26, 0x26, 0x24], text: [0xfa, 0xf9, 0xf5] } as const;

const linear = (channel: number) => { const c = channel / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = ([r, g, b]: readonly number[]) => 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
/** sRGB channels (0–255) to OKLCH: lightness 0–1, chroma, hue in degrees. */
export function toOklch([r, g, b]: readonly number[]): [number, number, number] {
  const [R, G, B] = [linear(r!), linear(g!), linear(b!)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

/** How much theme Text goes into the dark variant (0: the page itself, 1:
 *  theme Text), so the variant keeps the original's contrast with white. */
export function darkShare(rgb: readonly number[]): number {
  const page = luminance(DARK_PAGE.background), text = luminance(DARK_PAGE.text);
  const target = Math.min(text, Math.max(page, (1.05 * (page + 0.05)) / (luminance(rgb) + 0.05) - 0.05));
  // OKLab lightness is the cube root of luminance for a neutral color (and
  // within a thousandth for the near-neutral page and Text).
  const pageL = Math.cbrt(page), textL = Math.cbrt(text);
  return Math.min(1, Math.max(0, (Math.cbrt(target) - pageL) / (textL - pageL)));
}

/** `light-dark(original, variant)` for one sRGB paint (rgb()/rgba() as the
 *  browser serializes it); undefined for anything else. */
export function adaptivePaint(canonical: string): string | undefined {
  const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(canonical);
  if (!match) return undefined;
  const rgb = [Number(match[1]), Number(match[2]), Number(match[3])];
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  if (alpha === 0) return undefined;
  // The fallbacks keep the value valid where the variables are unset (an SVG
  // copied into an image): the light branch then applies, as it should.
  const mix = `color-mix(in oklch, var(--rich-code-blocks-black, #000000) ${(darkShare(rgb) * 100).toFixed(2)}%, var(--rich-code-blocks-white, #ffffff))`;
  const [, chroma, hue] = toOklch(rgb);
  // A gray stays the theme's own gray; a color keeps its chroma and hue.
  const variant = rgb[0] === rgb[1] && rgb[1] === rgb[2]
    ? (alpha < 1 ? `rgb(from ${mix} r g b / ${alpha})` : mix)
    : `oklch(from ${mix} l ${chroma.toFixed(4)} ${hue.toFixed(2)}${alpha < 1 ? ` / ${alpha}` : ""})`;
  return `light-dark(${canonical}, ${variant})`;
}

/** Theme only a freshly sanitized tree. No model-authored CSS is admitted.
 * Opacity and structural masking remain intact; white paint follows theme
 * Background. Other TikZ colors keep their paint under a light color scheme
 * and take a contrast-keeping variant under a dark one (adaptivePaint);
 * SMILES and ABC colors stay as drawn.
 * TikZ gradients/patterns are intentional artwork, not ordinary neutral ink;
 * SMILES gradients instead carry the bond/atom palette and must follow its ink.
 */
export function prepareInk(svg: SVGSVGElement, language: Language): void {
  const elements = [svg, ...svg.querySelectorAll<SVGElement>("*")];
  const protectedElements = new Set<Element>();
  function inherited(element: Element, name: string, fallback: string): string {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const value = node.getAttribute(name);
      if (!value || ["inherit", "unset"].includes(value.toLowerCase())) continue;
      if (value.toLowerCase() === "currentcolor") {
        if (name === "color") continue;
        return inherited(element, "color", "#000000");
      }
      return value.toLowerCase() === "initial" ? fallback : value;
    }
    return fallback;
  }
  // Capture all original inherited paints BEFORE modifying any ancestor. Mask
  // luminance must not change when visible ink follows theme Text. Freezing
  // paint-server inheritance also preserves authored gradients and patterns.
  const protectedRoots = elements.filter(element => element.localName === "mask" ||
    (language !== "smiles" && ["linearGradient", "radialGradient", "pattern"].includes(element.localName)))
    .map(element => ({ element, color: inherited(element, "color", "#000000"), fill: inherited(element, "fill", "#000000"), stroke: inherited(element, "stroke", "none") }));
  for (const { element, color, fill, stroke } of protectedRoots) {
    protectedElements.add(element);
    for (const child of element.querySelectorAll("*")) protectedElements.add(child);
    element.setAttribute("color", color);
    // currentColor needs the frozen original color, not the transcript ink.
    if (!element.hasAttribute("fill")) element.setAttribute("fill", fill);
    if (!element.hasAttribute("stroke")) element.setAttribute("stroke", stroke);
    for (const neutral of [...NEUTRALS, WHITE]) element.style.setProperty(neutral.variable, neutral.original);
  }
  const parser = document.createElement("span").style;
  const palette = [...(language === "smiles" ? NEUTRALS : NEUTRALS.slice(0, 1)), WHITE];
  for (const element of elements) {
    if (protectedElements.has(element)) continue;
    for (const attribute of ["fill", "stroke", "color", "stop-color"]) {
      const paint = element.getAttribute(attribute);
      if (!paint) continue;
      parser.color = ""; parser.color = paint;
      const canonical = parser.color === "black" ? "rgb(0, 0, 0)" : parser.color === "white" ? "rgb(255, 255, 255)" : parser.color;
      const neutral = palette.find(entry => entry.color === canonical);
      if (neutral) { element.setAttribute(attribute, `var(${neutral.variable})`); continue; }
      const adaptive = language === "tikz" ? adaptivePaint(canonical) : undefined;
      if (adaptive) element.setAttribute(attribute, adaptive);
    }
  }
  // SVG's implicit fill is black, regardless of inherited CSS color.
  if (!svg.hasAttribute("fill")) svg.setAttribute("fill", "var(--rich-code-blocks-black)");
}
