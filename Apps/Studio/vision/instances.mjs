import { readFileSync } from 'node:fs'
import { instances, groupLines } from '../src/vision.ts'
const [root, w, h, joint] = process.argv.slice(2)
const width = Number(w),
  height = Number(h)
const mask = new Float32Array(readFileSync(root + '/mask.bin').buffer)
const rgba = new Uint8ClampedArray(readFileSync(root + '/rgb.bin'))
const holds = instances({ mask, width, height, rgba })
if (joint === 'joint') {
  const n = width * height
  const volumes = mask.subarray(2 * n)
  mask.set(volumes, 0)
  mask.set(volumes, n)
  for (const h of instances({ mask, width, height, rgba }, true))
    holds.push({ ...h, id: holds.length + 1 })
}
console.log(JSON.stringify({ holds, lines: groupLines(holds, width, height) }))
