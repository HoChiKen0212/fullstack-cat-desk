// Drawn over the workstation on the GPU, for what follows each keystroke and
// the pointer:
// - the cat's forearms and white paws, each on a spring: every key strikes the
//   next paw down (left on even keys, right on odd) and it bounces back; a
//   typing momentum lifts the paws into a typing pose and lets them settle
//   about 300 ms after the keys stop;
// - a keycap that lights with a ripple and a syntax glyph ({ }, </>, =>, ts)
//   that floats up off the keyboard;
// - characters appearing on the code editor's live line;
// - a soft glow on the desk and round the floating stickers while the pointer
//   is near.
// While Claude works the cat types by itself, fast.
//
// One file serves both modes: it reads the backdrop under it and mixes its
// colors between cobalt and copper on light and cyan and amber on dark.
import {
  abs, buffer, clamp, dot, dt, exp, first, floor, fract, length, max, min, mix, mod,
  picture, pointers, range, scene, shader, sin, size, smoothstep, step, time, values,
  vec2, vec3, vec4,
} from 'claude-code/shader'
import type { Buffer, vec2 as Vec2, vec3 as Vec3, vec4 as Vec4 } from 'claude-code/shader'

// The workstation's size, and the box it is fitted into as fractions of the
// backdrop, as scene.ts places it (WS_BOX).
const WS_W = 480
const WS_H = 340
const BOX_X = 0.38
const BOX_Y = 0.64
const BOX_W = 0.6
const BOX_H = 0.34
// How far above the workstation the stickers float.
const ABOVE = 160
// The keyboard's key grid and the editor's live line, in workstation units.
const KEY_X = 198.5
const KEY_Y = 239
const KEY_DY = 3.8
const KEY_N = 15
const LIVE_X = 196
const LIVE_Y = 180
const LIVE_W = 160
const CH = 4.4

const GLYPHS = 4
const LIFE = 1.5

// The key counter wraps at this, so the value stays exact in 10 bits.
const WRAP = 64
// The paws' spring: stiffness, damping (a little bouncy), and the strike.
const STIFF = 400
const DAMP = 28
const STRIKE = 95
// Typing momentum: what one key adds, and how fast it settles once keys stop.
const PUSH = 0.3
const SETTLE = 0.3
// Claude's own typing, keys a second, and how often a glyph rises.
const AUTO_KEY = 0.15
const GLYPH_GAP = 0.16
const AUTO_GLYPH_GAP = 0.28

// keys counts keystrokes (mod WRAP); busy is 1 while Claude works; stickers,
// how many float.
const v = values({ keys: [0, WRAP - 1], busy: [0, 1], stickers: [0, 5] })

// The workstation's corner in top-down points, and its scale: fitted into its
// box keeping its shape, against the box's bottom right, as the picture's
// preserveAspectRatio="xMaxYMax meet" does.
function frame(): Vec3 {
  const bw = BOX_W * size.x
  const bh = BOX_H * size.y
  const sc = min(bw / WS_W, bh / WS_H)
  return vec3(BOX_X * size.x + bw - WS_W * sc, BOX_Y * size.y + bh - WS_H * sc, sc)
}

function hash(a: number, b: number): number {
  return fract(sin(a * 91.7 + b * 37.3) * 43758.5453)
}

