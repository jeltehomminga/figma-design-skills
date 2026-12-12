#!/usr/bin/env node
// Tests token-drift-capture.js end to end: files in, snapshot out, and the
// snapshot read back by token-drift-diff.js.

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert')
const test = require('node:test')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-'))
const script = (name) => path.join(__dirname, name)
function save(name, data) {
  const f = path.join(dir, name)
  fs.writeFileSync(f, JSON.stringify(data))
  return f
}

const check = (label, got, want) => test(label, () => assert.deepStrictEqual(got, want))

const tokens = {
  color: { 'primary-500': '#3366cc', 'primary-600': 'rgb(48, 96, 192)', 'brand': '#112233' },
  spacing: { 'space-2': 8, 'space-3': '12px', 'space-4': 16, 'h-11': 38.5 },
  radius: { 'rounded-lg': 8, 'rounded-2xl': 16 },
  fontSize: { 'text-base': 16, 'text-lg': 18 },
  fontWeight: { 'font-normal': 400, 'font-semibold': '600' },
  letterSpacing: { 'tracking-tight': '-0.025em' },
  lineHeight: { 'leading-tight': 1.25, 'leading-6': 24 },
}

function capture(targets, read, tokenMap = tokens) {
  const run = spawnSync('node', [
    script('token-drift-capture.js'),
    save('targets.json', { label: 'test', targets }),
    save('tokens.json', tokenMap),
    save('read.json', read),
  ], { encoding: 'utf8' })
  return { status: run.status, snapshot: run.status === 0 ? JSON.parse(run.stdout) : null }
}

const webNode = { selector: '.cta', matches: 1, backgroundColor: '#3366cc', paddingTop: 16, borderRadius: 16, fontSize: 16,
  fontWeight: '600', gap: 7, height: 47, letterSpacing: -0.4, lineHeight: 'normal' }
const web = (node) => {
  const n = { ...webNode, ...node }
  return { meta: { channel: 'dom-computed-style' }, nodes: [{ ...n, raw: { rect: { x: 0, y: 0, width: 100, height: n.height } } }] }
}
const target = (key, figmaValue, rest) => ({ id: `cta.${key}`, selector: '.cta', key, property: key, figmaValue, ...rest })
// One row in, the parts that matter out.
function row(key, figmaValue, node, rest, tokenMap) {
  const e = capture([target(key, figmaValue, rest)], web(node), tokenMap).snapshot.entries[0]
  return [e.verdict, e.measured, e.measuredToken]
}

check('PASS', row('backgroundColor', '#3366CC'), ['PASS', '#3366cc', 'primary-500'])
check('DRIFT names the other token', row('backgroundColor', '#3366cc', { backgroundColor: '#3060c0' }), ['DRIFT', '#3060c0', 'primary-600'])
check('HARDCODED', row('backgroundColor', '#3366cc', { backgroundColor: '#fdfdfd' }), ['HARDCODED', '#fdfdfd', null])
check('VARIANT comes from the target', row('backgroundColor', '#3366cc', { backgroundColor: '#3060c0' }, { verdict: 'VARIANT' }), ['VARIANT', '#3060c0', 'primary-600'])
check('MISSING', row('backgroundColor', '#3366cc', { selector: '.other' }), ['MISSING', null, null])
check('VARIANT without the property', row('opacity', 1, {}, { verdict: 'VARIANT' })[0], 'VARIANT')
check('VARIANT with a value it cannot read', row('color', '#3366cc', { color: 'hsl(1 2% 3%)' }, { verdict: 'VARIANT' })[0], 'VARIANT')
check('a color it cannot read is MISSING, not HARDCODED', row('backgroundColor', '#3366cc', { backgroundColor: 'hsl(1 2% 3%)' }), ['MISSING', null, null])

// 16 is a spacing, a radius and a font size. The style key decides which.
check('16 as padding', row('paddingTop', 12), ['DRIFT', '16', 'space-4'])
check('16 as radius', row('borderRadius', 8), ['DRIFT', '16', 'rounded-2xl'])
check('16 as font size', row('fontSize', '18px'), ['DRIFT', '16', 'text-base'])

