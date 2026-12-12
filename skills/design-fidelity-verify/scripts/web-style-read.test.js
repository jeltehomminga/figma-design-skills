#!/usr/bin/env node
// Unit tests for the pure normalizers in web-style-read.js.
// Runs in plain node — no browser. `readAll`/`readSpec` need a DOM and are
// exercised in web-style-read.browser.test.js.

const t = require('./web-style-read.js')
const assert = require('node:assert')

let failed = 0
function check(label, got, want) {
  try {
    assert.deepStrictEqual(got, want)
    console.log(`PASS  ${label}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${label} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  }
}

// normalizeColor — the false-FAIL guard: rgb() and hex are the same value.
// The rgb and hex forms are in rn-style-read.test.js, one table for both readers.
check('transparent passthrough', t.normalizeColor('transparent'), 'transparent')
check('named color left raw', t.normalizeColor('currentcolor'), 'currentcolor')
check('oklch left raw without a browser', t.normalizeColor('oklch(0.6 0.2 260)'), 'oklch(0.6 0.2 260)')

// roundPx — fractional rects are noise; round them.
check('px string rounds', t.roundPx('12.5px'), 13)
check('bare fractional rounds', t.roundPx('123.5'), 124)
check('zero', t.roundPx('0px'), 0)
check('normal -> null', t.roundPx('normal'), null)
check('number passthrough', t.roundPx(16), 16)

// exactPx — declared sizes are not noise; 15.5 is a different value from 16.
check('px stays exact', t.exactPx('15.5px'), 15.5)
check('exponent form', t.exactPx('3.35544e+07px'), 33554400)
check('percent stays text', t.exactPx('50%'), '50%')
check('two radii stay text', t.exactPx('10px 20px'), '10px 20px')
check('normal stays text', t.exactPx('normal'), 'normal')
check('negative px', t.exactPx('-0.375px'), -0.375)

// detectGapDrift — the container that spaces with marginTop looks right, measures wrong.
const drift = t.detectGapDrift({ display: 'flex', gap: 'normal' }, ['8px', '8px'])
check('gap drift detected', typeof drift === 'string' && /marginTop/.test(drift), true)
check('real gap -> no drift', t.detectGapDrift({ display: 'flex', gap: '8px' }, ['0px', '0px']), null)
check('block layout -> no drift', t.detectGapDrift({ display: 'block', gap: 'normal' }, ['8px']), null)

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