// Cell 0: the key count last seen, when Claude last struck a key, how many
//   characters are on the live line, how dark the backdrop is, eased.
// Cell 1: the next glyph slot, the pointer's nearness, eased, typing heat,
//   typing momentum.
// Cell 2: the left paw's spring (depth, speed), and when a glyph last rose.
// Cell 3: the right paw's spring.
// Cells 4 on: glyphs (x, y in workstation units, start time, which glyph).
const st: Buffer = buffer({ size: [GLYPHS + 4, 1], float: 32, filter: 'nearest' }, p => {
  const old = st.at(p.cell)
  const c0 = st.at(vec2(0, 0))
  const c1 = st.at(vec2(1, 0))
  const c2 = st.at(vec2(2, 0))
  const cell = floor(p.cell.x)

  // New keys since last frame. The count only goes up, so a step back is the
  // value easing round the wrap: wait for it to land.
  const count = floor(v.keys + 0.5)
  const ahead = mod(count - c0.x + WRAP, WRAP)
  let typed = 0
  if (ahead > 0.5 && ahead < 16.5) {
    typed = ahead
  }
  let auto = 0
  if (v.busy > 0.5 && time - c0.y > AUTO_KEY) {
    auto = 1
  }
  const strikes = typed + auto
  // Which paw: left on even keys, right on odd; two keys in a frame, both.
  let left = 0
  let right = 0
  if (typed > 1.5) {
    left = 1
    right = 1
  } else if (typed > 0.5) {
    left = step(mod(c0.x + 1, 2), 0.5)
    right = 1 - left
  } else if (auto > 0.5) {
    left = step(mod(floor(time / AUTO_KEY), 2), 0.5)
    right = 1 - left
  }
  let gap = GLYPH_GAP
  if (v.busy > 0.5) {
    gap = AUTO_GLYPH_GAP
  }
  let spawn = 0
  if (strikes > 0.5 && time - c2.w > gap) {
    spawn = 1
  }

  if (cell < 0.5) {
    const a = scene.sample(vec2(0.42, 0.55))
    const b = scene.sample(vec2(0.6, 0.62))
    const lum = dot(vec3((a.rgb + b.rgb) * 0.5), vec3(0.2126, 0.7152, 0.0722))
    const dark = 1 - smoothstep(0.3, 0.7, lum)
    if (first) {
      return vec4(count, -100, 0, dark)
    }
    let seen = c0.x
    if (typed > 0.5) {
      seen = count
    }
    let at = c0.y
    if (auto > 0.5) {
      at = time
    }
    let chars = c0.z + strikes
    if (chars * CH > LIVE_W - 8) {
      chars = 0
    }
    return vec4(seen, at, chars, mix(c0.w, dark, 1 - exp(-dt * 6)))
  }

  if (cell < 1.5) {
    const f = frame()
    let near = 0
    for (const q of pointers) {
      const pv = 1 - clamp(q.gone * 3, 0, 1)
      const l = vec2((vec2(q.at.x, size.y - q.at.y) - vec2(f.x, f.y)) / f.z)
      const out = max(max(-l.x, l.x - WS_W), max(-(l.y + ABOVE), l.y - WS_H))
      near = max(near, pv * (1 - smoothstep(0, 90, out)))
    }
    if (first) {
      return vec4(0, 0, 0, 0)
    }
    let heat = c1.z * exp(-dt * 1.4)
    let next = c1.x
    if (spawn > 0.5) {
      next = mod(next + 1, GLYPHS)
    }
    if (strikes > 0.5) {
      heat = min(1, heat + 0.2 * strikes)
    }
    const momentum = min(1, c1.w * exp(-dt / SETTLE) + PUSH * strikes)
    return vec4(next, mix(c1.y, near, 1 - exp(-dt * 5)), heat, momentum)
  }

  if (cell < 3.5) {
    if (first) {
      return vec4(0, 0, 0, -100)
    }
    // A damped spring per paw, kicked down on its strike, stepped every frame.
    let hit = right
    if (cell < 2.5) {
      hit = left
    }
    let depth = old.x
    let speed = old.y
    if (hit > 0.5) {
      speed = min(max(speed, 0) + STRIKE, STRIKE * 1.5)
    }
    const h = min(dt, 1 / 30)
    speed = speed + (-STIFF * depth - DAMP * speed) * h
    depth = clamp(depth + speed * h, -1, 3)
    let glyphAt = old.w
    if (spawn > 0.5) {
      glyphAt = time
    }
    return vec4(depth, speed, 0, glyphAt)
  }

  if (first) {
    return vec4(0, 0, -100, 0)
  }
  if (spawn > 0.5 && abs(cell - 4 - c1.x) < 0.5) {
    const row = floor(hash(time, 1.3) * 3)
    const key = 1 + floor(hash(time, 2.9) * (KEY_N - 2))
    const kw = 7.4 + row * 0.22
    const x = KEY_X - row * 1.6 + key * (kw + 1) + kw * 0.5
    const y = KEY_Y + row * KEY_DY + 1.4
    return vec4(x, y, time, floor(hash(time, 7.7) * 4))
  }
  return old
})