// ±1px belongs to the measured box. Declared values compare exactly.
check('height 47 for 48', row('height', 48), ['PASS', '47', null])
check('height 46.5 for 48', row('height', 48, { height: 46.5 }), ['HARDCODED', '46.5', null])
check('a rounded box still finds its token', row('height', 48, { height: 39 }), ['DRIFT', '39', 'h-11'])
check('gap 7 for 8', row('gap', 8), ['HARDCODED', '7', null])
check('float noise is not drift', row('gap', 5.6, { gap: 5.6000000000000005 })[0], 'PASS')

check('no gap against 0', row('gap', 0, { gap: 'normal' })[0], 'PASS')
check('no gap against 8', row('gap', 8, { gap: 'normal' }), ['HARDCODED', 'normal', null])
check('weight as text or number', row('fontWeight', 600), ['PASS', '600', 'font-semibold'])
check('em token for letter spacing', row('letterSpacing', 0), ['DRIFT', '-0.4', 'tracking-tight'])
check('px spec for letter spacing', row('letterSpacing', '-0.4px')[0], 'PASS')
check('icon stroke is a color', row('stroke', '#3366cc', { stroke: '#3060c0' }), ['DRIFT', '#3060c0', 'primary-600'])
check('letter spacing written with two decimals', row('letterSpacing', '-0.37px', { letterSpacing: -0.375 })[0], 'PASS')
check('multiple for line height', row('lineHeight', 20, { lineHeight: 20 }), ['PASS', '20', 'leading-tight'])
check('percent spec for line height', row('lineHeight', '150%', { lineHeight: 24 }), ['PASS', '24', 'leading-6'])
check('percent spec for letter spacing', row('letterSpacing', '-2.5%'), ['PASS', '-0.4', 'tracking-tight'])

// Only a token can be a bare multiple. Readers and specs give px.
check('2px line height for 32px', row('lineHeight', 32, { lineHeight: 2 })[0], 'HARDCODED')
check('32px line height for 2px', row('lineHeight', 2, { lineHeight: 32 })[0], 'HARDCODED')
check('weight keywords', [row('fontWeight', 400, { fontWeight: 'normal' }), row('fontWeight', 'bold', { fontWeight: '700' })[0]], [['PASS', 'normal', 'font-normal'], 'PASS'])
// `none` is how an svg says there is no paint.
check('fill none', row('fill', 'none', { fill: 'none' })[0], 'PASS')
check('fill none for a color', row('fill', '#3366cc', { fill: 'none' }), ['HARDCODED', 'none', null])

// Computed font-family is the whole stack; a spec names one font.
check('font family', row('fontFamily', 'Inter', { fontFamily: '"Inter", sans-serif' })[0], 'PASS')
check('other font family', row('fontFamily', 'Inter', { fontFamily: 'Arial, Inter' })[0], 'HARDCODED')

// KNOWN DRIFT: the repo's `brand` is #112233 and Figma's is #445566. The
// component is right when it shows the repo's value, and wrong when someone
// typed Figma's value in.
const brand = (backgroundColor, knownDrift) =>
  capture([target('backgroundColor', '#445566', { figmaToken: 'brand', knownDrift })], web({ backgroundColor })).snapshot.entries[0]
