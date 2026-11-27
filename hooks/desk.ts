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
//   is near, and the stickers shying away from it on springs, tilting as
//   they go.
// While Claude works the cat types by itself, fast.
//
// And all that says what Claude is doing, so the picture under it never has
// to be drawn again for it (the theme examples' way): the live stage, status
// word, packets, wave and bars on the pipeline panel, the plaque's status,
// the live turn timer and the token equalizer under it, the heatmap's newest
// cell blooming and the next one warming in the upper-right widget,
// the cat's happy eyes and excitement marks, the power lights, the LED strip
// under the desk and the stickers' rings while it works, and the monitor's
// sleep face while it waits. Each state is its own value, 0 or 1, so the
// app's easing cross-fades one into the next.
//
// And the idle motion, since the app shows the Svg under a shader as a still
// picture where CSS never animates: the code scrolls (the editor's own
// pixels, read from the picture and shifted), the fans spin with their RGB
// rings cycling, steam rises off the mug, the cat blinks, the stickers bob
// (their pixels shifted likewise), the heartbeat slides along and the
// minimap scrolls, faster as you type or Claude writes.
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
// The heatmap's ring of cells, one per turn (HEAT_CELLS in scene.ts).
const HEAT = 70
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

// keys counts keystrokes (mod WRAP); think, tool and stream are 1 while
// Claude thinks, runs a tool or writes, done for a moment after a turn ends;
// stickers, how many float; head, the heatmap cell the next turn lights.
const v = values({ keys: [0, WRAP - 1], think: [0, 1], tool: [0, 1], stream: [0, 1], done: [0, 1], stickers: [0, 5], head: [0, HEAT - 1] })

// Where scene.ts hangs the plaque and the pipeline panel, as fractions of the
// backdrop, and their viewBox widths and heights (HUD_BOX, proc there).
const HUD_X = 0.125
const HUD_Y = 0.05
const HUD_W = 0.16
const HUD_H = 0.11
const PROC_X = 0.125
const PROC_Y = 0.17
const PROC_W = 0.19
const PROC_H = 0.68
// The panel's bus, wave box and LED bars, in its own units.
const BUS_X = 22
const BUS_TOP = 66
const BUS_LEN = 162
const WAVE_X = 15
const WAVE_W = 270
const WAVE_Y = 278
const WAVE_H = 88
const CPU_Y = 393
const TOK_Y = 423
const SEGS = 54
// The turn timer's seven-segment digits and the equalizer, as scene.ts draws
// them (DIG_*, EQ_* there).
const DIG_Y = 466
const DIG_W = 20
const DIG_H = 36
const EQ_TOP = 548
const EQ_BOT = 600
// The activity widget: its box as fractions of the backdrop and its viewBox
// (DEV_BOX there), the heatmap (a ring of HEAT cells in columns of 5) and the
// minimap, in its own units.
const DEV_X = 0.72
const DEV_Y = 0.05
const DEV_W = 0.155
const DEV_H = 0.2
const DEV_VW = 260
const DEV_VH = 136
const HM_X = 14
const HM_Y = 30
const HM_STEP = 14
const MM_X = 222
const MM_Y = 28
const MM_W = 26
const MM_H = 98
// The heatmap's colors: sky, cyan, emerald.
const CYAN = vec3(0.22, 0.741, 0.973)
const EMER = vec3(0.204, 0.827, 0.6)

// The workstation's corner in top-down points, and its scale: fitted into its
// box keeping its shape, against the box's bottom right, as the picture's
// preserveAspectRatio="xMaxYMax meet" does.
function frame(): Vec3 {
  const bw = BOX_W * size.x
  const bh = BOX_H * size.y
  const sc = min(bw / WS_W, bh / WS_H)
  return vec3(BOX_X * size.x + bw - WS_W * sc, BOX_Y * size.y + bh - WS_H * sc, sc)
}

