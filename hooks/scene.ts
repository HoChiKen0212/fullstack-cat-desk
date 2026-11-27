// The backdrop as one SVG string, in points with no viewBox so the shader can
// find the workstation and the keyboard at the same place.
//
// Light and dark share the markup: colors are CSS variables a
// prefers-color-scheme rule swaps. It is a still picture, as the theme
// examples draw theirs: nothing in it says what Claude is doing, so it is
// drawn again only when the context, the cost estimate or the stickers
// change, and register.tsx holds those while a turn runs. It has no CSS
// motion: under a Shader the app shows the Svg as a picture, so CSS animation
// never plays there; everything rests in its finished pose. desk.ts draws the
// idle motion (code scrolling, fans, steam, blinks, bobbing stickers, the
// heartbeat, the minimap) and everything that follows the work on the GPU
// (the pipeline's live stage, the turn timer, the equalizer, the plaque's
// status, the heatmap's bloom, the cat's happy eyes, the monitor's sleep
// face) from the Shader's values, which change without a redraw.

import { SLOTS, stickerOf } from './stickers'

/** The workstation's box, in its own units, and its margins from the corner. */
export const WS = { w: 480, h: 340 } as const
/**
 * Where the workstation and the plaque sit, as fractions of the backdrop: a
 * box each is fitted into, keeping its shape. Fractions, not pixel widths and
 * breakpoints, because the app may lay the picture out at another size than
 * the shader sees; a fraction of the box is the same place in both. desk.ts
 * fits the workstation the same way (frame).
 */
export const WS_BOX = { x: 0.38, y: 0.64, w: 0.6, h: 0.34 } as const
// The plaque hangs 5% down, below the app's title bar, which covers the top
// of the backdrop (and the kitty on the plaque with it). desk.ts places the
// process module under the plaque from the same numbers.
export const HUD_BOX = { x: 0.125, y: 0.05, w: 0.16, h: 0.11 } as const
// The activity widget hangs in the upper right, its right edge as far in as
// the plaque's left edge, clear of the chat column; desk.ts finds it from the
// same numbers (DEV_* there). Its viewBox, and the heatmap and minimap in it.
export const DEV_BOX = { x: 0.72, y: 0.05, w: 0.155, h: 0.2 } as const
const DEV_W = 260
const DEV_H = 136
/** Heatmap cells: a ring of one per turn, in columns of 5. */
export const HEAT_CELLS = 70
const HM = { x: 14, y: 30, cell: 11, step: 14, rows: 5 } as const
const MM = { x: 222, y: 28, w: 26, h: 98, row: 2.8 } as const
const pct = (v: number) => `${n(v * 100)}%`
/** Where the keyboard sits in the workstation, and the code editor's live line. */
export const KEYS = { x: 196, y: 238, w: 130, h: 12 } as const
export const LIVE = { x: 196, y: 180, w: 160 } as const

export type SceneState = {
  /** Context fill, 0 to 100. */
  percent: number
  /** The bar's previous fill, so it can slide from there. */
  fromPercent: number
  /** Average context tokens a prompt adds, or undefined before the first. */
  perPrompt: number | undefined
  /** Sticker ids to show, best first, and which of them just arrived. */
  stack: readonly string[]
  fresh: readonly string[]
  /** Heatmap levels, 0 to 4, one per turn in a ring (turn mod HEAT_CELLS). */
  cells: readonly number[]
  /** Turns finished, and the last one's length in seconds. */
  turns: number
  last: number | undefined
}