check('known drift, right token', [brand('#112233', true).verdict, brand('#112233', true).measuredToken], ['PASS', 'brand'])
check('known drift is still named', /brand is #112233 in the repo and #445566 in the spec/.test(brand('#112233', true).note), true)
check('known drift, Figma value typed in', brand('#445566', true).verdict, 'HARDCODED')
check('known drift, other token', brand('#3366cc', true).verdict, 'DRIFT')
// Without the mark it is a finding: a token package that changed must not pass.
check('unmarked token drift', [brand('#112233').verdict, brand('#112233').scope], ['DRIFT', 'theme-level'])
// The same inside the ±1px of the box: the nearer value is the one on screen.
const tall = (height, knownDrift) => {
  const e = capture([target('height', 48, { figmaToken: 'h-12', knownDrift })], web({ height }), { spacing: { 'h-12': 47 } }).snapshot.entries[0]
  return [e.verdict, e.measuredToken, e.scope]
}
check('box: unmarked token drift of 1px', tall(47), ['DRIFT', 'h-12', 'theme-level'])
check('box: known drift of 1px', tall(47.2, true), ['PASS', 'h-12', undefined])
check('box: known drift, Figma value typed in', tall(48, true), ['HARDCODED', null, undefined])
check('box: Figma value on screen', tall(48), ['PASS', null, undefined])

const many = capture([target('gap', 7)], web({ matches: 3 })).snapshot.entries[0]
check('says when a selector matched more', /3 elements/.test(many.note), true)

// React Native: same targets file, values from the fiber read.
const rnNode = (text, style, rect, testID) => ({ testID, componentName: 'Card', className: 'rounded-lg p-4', text, style, rect })
const rn = { meta: { channel: 'cdp-fiber', dropped: 0 }, nodes: [
  rnNode(null, { backgroundColor: '#3060c0' }, { x: 0, y: 0, w: 343, h: 47.6 }),
  rnNode('Pro', { color: '#3366cc' }, { x: 0, y: 0, w: 50, h: 20 }, 'plan-name'),
  rnNode('Plus', { color: '#112233' }, { x: 0, y: 0, w: 50, h: 20 }),
] }
const rnRows = capture([
  { id: 'card.bg', selector: 'rounded-lg', key: 'backgroundColor', figmaValue: '#3366cc' },
  { id: 'card.height', selector: ['Card', 'p-4'], key: 'height', figmaValue: 48 },
  { id: 'plus.color', selector: ['Card', 'Plus'], key: 'color', figmaValue: '#112233' },
  { id: 'any.color', selector: 'Card', key: 'color', figmaValue: '#3366cc' },
  { id: 'plan.color', selector: 'plan-name', key: 'color', figmaValue: '#3366cc' },
  { id: 'card.gap', selector: 'Card', key: 'gap', figmaValue: 8 },
], rn).snapshot.entries
const noSize = { ...rn, nodes: [rnNode('Pro', { letterSpacing: -0.3 }, null)] }
check('percent spec without a font size', capture([{ id: 'a', selector: 'Pro', key: 'letterSpacing', figmaValue: '-2%' }], noSize).snapshot.entries[0].verdict, 'MISSING')
const notPainted = { ...rn, nodes: [rnNode('Pro', { color: 'rgb(51 102 204 / 50%)' }, null)] }
check('rn color that is not painted', capture([{ id: 'a', selector: 'Pro', key: 'color', figmaValue: '#3366cc80' }], notPainted).snapshot.entries[0].verdict, 'MISSING')
check('rn verdicts', rnRows.map((e) => e.verdict), ['DRIFT', 'PASS', 'PASS', 'PASS', 'PASS', 'MISSING'])
check('rn says when matches disagree', /2 different values/.test(rnRows[3].note), true)
check('rn says what is missing', /none has "gap"/.test(rnRows[5].note), true)
check('a reader result saved as a JSON string', capture([target('gap', 7)], JSON.stringify(web())).status, 0)

// Input that would turn into wrong verdicts stops the run.
const stops = (label, ...args) => check(label, capture(...args).status, 64)
stops('reader error', [target('gap', 8)], { meta: { error: 'no hook' }, nodes: [] })
stops('duplicate id', [target('gap', 8), target('gap', 8)], web())
stops('target without a spec value', [target('gap')], web())
stops('verdict the script has to decide', [target('gap', 8, { verdict: 'PASS' })], web())
stops('known drift without a repo token', [target('gap', 8, { figmaToken: 'nope', knownDrift: true })], web())
stops('rem token', [target('gap', 8)], web(), { spacing: { a: '0.5rem' } })
stops('var() token', [target('gap', 8)], web(), { spacing: { a: 'var(--x)' } })
stops('oklch token', [target('color', '#3366cc')], web(), { color: { a: 'oklch(0.6 0.2 260)' } })
stops('nested tokens', [target('color', '#3366cc')], web(), { color: { primary: { 500: '#3366cc' } } })
stops('unresolved spec value', [target('color', 'var(--primary/500)')], web())

// The point of it all: the differ reads what this script writes.
const diff = (a, b) => spawnSync('node', [script('token-drift-diff.js'), '--strict', a, b], { encoding: 'utf8' })
const targets = [target('backgroundColor', '#3366cc', { figmaToken: 'primary-500' }), target('gap', 8)]
const before = save('before.json', capture(targets, web()).snapshot)
const after = save('after.json', capture(targets, web({ backgroundColor: '#3060c0' })).snapshot)
check('same run: nothing new', diff(before, before).status, 0)
const changed = diff(before, after)
check('changed run: one NEW', [changed.status, /1 NEW drift. 1 pre-existing/.test(changed.stdout)], [1, true])

fs.rmSync(dir, { recursive: true, force: true })