import { build } from 'esbuild'
import { readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const read = (p) => readFileSync(p, 'utf8')
const ort = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded'
const packed = (p) => gzipSync(readFileSync(p), { level: 9 }).toString('base64')
const jpeg = (p) => 'data:image/jpeg;base64,' + readFileSync('assets/' + p + '.jpg').toString('base64')
const asset = 'assets/holds.onnx'
const digest = createHash('sha256').update(readFileSync(asset)).digest('hex')
const config = { bundle: true, write: false, minify: true, target: 'es2022', legalComments: 'none' }
const worker = (
  await build({
    ...config,
    entryPoints: ['src/worker.ts'],
    format: 'iife',
    conditions: ['onnxruntime-web-use-extern-wasm'],
    define: {
      'import.meta.url': 'self.location.href',
      __ORT_LOADER__: JSON.stringify(
        read(ort + '.mjs').replace(
          '(new URL("ort-wasm-simd-threaded.wasm",import.meta.url)).href',
          '"data:application/wasm,"',
        ),
      ),
    },
  })
).outputFiles[0].text
const main = (
  await build({
    ...config,
    entryPoints: ['src/main.tsx'],
    format: 'iife',
    define: { __WORKER__: JSON.stringify(worker), __MODEL__: JSON.stringify(digest.slice(0, 12)) },
  })
).outputFiles[0].text
const notices = [
  'node_modules/preact/LICENSE',
  'node_modules/lucide-preact/LICENSE',
  ...['motion', 'framer-motion', 'motion-dom', 'motion-utils'].map(
    (p) => 'node_modules/' + p + '/LICENSE.md',
  ),
  ...['core', 'utils', 'dom'].map((p) => 'node_modules/@floating-ui/' + p + '/LICENSE'),
  'node_modules/@fontsource/barlow-condensed/LICENSE',
  'licenses/onnxruntime.txt',
  'licenses/torchvision.txt',
  'licenses/assets.txt',
  'licenses/ogl.txt',
]
  .map(read)
  .join('\n\n')
const data = {
  samples: ['slate', 'quartz', 'chalk', 'cave'].map(jpeg),
  wasm: packed(ort + '.wasm'),
  model: packed(asset),
  notices,
}
const font = readFileSync(
  'node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-700-italic.woff2',
).toString('base64')
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0d1011"><meta name="apple-mobile-web-app-capable" content="yes">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: data:; worker-src blob:; img-src data: blob:; font-src data:; media-src blob:; connect-src blob:; base-uri 'none'; form-action 'none'">
<title>Linewise · 线感</title><style>@font-face{font-family:Barlow;src:url(data:font/woff2;base64,${font}) format('woff2');font-style:italic;font-weight:700;font-display:swap}
${read('src/style.css')}
${read('src/experience.css')}
${read('src/interactions.css')}
${read('src/direct.css')}
${read('src/deck.css')}</style></head><body>
<div id="app"></div>
<script>${main.replaceAll('</script', '<\\/script')}</script>
<script type="application/json" id="assets">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script></body></html>`
mkdirSync('dist', { recursive: true })
writeFileSync('dist/Linewise.html.tmp', page)
renameSync('dist/Linewise.html.tmp', 'dist/Linewise.html')
console.log(
  'Built dist/Linewise.html',
  (Buffer.byteLength(page) / 1048576).toFixed(1),
  'MiB · model',
  digest,
)
