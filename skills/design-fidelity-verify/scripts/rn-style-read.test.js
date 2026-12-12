#!/usr/bin/env node
// Tests rn-style-read.js in plain node against a fake fiber tree. The walk and
// the normalizers are real; layout rects need a device, so `measure` is off.

const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert')
const test = require('node:test')
const web = require('./web-style-read.js')

const check = (label, got, want) => test(label, () => assert.deepStrictEqual(got, want))

const text = (s) => ({ tag: 6, memoizedProps: s })
function host(type, props, children = []) {
  const fiber = { tag: 5, type, memoizedProps: props, child: children[0] }
  children.forEach((c, i) => {
    c.return = fiber
    c.sibling = children[i + 1]
  })
  return fiber
}

let top
globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  renderers: new Map([[1, {}]]),
  getFiberRoots: () => new Set([{ current: { tag: 3, child: top } }]),
}
// The file is pasted into the app as an expression, so load it the same way.
;(0, eval)(fs.readFileSync(path.join(__dirname, 'rn-style-read.js'), 'utf8'))

function readStyle(style) {
  top = host('RCTView', { style })
  return globalThis.__rnStyleRead({ measure: false }).nodes[0].style
}

// One table, both readers: the same colour must come back as the same string,
// or a spec row passes on one platform and fails on the other.
const colors = [
  ['rgb with commas', 'rgb(51, 102, 204)', '#3366cc'],
  ['rgb without spaces', 'rgb(51,102,204)', '#3366cc'],
  ['rgb with spaces', 'rgb(51 102 204)', '#3366cc'],
  ['number alpha', 'rgb(51 102 204 / 0.5)', '#3366cc80'],
  ['rgba with commas', 'rgba(51, 102, 204, 0.5)', '#3366cc80'],
  ['no alpha left', 'rgba(0,0,0,0)', 'transparent'],
  ['short transparent hex', '#0000', 'transparent'],
  ['long transparent hex', '#00000000', 'transparent'],
  ['opaque 8-digit hex', '#3366CCFF', '#3366cc'],
  ['short hex', '#ABC', '#aabbcc'],
]
for (const [label, input, want] of colors) {
  check(`rn:  ${label}`, readStyle({ backgroundColor: input }).backgroundColor, want)
  check(`web: ${label}`, web.normalizeColor(input), want)
}
// A browser paints a percent alpha. React Native paints nothing, so its reader must
// not turn it into the color the spec asks for.
check('web: percent alpha', web.normalizeColor('rgb(51 102 204 / 50%)'), '#3366cc80')
check('web: full percent alpha', web.normalizeColor('rgb(51 102 204 / 100%)'), '#3366cc')
check('web: zero percent alpha', web.normalizeColor('rgb(0 0 0 / 0%)'), 'transparent')
check('rn:  percent alpha', readStyle({ color: 'rgb(51 102 204 / 50%)' }).color, 'rgb(51 102 204 / 50%)')
check('rn:  processColor integer', readStyle({ color: 0xff3366cc }).color, '#3366cc')
check('rn:  transparent integer', readStyle({ color: 0 }).color, 'transparent')

check('exact sizes stay exact', readStyle({ fontSize: 15.5, borderRadius: 6.4 }), { fontSize: 15.5, borderRadius: 6.4 })
check('fully round radius -> 9999', readStyle({ borderRadius: 33554400 }).borderRadius, 9999)

// Nodes come back in document order, so "the first match" is the first on screen.
const card = (name) => host('RCTView', { style: {} }, [host('RCTText', { style: {} }, [text(name)])])
top = host('RCTView', { style: {} }, [card('first'), card('second')])
const seen = globalThis.__rnStyleRead({ measure: false }).nodes
check('document order', seen.filter((n) => n.hostType === 'RCTText').map((n) => n.text), ['first', 'second'])

// A list must match all of its parts; testID counts, and only on its own node.
top = host('RCTView', { style: {} }, [
  host('RCTView', { style: {}, testID: 'cta', className: 'bg-primary-500' }, [host('RCTText', { style: {} }, [text('Buy')])]),
  host('RCTView', { style: {}, className: 'bg-primary-500' }),
])
const find = (targets) => globalThis.__rnStyleRead({ measure: false, targets }).nodes.length
check('by testID', find(['cta']), 1)
check('list: all parts', find([['bg-primary-500', 'Buy']]), 2)
check('strings: any of them', find(['cta', 'Buy']), 3)
