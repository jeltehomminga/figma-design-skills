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
// The three files are described, with examples, in
// ../references/drift-classification.md, "Run the capture script".
//
// Exit: 0 = snapshot written · 64 = input that would give wrong verdicts.
// A MISSING row doesn't fail here; token-drift-diff.js --strict does that.
// =============================================================================

const fs = require('node:fs')
const { normalizeColor } = require('./web-style-read.js')

function stop(message) {
  console.error(message)
  process.exit(64)
}

const files = process.argv.slice(2)
if (files.length !== 3) stop('usage: token-drift-capture.js <targets.json> <tokens.json> <reader-output.json>')
const [{ targets = [], ...header }, tokens, saved] = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
// Some eval tools wrap the reader's JSON string in another JSON string.
const { meta = {}, nodes: returned } = typeof saved === 'string' ? JSON.parse(saved) : saved
if (meta.error || !Array.isArray(returned)) stop(`the reader returned no nodes: ${meta.error || 'unknown format'}`)
if (meta.dropped) console.error(`! the reader dropped ${meta.dropped} nodes, raise maxNodes or rows can be MISSING`)

// The web reader returns its styles flat. Give both readers' nodes one shape.
const isWeb = meta.channel === 'dom-computed-style'
const nodes = !isWeb ? returned : returned.filter((n) => n.matches !== 0).map((n) => {
  const { x, y, width: w, height: h } = n.raw.rect
  return { ...n, style: n, rect: { x, y, w, h } }
})
const box = { width: 'w', height: 'h', x: 'x', y: 'y' }

function categoryOf(key) {
  if (/color$|^(stroke|fill)$/i.test(key)) return 'color'
  if (/radius$/i.test(key)) return 'radius'
  if (/^(padding|margin|gap|rowGap|columnGap|width|height)/.test(key)) return 'spacing'
  return key
}