const n = (v: number) => Math.round(v * 100) / 100
const rand = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}
const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k` : `${Math.round(v)}`)

const STYLE = `
svg{--bg:#0b101b;--bg2:#121a2b;--grid:#38bdf8;--gridop:.05;--grain:#9fb3d1;--grainop:.07;
--ink:#eef2f8;--muted:#9aa6b8;--panel:#121a29;--panelop:.82;--line:#2a3550;
--frame:#26324a;--sky1:#0b1430;--sky2:#1d2b55;
--hc0:#162033;--acc:#38bdf8;--ok:#7ddc9f;--steam:#cfd8e6;--shadow:#000;--shop:.35;--rim:#9fdcf5;--halo:.5;--crim:#9fdcf5;--crimop:.45;--whisk:#e4e4e7}
@media (prefers-color-scheme: light){svg{--bg:#f5f6f8;--bg2:#e7ebf0;--grid:#0284c7;--gridop:.06;--grain:#64748b;--grainop:.06;
--ink:#1e293b;--muted:#526077;--panel:#ffffff;--panelop:.86;--line:#cfd6e0;
--frame:#b9c3d0;--sky1:#1e3a6e;--sky2:#5b7fc0;
--hc0:#dfe5ee;--acc:#0284c7;--ok:#2f8a5f;--steam:#94a3b8;--shadow:#334155;--shop:.22;--rim:#7cc8ec;--halo:.32;--crim:#7cc8ec;--crimop:0;--whisk:#27272a}}
text{font-family:ui-monospace,Menlo,Consolas,monospace}
.bg{fill:var(--bg)}.vg{stop-color:var(--bg2)}
.gd{stroke:var(--grid);opacity:var(--gridop)}
.gr{fill:var(--grain);opacity:var(--grainop)}
.ink{fill:var(--ink)}.mut{fill:var(--muted)}
.panel{fill:var(--panel);opacity:var(--panelop)}
.ln{stroke:var(--line)}
.frm{fill:var(--frame)}.s1{stop-color:var(--sky1)}.s2{stop-color:var(--sky2)}
.sh{fill:var(--shadow);opacity:var(--shop)}
.barf{transform-box:fill-box;transform-origin:0 0;transform:scaleX(var(--t))}
.bar{fill:var(--acc)}.bar.hot{fill:#f59e0b}
.crim{stroke:var(--crim);opacity:var(--crimop)}.whisk{stroke:var(--whisk)}
.pwr{fill:var(--ok)}
.rgb{stroke:#f472b6}
.ray{stroke:#f472b6}.rays{opacity:.55}
.kglow{opacity:.35}
.halo{opacity:var(--halo)}
.proc{opacity:.8}
@media (max-width:959px){.proc{display:none}}
.pg{fill:var(--panel);opacity:.62}.pe{fill:none;stroke:var(--line)}
.bus{stroke:var(--line);stroke-width:1.2}
.nr{fill:none;stroke:var(--line);stroke-width:1.2}.nf{fill:var(--muted);opacity:.3}
.wv{fill:none;stroke:var(--muted);stroke-width:1.1;stroke-linejoin:round;opacity:.5}
.sg{fill:var(--muted);opacity:.22}
.lg{fill:none;stroke:var(--muted);stroke-width:3.2;stroke-linecap:round;opacity:.13}
.ll{fill:none;stroke:var(--ink);stroke-width:3.2;stroke-linecap:round;opacity:.72}.lld{fill:var(--ink);opacity:.72}
.eqt{fill:var(--muted);opacity:.07}.eqr{fill:var(--muted);opacity:.35}
.dev{opacity:.85}
@media (max-width:959px){.dev{display:none}}
.hc0{fill:var(--hc0)}.hc1{fill:#0ea5e9;opacity:.45}.hc2{fill:#0ea5e9}.hc3{fill:#38bdf8}.hc4{fill:#34d399}
.mm{opacity:.6}
`

// ---------- background ----------

const grain = () => {
  const r = rand(7741)
  let s = ''
  for (let i = 0; i < 70; i++) {
    s += `<circle cx="${n(r() * 97)}" cy="${n(r() * 101)}" r="${n(0.3 + r() * 0.5)}"/>`
  }
  return s
}

// ---------- process pipeline: in the left margin under the plaque ----------
// A still picture, like the rest: every stage, status word, wave and bar is
// drawn dim here, and desk.ts lights what Claude is doing on the GPU from the
// Shader's values, so a phase change never redraws the picture. desk.ts
// places its light from the numbers below; keep the two in step.

const STAGES = ['01 INGEST', '02 REASONING', '03 TOOL / EXEC', '04 STREAM'] as const
const SUBLABELS = ['PROMPT + CONTEXT', 'PLAN + REASON', 'RUN TOOLS', 'SEND TOKENS'] as const
// The status words, each centered on its x; desk.ts rings the live one
// (PROC_CHIPS there).
const PROC_WORDS: readonly [string, number][] = [
  ['READY', 34.5],
  ['THINK', 81.5],
  ['TOOL', 125.8],
  ['STREAM', 172.8],
  ['200 OK', 225.2],
]
// In the module's own points, a tall panel filling the margin: the stages
// down the top, the throughput wave and the bars across, the turn timer and
// the equalizer below.
const PANEL_W = 300
const PANEL_H = 620
const NODE_X = 22
const NODE_Y = 66
const NODE_DY = 54
const WAVE_X = 15
const WAVE_W = 270
const WAVE_Y = 278
const WAVE_H = 88
// The timer's box, and its seven-segment digits (hundreds, tens, ones, then
// tenths after the point), each DIG_W by DIG_H; desk.ts lights the same.
const TIMER_Y = 454
const DIG_X = [126, 156, 186, 226] as const
const DIG_Y = 466
const DIG_W = 20
const DIG_H = 36
// The equalizer's 12 bars: from x 15 every 22.5, 15 wide, EQ_TOP to EQ_BOT.
const EQ_TOP = 548
const EQ_BOT = 600
const EQ_N = 12

// A seven-segment digit's strokes, a to g, as desk.ts draws them.
const SEGS7: readonly [number, number, number, number][] = [
  [3, 1.8, DIG_W - 3, 1.8],
  [DIG_W - 1.8, 3, DIG_W - 1.8, DIG_H / 2 - 2],
  [DIG_W - 1.8, DIG_H / 2 + 2, DIG_W - 1.8, DIG_H - 3],
  [3, DIG_H - 1.8, DIG_W - 3, DIG_H - 1.8],
  [1.8, DIG_H / 2 + 2, 1.8, DIG_H - 3],
  [1.8, 3, 1.8, DIG_H / 2 - 2],
  [3, DIG_H / 2, DIG_W - 3, DIG_H / 2],
]
// Which strokes each digit lights.
const DIGIT_SEGS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'] as const
const strokes = (x: number, lit: string) =>
  SEGS7.map(([a, b, c, d], i) => (lit.includes('abcdefg'[i] ?? '') ? `M${n(x + a)},${n(DIG_Y + b)}L${n(x + c)},${n(DIG_Y + d)}` : '')).join('')

// The timer: every stroke dim, and the last turn's length lit over them.
const timer = (last: number | undefined) => {
  let ghost = ''
  for (const x of DIG_X) {
    ghost += strokes(x, 'abcdefg')
  }
  let s = `<path d="${ghost}" class="lg"/><circle cx="218.5" cy="${DIG_Y + DIG_H - 1.8}" r="2" class="mut" opacity=".2"/>`
  if (last !== undefined) {
    const t = Math.min(9999, Math.round(last * 10))
    const digits = [Math.floor(t / 1000) % 10, Math.floor(t / 100) % 10, Math.floor(t / 10) % 10, t % 10]
    let lit = ''
    digits.forEach((d, i) => {
      if (i > 0 || t >= 1000) {
        lit += strokes(DIG_X[i] ?? 0, DIGIT_SEGS[d] ?? '')
      }
    })
    s += `<path d="${lit}" class="ll"/><circle cx="218.5" cy="${DIG_Y + DIG_H - 1.8}" r="2" class="lld"/>`
  }
  return s
}

// Two periods of a heartbeat blip, so it can slide by one.
const heartbeat = () => {
  const mid = WAVE_Y + WAVE_H / 2
  let d = ''
  for (let o = 0; o <= WAVE_W; o += WAVE_W) {
    const x = WAVE_X + o
    d += `M${x},${mid}H${x + 118}L${x + 124},${mid - 4}L${x + 129},${mid + 5}L${x + 135},${mid - 22}L${x + 141},${mid + 10}L${x + 146},${mid}H${x + WAVE_W}`
  }
  return d
}

// A bar of dim LED blocks across the panel; desk.ts lights them.
const blocks = (y: number) => {
  let d = ''
  for (let i = 0; i < WAVE_W / 5; i++) {
    d += `M${WAVE_X + i * 5},${y}h3.6v6h-3.6Z`
  }
  return `<path d="${d}" class="sg"/>`
}

const proc = (last: number | undefined) => {
  const busEnd = NODE_Y + 3 * NODE_DY
  let s = `<svg x="12.5%" y="17%" width="19%" height="68%" viewBox="-24 0 324 ${PANEL_H + 5}" preserveAspectRatio="xMinYMin meet" overflow="visible" class="proc">`
  s += `<defs><clipPath id="cd-pwc"><rect x="${WAVE_X}" y="${WAVE_Y}" width="${WAVE_W}" height="${WAVE_H}" rx="5"/></clipPath>`
  s += `</defs>`
  // Frosted glass.
  s += `<rect width="${PANEL_W}" height="${PANEL_H}" rx="12" class="pg"/><rect x=".5" y=".5" width="${PANEL_W - 1}" height="${PANEL_H - 1}" rx="11.5" class="pe"/>`
  s += `<text x="15" y="20" font-size="9" letter-spacing="1.2" class="mut">PROC // PIPELINE</text>`
  for (const [word, x] of PROC_WORDS) {
    s += `<text x="${x}" y="39.8" font-size="8" font-weight="700" letter-spacing=".6" text-anchor="middle" class="mut">${word}</text>`
  }
  // The bus and the four stages.
  s += `<path d="M${NODE_X},${NODE_Y}V${busEnd}" class="bus"/>`
  STAGES.forEach((label, k) => {
    const y = NODE_Y + k * NODE_DY
    s += `<circle cx="${NODE_X}" cy="${y}" r="7" class="nr"/><circle cx="${NODE_X}" cy="${y}" r="4.4" class="nf"/>`
    s += `<text x="40" y="${y}" font-size="10.5" letter-spacing=".7" class="ink" opacity=".8">${label}</text>`
    s += `<text x="40" y="${y + 13}" font-size="7.5" letter-spacing=".6" class="mut">${SUBLABELS[k]}</text>`
  })
  // Throughput: a resting heartbeat; desk.ts draws the live wave over it.
  s += `<text x="${WAVE_X}" y="${WAVE_Y - 8}" font-size="8" letter-spacing="1" class="mut">THROUGHPUT</text>`
  s += `<rect x="${WAVE_X}" y="${WAVE_Y}" width="${WAVE_W}" height="${WAVE_H}" rx="5" fill="none" class="pe" opacity=".7"/>`
  s += `<path d="M${WAVE_X},${WAVE_Y + WAVE_H / 2}H${WAVE_X + WAVE_W}" class="ln" stroke-width=".5" opacity=".6"/>`
  s += `<g clip-path="url(#cd-pwc)"><path d="${heartbeat()}" class="wv"/></g>`
  // CPU and TOK/S.
  const barY = WAVE_Y + WAVE_H + 22
  s += `<text x="${WAVE_X}" y="${barY}" font-size="8" letter-spacing="1" class="mut">CPU</text>`
  s += blocks(barY + 5)
  s += `<text x="${WAVE_X}" y="${barY + 30}" font-size="8" letter-spacing="1" class="mut">TOK/S</text>`
  s += blocks(barY + 35)
  // The turn timer: ELAPSED and the last turn's length; desk.ts runs it live.
  s += `<text x="${WAVE_X}" y="${TIMER_Y - 8}" font-size="8" letter-spacing="1" class="mut">ELAPSED</text>`
  s += `<rect x="10" y="${TIMER_Y}" width="280" height="66" rx="7" class="pg"/>`
  s += `<text x="22" y="${TIMER_Y + 26}" font-size="9" font-weight="700" letter-spacing="1" class="ink" opacity=".75">TURN</text>`
  s += `<text x="22" y="${TIMER_Y + 40}" font-size="7" letter-spacing=".6" class="mut">SECONDS</text>`
  s += timer(last)
  s += `<text x="254" y="${DIG_Y + DIG_H - 1}" font-size="13" font-weight="700" class="mut">s</text>`
  // The token equalizer: 12 dim tracks with a resting nub each; desk.ts
  // makes them dance while Claude works.
  s += `<text x="${WAVE_X}" y="${EQ_TOP - 8}" font-size="8" letter-spacing="1" class="mut">TOKEN EQ</text>`
  let tracks = ''
  let nubs = ''
  for (let i = 0; i < EQ_N; i++) {
    const x = WAVE_X + i * 22.5
    tracks += `M${x},${EQ_TOP}h15v${EQ_BOT - EQ_TOP}h-15Z`
    nubs += `M${x},${EQ_BOT - 3.2}h15v3.2h-15Z`
  }
  s += `<path d="${tracks}" class="eqt"/><path d="${nubs}" class="eqr"/>`
  s += `</svg>`
  return s
}

// ---------- the activity widget: upper right ----------
// A git-style heatmap, one cell per finished turn (a ring: the cell after the
// newest is the oldest), and a code minimap. desk.ts blooms the newest cell,
// warms the next as you type or Claude works, and scrolls and lights the
// minimap.

const minimap = () => {
  const r = rand(5527)
  let s = ''
  const rows = Math.floor(MM.h / MM.row)
  for (let i = 0; i < rows; i++) {
    let x = MM.x + 1 + Math.floor(r() * 4) * 2
    const comment = r() < 0.12
    const count = comment ? 1 : 1 + Math.floor(r() * 3)
    for (let t = 0; t < count && x < MM.x + MM.w - 2; t++) {
      const w = Math.min(MM.x + MM.w - 1 - x, 2 + Math.floor(r() * (comment ? 18 : 9)))
      const c = comment ? '#5c6b84' : SYNTAX[Math.floor(r() * SYNTAX.length)] ?? '#82aaff'
      s += `<rect x="${n(x)}" y="${n(MM.y + i * MM.row + 0.6)}" width="${n(w)}" height="1.6" fill="${c}"/>`
      x += w + 1.4
    }
  }
  return s
}


const devWidget = (st: SceneState) => {
  let s = `<svg x="${pct(DEV_BOX.x)}" y="${pct(DEV_BOX.y)}" width="${pct(DEV_BOX.w)}" height="${pct(DEV_BOX.h)}" viewBox="0 0 ${DEV_W} ${DEV_H}" preserveAspectRatio="xMaxYMin meet" overflow="visible" class="dev">`
  s += `<rect width="${DEV_W}" height="${DEV_H}" rx="10" class="pg"/><rect x=".5" y=".5" width="${DEV_W - 1}" height="${DEV_H - 1}" rx="9.5" class="pe"/>`
  s += `<text x="${HM.x}" y="19" font-size="9" letter-spacing="1.2" class="mut">DEV // ACTIVITY</text>`
  s += `<text x="207" y="19" font-size="7.5" letter-spacing=".6" text-anchor="end" class="mut">${st.turns} ${st.turns === 1 ? 'TURN' : 'TURNS'}</text>`
  const byLevel = ['', '', '', '', '']
  for (let i = 0; i < HEAT_CELLS; i++) {
    const level = Math.max(0, Math.min(4, Math.round(st.cells[i] ?? 0)))
    const x = HM.x + Math.floor(i / HM.rows) * HM.step
    const y = HM.y + (i % HM.rows) * HM.step
    byLevel[level] += `<rect x="${x}" y="${y}" width="${HM.cell}" height="${HM.cell}" rx="2.2"/>`
  }
  byLevel.forEach((cells, level) => {
    s += `<g class="hc${level}">${cells}</g>`
  })
  // The legend, and the last turn's length.
  const ly = HM.y + HM.rows * HM.step + 9
  s += `<text x="${HM.x}" y="${ly + 6.5}" font-size="6.5" letter-spacing=".6" class="mut">LESS</text>`
  for (let level = 0; level < 5; level++) {
    s += `<rect x="${36 + level * 10}" y="${ly}" width="8" height="8" rx="1.8" class="hc${level}"/>`
  }
  s += `<text x="90" y="${ly + 6.5}" font-size="6.5" letter-spacing=".6" class="mut">MORE</text>`
  s += `<text x="207" y="${ly + 6.5}" font-size="6.5" letter-spacing=".6" text-anchor="end" class="mut">${st.last === undefined ? 'NO TURNS YET' : `LAST ${st.last.toFixed(1)}s`}</text>`
  // The minimap, beside a divider.
  s += `<path d="M214,${MM.y - 2}V${MM.y + MM.h + 2}" class="ln" stroke-width=".8" opacity=".6"/>`
  s += `<rect x="${MM.x - 2}" y="${MM.y - 2}" width="${MM.w + 4}" height="${MM.h + 4}" rx="3" class="pg"/>`
  s += `<g class="mm">${minimap()}</g>`
  s += `</svg>`
  return s
}

// ---------- HUD: the hanging plaque ----------

// The plaque's pixel tuxedo cat.
const FUR = '#171a24'
const WHITE = '#f1f5f9'
// The doodle tuxedo: black fur (a lighter black for the far arm), white
// markings, one dark ink line; desk.ts uses the same for the forearms.
const CAT = '#27272a'
const CAT2 = '#34343a'
const CAT_WHITE = '#ffffff'
const INK = '#0a0a0a'
// Its outline, in workstation units: a soft body, and a wide head with two
// pointed ears in one slightly wobbly line, as if drawn by hand.
const CAT_BODY = 'M106,170C94,186 86,214 84,258H174C174,232 172,200 166,172Z'
const CAT_HEAD = 'M102,162C94,150 95,128 106,116C106,106 107,96 110,88C117,94 123,101 128,108C137,105 149,105 157,107C163,99 168,93 174,88C177,98 177,110 175,119C184,130 186,150 180,162C172,175 156,180 141,180C125,180 109,174 102,162Z'

// A small pixel tuxedo cat: X black fur, W white, E eye, N nose.
const PIXEL_CAT = [
  'X....X......',
  'XX..XX......',
  'XXXXXX......',
  'XEXXEX......',
  'XWNNWX....W.',
  'XXWWXX....X.',
  '.XXWWXX..X..',
  '.XXWWXXXX...',
  '.XXXXXXXX...',
  '.WW.WW.WW...',
]

const pixelCat = (x: number, y: number) => {
  const px = 3
  let body = ''
  let white = ''
  let eyes = ''
  let nose = ''
  PIXEL_CAT.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = row[i]
      const r = `M${x + i * px},${y + j * px}h${px}v${px}h-${px}Z`
      if (c !== '.') {
        body += r
      }
      if (c === 'W') {
        white += r
      } else if (c === 'E') {
        eyes += r
      } else if (c === 'N') {
        nose += r
      }
    }
  })
  // A one-point rim of screen light: the silhouette nudged four ways under the fur.
  const rimLayer = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]
    .map(([dx, dy]) => `<path d="${body}" transform="translate(${dx} ${dy})"/>`)
    .join('')
  return `<g fill="var(--rim)" opacity=".85">${rimLayer}</g><path d="${body}" fill="${FUR}"/><path d="${white}" fill="${WHITE}"/>` +
    `<path d="${nose}" fill="#f28b9a"/><path d="${eyes}" fill="#b8e986" class="blink"/>`
}

// The plaque's status words, each centered on its x; desk.ts rings the live
// one (HUD_CHIPS there).
const HUD_WORDS: readonly [string, number][] = [
  ['READY', 33],
  ['BUILD', 84],
  ['DONE', 135],
]

const hud = (st: SceneState) => {
  const W = 168
  const p = Math.max(0, Math.min(100, st.percent))
  const est = st.perPrompt === undefined ? 'no prompts yet' : `~${k(st.perPrompt)} / prompt`
  const words = HUD_WORDS.map(([word, x]) => `<text x="${x}" y="95.5" font-size="8.5" font-weight="700" letter-spacing=".8" text-anchor="middle" class="mut">${word}</text>`).join('')
  return `<svg x="${pct(HUD_BOX.x)}" y="${pct(HUD_BOX.y)}" width="${pct(HUD_BOX.w)}" height="${pct(HUD_BOX.h)}" viewBox="-24 -2 216 116" preserveAspectRatio="xMinYMin meet" overflow="visible"><g class="sway">
<path d="M24,0V32M144,0V32" class="ln" stroke-width="1"/>
<rect x="20" y="0" width="8" height="2.5" rx="1" class="frm"/><rect x="140" y="0" width="8" height="2.5" rx="1" class="frm"/>
<rect x="0" y="32" width="${W}" height="78" rx="9" class="panel"/>
<rect x="0.5" y="32.5" width="${W - 1}" height="77" rx="8.5" fill="none" class="ln"/>
${pixelCat(66, 2)}
<text x="12" y="57" font-size="16" font-weight="700" class="ink">${Math.round(p)}%</text>
<text x="${12 + String(Math.round(p)).length * 9.6 + 14}" y="57" font-size="9" class="mut">context</text>
<rect x="12" y="63" width="${W - 24}" height="5" rx="2.5" class="ln" fill="none" stroke-width=".8"/>
<rect x="12" y="63" width="${W - 24}" height="5" rx="2.5" class="bar${p > 85 ? ' hot' : ''} barf" style="--f:${n(st.fromPercent / 100)};--t:${n(p / 100)}"/>
<text x="${W - 12}" y="75.5" font-size="6.5" class="mut" text-anchor="end">${est}</text>
<path d="M10,80H${W - 10}" class="ln" stroke-width=".8"/>
${words}
</g></svg>`
}

// ---------- the workstation ----------

const SYNTAX = ['#c792ea', '#82aaff', '#c3e88d', '#f78c6c', '#89ddff', '#ffcb6b']

const codeLines = () => {
  const r = rand(3191)
  let s = ''
  const lines: string[] = []
  for (let i = 0; i < 36; i++) {
    let x = 196 + Math.floor(r() * 4) * 6
    let row = ''
    const comment = r() < 0.12
    const count = comment ? 1 : 1 + Math.floor(r() * 4)
    for (let t = 0; t < count && x < 352; t++) {
      const w = Math.min(352 - x, 6 + Math.floor(r() * (comment ? 60 : 28)))
      const c = comment ? '#5c6b84' : SYNTAX[Math.floor(r() * SYNTAX.length)] ?? '#82aaff'
      row += `<rect x="${x}" y="Y" width="${w}" height="3" rx="1" fill="${c}"/>`
      x += w + 3
    }
    lines.push(row)
  }
  for (let rep = 0; rep < 2; rep++) {
    lines.forEach((row, i) => {
      const y = 70 + (rep * 36 + i) * 7
      s += row.replace(/y="Y"/g, `y="${y}"`)
      s += `<rect x="183" y="${y}" width="${3 + ((i * 7) % 3) * 2}" height="3" rx="1" fill="#3b4a66"/>`
    })
  }
  return s
}

const CODE = codeLines()

// One doodle arm: a rim of screen light where the backdrop is dark, the ink
// line, the black fur, and a round white paw with its own ink line and toes.
const arm = (upper: string, fore: string, width: number, fur: string, px: number, py: number, rx: number, ry: number) =>
  `<path d="${upper} ${fore.replace('M', 'L')}" fill="none" class="crim" stroke-width="${width + 5}" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<path d="${upper} ${fore.replace('M', 'L')}" fill="none" stroke="${INK}" stroke-width="${width + 2.6}" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<path d="${upper} ${fore.replace('M', 'L')}" fill="none" stroke="${fur}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>` +
  `<ellipse cx="${px}" cy="${py}" rx="${rx}" ry="${ry}" fill="${CAT_WHITE}" stroke="${INK}" stroke-width="1.3"/>` +
  `<path d="M${n(px - 2)},${n(py + ry - 0.4)}v-2.4M${n(px + 2)},${n(py + ry - 0.4)}v-2.4" stroke="${INK}" stroke-width=".8" stroke-linecap="round" opacity=".55"/>`

const sticky = (x: number, y: number, rot: number, color: string) =>
  `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="1" y="1.5" width="18" height="17" class="sh"/><rect width="18" height="17" fill="${color}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/><rect width="18" height="3.5" fill="#000" opacity=".06"/>` +
  `<path d="M3,8h11M3,11.5h8" stroke="#475569" stroke-width=".8" stroke-linecap="round" opacity=".7"/></g>`

const espresso = (x: number, y: number) =>
  `<g transform="translate(${x} ${y})"><ellipse cx="6" cy="8.5" rx="8" ry="2" class="sh"/><ellipse cx="6" cy="8" rx="8" ry="1.8" fill="#fafafa" stroke="${INK}" stroke-width="1.2"/>` +
  `<path d="M0,0H12L11,7H1Z" fill="#fafafa" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/><path d="M12,1.5C15,1.5 15,5 11.5,5" fill="none" stroke="${INK}" stroke-width="1.4"/><ellipse cx="6" cy="0.4" rx="6" ry="1.2" fill="#5b3a29"/></g>`

// Where the stickers float: an airy arc in the open space above and to the
// upper left of the workstation, clear of the desk and the monitors.
// desk.ts glows round the same spots.
const FLOAT_SPOTS: readonly [number, number, number][] = [
  [44, -30, -6],
  [136, -86, 8],
  [242, -118, -3],
  [350, -124, 10],
  [446, -92, -8],
]
const STICKER_SCALE = 1.45

const sticker = (id: string, slot: number, isNew: boolean) => {
  const def = stickerOf(id)
  const at = FLOAT_SPOTS[slot]
  if (def === undefined || at === undefined) {
    return ''
  }
  const [x, y, rot] = at
  const w = n(def.label.length * 3.95 + 10)
  const h = 12
  return `<g transform="translate(${x} ${y})">
<g><g>
<radialGradient id="halo-${def.id}"><stop offset="0" stop-color="${def.bg}" stop-opacity=".8"/><stop offset=".55" stop-color="${def.bg}" stop-opacity=".25"/><stop offset="1" stop-color="${def.bg}" stop-opacity="0"/></radialGradient>
<ellipse rx="${n(w * 0.75 * STICKER_SCALE + 16)}" ry="${n(h * STICKER_SCALE + 10)}" fill="url(#halo-${def.id})" class="halo"/>
<g transform="scale(${STICKER_SCALE}) rotate(${rot})"><g class="stk${isNew ? ' new' : ''}">
<rect x="${n(-w / 2 - 1.2)}" y="${-h / 2 + 1.2}" width="${n(w + 4)}" height="${h + 4}" rx="5" class="sh"/>
<rect x="${n(-w / 2 - 2)}" y="${-h / 2 - 2}" width="${n(w + 4)}" height="${h + 4}" rx="5" fill="#f8fafc" stroke="${INK}" stroke-width="1.3"/>
<rect x="${n(-w / 2)}" y="${-h / 2}" width="${w}" height="${h}" rx="3.5" fill="${def.bg}"/>
<text x="0" y="2.2" font-size="6.2" font-weight="700" fill="${def.fg}" text-anchor="middle" letter-spacing=".2">${def.label}</text>
<path d="M${n(-w / 2 + 2)},${-h / 2 + 1}h${n(w * 0.45)}l-5,4.5h${n(-w * 0.45 + 3)}Z" fill="#ffffff" opacity=".22"/>
</g></g></g></g></g>`
}

const stars = (p: number) => {
  const r = rand(2203)
  const count = 4 + Math.round(p * 22)
  let s = ''
  for (let i = 0; i < 26; i++) {
    const x = n(22 + r() * 90)
    const y = n(22 + r() * 62)
    const big = r() < 0.2
    r() // a draw once spent on the twinkle; kept so the stars stay put
    if (i < count) {
      s += `<circle cx="${x}" cy="${y}" r="${big ? 0.9 : 0.55}" fill="#f8fafc"/>`
    }
  }
  return s
}

// A round PC fan behind the tower's glass: an RGB ring and three blades that spin.
const fan = (cx: number, cy: number, r: number, delay: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4f4f5" stroke="${INK}" stroke-width="1.4"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${n(r - 1.8)}" fill="none" stroke-width="2.2" class="rgb"/>` +
  `<g class="fan" style="transform-origin:${cx}px ${cy}px"><path d="M${cx},${cy}q${n(r * 0.2)},${n(-r * 0.75)} ${n(r * 0.62)},${n(-r * 0.38)}M${cx},${cy}q${n(r * 0.55)},${n(r * 0.55)} ${n(-r * 0.05)},${n(r * 0.72)}M${cx},${cy}q${n(-r * 0.75)},${n(r * 0.2)} ${n(-r * 0.6)},${n(-r * 0.4)}" fill="none" stroke="#a1a1aa" stroke-width="1.6" stroke-linecap="round"/></g>` +
  `<circle cx="${cx}" cy="${cy}" r="1.6" fill="${INK}"/>`

const workstation = (st: SceneState) => {
  const p = Math.max(0, Math.min(100, st.percent)) / 100
  const ink = (w = 2.4) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`

  // A doodled window with a night sky that deepens as the context fills.
  let s = `<rect x="14" y="14" width="106" height="92" rx="5" fill="#fafafa" ${ink(2.6)}/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="url(#cd-sky)"/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="#030614" opacity="${n(0.1 + p * 0.6)}"/>`
  s += stars(p)
  s += `<path d="M96,32a9,9 0 1 0 6,15a7,7 0 1 1 -6,-15Z" fill="#fef3c7"/>`
  s += `<path d="M67,21V99M21,60H113" stroke="#fafafa" stroke-width="3"/><path d="M67,21V99M21,60H113" fill="none" ${ink(1.2)} opacity=".5"/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="none" ${ink(1.6)}/>`

  // The monitor, grey with a thick ink line, code scrolling; desk.ts dims it
  // and draws a big :3 while Claude waits. Coloured plugs and cables at its back.
  s += `<rect x="263" y="192" width="20" height="44" fill="#71717a" ${ink(2.4)}/>`
  s += `<path d="M236,244C238,236 246,234 273,234C300,234 308,236 310,244Z" fill="#71717a" ${ink(2.4)}/>`
  s += `<rect x="172" y="58" width="200" height="138" rx="9" fill="#52525b" ${ink(2.8)}/>`
  s += `<rect x="181" y="67" width="182" height="120" rx="4" fill="#27272a" ${ink(1.8)}/>`
  s += `<g clip-path="url(#cd-cs1)"><rect x="180" y="${LIVE.y - 2}" width="184" height="7" fill="#38bdf8" opacity=".07"/>`
  s += `<g class="code">${CODE}</g></g>`
  s += `<circle cx="358" cy="191" r="1.6" class="pwr"/>`
  s += `<path d="M206,196c-2,10 -6,18 -14,26c-8,8 -12,16 -12,30M226,196c0,14 4,22 2,40" fill="none" ${ink(1.6)}/>`
  s += `<rect x="202" y="193" width="7" height="5" rx="1" fill="#ef4444" ${ink(1.1)}/><rect x="212" y="193" width="7" height="5" rx="1" fill="#3b82f6" ${ink(1.1)}/><rect x="222" y="193" width="7" height="5" rx="1" fill="#facc15" ${ink(1.1)}/>`

  // Sticky notes doodled on the bezel, one more each 20% of context from 25%.
  const notes: [number, number, number, string][] = [
    [174, 46, -6, '#fde68a'],
    [354, 50, 5, '#fbcfe8'],
    [174, 168, 4, '#bbf7d0'],
    [400, 104, -4, '#bfdbfe'],
  ]
  notes.forEach(([x, y, r, c], i) => {
    if (p * 100 >= 25 + i * 20) {
      s += sticky(x, y, r, c)
    }
  })

  // A glass PC tower on the desk: RGB fans that spin, a graphics card, and
  // rays of coloured light that pulse.
  s += `<g class="rays"><path d="M472,150l12,-6M474,166l14,0M472,182l12,6M470,136l8,-9M470,196l8,9" fill="none" stroke-width="2.4" stroke-linecap="round" class="ray"/></g>`
  s += `<rect x="384" y="118" width="86" height="132" rx="4" fill="#fafafa" ${ink(2.6)}/>`
  s += `<rect x="390" y="124" width="62" height="120" rx="2" fill="#e4e4e7" ${ink(1.4)}/>`
  s += fan(408, 140, 9, 0) + fan(408, 166, 9, 0.7) + fan(408, 192, 9, 1.4)
  s += `<rect x="424" y="132" width="22" height="30" rx="2" fill="#d4d4d8" ${ink(1.2)}/><path d="M428,138h14M428,143h14M428,148h10" fill="none" stroke="#a1a1aa" stroke-width="1.4" stroke-linecap="round"/>`
  s += `<rect x="422" y="176" width="26" height="9" rx="1.5" fill="#3f3f46" ${ink(1.2)}/><path d="M424,180.5h22" fill="none" stroke-width="1.6" class="rgb"/>`
  s += `<path d="M396,226h50M396,232h50" fill="none" stroke="#a1a1aa" stroke-width="1.4" stroke-linecap="round"/>`
  s += `<path d="M456,128v112" fill="none" ${ink(1.2)} opacity=".5"/><circle cx="462" cy="130" r="2" class="pwr"/>`
  s += `<path d="M392,250v6M462,250v6" fill="none" ${ink(2.4)}/>`

  // The mouse, its cable running to the tower.
  s += `<path d="M352,246c8,-2 18,4 30,-4" fill="none" ${ink(1.4)}/>`
  s += `<ellipse cx="346" cy="246" rx="7" ry="4.6" fill="#fafafa" ${ink(1.8)}/><path d="M346,241.6v3" fill="none" ${ink(1.2)}/>`

  // The cat: a doodled tuxedo, black with a white mask, bib and paws, drawn
  // behind the keyboard and the desk. Its tail hangs below the desk and
  // sways; a rim of screen light lets the black fur read on a dark backdrop.
  const TAIL = 'M96,256C94,280 74,286 74,304C74,320 96,322 96,308'
  s += `<g class="tail">`
  s += `<path d="${TAIL}" fill="none" class="crim" stroke-width="13" stroke-linecap="round"/>`
  s += `<path d="${TAIL}" fill="none" stroke="${INK}" stroke-width="10.4" stroke-linecap="round"/>`
  s += `<path d="${TAIL}" fill="none" stroke="${CAT}" stroke-width="6.4" stroke-linecap="round"/>`
  s += `<path d="${TAIL}" pathLength="100" stroke-dasharray="0 84 16" fill="none" stroke="${CAT_WHITE}" stroke-width="6.4" stroke-linecap="round"/>`
  s += `</g>`
  s += `<path d="${CAT_BODY}" fill="none" class="crim" stroke-width="7"/>`
  s += `<path d="${CAT_BODY}" fill="${CAT}" ${ink(2.6)}/>`
  s += `<path d="M126,184C134,196 148,196 156,188C162,210 162,236 160,262H124C120,236 118,208 126,184Z" fill="${CAT_WHITE}" ${ink(1.8)}/>`
  s += `<g class="head">`
  s += `<path d="${CAT_HEAD}" fill="none" class="crim" stroke-width="7"/>`
  s += `<path d="${CAT_HEAD}" fill="${CAT}" ${ink(2.6)}/>`
  s += `<path d="M110,101c1,5 4,9 8,10M166,99c-1,5 -3,9 -7,12" fill="none" stroke="#f9a8d4" stroke-width="2.4" stroke-linecap="round"/>`
  // The white mask: a blaze between the eyes, widening over muzzle and chin.
  s += `<path d="M104,162C110,152 124,149 134,151C136,140 138,126 141,113C144,126 146,140 148,151C158,149 172,152 178,162C171,175 156,180 141,180C126,180 111,175 104,162Z" fill="${CAT_WHITE}"/>`
  // Eyes: big round ones that blink; desk.ts turns them to happy arcs while Claude works.
  s += `<g class="eo"><g class="eyes"><ellipse cx="126" cy="138" rx="4.6" ry="5.4" fill="#d9f99d" ${ink(1.4)}/><ellipse cx="157" cy="138" rx="4.6" ry="5.4" fill="#d9f99d" ${ink(1.4)}/>`
  s += `<ellipse cx="127" cy="139" rx="2.4" ry="3.6" fill="${INK}"/><ellipse cx="158" cy="139" rx="2.4" ry="3.6" fill="${INK}"/>`
  s += `<circle cx="128" cy="136.6" r="1.1" fill="#fff"/><circle cx="159" cy="136.6" r="1.1" fill="#fff"/></g></g>`
  // Pink cheeks, a tiny nose and an ω mouth on the white muzzle.
  s += `<ellipse cx="119" cy="160" rx="6" ry="3.4" fill="#fda4af" opacity=".8"/><ellipse cx="164" cy="160" rx="6" ry="3.4" fill="#fda4af" opacity=".8"/>`
  s += `<path d="M115.5,162l2,-4M119.5,162l2,-4M160.5,162l2,-4M164.5,162l2,-4" fill="none" stroke="#fb7185" stroke-width="1" stroke-linecap="round"/>`
  s += `<path d="M139.6,154.4l2,1.6l2,-1.6Z" fill="#fb7185" ${ink(1.2)}/>`
  s += `<path d="M135.2,159c1.2,3 5,3 6.4,0.2c1.4,2.8 5.2,2.8 6.4,-0.2" fill="none" ${ink(1.7)}/>`
  // Whiskers, two a side.
  s += `<path d="M102,150l-13,-2M102,156l-13,3M180,150l13,-3M180,156l13,2" fill="none" class="whisk" stroke-width="1.8" stroke-linecap="round"/>`
  s += `</g>`

  // The keyboard, white with an ink line, and a soft glow under it.
  s += `<ellipse cx="${KEYS.x + KEYS.w / 2}" cy="252" rx="78" ry="5" fill="url(#cd-kglow)" class="kglow"/>`
  s += `<path d="M190,251L196,237H326L332,251Z" fill="#fafafa" ${ink(2)}/>`
  let keys = ''
  for (let row = 0; row < 3; row++) {
    const y = 239 + row * 3.8
    const x0 = 198.5 - row * 1.6
    const kw = 7.4 + row * 0.22
    for (let i = 0; i < 15; i++) {
      keys += `M${n(x0 + i * (kw + 1))},${n(y)}h${n(kw)}v2.8h-${n(kw)}Z`
    }
  }
  s += `<path d="${keys}" fill="#d4d4d8"/>`

  // Arms at rest, whole, so the cat has them wherever the shader does not
  // play. The shader draws the same forearms and paws over these and moves
  // them, a strike and a spring back for each key (desk.ts, arm).
  s += arm('M150,206Q170,214 186,224', 'M186,224L238,237', 11, CAT2, 238, 237, 8.6, 5.6)
  s += arm('M158,204Q172,211 182,221', 'M182,221L213,239.5', 12, CAT, 213, 239.5, 9.2, 6)

  // A doodled mug (desk.ts draws its steam), and the espresso cups the context brings.
  s += `<path d="M22,224H50V244C50,249 46,251 41,251H31C26,251 22,249 22,244Z" fill="#fafafa" ${ink(2.2)}/><path d="M23,232H49" fill="none" stroke="#38bdf8" stroke-width="4"/>`
  s += `<path d="M50,229C60,229 60,243 50,243" fill="none" ${ink(2.2)}/><ellipse cx="36" cy="224.5" rx="13" ry="2.4" fill="#78350f" ${ink(1.4)}/>`
  const cups: [number, number][] = [
    [67, 243],
    [362, 243],
    [80, 245],
    [374, 245],
  ]
  cups.forEach(([x, y], i) => {
    if (p * 100 >= 15 + i * 20) {
      s += espresso(x - 6, y - 8)
    }
  })

  // The desk: a brown plank on thin legs, cables hanging under it.
  s += `<path d="M6,250H474V262H6Z" fill="#a16207" ${ink(2.6)}/><path d="M10,254.5H470" fill="none" stroke="#ca8a04" stroke-width="1.6" opacity=".6"/>`
  s += `<path d="M22,262V330H32V262M448,262V330H458V262" fill="#a16207" ${ink(2.4)}/>`
  s += `<path d="M206,262c-4,22 8,30 2,48c-4,12 6,18 14,16M224,262c4,18 -2,28 6,40" fill="none" ${ink(1.6)}/>`

  // The stack's stickers, floating in the open space above.
  st.stack.slice(0, SLOTS).forEach((id, i) => {
    s += sticker(id, i, st.fresh.includes(id))
  })
  return s
}

// The parts that never change, built once.
const GRAIN = grain()

/** The whole scene. Ids carry a hyphen: the app drops ids that clash with its own names. */
export const scene = (st: SceneState): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
<!-- desk backdrop -->
<style>${STYLE}</style>
<defs>
<radialGradient id="cd-vig" cx="50%" cy="40%" r="80%"><stop offset="55%" class="vg" stop-opacity="0"/><stop offset="100%" class="vg" stop-opacity=".9"/></radialGradient>
<pattern id="cd-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24,0V24M0,24H24" class="gd" stroke-width=".7"/></pattern>
<pattern id="cd-grain" width="97" height="101" patternUnits="userSpaceOnUse"><g class="gr">${GRAIN}</g></pattern>
<linearGradient id="cd-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient>
<radialGradient id="cd-kglow"><stop offset="0" stop-color="#38bdf8" stop-opacity=".9"/><stop offset=".6" stop-color="#a78bfa" stop-opacity=".35"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></radialGradient>
<clipPath id="cd-cs1"><rect x="180" y="66" width="184" height="122"/></clipPath>
</defs>
<rect width="100%" height="100%" class="bg"/>
<rect width="100%" height="100%" fill="url(#cd-grid)"/>
<rect width="100%" height="100%" fill="url(#cd-grain)"/>
<rect width="100%" height="100%" fill="url(#cd-vig)"/>
<!-- hanging plaque -->
${hud(st)}
<!-- process pipeline -->
${proc(st.last)}
<!-- activity widget -->
${devWidget(st)}
<!-- workstation -->
<svg x="${pct(WS_BOX.x)}" y="${pct(WS_BOX.y)}" width="${pct(WS_BOX.w)}" height="${pct(WS_BOX.h)}" viewBox="0 0 ${WS.w} ${WS.h}" preserveAspectRatio="xMaxYMax meet" overflow="visible"><g>
${workstation(st)}
</g></svg>
</svg>`
