# Classifying a failing row

Read this before writing the B6 discrepancy report. It turns a measurement into a **finding** — something with a named cause and a known place to fix it.

## The rule

> **Resolve every measured value back to its named token before you label the row. A bare hex/px delta is not a finding.**

`CTA bg: spec #3366cc, app #3060c0, delta ✗` tells the reader nothing actionable. It doesn't say whether someone typed a hex by hand, reached for the wrong token, or whether the token itself is wrong. Those are three different fixes in three different files — and one of them isn't even in this repo.

So: look the measured value up in your design tokens and report *which token it is*. Then the row classifies itself. [The capture script](#run-the-capture-script) does this for every row.

## The five verdicts

| Verdict | Meaning | Where the fix lands |
|---|---|---|
| **PASS** | Measured value equals the spec value, or the repo's value on a `KNOWN DRIFT` row. | — |
| **DRIFT** | Measured value resolves to a token, but **not the spec's token**. Name *both*. | The component: it reached for the wrong token. |
| **HARDCODED** | Measured value resolves to **no token at all**. | The component: a literal was typed in. |
| **VARIANT** | The rendered element is in a **different state** than the Figma node you're comparing against. | Nothing. Re-pick the node. |
| **MISSING** | Nothing was compared. The row's `note` says why. | Usually your selector. |

**`DRIFT` names two tokens.** `"Title color: spec text-primary (#1e293b), app resolves to text-secondary (#334155)"`. That's a one-line fix and the reviewer can see it's a fix.

**`HARDCODED` names none.** `"Card bg: spec surface-0 (#ffffff), app #fdfdfd — resolves to no token"`. Also a one-line fix, but a different one.

A well-tokenized app produces mostly `DRIFT`, not `HARDCODED`. Say which — the ratio tells the team whether they have a discipline problem or a vocabulary problem.

## KNOWN DRIFT: right token, other value

A spec row can read `surface/0 #ffffff` with `bg-surface = #fafafa, KNOWN DRIFT` as its repo token. The repo's value for that token differs from Figma's. What you expect on screen is the repo's value:

- The app shows `#fafafa` → **PASS**. The component uses the right token. Leave it alone.
- The app shows `#ffffff` → **not a pass**. Someone typed Figma's value in, and the element won't follow when the token is fixed.

Mark such a row with `"knownDrift": true` in `targets.json`. Without the mark, a token whose value differs from the spec comes out as `DRIFT`, `theme-level`: someone changed the token package, or the drift was never logged. Name the token in the report either way. The fix is in the token package, once, for every app.

## VARIANT-match *before* you call drift

**Check state parity first.** If the live screen shows an *unpaid* invoice and the Figma node you pulled is the *paid* variant, then every content, weight, and color delta downstream of that is noise. The element isn't drifting; you're comparing two different designs.

Symptoms: several rows fail together, the copy doesn't match, a badge is a different color *and* a different word. Don't fix any of it. Re-pick the Figma node for the state that's actually on screen, then re-run.

This check is cheap and it comes first. A verify run that "found 9 drifts" and turns out to have been reading the wrong variant costs more credibility than one that found nothing.

## Tag every drift `theme-level` or `component-level`

Where does the fix go?

- **`theme-level`** — the element inherited the wrong value from a theme default, with no local override. The fix is **upstream, in the design-system package**, and it is **cross-app**. Do not propose a local patch for a page-wide default; you'd be papering over it in one place and leaving it broken in ten.
- **`component-level`** — the component explicitly set the value (a local `style`, `sx`, `styled`, or an inline class). The fix is here, in this repo.

**State the target repo in the report.** A `theme-level` finding that reads like a local bug will get "fixed" locally, and the drift survives.

How to tell: read the source. If the property is set nowhere in the component and its ancestors, it came from the theme.

## Run the capture script

[`../scripts/token-drift-capture.js`](../scripts/token-drift-capture.js) does the lookup and the comparison for every row. It searches one token category per row, picked from the style key, because `16` is a spacing token **and** a font size **and** a radius. It needs three files.

`targets.json`, one entry per spec-table row:

```json
{
  "label": "pricing-page",
  "route": "/pricing",
  "viewport": "1280x800",
  "figmaFile": "AbC123",
  "targets": [
    {
      "id": "cta.bg",
      "selector": "[data-testid=pricing-cta]",
      "key": "backgroundColor",
      "node": "210:540",
      "component": "PricingCTA",
      "property": "background color",
      "figmaToken": "primary-500",
      "figmaValue": "#3366cc"
    }
  ]
}
```

- `selector` is the CSS selector you gave the web reader. On React Native it is text to find in the `testID`, component name, `className` or text content, the same as `targets` in the reader call. A list must match all of its parts: `["Card", "Most popular"]` is that text inside a `Card`, not the card itself.
- Never select on the class you are checking. When `bg-primary-500` becomes `bg-primary-600`, a selector with that class finds nothing, and the row is `MISSING` instead of `DRIFT`. Use a test id.
- `key` is the style key to read, spelled as the reader returned it: in React Native `px-4` comes back as `paddingHorizontal`, not as `paddingLeft`. `width`, `height`, `x` and `y` read the measured box on both platforms.
- `figmaToken` is the token by its name in *your repo*, so it can be compared with the token the script finds. `figmaValue` is Figma's value in px or hex, also on a `KNOWN DRIFT` row; the script converts a letter spacing or line height in `%` or `em`. A letter spacing without a unit counts as px.
- Set `"verdict": "VARIANT"` on a row whose element is in another state, and `"knownDrift": true` on a `KNOWN DRIFT` row. Every other verdict follows from the measurement.
- Add `scope` once you have read the source. It stays with the target for the next run.

`tokens.json`, your repo's tokens, flat per category, in px or hex:

```json
{
  "color": { "primary-500": "#3366cc", "primary-600": "#3060c0" },
  "spacing": { "space-2": 8, "space-3": 12 },
  "radius": { "rounded-md": 6, "rounded-lg": 8 },
  "fontSize": { "text-lg": 18 },
  "fontWeight": { "font-normal": 400, "font-semibold": 600 }
}
```

Build it from your theme file or token package, with the values the app really uses: `1rem` is 16 px on the web by default, and 14 in NativeWind. Letter spacing may be in `em` and line height may be a multiple such as `1.25`. A fully round radius is `9999`. The script stops on `rem`, `var()` or `oklch()`, because a token it can't read would turn rows into a false `HARDCODED`. In the page, `__webStyleReadInternals.normalizeColor("oklch(…)")` gives the hex.

The third file is what the reader returned. Then:

```bash
node scripts/token-drift-capture.js targets.json tokens.json read.json > current.json
```

Shadows and gradients are not compared. The web reader returns `boxShadow` and `backgroundImage` as text for you to read next to the spec. For an icon, point the selector at the element that has the color and use `stroke` or `fill` as the key.

## MISSING is an error, not a pass

A row is `MISSING` when nothing was compared: the selector matched nothing, the element doesn't set that property, or the value can't be read. The `note` says which. Never let it fall through as `PASS`, and never let it silently vanish from the report.

The specific trap: you rename a class, the row no longer matches, and the drift it used to report is gone from the output. It looks **fixed**, and you close a bug that is still there.

Read the note, correct the target or the app, and run again. A run with any `MISSING` row has not verified the screen. If you're gating CI, fail the run.

## The discrepancy report

```
element  | property | spec token / value        | measured / resolves to     | delta | verdict    | scope
---------+----------+---------------------------+----------------------------+-------+------------+----------------
CTA      | bg       | primary-500  #3366cc      | #3060c0  (primary-600)     | —     | DRIFT      | component-level
Title    | color    | text-primary #1e293b      | #334155  (text-secondary)  | —     | DRIFT      | theme-level
Card     | bg       | surface-0    #ffffff      | #fdfdfd  (no token)        | —     | HARDCODED  | component-level
Row gap  | gap      | space-2      8            | 12       (space-3)         | +4    | DRIFT      | component-level
Badge    | label    | "Paid"                    | "Outstanding"              | —     | VARIANT    | re-pick node
Footer   | radius   | rounded-md   8            | selector matched nothing   | —     | MISSING    | retarget
```

`delta` is a number or `—`. Numeric properties get a signed delta; colors and strings don't. Keep `verdict` and `scope` in their own columns — the point of the table is that a reader can sort by where the fix goes.

## The baseline (B9) — the entry schema

The same classification serializes into a snapshot so the *next* run can tell **your** regression from the pile the app already had.

```json
{
  "label": "pricing-page",
  "route": "/pricing",
  "viewport": "1280x800",
  "figmaFile": "AbC123",
  "capturedFrom": "dom-computed-style",
  "entries": [
    {
      "id": "cta.bg",
      "node": "210:540",
      "component": "PricingCTA",
      "property": "background color",
      "figmaToken": "primary-500",
      "figmaValue": "#3366cc",
      "measured": "#3060c0",
      "measuredToken": "primary-600",
      "verdict": "DRIFT",
      "scope": "component-level",
      "note": "selector matched 2 elements, the first was read"
    }
  ]
}
```

Eleven fields, platform-agnostic. `id` is a stable key (`<element>.<property>`) — it's what the differ joins on, so it must survive a re-render.

Then [`../scripts/token-drift-diff.js`](../scripts/token-drift-diff.js) compares two snapshots:

| Outcome | Meaning | Exit |
|---|---|---|
| **NEW** | Drift present now, absent in the baseline. **This is yours.** | `1` |
| **CHANGED** | Drift in both, but the measured value moved. | `0` |
| **PERSISTING** | Drift in both, unchanged. Pre-existing; not introduced by this change. | `0` |
| **FIXED** | Drift in the baseline, `PASS` now. | `0` |
| **SKIPPED** | Drift in the baseline that this run didn't compare: not targeted, `MISSING` or `VARIANT`. Not a fix. | `0` |
| **VARIANT** | Rendered state ≠ the Figma node. Informational — re-pick the node. | `0` |
| **MISSING** | Targeted, nothing compared. | `3` under `--strict` |

Only **NEW** fails the run (and **MISSING** under `--strict`). A `CHANGED` value that is still drift is still pre-existing — it doesn't fail, but it's worth a look.

Without a baseline, every fidelity run re-reports the app's existing drift as noise, and the one row you actually introduced is buried in it.

**Three rules for living with a baseline:**

1. **Write it with the capture script, never by hand.** Measured numbers come back bare — `"14"`, not `"14px"`. A hand-typed value never matches.
2. **`--strict` before you re-baseline.** A `MISSING` row drops the drift it stood for from the baseline, and a later run then reports that old drift as yours. Fail on it.
3. **After a fidelity fix lands, capture again and commit the new baseline.** With the old one, the same drift coming back reads as `PERSISTING`, and nobody sees the regression.