// A value both sides can be compared in: a number, a hex color or plain text.
// undefined = it can't be compared as it is.
function comparable(value, category, fontSize, isToken) {
  if (value == null || typeof value === 'object') return undefined
  const s = String(value).trim()
  if (category === 'color') {
    const color = s === 'none' ? 'transparent' : normalizeColor(value) // svg: no paint
    return /^(#|transparent$)/.test(color) ? color : undefined
  }
  if (category === 'fontFamily') return s.split(',')[0].replace(/["']/g, '').toLowerCase()
  if (category === 'fontWeight' && /^(normal|bold)$/.test(s)) return s === 'bold' ? 700 : 400
  if (s === 'normal' && category !== 'lineHeight') return 0
  const [, digits, unit] = /^(-?[\d.]+)(px|em|%)?$/.exec(s) || []
  if (digits && (category === 'letterSpacing' || category === 'lineHeight')) {
    // A token can be a bare multiple such as 1.25. Readers and specs give px.
    const isMultiple = unit === 'em' || (isToken && !unit && category === 'lineHeight' && digits < 4)
    const px = digits * (isMultiple ? fontSize : unit === '%' ? fontSize / 100 : 1)
    return Number.isNaN(px) ? undefined : px
  }
  if (digits && (!unit || unit === 'px')) return Number(digits)
  return /^-?[\d.]+[a-z]+$|\b(var|calc|clamp|min|max)\(/i.test(s) ? undefined : s
}

for (const [category, group] of Object.entries(tokens)) {
  for (const [name, value] of Object.entries(group)) {
    if (comparable(value, category, 16, true) === undefined) {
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
  if (t.knownDrift && tokens[categoryOf(t.key)]?.[t.figmaToken] === undefined) {
    stop(`${t.id}: knownDrift needs the repo's value, but tokens.json has no ${categoryOf(t.key)} token "${t.figmaToken}"`)
  }
}

function findNodes(selector) {
  if (isWeb) return nodes.filter((n) => n.selector === selector)
  // The same match as `targets` in rn-style-read.js.
  return nodes.filter((n) => {
    const label = [n.testID, n.componentName, n.className, n.text].filter(Boolean).join(' ')
    return [].concat(selector).every((part) => label.includes(part))
  })
}

function read(node, key) {
  if (!box[key]) return node.style?.[key]
  const px = node.rect?.[box[key]]
  return px == null ? px : Math.round(px * 100) / 100
}

function distance(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b)
  return a === b ? 0 : Infinity
}

const entries = targets.map(({ selector, key, knownDrift, ...t }) => {
  const category = categoryOf(key)
  const notes = [t.note]
  const row = { ...t, measured: null, measuredToken: null, verdict: t.verdict || 'MISSING' }
  const done = () => ({ ...row, note: notes.filter(Boolean).join('; ') || undefined })

  const found = findNodes(selector)
  const node = found.find((n) => read(n, key) != null)
  if (!node) {
    notes.push(found.length ? `${found.length} matched, none has "${key}"` : 'selector matched nothing')
    return done()
  }
  const raw = read(node, key)
  const fontSize = read(node, 'fontSize')
  const tokenValue = (name) => comparable(tokens[category]?.[name], category, fontSize, true)
  // Both readers return hex. A color they left as text may not be painted at all,
  // so converting it here could pass a row that shows nothing on screen.
  const unread = category === 'color' && !/^(#|transparent$|none$)/.test(raw)
  const measured = unread ? undefined : comparable(raw, category, fontSize)
  const spec = comparable(t.figmaValue, category, fontSize)
  if (measured === undefined || spec === undefined) {
    notes.push(`measured ${JSON.stringify(raw)} can't be compared with ${JSON.stringify(t.figmaValue)}`)
    return done()
  }

  if (node.matches > 1) notes.push(`selector matched ${node.matches} elements, the first was read`)
  const values = new Set(found.map((n) => read(n, key)).filter((v) => v != null))
  if (values.size > 1) notes.push(`matches have ${values.size} different values, the first was used`)
  if (key === 'gap') notes.push(node.gapDrift)

  // ±1px for the measured box, which is fractional. Everything else is exact: the
  // 0.006 absorbs float noise and a letter spacing written with two decimals.
  const exact = 0.006
  const tolerance = box[key] ? 1 : exact

  // The repo's value for the spec's token can differ from Figma's. The nearer one
  // is the one on screen: 1px apart, both are within the tolerance of the box.
  const repo = tokenValue(t.figmaToken)
  const drifted = repo !== undefined && distance(repo, spec) > exact
  const showsRepo = drifted && distance(measured, repo) <= distance(measured, spec)
  if (drifted) notes.push(`token drift: ${t.figmaToken} is ${tokens[category][t.figmaToken]} in the repo and ${t.figmaValue} in the spec`)

  const hits = Object.keys(tokens[category] || {})
    .map((name) => ({ name, off: distance(measured, tokenValue(name)) }))
    .filter((hit) => hit.off <= tolerance && (hit.name !== t.figmaToken || showsRepo || !drifted))
    .sort((a, b) => a.off - b.off)
  const token = (hits.find((hit) => hit.name === t.figmaToken) || hits[0])?.name

  // On a row marked as known, the repo's value is the one to expect. Without the
  // mark, the repo's value is the finding.
  const passes = distance(measured, knownDrift ? repo : spec) <= tolerance && (!drifted || showsRepo === Boolean(knownDrift))

  row.measured = String(raw)
  row.measuredToken = token || null
  if (t.verdict !== 'VARIANT') row.verdict = passes ? 'PASS' : token ? 'DRIFT' : 'HARDCODED'

  // Right token, wrong value: the component is fine, the token package isn't.
  if (row.verdict === 'DRIFT' && token === t.figmaToken) row.scope = t.scope || 'theme-level'
  if (row.verdict === 'HARDCODED' && !box[key] && !tokens[category]) notes.push(`tokens.json has no "${category}" group`)
  return done()
})

console.log(JSON.stringify({ ...header, capturedFrom: meta.channel, entries }, null, 2))

const count = {}
for (const e of entries) count[e.verdict] = (count[e.verdict] || 0) + 1
console.error(`${entries.length} rows: ${Object.entries(count).map(([v, n]) => `${n} ${v}`).join(', ')}`)
for (const e of entries) if (e.verdict === 'MISSING') console.error(`! MISSING ${e.id}: ${e.note}`)
