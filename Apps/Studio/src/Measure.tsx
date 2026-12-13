import { useState } from 'preact/hooks'
import type { Wall, XY } from './model.ts'
import { clamp } from './model.ts'
import { measureWall } from './recommend.ts'
import { Modal } from './controls.tsx'

export function Measure({
  wall,
  back,
  apply,
}: {
  wall: Wall
  back: () => void
  apply: (height: number) => void
}) {
  const [points, mark] = useState<XY[]>([])
  const [known, length] = useState('100')
  const scale = measureWall(wall.height, points, Number(known))
  const unit = Math.max(wall.width, wall.height) / 390
  return (
    <Modal title="用已知距离校准" close={back} extra="calibrate">
      <p>在同一块平直墙面上，依次点选一段已知长度的两端。再点一次可重选。</p>
      <svg
        class="reference"
        aria-label="在照片上选取两个参照点"
        style={{
          aspectRatio: wall.width + '/' + wall.height,
          width: 'min(100%, ' + (44 * wall.width) / wall.height + 'dvh)',
        }}
        viewBox={'0 0 ' + wall.width + ' ' + wall.height}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const p = {
            x: clamp((e.clientX - box.left) / box.width) * wall.width,
            y: clamp((e.clientY - box.top) / box.height) * wall.height,
          }
          mark(points.length === 2 ? [p] : [...points, p])
        }}
      >
        <image href={wall.image} width={wall.width} height={wall.height} />
        {points.length === 2 && (
          <line
            x1={points[0].x}
            y1={points[0].y}
            x2={points[1].x}
            y2={points[1].y}
            stroke="#c2f75b"
            stroke-width={3 * unit}
            stroke-dasharray={8 * unit + ' ' + 4 * unit}
          />
        )}
        {points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={7 * unit}
            fill="#c2f75b"
            stroke="#131615"
            stroke-width={2 * unit}
          />
        ))}
      </svg>
      <label>
        两点间的实际距离{' '}
        <input
          type="number"
          min="1"
          max="1000"
          inputMode="decimal"
          value={known}
          onInput={(e) => length(e.currentTarget.value)}
        />{' '}
        cm
      </label>
      <p role="status">
        {scale
          ? '估算画面高度为 ' + scale + ' cm。'
          : points.length < 2
            ? '已选 ' + points.length + ' / 2 个参照点。'
            : '请检查两点和长度，支持画面高度 200–800 cm。'}
        斜拍或多角度墙面可能有误差。
      </p>
      <button class="primary full" disabled={!scale} onClick={() => scale && apply(scale)}>
        使用这个比例
      </button>
    </Modal>
  )
}
