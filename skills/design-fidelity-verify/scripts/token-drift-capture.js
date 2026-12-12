#!/usr/bin/env node
// =============================================================================
// token-drift-capture.js — turn one reader run into classified rows
// =============================================================================
//
// Takes what web-style-read.js or rn-style-read.js returned, finds the token
// each measured value resolves to, compares it with the spec, and prints the
// snapshot that token-drift-diff.js reads.
//
// Usage:
//   token-drift-capture.js <targets.json> <tokens.json> <reader-output.json> > current.json
//
// targets.json — one row per spec-table row. Everything outside `targets` is
// copied to the snapshot.
//   { label, route, viewport, figmaFile, targets: [ {
//       id,            // stable key, "<element>.<property>"
//       selector,      // web: the CSS selector you gave the reader
//                      // React Native: text to find in component name, className
//                      // or text content; a list must match all of its parts
//       key,           // the style key to read: backgroundColor, gap, fontSize …
//                      // width / height / x / y read the measured box
//       figmaToken, figmaValue,        // the spec side: the token by its repo name,
//                      // and Figma's value, also on a KNOWN DRIFT row
//       node, component, property,     // copied
//       scope, note,                   // copied; fill in scope once you know it
//       verdict                        // only "VARIANT": the element is in another state
//   } ] }
//
// tokens.json — your repo's tokens, flat per category, values in px or hex:
//   { color: { "primary-500": "#3366cc" }, spacing: { "space-2": 8 }, radius: {},
//     fontSize: {}, fontWeight: {}, lineHeight: {}, letterSpacing: {} }
//   The category follows from the style key, because 16 can be a spacing, a
//   radius and a font size. Widths and heights use `spacing`. Any other key is
//   its own category. Letter spacing may also be in em or percent.
//
// A row passes when the app shows the repo's value of the spec's token, or
// Figma's value when the repo has no such token. A token whose two values differ
// is printed to stderr every run.
//
// Exit: 0 = snapshot written · 64 = input that would give wrong verdicts.
// A MISSING row doesn't fail here; token-drift-diff.js --strict does that.
// =============================================================================

const fs = require('node:fs')
const { normalizeColor, figmaLetterSpacingToPx } = require('./web-style-read.js')

function stop(message) {
  console.error(message)
  process.exit(64)
}

const files = process.argv.slice(2)
if (files.length !== 3) stop('usage: token-drift-capture.js <targets.json> <tokens.json> <reader-output.json>')
const [{ targets = [], ...header }, tokens, saved] = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
// Some eval tools wrap the reader's JSON string in another JSON string.
const { meta = {}, nodes } = typeof saved === 'string' ? JSON.parse(saved) : saved
if (meta.error || !Array.isArray(nodes)) stop(`the reader returned no nodes: ${meta.error || 'unknown format'}`)
if (meta.dropped) console.error(`! the reader dropped ${meta.dropped} nodes, raise maxNodes or rows can be MISSING`)

const isWeb = meta.channel === 'dom-computed-style'
const box = { width: 'w', height: 'h', x: 'x', y: 'y' }

function categoryOf(key) {
  if (/color$|^(stroke|fill)$/i.test(key)) return 'color'
  if (/radius$/i.test(key)) return 'radius'
  if (/^(padding|margin|gap|rowGap|columnGap|width|height)/.test(key)) return 'spacing'
  return key
}

