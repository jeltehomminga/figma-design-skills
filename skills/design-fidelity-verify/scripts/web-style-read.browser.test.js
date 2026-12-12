#!/usr/bin/env node
// Tests web-style-read.js against real computed styles in headless Chrome.
// Node has no canvas and no getComputedStyle, so the parts that depend on what
// a browser returns are tested here. Set CHROME if yours lives somewhere else.

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert')
const { pathToFileURL } = require('node:url')

const chrome = [
  process.env.CHROME,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && fs.existsSync(p))
if (!chrome) {
  console.error('No Chrome found. Set CHROME=/path/to/chrome.')
  process.exit(1)
}

const page = `<!doctype html>
<style>
  #oklch { background: oklch(0.623 0.214 259.815) }
  #mix { background: color-mix(in oklab, #3366cc 50%, transparent) }
  #p3 { background: color(srgb 0.2 0.4 0.8) }
  #clear { background: oklch(0.623 0.214 259.815 / 0) }
  #size { font-size: 15.5px; line-height: 22.75px; border-radius: 6.4px; padding: 5.6px; border: 1px solid #3366cc; opacity: .5 }
  #half { border-radius: 50% }
  #pill { border-radius: calc(infinity * 1px) }
  #flex { display: flex; gap: 7.5px }
  #nogap { display: flex }
  #icon { stroke: oklch(0.623 0.214 259.815); fill: none }
  #grad { background: linear-gradient(#fff4cc, #ffd6a5) }
  #box { width: 100.4px; height: 20px }
</style>
<div id="oklch"></div><div id="mix"></div><div id="p3"></div><div id="clear"></div>
<div id="size"></div><div id="half"></div><div id="pill"></div>
<div id="flex"></div><div id="nogap"></div><div id="box"></div>
<svg id="icon"></svg><div id="grad"></div>
<i class="many"></i><i class="many"></i><i class="many"></i>
<script src="${pathToFileURL(path.join(__dirname, 'web-style-read.js'))}"></script>
<script>
  const ids = ['oklch', 'mix', 'p3', 'clear', 'size', 'half', 'pill', 'flex', 'nogap', 'box', 'icon', 'grad']
  const out = JSON.stringify(__webStyleRead([...ids.map((id) => '#' + id), '.many', '#nothing']).nodes)
  document.body.textContent = 'RESULT' + btoa(out) + 'END'
</script>`

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-style-read-'))
const file = path.join(dir, 'page.html')
fs.writeFileSync(file, page)
let dom
try {
  dom = execFileSync(
    chrome,
    ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${dir}/profile`, '--dump-dom', pathToFileURL(file).href],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 },
  )
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
const nodes = JSON.parse(Buffer.from(dom.match(/RESULT(.*)END/)[1], 'base64').toString())
const read = (selector) => nodes.find((n) => n.selector === selector)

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

// Tailwind v4's blue-500. Its docs give #2b7fff for the same colour.
check('oklch -> hex', read('#oklch').backgroundColor, '#2b7fff')
check('color-mix keeps its alpha', read('#mix').backgroundColor, '#3366cc80')
check('color(srgb …) -> hex', read('#p3').backgroundColor, '#3366cc')
check('transparent oklch', read('#clear').backgroundColor, 'transparent')

check('font size is exact', read('#size').fontSize, 15.5)
check('line height is exact', read('#size').lineHeight, 22.75)
check('radius is exact', read('#size').borderRadius, 6.4)
check('padding is exact', read('#size').paddingTop, 5.6)
check('percent radius stays a percent', read('#half').borderRadius, '50%')
check('infinite radius -> 9999', read('#pill').borderRadius, 9999)
check('gap is exact', read('#flex').gap, 7.5)
check('no gap set', read('#nogap').gap, 'normal')
check('measured box is rounded', read('#box').width, 100)
check('border width', read('#size').borderWidth, 1)
check('opacity', read('#size').opacity, 0.5)

check('icon stroke', read('#icon').stroke, '#2b7fff')
check('icon without fill', read('#icon').fill, 'none')
check('gradient as text', read('#grad').backgroundImage, 'linear-gradient(rgb(255, 244, 204), rgb(255, 214, 165))')

check('counts every match', read('.many').matches, 3)
check('one match', read('#box').matches, 1)
check('nothing matched', read('#nothing').verdict, 'MISSING')

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