// Where scene.ts floats each sticker (FLOAT_SPOTS), in workstation units.
function spotAt(k: number): Vec2 {
  if (k < 0.5) {
    return vec2(44, -30)
  }
  if (k < 1.5) {
    return vec2(136, -86)
  }
  if (k < 2.5) {
    return vec2(242, -118)
  }
  if (k < 3.5) {
    return vec2(350, -124)
  }
  return vec2(446, -92)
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
// Cells 4 to 7: glyphs (x, y in workstation units, start time, which glyph).
// Cell 8: when the turn under way began, and whether one is.
// Cell 9: the heatmap head last seen, when its cell last bloomed, and how far
//   the minimap has scrolled.
// Cells 10 to 14: each sticker's spring (offset x, y, speed x, y).
const st: Buffer = buffer({ size: [GLYPHS + 11, 1], float: 32, filter: 'nearest' }, p => {
  const old = st.at(p.cell)
  const c0 = st.at(vec2(0, 0))
  const c1 = st.at(vec2(1, 0))
  const c2 = st.at(vec2(2, 0))
  const cell = floor(p.cell.x)
  const busy = max(v.think, max(v.tool, v.stream))

  // New keys since last frame. The count only goes up, so a step back is the
  // value easing round the wrap: wait for it to land.
  const count = floor(v.keys + 0.5)
  const ahead = mod(count - c0.x + WRAP, WRAP)
  let typed = 0
  if (ahead > 0.5 && ahead < 16.5) {
    typed = ahead
  }
  let auto = 0
  if (busy > 0.5 && time - c0.y > AUTO_KEY) {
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
  if (busy > 0.5) {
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

  if (cell > GLYPHS + 3.5) {
    if (cell < GLYPHS + 4.5) {
      if (first) {
        return vec4(-100, 0, 0, 0)
      }
      let start = old.x
      let on = old.y
      if (on < 0.5 && busy > 0.05) {
        start = time
        on = 1
      } else if (on > 0.5 && busy < 0.02) {
        on = 0
      }
      return vec4(start, on, 0, 0)
    }
    if (cell < GLYPHS + 5.5) {
      // The head only moves on; a step back is the value easing round the
      // ring: wait for it to land.
      const head = floor(v.head + 0.5)
      if (first) {
        return vec4(head, -100, 0, 0)
      }
      let seen = old.x
      let at = old.y
      const moved = mod(head - seen + HEAT, HEAT)
      if (moved > 0.5 && moved < 16.5) {
        seen = head
        at = time
      }
      const speed = 2 + 16 * v.stream + 6 * v.think + 12 * c1.z
      return vec4(seen, at, mod(old.z + dt * speed, MM_H), 0)
    }
    // A sticker pushed away from each pointer near it, on a spring.
    const k = cell - GLYPHS - 6
    const spot = spotAt(k)
    const f = frame()
    let push = vec2(0, 0)
    if (k < v.stickers - 0.5) {
      for (const q of pointers) {
        const pv = 1 - clamp(q.gone * 3, 0, 1)
        const l = vec2((vec2(q.at.x, size.y - q.at.y) - vec2(f.x, f.y)) / f.z)
        const d = vec2(spot - l)
        const dist = max(length(d), 0.01)
        push = vec2(push + d * (13 * pv * (1 - smoothstep(24, 120, dist)) / dist))
      }
    }
    if (first) {
      return vec4(0)
    }
    const h = min(dt, 1 / 30)
    const vel = vec2(vec2(old.z, old.w) + (vec2(push - vec2(old.x, old.y)) * 90 - vec2(old.z, old.w) * 9) * h)
    return vec4(clamp(old.x + vel.x * h, -18, 18), clamp(old.y + vel.y * h, -18, 18), vel.x, vel.y)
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

// 1 where d is k, else 0.
function eqd(d: number, k: number): number {
  return 1 - step(0.5, abs(d - k))
}

// A seven-segment digit d at u (its top-left at 0, 0, y down): the distance
// to its strokes, and to the ones d lights. Only the nearest stroke across
// (a, g or d) and the nearest down (f, b, e or c) can be under a pixel.
function lcd(u: Vec2, d: number): Vec2 {
  let hy = DIG_H / 2
  let hoff = eqd(d, 0) + eqd(d, 1) + eqd(d, 7)
  if (u.y < DIG_H / 4) {
    hy = 1.8
    hoff = eqd(d, 1) + eqd(d, 4)
  } else if (u.y > DIG_H * 0.75) {
    hy = DIG_H - 1.8
    hoff = eqd(d, 1) + eqd(d, 4) + eqd(d, 7)
  }
  let vx = 1.8
  let vy0 = 3
  let vy1 = DIG_H / 2 - 2
  let voff = eqd(d, 1) + eqd(d, 2) + eqd(d, 3) + eqd(d, 7)
  if (u.y > DIG_H / 2) {
    vy0 = DIG_H / 2 + 2
    vy1 = DIG_H - 3
    voff = 1 - eqd(d, 0) - eqd(d, 2) - eqd(d, 6) - eqd(d, 8)
  }
  if (u.x > DIG_W / 2) {
    vx = DIG_W - 1.8
    voff = eqd(d, 5) + eqd(d, 6)
    if (u.y > DIG_H / 2) {
      voff = eqd(d, 2)
    }
  }
  const h = seg(u, vec2(3, hy), vec2(DIG_W - 3, hy))
  const w = seg(u, vec2(vx, vy0), vec2(vx, vy1))
  return vec2(min(h, w), min(h + hoff * 99, w + voff * 99))
}

// A status chip: a tinted pill with a bright edge round the word at (cx, cy).
function chip(o: Vec4, q: Vec2, cx: number, cy: number, hw: number, col: Vec3, a: number, pp: number): Vec4 {
  if (a < 0.004) {
    return o
  }
  const k = vec2(max(abs(q.x - cx) - hw + 7, 0), abs(q.y - cy))
  const d = length(k) - 7
  const r = over(o, col, cover(d, 0, pp) * 0.2 * a)
  return over(r, col, cover(abs(d), 0.55, pp) * 0.95 * a)
}

// A pipeline stage lit: a pulsing halo, its ring and its dot.
function node(o: Vec4, q: Vec2, ny: number, col: Vec3, a: number, pp: number): Vec4 {
  const d = length(vec2(q.x - BUS_X, q.y - ny))
  if (a < 0.004 || d > 16) {
    return o
  }
  let r = over(o, col, exp(-pow2(d / 9)) * 0.35 * a * (0.7 + 0.3 * sin(time * 5)))
  r = over(r, col, cover(abs(d - 7), 0.7, pp) * a)
  return over(r, col, cover(d, 4.4, pp) * a)
}

// Where a point in workstation units falls in the picture, for scene.sample.
function wsUv(t: Vec2, f: Vec3): Vec2 {
  return vec2((f.x + t.x * f.z) / size.x, 1 - (f.y + t.y * f.z) / size.y)
}

// The RGB fans' ring color, cycling pink, sky, violet.
function rgb(h: number): Vec3 {
  const pink = vec3(0.957, 0.447, 0.714)
  const sky = vec3(0.22, 0.741, 0.973)
  const violet = vec3(0.655, 0.545, 0.98)
  const u = fract(h) * 3
  if (u < 1) {
    return mix(pink, sky, u)
  }
  if (u < 2) {
    return mix(sky, violet, u - 1)
  }
  return mix(violet, pink, u - 2)
}

// Distance to a rounded box's edge, negative inside.
function rbox(q: Vec2, c: Vec2, b: Vec2, r: number): number {
  const d = vec2(abs(q.x - c.x) - b.x + r, abs(q.y - c.y) - b.y + r)
  return length(vec2(max(d.x, 0), max(d.y, 0))) + min(max(d.x, d.y), 0) - r
}

// One bowl of the monitor's 3: a ring open on its left, the top bowl's
// opening below its middle and the bottom bowl's above.
function bowl(l: Vec2, c: Vec2, r: number, up: number): number {
  const q = vec2(l - c)
  if (q.x < 0 && q.y * up > -0.3 * r) {
    return 99
  }
  return abs(length(q) - r) - 1.9
}

// The sleep face, :3, in workstation units.
function face(l: Vec2): number {
  const dots = min(length(vec2(l.x - 256, l.y - 122)), length(vec2(l.x - 256, l.y - 137))) - 3.2
  return min(dots, min(bowl(l, vec2(278, 120), 7.5, 1), bowl(l, vec2(278, 135), 7.5, -1)))
}

// A happy closed eye: an arc through (cx - 6, 140), (cx, 137), (cx + 6, 140).
function happy(l: Vec2, cx: number): number {
  if (l.y > 140.5) {
    return min(length(vec2(l.x - cx + 6, l.y - 140)), length(vec2(l.x - cx - 6, l.y - 140)))
  }
  return abs(length(vec2(l.x - cx, l.y - 144.5)) - 7.5)
}

export default shader({
  fps: 60,
  passes: [
    st,
    picture(p => {
      let o = vec4(0)
      // Top-down points, as scene.ts lays the picture out, and the same in the
      // plaque's, the panel's and the workstation's own units. Most of the
      // backdrop is in none of them and leaves here, before any color.
      const td = vec2(p.point.x, size.y - p.point.y)
      const hs = min(HUD_W * size.x / 216, HUD_H * size.y / 116)
      const h = vec2((td.x - HUD_X * size.x) / hs - 24, (td.y - HUD_Y * size.y) / hs - 2)
      const ps = min(PROC_W * size.x / 324, PROC_H * size.y / 625)
      const q = vec2((td.x - PROC_X * size.x) / ps - 24, (td.y - PROC_Y * size.y) / ps)
      const f = frame()
      const lp = p.px / f.z
      const l = vec2((td - vec2(f.x, f.y)) / f.z)
      const inHud = h.y > 83 && h.y < 102 && h.x > 8 && h.x < 160
      const inPanel = size.x >= 960 && q.x > -14 && q.x < 314 && q.y > -14 && q.y < 634
      const inWs = l.x > -60 && l.x < WS_W + 60 && l.y > -ABOVE - 40 && l.y < WS_H + 20
      const ds = min(DEV_W * size.x / DEV_VW, DEV_H * size.y / DEV_VH)
      const dox = DEV_X * size.x + DEV_W * size.x - DEV_VW * ds
      const m = vec2((td.x - dox) / ds, (td.y - DEV_Y * size.y) / ds)
      const inDev = size.x >= 960 && m.x > -6 && m.x < DEV_VW + 6 && m.y > -6 && m.y < DEV_VH + 6
      if (!inHud && !inPanel && !inWs && !inDev) {
        return o
      }
      const c0 = st.at(vec2(0, 0))
      const dk = c0.w
      const ACC = mix(vec3(0.008, 0.518, 0.78), vec3(0.22, 0.741, 0.973), dk)
      const AMB = mix(vec3(0.851, 0.467, 0.024), vec3(0.961, 0.62, 0.043), dk)
      const EDGE = mix(vec3(0.486, 0.784, 0.925), vec3(0.624, 0.863, 0.961), dk)
      const OK = mix(vec3(0.184, 0.541, 0.373), vec3(0.204, 0.827, 0.6), dk)
      const MUT = mix(vec3(0.322, 0.376, 0.467), vec3(0.604, 0.651, 0.722), dk)
      const PANEL = mix(vec3(0.985, 0.987, 0.99), vec3(0.06, 0.087, 0.14), dk)
      const VIO = vec3(0.78, 0.573, 0.918)
      const LIME = vec3(0.765, 0.91, 0.553)

      // What Claude is doing, and its color: cyan for thinking and writing,
      // amber for a tool, green as a turn ends.
      const think = v.think
      const tool = v.tool
      const stream = v.stream
      const done = v.done
      const busy = max(think, max(tool, stream))
      const ready = clamp(1 - busy - done, 0, 1)
      const act = max(busy, done)
      const LIVE_C = vec3((ACC * (think + stream) + AMB * tool + OK * done) / max(think + tool + stream + done, 0.001))

      // The plaque's status (READY, BUILD, DONE) and the pipeline panel, each
      // in its own box, one chip, stage or bar under a pixel at most, so a
      // pixel pays for one of them.
      if (inHud) {
        let cx = 33
        let hw = 21
        let col = OK
        let a = ready
        if (h.x > 110) {
          cx = 135
          hw = 18
          a = done
        } else if (h.x > 58.5) {
          cx = 84
          col = AMB
          a = busy * (0.75 + 0.25 * sin(time * 6))
        }
        o = chip(o, h, cx, 92.5, hw, col, a, p.px / hs)
      } else if (inPanel) {
        // The panel hides on a narrow window, as scene.ts hides it.
        const pp = p.px / ps
        if (q.y > 28 && q.y < 47 && q.x > 12 && q.x < 288) {
          // The status words, as scene.ts lays them out (PROC_WORDS).
          let cx = 34.5
          let hw = 19.5
          let col = MUT
          let a = ready
          if (q.x > 199) {
            cx = 225.2
            hw = 22.2
            col = OK
            a = done
          } else if (q.x > 146.6) {
            cx = 172.8
            hw = 22.2
            col = ACC
            a = stream
          } else if (q.x > 104.4) {
            cx = 125.8
            hw = 16.8
            col = AMB
            a = tool
          } else if (q.x > 58) {
            cx = 81.5
            col = ACC
            a = think
          }
          o = chip(o, q, cx, 37, hw, col, a, pp)
        } else {
          if (act > 0.004 && (q.x < 12 || q.x > 288 || q.y < 12 || q.y > 608)) {
            // The glass edge in the state's color.
            const e = rbox(q, vec2(150, 310), vec2(150, 310), 12)
            o = over(o, LIVE_C, (cover(abs(e), 0.7, pp) * 0.9 + exp(-e * e / 18) * 0.25) * act)
          } else if (act > 0.004 && q.x < 40 && q.y > 48 && q.y < 246) {
            // The bus and its packets, a third of it apart, and the nearest
            // stage, lit if live; every stage green as a turn ends.
            if (q.y > BUS_TOP && q.y < BUS_TOP + BUS_LEN) {
              o = over(o, LIVE_C, cover(abs(q.x - BUS_X), 0.6, pp) * 0.6 * act)
              const off = mod(q.y - BUS_TOP - BUS_LEN * fract(time * 0.55), BUS_LEN / 3)
              const d = length(vec2(q.x - BUS_X, min(off, BUS_LEN / 3 - off)))
              o = over(o, LIVE_C, (cover(d, 2.6, pp) + exp(-d * d / 10) * 0.5) * busy)
            }
            const k = clamp(floor((q.y - BUS_TOP + 27) / 54), 0, 3)
            let a = 0.55 * busy
            let col = ACC
            if (k > 2.5) {
              a = stream
            } else if (k > 1.5) {
              a = tool
              col = AMB
            } else if (k > 0.5) {
              a = think
            }
            o = node(o, q, BUS_TOP + 54 * k, mix(col, OK, done / max(a + done, 0.001)), max(a, done), pp)
          } else if (q.x > WAVE_X + 2 && q.x < WAVE_X + WAVE_W - 2 && q.y > WAVE_Y + 2 && q.y < WAVE_Y + WAVE_H - 2) {
            // The resting heartbeat slides along (its path repeats every box
            // width), and the live throughput wave goes over it, taller for a
            // tool and a stream.
            const hx = WAVE_X + mod(q.x - WAVE_X + time * 45, WAVE_W)
            const hb = scene.sample(vec2((PROC_X * size.x + (hx + 24) * ps) / size.x, p.uv.y))
            o = over(o, hb.rgb, hb.a)
            o = over(o, PANEL, 0.75 * busy)
            const amp = 6 + 26 * (0.4 * think + 0.6 * tool + 0.75 * stream)
            const t = (q.x - WAVE_X) / WAVE_W * 6.2832 + time * 2.2
            const fy = 0.55 * sin(t * 2) + 0.3 * sin(t * 5 + 1.3) + 0.15 * sin(t * 11 + 0.4)
            const slope = amp * (1.1 * sin(t * 2 + 1.5708) + 1.5 * sin(t * 5 + 2.8708) + 1.65 * sin(t * 11 + 1.9708)) * 6.2832 / WAVE_W
            const d = abs(q.y - (WAVE_Y + WAVE_H / 2 - amp * fy)) / length(vec2(1, slope))
            o = over(o, LIVE_C, (cover(d, 0.9, pp) + exp(-d * d / 12) * 0.35) * busy)
          } else if (busy > 0.004 && q.x > WAVE_X && q.x < WAVE_X + WAVE_W && ((q.y > CPU_Y && q.y < CPU_Y + 6) || (q.y > TOK_Y && q.y < TOK_Y + 6))) {
            // CPU and TOK/S: LED blocks lit to a level that flickers.
            const i = floor((q.x - WAVE_X) / 5)
            const u = q.x - WAVE_X - i * 5
            let level = 0.45 * think + 0.82 * tool + 0.6 * stream + 0.05 * sin(time * 7.3)
            if (q.y > TOK_Y) {
              level = 0.75 * stream + 0.08 * sin(time * 9.1) + 0.04 * sin(time * 23)
            }
            o = over(o, LIVE_C, step(i + 0.5, level * SEGS) * step(u, 3.6) * busy)
          } else if (busy > 0.004 && q.x > 116 && q.x < 252 && q.y > DIG_Y - 4 && q.y < DIG_Y + DIG_H + 4) {
            // The turn timer runs: the last turn's length dims away under the
            // live one, hundreds lit from 100 s.
            const c8 = st.at(vec2(GLYPHS + 4, 0))
            const tt = floor(clamp(time - c8.x, 0, 999.9) * 10)
            const soft = smoothstep(0, 4, min(min(q.x - 116, 252 - q.x), min(q.y - DIG_Y + 4, DIG_Y + DIG_H + 4 - q.y)))
            o = over(o, PANEL, 0.92 * busy * soft)
            let x0 = 226
            let dg = mod(tt, 10)
            let show = 1
            if (q.x < 214) {
              const k = clamp(floor((q.x - 121) / 30), 0, 2)
              x0 = 126 + k * 30
              if (k < 0.5) {
                dg = mod(floor(tt / 1000), 10)
                show = step(1000, tt)
              } else if (k < 1.5) {
                dg = mod(floor(tt / 100), 10)
              } else {
                dg = mod(floor(tt / 10), 10)
              }
            }
            const dd = lcd(vec2(q.x - x0, q.y - DIG_Y), dg)
            o = over(o, MUT, cover(dd.x, 1.6, pp) * 0.13 * busy)
            o = over(o, LIVE_C, (cover(dd.y, 1.6, pp) + exp(-dd.y * dd.y / 8) * 0.3) * show * busy)
            o = over(o, LIVE_C, cover(length(vec2(q.x - 218.5, q.y - DIG_Y - DIG_H + 1.8)), 2, pp) * busy)
          } else if (act > 0.004 && q.x > WAVE_X && q.x < WAVE_X + WAVE_W && q.y > EQ_TOP && q.y < EQ_BOT) {
            // The equalizer: 12 bars of LED blocks dancing, louder for a tool
            // and a stream, settling low and green as a turn ends.
            const i = floor((q.x - WAVE_X) / 22.5)
            if (q.x - WAVE_X - i * 22.5 < 15) {
              const lv = 0.55 * (0.5 + 0.5 * sin(time * (2.3 + 0.41 * i) + i * 1.7)) + 0.45 * (0.5 + 0.5 * sin(time * (5.1 + 0.23 * i) + i * 0.6))
              const shape = 0.6 + 0.4 * sin(3.1416 * (i + 0.5) / 12)
              const amp = 0.35 * think + 0.65 * tool + 0.95 * stream
              const lvl = 0.06 + 0.94 * lv * shape * amp + 0.12 * done
              const yb = EQ_BOT - q.y
              const lit = step(yb, lvl * (EQ_BOT - EQ_TOP)) * step(mod(yb, 4.33), 3.13)
              o = over(o, mix(LIVE_C, vec3(1, 1, 1), 0.3 * yb / (EQ_BOT - EQ_TOP)), lit * act)
            }
          }
        }
      } else if (inDev) {
        // The activity widget: the heatmap's newest cell blooms as a turn
        // ends, a ripple spreading over the grid, and the next cell warms as
        // you type or Claude works; the minimap scrolls under its slider.
        const mp = p.px / ds
        const c9 = st.at(vec2(GLYPHS + 5, 0))
        const heat = st.at(vec2(1, 0)).z
        if (m.x > HM_X - 4 && m.x < HM_X + 14 * HM_STEP && m.y > HM_Y - 4 && m.y < HM_Y + 5 * HM_STEP) {
          const col = clamp(floor((m.x - HM_X + 1.5) / HM_STEP), 0, 13)
          const row = clamp(floor((m.y - HM_Y + 1.5) / HM_STEP), 0, 4)
          const i = col * 5 + row
          const cc = vec2(HM_X + col * HM_STEP + 5.5, HM_Y + row * HM_STEP + 5.5)
          const e = rbox(m, cc, vec2(5.5, 5.5), 2.2)
          const head = floor(v.head + 0.5)
          const newest = mod(head - 1 + HEAT, HEAT)
          const t = time - c9.y
          if (t < 1.8) {
            const nc = vec2(HM_X + floor(newest / 5) * HM_STEP + 5.5, HM_Y + mod(newest, 5) * HM_STEP + 5.5)
            const fade = 1 - t / 1.8
            const ring = exp(-pow2((length(vec2(cc - nc)) - t * 110) / 12)) * fade
            o = over(o, CYAN, cover(e, 0, mp) * ring * 0.6)
            if (abs(i - newest) < 0.5) {
              const out = max(e, 0)
              o = over(o, EMER, exp(-out * out / 10) * fade * 0.8)
              o = over(o, EMER, cover(e, 0, mp) * fade)
            }
          }
          if (abs(i - head) < 0.5) {
            const warm = max(heat, busy)
            o = over(o, CYAN, cover(abs(e), 0.6, mp) * (0.3 + 0.6 * warm) * (0.7 + 0.3 * sin(time * 4)))
            o = over(o, CYAN, cover(e, 0, mp) * 0.35 * warm)
          }
        } else if (m.x > MM_X - 2 && m.x < MM_X + MM_W + 2 && m.y > MM_Y && m.y < MM_Y + MM_H) {
          const sy = MM_Y + mod(m.y - MM_Y + c9.z, MM_H)
          const sp = scene.sample(vec2((dox + m.x * ds) / size.x, 1 - (DEV_Y * size.y + sy * ds) / size.y))
          o = over(o, sp.rgb, sp.a)
          const lit = max(heat, max(stream, 0.6 * think))
          const off = abs(m.y - MM_Y - MM_H * 0.4)
          o = over(o, CYAN, (1 - smoothstep(10, 11, off)) * (0.07 + 0.16 * lit))
          o = over(o, CYAN, cover(abs(off - 10.5), 0.35, mp) * (0.25 + 0.5 * lit))
          o = over(o, vec3(0.93, 0.95, 0.97), cover(off, 0.7, mp) * lit * 0.8 * (0.55 + 0.45 * sin(time * 5.6)))
        }
      }

      if (!inWs) {
        return o
      }
      const c1 = st.at(vec2(1, 0))

      // The floating stickers bob, each on its own period: the pixels round
      // the nearest one are read from the picture, shifted.
      if (l.y > -160 && l.y < 6) {
        let k = 0
        let sx = 44
        let sy = -30
        let best = length(vec2((l.x - 44) / 70, (l.y + 30) / 32))
        const d1 = length(vec2((l.x - 136) / 70, (l.y + 86) / 32))
        if (d1 < best) {
          best = d1
          k = 1
          sx = 136
          sy = -86
        }
        const d2 = length(vec2((l.x - 242) / 70, (l.y + 118) / 32))
        if (d2 < best) {
          best = d2
          k = 2
          sx = 242
          sy = -118
        }
        const d3 = length(vec2((l.x - 350) / 70, (l.y + 124) / 32))
        if (d3 < best) {
          best = d3
          k = 3
          sx = 350
          sy = -124
        }
        const d4 = length(vec2((l.x - 446) / 70, (l.y + 92) / 32))
        if (d4 < best) {
          best = d4
          k = 4
          sx = 446
          sy = -92
        }
        if (best < 1 && k < v.stickers - 0.5) {
          // Its spring's offset, the bob and a tilt with the sway, all
          // easing to nothing at the edge of its box.
          const w = 1 - smoothstep(0.8, 1, best)
          const sg = st.at(vec2(GLYPHS + 6 + k, 0))
          const bob = 3.5 * sin(time * 3.1416 / (3.3 + k * 0.41) + k * 1.3)
          const ang = clamp(sg.x * 0.018 + sg.z * 0.004, -0.3, 0.3) * w
          const rx = l.x - sx - sg.x * w
          const ry = l.y - sy - (sg.y + bob) * w
          const ca = sin(ang + 1.5708)
          const sa = sin(ang)
          const sp = scene.sample(wsUv(vec2(sx + rx * ca + ry * sa, sy - rx * sa + ry * ca), f))
          o = over(o, sp.rgb, sp.a)
        }
      }

      // The pointer nearby: a soft wash over the desk and a ring round each
      // floating sticker.
      const near = c1.y
      if (near > 0.01) {
        const desk = exp(-pow2((l.y - 250) / 40)) * smoothstep(-40, 20, l.x) * (1 - smoothstep(WS_W - 20, WS_W + 40, l.x))
        o = over(o, ACC, desk * 0.08 * near)
      }
      const ringA = 0.3 * near + 0.28 * busy * (0.6 + 0.4 * sin(time * 3.5))
      if (ringA > 0.01) {
        // Sticker spots, as scene.ts floats them (FLOAT_SPOTS).
        if (l.y < 0) {
          const n = floor(v.stickers + 0.5)
          let ring = rim(l, 44, -30) * step(0.5, n)
          ring = max(ring, rim(l, 136, -86) * step(1.5, n))
          ring = max(ring, rim(l, 242, -118) * step(2.5, n))
          ring = max(ring, rim(l, 350, -124) * step(3.5, n))
          ring = max(ring, rim(l, 446, -92) * step(4.5, n))
          o = over(o, ACC, ring * ringA)
        }
      }

      // While Claude waits the monitor dims and shows a sleepy :3. While it
      // works the cat's eyes close into happy arcs, marks by its head blink
      // in the state's color, the LED strip under the desk glows and the
      // power lights blink. Each in its own box.
      const idle = 1 - busy
      const blink = 0.5 + 0.5 * sin(time * 7)
      // Eyes shut while Claude works, and for a blink now and then.
      const shut = max(busy, step(fract(time / 5.2 + 0.3), 0.03))
      if (l.x > 181 && l.x < 363 && l.y > 67 && l.y < 187) {
        // The code scrolls: the editor's lines, read from lower down, wrapping
        // every 98 units (clear of the live line and the sticky notes).
        if (l.x < 353 && l.y < 165) {
          const cs = scene.sample(wsUv(vec2(l.x, 67 + mod(l.y - 67 + time * 8, 98)), f))
          o = over(o, cs.rgb, cs.a)
        }
        if (idle > 0.004) {
          o = over(o, vec3(0.153, 0.153, 0.165), 0.72 * idle)
          o = over(o, vec3(0.831, 0.831, 0.847), cover(face(l), 0, lp) * idle)
        }
      } else if (shut > 0.004 && l.x > 116 && l.x < 167 && l.y > 128 && l.y < 148) {
        let ex = 126
        if (l.x > 141.5) {
          ex = 157
        }
        o = over(o, vec3(0.153, 0.153, 0.165), cover((length(vec2((l.x - ex) / 6.4, (l.y - 138) / 7.2)) - 1) * 6.4, 0, lp) * shut)
        o = over(o, vec3(0.957, 0.957, 0.961), cover(happy(l, ex), 1.2, lp) * shut)
      } else if (busy > 0.004 && l.x > 76 && l.x < 98 && l.y > 88 && l.y < 128) {
        const z = min(seg(l, vec2(94, 112), vec2(86, 107)), min(seg(l, vec2(90, 124), vec2(80, 123)), seg(l, vec2(95, 100), vec2(90, 92))))
        o = over(o, LIVE_C, cover(z, 1.2, lp) * busy * blink)
      } else if (l.x > 18 && l.x < 54 && l.y > 158 && l.y < 224) {
        // Steam off the mug: three wavy wisps, dashes rising, faded at both ends.
        let wisp = 0
        for (const j of range(3)) {
          const cx = 30 + 7 * j + 3.2 * sin((220 - l.y) / 28 * 6.2832 + j * 1.7)
          const u = fract((220 - l.y + time * 13.5 + j * 15) / 46)
          wisp = max(wisp, cover(abs(l.x - cx), 1.1, lp) * smoothstep(0, 0.03, u) * (1 - smoothstep(0.23, 0.27, u)))
        }
        const fade = (1 - smoothstep(207.5, 224, l.y)) * smoothstep(158, 200, l.y)
        o = over(o, mix(vec3(0.58, 0.639, 0.722), vec3(0.812, 0.847, 0.902), dk), wisp * fade * 0.55)
      } else if (l.x > 397 && l.x < 419 && l.y > 129 && l.y < 203) {
        // The tower's fans spin behind the glass, their RGB rings cycling.
        const fy = 140 + 26 * clamp(floor((l.y - 140) / 26 + 0.5), 0, 2)
        const r = vec2(l.x - 408, l.y - fy)
        const d = length(r)
        if (d < 9) {
          o = over(o, rgb(time / 3 + fy * 0.027), cover(abs(d - 7.2), 1.1, lp))
          o = over(o, vec3(0.957, 0.957, 0.961), cover(d, 6, lp))
          const a = time * 5
          let blade = 99
          for (const j of range(3)) {
            const t = a + j * 2.0944
            blade = min(blade, seg(r, vec2(0, 0), vec2(6.1 * sin(t + 1.5708), 6.1 * sin(t))))
          }
          o = over(o, vec3(0.631, 0.631, 0.667), cover(blade, 0.8, lp))
          o = over(o, INK, cover(d, 1.6, lp))
        }
      } else if (busy > 0.004 && l.y > 256 && l.y < 270 && l.x > 8 && l.x < WS_W - 8) {
        const u = (l.x - 8) / (WS_W - 16)
        const strip = step(261, l.y) * (1 - step(263, l.y)) * 0.9 + exp(-pow2(l.y - 262) / 6) * 0.35
        o = over(o, mix(ACC, AMB, 1 - abs(2 * u - 1)), strip * busy * (0.7 + 0.3 * sin(time * 3.5)))
      } else if (busy > 0.004 && ((abs(l.x - 358) < 8 && abs(l.y - 191) < 8) || (abs(l.x - 462) < 8 && abs(l.y - 130) < 8))) {
        const led = min(length(vec2(l.x - 358, l.y - 191)) - 1.6, length(vec2(l.x - 462, l.y - 130)) - 2)
        o = over(o, LIVE_C, (cover(led, 0, lp) + exp(-pow2(led + 2) / 6) * 0.4) * busy * blink)
      }

      // The live line on the editor: characters typed so far and a cursor.
      const heat = c1.z
      const show = max(heat, busy)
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
        o = over(o, vec3(0.93, 0.95, 0.97), cur * max(blink, step(0.5, busy)) * 0.9)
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