function seg(p: Vec2, a: Vec2, b: Vec2): number {
  const pa = vec2(p - a)
  const ba = vec2(b - a)
  const h = clamp(dot(pa, ba) / dot(ba, ba), 0, 1)
  return length(vec2(pa - ba * h))
}

// Distance to a glyph drawn in strokes, y up, about 14 wide and 8 tall,
// centered on x = 0.
function glyph(p: Vec2, kind: number): number {
  let d = 99
  if (kind < 0.5) {
    // { }
    const q = vec2(abs(p.x), p.y)
    d = min(d, seg(q, vec2(3, 8), vec2(4.4, 6)))
    d = min(d, seg(q, vec2(4.4, 6), vec2(5.8, 4)))
    d = min(d, seg(q, vec2(5.8, 4), vec2(4.4, 2)))
    d = min(d, seg(q, vec2(4.4, 2), vec2(3, 0)))
    return d
  }
  if (kind < 1.5) {
    // </>
    const q = vec2(abs(p.x), p.y)
    d = min(d, seg(q, vec2(3.6, 8), vec2(7, 4)))
    d = min(d, seg(q, vec2(7, 4), vec2(3.6, 0)))
    return min(d, seg(p, vec2(-1.6, 0), vec2(1.6, 8)))
  }
  if (kind < 2.5) {
    // =>
    d = min(d, seg(p, vec2(-6, 5.2), vec2(0, 5.2)))
    d = min(d, seg(p, vec2(-6, 2.8), vec2(0, 2.8)))
    d = min(d, seg(p, vec2(2.4, 7.4), vec2(6, 4)))
    return min(d, seg(p, vec2(6, 4), vec2(2.4, 0.6)))
  }
  // ts
  d = min(d, seg(p, vec2(-4.6, 8), vec2(-4.6, 0.6)))
  d = min(d, seg(p, vec2(-6.4, 5.6), vec2(-2.4, 5.6)))
  d = min(d, seg(p, vec2(-4.6, 0.6), vec2(-3, 0)))
  d = min(d, seg(p, vec2(5.6, 5.6), vec2(1.4, 5.6)))
  d = min(d, seg(p, vec2(1.4, 5.6), vec2(1.4, 3)))
  d = min(d, seg(p, vec2(1.4, 3), vec2(5.6, 3)))
  d = min(d, seg(p, vec2(5.6, 3), vec2(5.6, 0)))
  return min(d, seg(p, vec2(5.6, 0), vec2(1.4, 0)))
}

function pow2(x: number): number {
  return x * x
}

// A soft ring round the floating sticker at (sx, sy), in workstation units.
function rim(l: Vec2, sx: number, sy: number): number {
  const g = length(vec2((l.x - sx) / 44, (l.y - sy) / 20))
  return exp(-pow2((g - 1) * 3))
}

function over(o: Vec4, c: Vec3, a: number): Vec4 {
  const k = clamp(a, 0, 1)
  return vec4(vec3(c * k + o.rgb * (1 - k)), k + o.a * (1 - k))
}

function cover(d: number, w: number, px: number): number {
  return clamp(0.5 - (d - w) / px, 0, 1)
}

// The doodle tuxedo's white paws and ink line, as scene.ts paints them.
const WHITE = vec3(1, 1, 1)
const INK = vec3(0.039, 0.039, 0.039)

