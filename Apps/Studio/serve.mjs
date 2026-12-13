import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { gzipSync, brotliCompressSync, constants } from 'node:zlib'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const lan = process.argv.includes('--lan')
const port = Number(process.env.PORT ?? (lan ? 4178 : 4177))
const folder = new URL('./dist/Linewise.html', import.meta.url)
const file = existsSync(folder) ? folder : new URL('./Linewise.html', import.meta.url)
if (!existsSync(file)) throw Error('请先在 Apps/Studio 运行 npm run build。')

function chooseAddress() {
  if (!lan) return '127.0.0.1'
  const interfaces = Object.entries(networkInterfaces()).flatMap(([name, items]) =>
    items
      .filter((item) => !item.internal && item.family === 'IPv4')
      .map(({ address }) => ({ name, address })),
  )
  if (process.env.LINEWISE_ADDRESS) return process.env.LINEWISE_ADDRESS
  // Listen on one physical interface only. Avoid tunnelling interfaces on
  // corporate laptops that have more than one IPv4 address.
  return interfaces.find(({ name }) => /^(en\d+|wl|eth|Wi-Fi)/i.test(name))?.address
}
const address = chooseAddress()
if (!address) throw Error('找不到可用的局域网地址。请连接 Wi-Fi 后重试，或指定 LINEWISE_ADDRESS。')
// Only the built HTML is served. A revision can be revalidated even when
// reloading from the phone. Browser drafts and photos never cross this boundary.
let cached
function artifact() {
  const { ino, size, mtimeMs } = statSync(file)
  const revision = [ino, size, mtimeMs].join('-')
  if (cached?.revision !== revision) {
    const html = readFileSync(file)
    const tag = '"' + createHash('sha256').update(html).digest('base64url') + '"'
    cached = { revision, html, tag }
  }
  return cached
}
function bestEncoding(header = '') {
  const weights = new Map()
  for (const item of header.toLowerCase().split(',')) {
    const [key, weight = '1'] = item.trim().split(/;\s*q=/)
    weights.set(key.trim(), Number(weight))
  }
  const br = weights.get('br') ?? 0,
    gzip = weights.get('gzip') ?? 0
  return br > 0 && br >= gzip ? 'br' : gzip > 0 ? 'gzip' : undefined
}
const server = createServer((req, res) => {
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !['/', '/Linewise.html', '/index.html'].includes(req.url.split('?')[0])
  ) {
    res.writeHead(404).end()
    return
  }
  let page
  try {
    page = artifact()
  } catch {
    res.writeHead(503, { 'Retry-After': '1' }).end()
    return
  }
  const headers = {
    'Cache-Control': 'private, no-cache',
    Vary: 'Accept-Encoding',
    ETag: 'W/' + page.tag,
    'X-Content-Type-Options': 'nosniff',
  }
  const condition = req.headers['if-none-match'] || ''
  if (
    condition === '*' ||
    condition.split(',').some((value) => value.trim().replace(/^W\//, '') === page.tag)
  ) {
    res.writeHead(304, headers).end()
    return
  }
  const encoding = bestEncoding(req.headers['accept-encoding'])
  if (encoding === 'br')
    page.br ??= brotliCompressSync(page.html, { params: { [constants.BROTLI_PARAM_QUALITY]: 2 } })
  if (encoding === 'gzip') page.gzip ??= gzipSync(page.html, { level: 1 })
  const bytes = encoding ? page[encoding] : page.html
  if (encoding) headers['Content-Encoding'] = encoding
  res.writeHead(200, {
    ...headers,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': bytes.length,
  })
  res.end(req.method === 'HEAD' ? undefined : bytes)
})
const localOpen = !lan && process.platform === 'darwin' && process.argv.includes('--open')
function showBrowser(url) {
  try {
    execFileSync('open', [url], { timeout: 4000, stdio: 'ignore' })
  } catch {
    console.log('请在浏览器中打开上面的网址。')
  }
}
server.on('error', async (error) => {
  // Preserve the storage origin on a second launch. A different app or
  // build on this port must not be opened, terminated or silently replaced.
  if (localOpen && error.code === 'EADDRINUSE') {
    const url = 'http://127.0.0.1:' + port + '/'
    try {
      const response = await fetch(url, {
        headers: { 'Accept-Encoding': 'identity' },
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      })
      // Previous versions had no validators. Compare the HTML itself, not
      // just its length or a server-supplied revision.
      const expected = artifact().html
      if (
        response.status === 200 &&
        Number(response.headers.get('content-length')) === expected.length &&
        Buffer.from(await response.arrayBuffer()).equals(expected)
      ) {
        console.log('已在本机运行  ' + url)
        showBrowser(url)
        return
      }
    } catch {
      // Fall through to the port conflict message.
    }
  }
  console.error(
    error.code === 'EADDRINUSE' ? '端口已被占用，请检查已有的预览窗口或更改 PORT。' : error.message,
  )
  process.exitCode = 1
})
server.listen(port, address, () => {
  const url = 'http://' + address + ':' + server.address().port + '/'
  console.log('Linewise  ' + url)
  if (localOpen) {
    console.log('此窗口提供本机预览。按 Ctrl+C 可停止。')
    showBrowser(url)
  }
  if (!lan) return
  console.log('手机与电脑连接同一可信 Wi-Fi 后打开上面的网址。按 Ctrl+C 停止。')
  // Optional offline QR rendering when this Node installation includes npm's
  // terminal tool. The URL and the server stay usable in its absence.
  try {
    const root = execFileSync('npm', ['root', '-g'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const qr = createRequire(import.meta.url)(resolve(root, 'npm/node_modules/qrcode-terminal'))
    qr.generate(url, { small: true })
  } catch {}
})
