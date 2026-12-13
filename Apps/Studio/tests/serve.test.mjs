import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { get } from 'node:http'
import { join } from 'node:path'
import { gunzipSync, brotliDecompressSync } from 'node:zlib'

function receive(url, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    get(url, { headers, method }, (response) => {
      const chunks = []
      response.on('data', (data) => chunks.push(data))
      response.on('error', reject)
      response.on('end', () =>
        resolve({ status: response.statusCode, headers: response.headers, data: Buffer.concat(chunks) }),
      )
    }).on('error', reject)
  })
}

test(
  'preview revalidates only the app, negotiates compression and tracks fresh builds',
  { timeout: 10000 },
  async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'linewise-preview-'))
    const script = join(tmp, 'serve.mjs')
    const page = join(tmp, 'Linewise.html')
    copyFileSync(new URL('../serve.mjs', import.meta.url), script)
    const html = '<title>Linewise</title>' + 'workbench'.repeat(2048)
    writeFileSync(page, html)
    const child = spawn(process.execPath, [script], {
      cwd: tmp,
      env: { ...process.env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    try {
      const [start] = await once(child.stdout, 'data')
      const url = start.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
      const plain = await receive(url)
      assert.equal(plain.data.toString(), html)
      const tag = plain.headers.etag
      assert.ok(tag)
      assert.match(plain.headers['cache-control'], /private/)
      assert.match(plain.headers['cache-control'], /no-cache/)
      for (const [key, decode] of [
        ['gzip', gunzipSync],
        ['br', brotliDecompressSync],
      ]) {
        const headers = { 'accept-encoding': key }
        const zipped = await receive(url, headers)
        assert.equal(zipped.headers['content-encoding'], key)
        assert.ok(zipped.data.length < plain.data.length)
        assert.equal(decode(zipped.data).toString(), html)
        const head = await receive(url, headers, 'HEAD')
        assert.equal(head.headers['content-length'], String(zipped.data.length))
        assert.equal(head.data.length, 0)
        const cached = await receive(url, {
          ...headers,
          'if-none-match': '"not-the-page", ' + zipped.headers.etag,
        })
        assert.equal(cached.status, 304)
        assert.equal(cached.data.length, 0)
        assert.equal(cached.headers.vary, 'Accept-Encoding')
      }
      assert.equal((await receive(url, { 'accept-encoding': 'br;q=0, gzip;q=0' })).data.toString(), html)
      assert.equal((await receive(url + 'serve.mjs')).status, 404)
      assert.equal((await receive(url, {}, 'POST')).status, 404)
      const fresh = html.replace('Linewise', 'Linewise!')
      writeFileSync(page + '.tmp', fresh)
      renameSync(page + '.tmp', page)
      const next = await receive(url, { 'if-none-match': tag })
      assert.equal(next.status, 200)
      assert.equal(next.data.toString(), fresh)
      assert.notEqual(next.headers.etag, tag)
    } finally {
      child.kill()
      if (child.exitCode == null && child.signalCode == null) await once(child, 'exit')
      rmSync(tmp, { force: true, recursive: true })
    }
  },
)

test(
  'the Mac launcher opens only a matching loopback build and refuses a port conflict',
  { timeout: 15000, skip: process.platform !== 'darwin' },
  async () => {
    const { readFileSync, mkdirSync } = await import('node:fs')
    const tmp = mkdtempSync(join(tmpdir(), 'linewise-launch-'))
    const other = join(tmp, 'other')
    const script = join(tmp, 'serve.mjs')
    const log = join(tmp, 'opened')
    copyFileSync(new URL('../serve.mjs', import.meta.url), script)
    const file = join(tmp, 'Linewise.html')
    writeFileSync(file, '<title>Linewise</title>')
    writeFileSync(join(tmp, 'open'), '#!/bin/sh\necho "$1" >> "$LW_TEST_LOG"\n', { mode: 0o755 })
    const env = { ...process.env, PATH: tmp + ':' + process.env.PATH, LW_TEST_LOG: log }
    const first = spawn(process.execPath, [script], { cwd: tmp, env: { ...env, PORT: '0' } })
    try {
      const [data] = await once(first.stdout, 'data')
      const url = data.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
      const connect = async (path) => {
        const child = spawn(process.execPath, [path, '--open'], {
          cwd: tmp,
          env: { ...env, PORT: new URL(url).port },
        })
        return (await once(child, 'close'))[0]
      }
      assert.equal(await connect(script), 0)
      assert.equal(readFileSync(log, 'utf8').trim(), url)
      mkdirSync(other)
      copyFileSync(script, join(other, 'serve.mjs'))
      writeFileSync(join(other, 'Linewise.html'), '<title>Another!</title>')
      assert.notEqual(await connect(join(other, 'serve.mjs')), 0)
      assert.equal(readFileSync(log, 'utf8').trim(), url)
    } finally {
      first.kill()
      if (first.exitCode == null && first.signalCode == null) await once(first, 'exit')
      rmSync(tmp, { recursive: true, force: true })
    }
  },
)