// A forearm from the elbow to the paw with a rim of screen light, and a white
// paw with two toe lines, as scene.ts draws them at rest. The fur covers the
// whole sweep from the rest pose to where the paw is now, so the still arm
// under it never shows through.
function arm(o: Vec4, l: Vec2, elbow: Vec2, rest: Vec2, paw: Vec2, w: number, fur: Vec3, edge: Vec3, rx: number, ry: number, lp: number, rimA: number): Vec4 {
  const pa = vec2(l - elbow)
  const ba = vec2(paw - elbow)
  const h = clamp(dot(pa, ba) / dot(ba, ba), 0, 1)
  const d = min(length(vec2(pa - ba * h)), seg(l, elbow, rest))
  let r = over(o, edge, cover(d, w + 2.5, lp) * rimA * smoothstep(0.02, 0.14, h))
  r = over(r, INK, cover(d, w + 1.3, lp))
  r = over(r, fur, cover(d, w, lp))
  const sweep = (seg(vec2(l.x / rx, l.y / ry), vec2(rest.x / rx, rest.y / ry), vec2(paw.x / rx, paw.y / ry)) - 1) * min(rx, ry)
  r = over(r, fur, cover(sweep, 0, lp))
  const q = vec2((l.x - paw.x) / rx, (l.y - paw.y) / ry)
  const e = (length(q) - 1) * min(rx, ry)
  r = over(r, INK, cover(e, 0.65, lp))
  r = over(r, WHITE, cover(e, 0, lp))
  const toes = min(seg(l, vec2(paw.x - 2, paw.y + ry - 0.4), vec2(paw.x - 2, paw.y + ry - 2.8)), seg(l, vec2(paw.x + 2, paw.y + ry - 0.4), vec2(paw.x + 2, paw.y + ry - 2.8)))
  return over(r, INK, cover(toes, 0.4, lp) * 0.55)
}

