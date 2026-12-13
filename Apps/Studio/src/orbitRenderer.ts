import {
  Camera,
  Geometry,
  Mat3,
  Mesh,
  Plane,
  Program,
  Renderer,
  Sphere,
  Texture,
  Transform,
  Vec3,
} from 'ogl'
import { between, offset } from './space.ts'
import type { Rig, View3 } from './space.ts'
import type { Clip } from './motion.ts'
import type { Wall, Line } from './model.ts'
import { tone } from './draw.ts'
import { forms, relief } from './relief.ts'
import { finishFragment, planeFragment, planeVertex, surfaceVertex } from './shaders.ts'

const chalk = [0.94, 0.965, 0.96],
  white = [1, 1, 0.97],
  carbon = [0.082, 0.103, 0.127],
  slate = [0.21, 0.265, 0.279],
  lime = [0.75, 0.99, 0.305],
  ink = [0.025, 0.044, 0.06]
const yAxis = new Vec3(0, 1, 0)
function align(mesh: Mesh, from: Vec3, to: Vec3, right?: Vec3) {
  const dir = new Vec3().sub(to, from).normalize()
  if (right) {
    const out = new Vec3().cross(right, dir).normalize()
    const x = new Vec3().cross(dir, out).normalize()
    mesh.quaternion.fromMatrix3(new Mat3().fromBasis(x, dir, out))
    return
  }
  const axis = new Vec3().cross(yAxis, dir)
  if (axis.len() < 0.00001) {
    if (dir.y < 0) mesh.quaternion.rotateX(Math.PI)
  } else mesh.quaternion.fromAxisAngle(axis.normalize(), Math.acos(Math.min(1, Math.max(-1, dir.y))))
}
export function orbitRenderer(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  wall: Wall,
  line: Line,
  clip: Clip,
) {
  const slow = navigator.hardwareConcurrency <= 4
  const options = { alpha: false, antialias: !slow, powerPreference: 'low-power' as const }
  // Check the same canvas before constructing a renderer. A restricted
  // embedded view may support Canvas2D but have no GPU context.
  if (!canvas.getContext('webgl2', options) && !canvas.getContext('webgl', options)) return
  const renderer = new Renderer({
    canvas,
    ...options,
    width: 1,
    height: 1,
    dpr: Math.min(devicePixelRatio || 1, slow ? 1.45 : 2),
  })
  const gl = renderer.gl
  gl.clearColor(0.049, 0.066, 0.072, 1)
  const camera = new Camera(gl, { near: 0.01, far: 40, left: -1, right: 1, bottom: -1, top: 1 })
  const scene = new Transform()
  const finish = new Program(gl, {
    vertex: surfaceVertex,
    fragment: finishFragment,
    cullFace: null,
    uniforms: { pigment: { value: chalk } },
  })
  const tex = new Texture(gl, { image })
  const arrays = () => ({ value: [new Vec3(), new Vec3(), new Vec3(), new Vec3()] })
  const surface = new Program(gl, {
    vertex: planeVertex,
    fragment: planeFragment,
    uniforms: {
      anchor: { value: new Vec3() },
      photo: { value: tex },
      head: { value: new Vec3() },
      hip: { value: new Vec3() },
      neck: { value: new Vec3() },
      roots: arrays(),
      bends: arrays(),
      contacts: arrays(),
      paper: { value: 0 },
      stepWidth: { value: 0.012 },
    },
  })
  if ([surface, finish].some((p) => !gl.getProgramParameter(p.program, gl.LINK_STATUS))) {
    surface.remove()
    finish.remove()
    gl.deleteTexture(tex.texture)
    return
  }
  const plate = new Plane(gl),
    holds = relief(gl, wall, line, clip),
    kit = forms(gl)
  const ball = new Sphere(gl, { radius: 1, widthSegments: 22, heightSegments: 16 })
  const plane = new Mesh(gl, { geometry: plate, program: surface, frustumCulled: false })
  plane.setParent(scene)
  plane.scale.set(wall.width / clip.body.height, wall.height / clip.body.height, 1)
  function create(geometry: Geometry, pigment: number[]) {
    const mesh = new Mesh(gl, { geometry, program: finish, frustumCulled: false })
    const entry = { mesh, pigment }
    mesh.onBeforeRender(() => {
      finish.uniforms.pigment.value = entry.pigment
    })
    mesh.setParent(scene)
    return entry
  }
  const tint = tone(line)
  create(
    holds,
    [1, 3, 5].map((i) => parseInt(tint.slice(i, i + 2), 16) / 255),
  )
  const pool: ReturnType<typeof create>[] = []
  let count = 0
  function part(geometry: Geometry, color: number[], p: Vec3, x: number, y: number, z: number) {
    const entry = (pool[count] ??= create(geometry, color))
    count++
    const m = entry.mesh
    entry.pigment = color
    m.geometry = geometry
    m.position.copy(p)
    m.scale.set(x, y, z)
    m.quaternion.identity()
    m.visible = true
    return m
  }
  const sphere = (p: Vec3, col: number[], x: number, y = x, z = x) => part(ball, col, p, x, y, z)
  const betweenParts = (a: Vec3, b: Vec3, col: number[], r: number, depth = r, right?: Vec3) => {
    const m = sphere(between(a, b), col, r, a.distance(b) * 0.54, depth)
    align(m, a, b, right)
    return m
  }
  const bone = (geo: Geometry, a: Vec3, b: Vec3, color: number[], right?: Vec3) => {
    const m = part(geo, color, a, 1, a.distance(b), 1)
    align(m, a, b, right)
    return m
  }
  function mannequin(p: Rig, active: number) {
    const { limbs, hip, neck, head } = p
    const across = new Vec3().sub(limbs[1].a, limbs[0].a).normalize()
    const belt = new Vec3().sub(limbs[3].a, limbs[2].a).normalize()
    const rise = new Vec3().sub(neck, hip).normalize()
    const n = new Vec3().cross(across, rise).normalize()
    const back = (t: number, depth: number) => between(hip, neck, t).add(n.clone().scale(depth))
    const local = (point: Vec3, x: number, y: number) =>
      point.clone().add(across.clone().scale(x)).add(rise.clone().scale(y))
    bone(kit.jersey, hip, neck, chalk, across)
    betweenParts(local(hip, 0, -0.046), local(hip, 0, 0.045), slate, 0.106, 0.059, belt)
    betweenParts(local(hip, 0, 0.017), local(hip, 0, 0.051), carbon, 0.09, 0.055, belt)
    // A small, tilted double stripe visibly turns with the shoulder plane.
    const patch = back(0.745, 0.062)
    for (const x of [-0.013, 0.006])
      betweenParts(local(patch, x - 0.009, -0.017), local(patch, x + 0.01, 0.017), carbon, 0.006, 0.004)
    betweenParts(neck, head, carbon, 0.029)
    betweenParts(between(neck, head, 0.36), local(head, 0, 0.059), white, 0.051, 0.058, across)
    const hub = back(0.124, 0.057)
    sphere(hub, carbon, 0.025)
    sphere(hub.clone().add(n.clone().scale(0.008)), lime, 0.022)
    for (const [k, { a, b, c }] of limbs.entries()) {
      const arm = k < 2,
        sign = k % 2 ? 1 : -1
      const high = arm ? white : slate,
        low = arm ? chalk : carbon
      const color = k === active ? lime : arm ? slate : chalk
      sphere(a, high, arm ? 0.039 : 0.043)
      bone(arm ? kit.upper : kit.thigh, a, b, high)
      sphere(b, carbon, arm ? 0.024 : 0.031)
      bone(arm ? kit.forearm : kit.calf, b, c, low)
      betweenParts(between(b, c, 0.766), between(b, c, 0.907), color, arm ? 0.021 : 0.024)
      if (arm) {
        const wrist = between(b, c, 0.93)
        betweenParts(wrist, offset(c, 0, 0.017, 0), k === active ? lime : white, 0.023)
        sphere(c, k === active ? lime : white, 0.021, 0.025, 0.02)
      } else {
        const toe = offset(c, -sign * 0.012, -0.008, -0.009),
          heel = offset(c, 0.022 * sign, 0.01, 0.064)
        betweenParts(heel, toe, ink, 0.023, 0.02)
        betweenParts(
          offset(heel, 0, -0.015, 0),
          offset(toe, 0, -0.01, 0),
          k === active ? lime : chalk,
          0.018,
          0.01,
        )
        sphere(c, k === active ? lime : slate, 0.021, 0.018, 0.022)
      }
    }
    for (let i = count; i < pool.length; i++) pool[i].mesh.visible = false
  }
  const draw = (view: View3, body: Rig, active: number, paper: boolean) => {
    const { w, h, scale, center, eye } = view
    if (gl.isContextLost()) return
    if (renderer.width !== w || renderer.height !== h) renderer.setSize(w, h)
    const x = w / scale / 2,
      y = h / scale / 2
    camera.orthographic({ left: -x, right: x, top: y, bottom: -y })
    camera.position.copy(eye).scale(6).add(center)
    camera.lookAt(center)
    const u = surface.uniforms
    u.anchor.value = center
    u.head.value = body.head
    u.hip.value = body.hip
    u.neck.value = body.neck
    u.stepWidth.value = Math.min(0.09, 4 / scale)
    u.paper.value = paper ? 1 : 0
    for (const [k, limb] of body.limbs.entries()) {
      u.roots.value[k] = limb.a
      u.bends.value[k] = limb.b
      u.contacts.value[k] = limb.c
    }
    count = 0
    mannequin(body, active)
    renderer.render({ scene, camera })
  }
  return {
    draw,
    dispose: () => {
      for (const geo of [plate, holds, ...Object.values(kit), ball]) geo.remove()
      surface.remove()
      finish.remove()
      gl.deleteTexture(tex.texture)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
