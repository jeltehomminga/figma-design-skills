/* =============================================================================
 * web-style-read.js — rendered-style reader for the web half of step B5
 * =============================================================================
 *
 * WHAT IT DOES
 *   Reads the *resolved, post-cascade* style off live DOM elements — the
 *   rendered truth, not the source. The raw computed strings are kept alongside
 *   so you can audit the normalization instead of trusting it.
 *
 * HOW TO RUN IT
 *   Paste this whole file into the page once (Playwright `page.evaluate`, or
 *   your browser MCP's JS-eval tool). It installs `globalThis.__webStyleRead`.
 *   Then call it with your selectors:
 *
 *     JSON.stringify(__webStyleRead([
 *       '[data-testid="pricing-card"]',
 *       '[data-testid="pricing-card"] h3',
 *     ]))
 *
 *   Wrapping in JSON.stringify is harmless in a browser and required by some
 *   eval channels that only marshal primitives. Do it by default.
 *
 *   Each selector reads its FIRST match. `matches` says how many there were.
 *
 * IT ALSO LOADS IN NODE
 *   `require('./web-style-read.js')` exports the pure normalizers, so they can
 *   be unit-tested without a browser. `readAll` needs a DOM. The browser
 *   globals install only when a document is present, so the Node module stays
 *   side-effect-free.
 *
 * WHAT IT NORMALIZES, AND WHY EACH ONE MATTERS
 *   - color / backgroundColor / borderColor: a color written as hex or `rgb()`
 *     computes to `rgb()`, but `oklch()`, `lab()` and `color()` stay in their own
 *     notation, and `color-mix()` computes to one of those. Tailwind v4's default
 *     palette is oklch. `#3366cc` and `rgb(51,102,204)` are the SAME value, so
 *     comparing strings reports a false FAIL. Everything becomes sRGB hex here.
 *     Fully transparent normalizes to `transparent` — "no background" is a
 *     different finding from "wrong background".
 *   - width / height / x / y: getBoundingClientRect() returns FRACTIONAL px
 *     (sub-pixel layout, zoom, devicePixelRatio), so these are rounded to the
 *     nearest px. `raw.rect` has the exact numbers.
 *   - every other length: exact, never rounded. A value that is not one px length
 *     (`50%`, `normal`) stays as text, and a "fully round" radius is 9999.
 *   - gap: read on the flex/grid CONTAINER, never the children. A container
 *     that spaces its children with `marginTop` instead of `gap` reports
 *     `gap: "normal"` while looking correct — `gapDrift` below flags exactly
 *     that, because it is the single most common false PASS on the web side.
 * ===========================================================================*/