export default shader({
  fps: 60,
  passes: [
    st,
    picture(p => {
      let o = vec4(0)
      const f = frame()
      const lp = p.px / f.z
      // In workstation units, top-down, as scene.ts draws.
      const l = vec2((vec2(p.point.x, size.y - p.point.y) - vec2(f.x, f.y)) / f.z)
      if (l.x < -60 || l.x > WS_W + 60 || l.y < -ABOVE - 40 || l.y > WS_H + 20) {
        return o
      }

      const c0 = st.at(vec2(0, 0))
      const c1 = st.at(vec2(1, 0))
      const dk = c0.w
      const ACC = mix(vec3(0.008, 0.518, 0.78), vec3(0.22, 0.741, 0.973), dk)
      const AMB = mix(vec3(0.851, 0.467, 0.024), vec3(0.961, 0.62, 0.043), dk)
      const EDGE = mix(vec3(0.486, 0.784, 0.925), vec3(0.624, 0.863, 0.961), dk)
      const VIO = vec3(0.78, 0.573, 0.918)
      const LIME = vec3(0.765, 0.91, 0.553)

      // The pointer nearby: a soft wash over the desk and a ring round each
      // floating sticker.
      const near = c1.y
      if (near > 0.01) {
        const desk = exp(-pow2((l.y - 250) / 40)) * smoothstep(-40, 20, l.x) * (1 - smoothstep(WS_W - 20, WS_W + 40, l.x))
        o = over(o, ACC, desk * 0.08 * near)
        // Sticker spots, as scene.ts floats them (FLOAT_SPOTS).
        if (l.y < 0) {
          const n = floor(v.stickers + 0.5)
          let ring = rim(l, 44, -30) * step(0.5, n)
          ring = max(ring, rim(l, 136, -86) * step(1.5, n))
          ring = max(ring, rim(l, 242, -118) * step(2.5, n))
          ring = max(ring, rim(l, 350, -124) * step(3.5, n))
          ring = max(ring, rim(l, 446, -92) * step(4.5, n))
          o = over(o, ACC, ring * 0.3 * near)
        }
      }

      // The live line on the editor: characters typed so far and a cursor.
      const heat = c1.z
      const show = max(heat, v.busy)
      if (show > 0.01 && l.y > LIVE_Y - 1 && l.y < LIVE_Y + 4.5 && l.x > LIVE_X - 2 && l.x < LIVE_X + LIVE_W) {
        const n = c0.z
        const i = floor((l.x - LIVE_X) / CH)
        const u = l.x - LIVE_X - i * CH
        const word = hash(floor(i / 4), 3.3)
        let col = VIO
        if (word > 0.66) {
          col = LIME
        } else if (word > 0.33) {
          col = ACC
        }
        const space = step(0.82, hash(i, 9.1))
        const inChar = step(0.4, u) * (1 - step(CH - 0.6, u)) * step(LIVE_Y + 0.4, l.y) * (1 - step(LIVE_Y + 3.4, l.y))
        o = over(o, col, inChar * step(i, n - 1) * step(0, i) * (1 - space) * 0.95 * smoothstep(0, 0.15, show))
        const cx = LIVE_X + n * CH + 0.6
        const blink = 0.55 + 0.45 * sin(time * 5.6)
        const cur = step(cx, l.x) * (1 - step(cx + 1.4, l.x)) * step(LIVE_Y - 0.6, l.y) * (1 - step(LIVE_Y + 4.2, l.y))
        o = over(o, vec3(0.93, 0.95, 0.97), cur * max(blink, step(0.5, v.busy)) * 0.9)
      }

      // Each keystroke's key lights and a ripple spreads over the keys.
      for (const k of range(GLYPHS)) {
        const g = st.at(vec2(k + 4, 0))
        const t = time - g.z
        const r = vec2(l.x - g.x, (l.y - g.y) / 0.45)
        if (t >= 0 && t < 0.6 && abs(r.x) < 26 && abs(r.y) < 26) {
          const dist = length(r)
          const key = step(abs(l.x - g.x), 3.8) * step(abs(l.y - g.y), 1.5)
          o = over(o, ACC, key * 0.45 * smoothstep(0, 0.06, t) * (1 - smoothstep(0.08, 0.45, t)))
          const rad = 4 + 20 * (t / 0.6)
          o = over(o, ACC, cover(abs(dist - rad), 0.5, lp) * (1 - t / 0.6) * 0.6)
        }
      }

      // The forearms and paws: each paw's spring depth pushes it down and a
      // little forward; momentum lifts both into a typing pose.
      if (l.x > 164 && l.x < 256 && l.y > 204 && l.y < 254) {
        const m = c1.w
        const lean = vec2(0.9 * m, 0.3 * m)
        const dl = max(st.at(vec2(2, 0)).x, -0.4)
        const dr = max(st.at(vec2(3, 0)).x, -0.4)
        const rightRest = vec2(238, 237)
        const leftRest = vec2(213, 239.5)
        const rightPaw = vec2(rightRest + lean + vec2(0.35 * dr, dr))
        const leftPaw = vec2(leftRest + lean + vec2(0.35 * dl, dl))
        o = arm(o, l, vec2(186, 224), rightRest, rightPaw, 5.5, vec3(0.204, 0.204, 0.227), EDGE, 8.6, 5.6, lp, 0.45 * dk)
        o = arm(o, l, vec2(182, 221), leftRest, leftPaw, 6, vec3(0.153, 0.153, 0.165), EDGE, 9.2, 6, lp, 0.45 * dk)
      }

      // A glyph floats up off each keystroke.
      for (const k of range(GLYPHS)) {
        const g = st.at(vec2(k + 4, 0))
        const t = time - g.z
        if (t >= 0 && t < LIFE) {
          const rise = 70 * (1 - (1 - t / LIFE) * (1 - t / LIFE))
          const drift = (hash(g.z, 5.5) - 0.5) * 28 * (t / LIFE)
          const center = vec2(g.x + drift, g.y - 10 - rise)
          const q = vec2((l.x - center.x) / 0.9, (center.y - l.y) / 0.9 + 4)
          if (abs(q.x) < 12 && abs(q.y - 4) < 9) {
            let col = VIO
            if (g.w > 2.5) {
              col = ACC
            } else if (g.w > 1.5) {
              col = AMB
            } else if (g.w > 0.5) {
              col = LIME
            }
            const fade = smoothstep(0, 0.12, t) * (1 - smoothstep(LIFE * 0.55, LIFE, t))
            const d = glyph(q, g.w)
            o = over(o, col, (cover(d, 0.75, lp / 0.9) + exp(-d * d / 5) * 0.3) * fade)
          }
        }
      }

      return o
    }),
  ],
})