// A value both sides can be compared in: a number, a hex color or plain text.
// undefined = it can't be compared as it is.
function comparable(value, category, fontSize) {
  if (value == null || typeof value === 'object') return undefined
  const s = String(value).trim()
  if (category === 'color') {
    const color = normalizeColor(value)
    return /^(#|transparent$)/.test(color) ? color : undefined
  }
  if (category === 'fontFamily') return s.split(',')[0].replace(/["']/g, '').toLowerCase()
  if (/^-?[\d.]+(px)?$/.test(s)) return parseFloat(s)
  if (s === 'normal' && category !== 'lineHeight') return 0
  if (category === 'letterSpacing' && /^-?[\d.]+(%|em)$/.test(s)) {
    return figmaLetterSpacingToPx(parseFloat(s) * (s.endsWith('%') ? 1 : 100), fontSize)
  }
  return /^-?[\d.]+[a-z]+$|\b(var|calc|clamp|min|max)\(/i.test(s) ? undefined : s
}

for (const [category, group] of Object.entries(tokens)) {
  for (const [name, value] of Object.entries(group)) {
    if (comparable(value, category, 16) === undefined) {
      stop(`token ${category}.${name} = ${JSON.stringify(value)} is not resolved. Give px or hex; in the page, __webStyleReadInternals.normalizeColor() turns a color into hex.`)
    }
  }
}
const ids = new Set()
for (const t of targets) {
  if (!t.id || !t.selector || !t.key) stop(`target needs id, selector and key: ${JSON.stringify(t)}`)
  if (ids.has(t.id)) stop(`duplicate id ${t.id}: the differ joins on it`)
  ids.add(t.id)
  if (comparable(t.figmaValue, categoryOf(t.key), 16) === undefined) {
    stop(`${t.id}: figmaValue ${JSON.stringify(t.figmaValue)} is not resolved. Give px or hex.`)
  }
  if (t.verdict && t.verdict !== 'VARIANT') stop(`${t.id}: verdict ${t.verdict} follows from the measurement. Only VARIANT can be set.`)
}

function findNodes(selector) {
  if (isWeb) return nodes.filter((n) => n.selector === selector && n.matches !== 0)
  const parts = [].concat(selector)
  return nodes.filter((n) => {
    const label = `${n.componentName || ''} ${n.className || ''} ${n.text || ''}`
    return parts.every((part) => label.includes(part))
  })
}

function read(node, key) {
  if (isWeb) return node[key]
  return box[key] ? node.rect?.[box[key]] : node.style?.[key]
}

function distance(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b)
  return a === b ? 0 : Infinity
}

const tokenDrift = new Set()
const entries = targets.map(({ selector, key, ...t }) => {
  const category = categoryOf(key)
  const notes = [t.note]
  const row = { ...t, measured: null, measuredToken: null, verdict: 'MISSING' }
  const done = () => ({ ...row, note: notes.filter(Boolean).join('; ') || undefined })

  const found = findNodes(selector)
  const node = found.find((n) => read(n, key) != null)
  if (!node) {
    notes.push(found.length ? `${found.length} matched, none has "${key}"` : 'selector matched nothing')
    return done()
  }
  const raw = read(node, key)
  const fontSize = read(node, 'fontSize')
  const measured = comparable(raw, category, fontSize)
  const spec = comparable(t.figmaValue, category, fontSize)
  if (measured == null || spec == null) {
    notes.push(`measured ${JSON.stringify(raw)} can't be compared with ${JSON.stringify(t.figmaValue)}`)
    return done()
  }
  if (isWeb && node.matches > 1) notes.push(`selector matched ${node.matches} elements, the first was read`)
  if (!isWeb) {
    const values = new Set(found.map((n) => read(n, key)).filter((v) => v != null))
    if (values.size > 1) notes.push(`matches have ${values.size} different values, the first was used`)
  }
  if (key === 'gap') notes.push(node.gapDrift)

  // ±1px for the measured box, which is fractional. Everything else is exact;
  // 0.005 only absorbs float noise such as 5.6000000000000005.
  const tolerance = box[key] ? 1 : 0.005
  const hits = Object.entries(tokens[category] || {})
    .map(([name, value]) => ({ name, off: distance(measured, comparable(value, category, fontSize)) }))
    .filter((hit) => hit.off <= tolerance)
    .sort((a, b) => a.off - b.off)
  const token = (hits.find((hit) => hit.name === t.figmaToken) || hits[0])?.name

  // The component's job is to use the right token. When the repo's value for that
  // token differs from Figma's, the repo's value is the one to expect on screen.
  const own = tokens[category]?.[t.figmaToken]
  const expected = own === undefined ? spec : comparable(own, category, fontSize)
  if (distance(expected, spec) > 0.005) {
    const drift = `${t.figmaToken} is ${own} in the repo, the spec says ${t.figmaValue}`
    notes.push(drift)
    tokenDrift.add(drift)
  }

  row.measured = String(category === 'color' ? measured : raw)
  row.measuredToken = token || null
  if (t.verdict === 'VARIANT') row.verdict = 'VARIANT'
  else if (distance(measured, expected) <= tolerance) row.verdict = 'PASS'
  else row.verdict = token ? 'DRIFT' : 'HARDCODED'

  if (row.verdict === 'HARDCODED' && !box[key] && !tokens[category]) notes.push(`tokens.json has no "${category}" group`)
  return done()
})

console.log(JSON.stringify({ ...header, capturedFrom: meta.channel, entries }, null, 2))

const count = {}
for (const e of entries) count[e.verdict] = (count[e.verdict] || 0) + 1
console.error(`${entries.length} rows: ${Object.entries(count).map(([v, n]) => `${n} ${v}`).join(', ')}`)
for (const e of entries) if (e.verdict === 'MISSING') console.error(`! MISSING ${e.id}: ${e.note}`)
for (const drift of tokenDrift) console.error(`! token drift, fix it in the token package: ${drift}`)