(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root && typeof document !== "undefined") {
    root.__webStyleRead = api.readAll;
    root.__webStyleReadInternals = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function hexByte(n) {
    var s = (n & 0xff).toString(16);
    return s.length === 1 ? "0" + s : s;
  }

  // "#abc" -> "#aabbcc"; no alpha left -> "transparent"; full alpha is dropped.
  function tidyHex(hex) {
    if (hex.length < 6) hex = hex.replace(/[0-9a-f]/g, "$&$&");
    var alpha = hex.slice(7);
    if (alpha === "00") return "transparent";
    return alpha === "ff" ? hex.slice(0, 7) : hex;
  }

  // "0.5" and "50%" are the same alpha.
  function alphaByte(text) {
    var n = parseFloat(text);
    return hexByte(Math.round((/%$/.test(text) ? n / 100 : n) * 255));
  }

  // Commas or spaces, alpha as a number or a percent.
  var rgbPattern = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/;

  // oklch(), lab(), color() and friends: let the browser convert them. The color
  // is painted opaque and the alpha taken from the text, because a half-
  // transparent pixel comes back with rounded channels.
  function paintedColor(s) {
    if (typeof document === "undefined") return s;
    var alpha = s.match(/\s*\/\s*([\d.]+%?)\s*\)$/);
    var opaque = alpha ? s.slice(0, alpha.index) + ")" : s;
    var canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    var ctx = canvas.getContext("2d");
    // A canvas keeps its old fillStyle when it can't read the new one.
    ctx.fillStyle = "transparent";
    ctx.fillStyle = opaque;
    ctx.fillRect(0, 0, 1, 1);
    var px = ctx.getImageData(0, 0, 1, 1).data;
    if (px[3] === 0) return s;
    return tidyHex("#" + hexByte(px[0]) + hexByte(px[1]) + hexByte(px[2]) + (alpha ? alphaByte(alpha[1]) : hexByte(px[3])));
  }

  // "rgb(51, 102, 204)" -> "#3366cc"; "rgba(0,0,0,0)" -> "transparent";
  // "rgba(0,0,0,0.5)" -> "#00000080"; "#ABC" -> "#aabbcc"; "oklch(...)" -> hex in
  // a browser, as-is in Node; a named color, as-is.
  function normalizeColor(v) {
    if (typeof v !== "string") return v;
    var s = v.trim().toLowerCase();
    if (s[0] === "#") return tidyHex(s);
    var m = s.match(rgbPattern);
    if (!m) return s.indexOf("(") === -1 ? s : paintedColor(s);
    return tidyHex("#" + hexByte(m[1]) + hexByte(m[2]) + hexByte(m[3]) + (m[4] ? alphaByte(m[4]) : ""));
  }

  // "15.5px" -> 15.5. Anything that is not one px length ("50%", "normal",
  // "10px 20px") stays as text.
  function exactPx(v) {
    var m = /^(-?[\d.]+(?:e[+-]?\d+)?)px$/.exec(v);
    return m ? Number(m[1]) : v;
  }

  // "12.5px" -> 13 ; "0px" -> 0 ; "normal" -> null ; 123.5 -> 124
  function roundPx(v) {
    if (v == null) return null;
    var n = typeof v === "number" ? v : parseFloat(v);
    if (isNaN(n)) return null;
    return Math.round(n);
  }

  // A container that has no `gap` but whose children carry a uniform non-zero
  // top margin is spacing by margin. It looks right and measures wrong.
  function detectGapDrift(cs, childMargins) {
    var isFlexOrGrid = /flex|grid/.test(cs.display || "");
    var gapUnset = !cs.gap || cs.gap === "normal";
    if (!isFlexOrGrid || !gapUnset) return null;
    var nonZero = (childMargins || []).filter(function (m) { return roundPx(m) > 0; });
    if (nonZero.length === 0) return null;
    return "container has no gap; " + nonZero.length + " children space with marginTop (" + nonZero[0] + ")";
  }

  function readSpec(selector) {
    var found = document.querySelectorAll(selector);
    var el = found[0];
    if (!el) return { selector, matches: 0, error: "not found", verdict: "MISSING" };

    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var radius = exactPx(cs.borderTopLeftRadius);

    var childMargins = Array.prototype.slice.call(el.children).map(function (c) {
      return getComputedStyle(c).marginTop;
    });

    return {
      selector: selector,
      matches: found.length,

      // normalized — compare against these
      color: normalizeColor(cs.color),
      backgroundColor: normalizeColor(cs.backgroundColor),
      borderColor: normalizeColor(cs.borderTopColor),
      stroke: normalizeColor(cs.stroke), // svg
      fill: normalizeColor(cs.fill),
      fontFamily: cs.fontFamily,
      fontSize: exactPx(cs.fontSize),
      fontWeight: String(cs.fontWeight),
      lineHeight: exactPx(cs.lineHeight),
      letterSpacing: exactPx(cs.letterSpacing),
      borderRadius: radius > 9999 ? 9999 : radius,
      borderWidth: exactPx(cs.borderTopWidth),
      paddingTop: exactPx(cs.paddingTop),
      paddingRight: exactPx(cs.paddingRight),
      paddingBottom: exactPx(cs.paddingBottom),
      paddingLeft: exactPx(cs.paddingLeft),
      gap: exactPx(cs.rowGap),
      columnGap: exactPx(cs.columnGap),
      opacity: Number(cs.opacity),
      boxShadow: cs.boxShadow,
      backgroundImage: cs.backgroundImage.replace(/url\("data:[^"]*"\)/g, 'url("data:")'),
      width: roundPx(r.width),
      height: roundPx(r.height),
      x: roundPx(r.x),
      y: roundPx(r.y),

      // diagnostics
      display: cs.display,
      gapDrift: detectGapDrift(cs, childMargins),

      // raw, so the normalization is auditable rather than trusted
      raw: {
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderRadius: cs.borderTopLeftRadius,
        letterSpacing: cs.letterSpacing,
        gap: cs.gap,
        rect: { width: r.width, height: r.height, x: r.x, y: r.y },
      },
    };
  }

  function readAll(selectors) {
    var list = typeof selectors === "string" ? [selectors] : selectors || [];
    return {
      meta: {
        channel: "dom-computed-style",
        devicePixelRatio: typeof devicePixelRatio === "number" ? devicePixelRatio : null,
        returned: list.length,
        ts: null, // omitted so two reads of the same screen are byte-comparable
      },
      nodes: list.map(readSpec),
    };
  }

  return {
    readAll: readAll,
    readSpec: readSpec,
    normalizeColor: normalizeColor,
    exactPx: exactPx,
    roundPx: roundPx,
    detectGapDrift: detectGapDrift,
  };
});
