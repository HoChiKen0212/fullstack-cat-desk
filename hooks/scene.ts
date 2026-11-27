// The backdrop as one SVG string, in points with no viewBox so the shader can
// find the workstation and the keyboard at the same place.
//
// Light and dark share the markup: colors are CSS variables a
// prefers-color-scheme rule swaps. Everything that moves is CSS, so it runs at
// the display's own refresh rate and rests in a finished pose under Reduce
// Motion. The shader adds what follows keystrokes and the pointer.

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
const pct = (v: number) => `${n(v * 100)}%`
/** Where the keyboard sits in the workstation, and the code editor's live line. */
export const KEYS = { x: 196, y: 238, w: 130, h: 12 } as const
export const LIVE = { x: 196, y: 180, w: 160 } as const

export type SceneState = {
  /** Context fill, 0 to 100. */
  percent: number
  /** The bar's previous fill, so it can slide from there. */
  fromPercent: number
  busy: boolean
  typing: boolean
  /** Average context tokens a prompt adds, or undefined before the first. */
  perPrompt: number | undefined
  /** Sticker ids to show, best first, and which of them just arrived. */
  stack: readonly string[]
  fresh: readonly string[]
  /** What Claude does: 0 standby, 1 thinking, 2 a tool, 3 streaming, 4 just completed. */
  phase: number
  /** Streamed tokens a second, 0 to 100. */
  rate: number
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
--wall:#111a2b;--frame:#26324a;--sky1:#0b1430;--sky2:#1d2b55;
--deskT:#2a3550;--desk:#1b2438;--deskE:#3a4766;--leg:#151c2c;
--bezel:#222c42;--screen:#0a0f19;--kb:#1d2537;--key:#2b3650;--keyT:#3a4766;
--acc:#38bdf8;--amb:#f59e0b;--ok:#7ddc9f;--steam:#cfd8e6;--mug:#e2e8f0;--mug2:#38bdf8;
--glow:#38bdf8;--shadow:#000;--shop:.35;--rim:#9fdcf5;--halo:.5;--crim:#9fdcf5;--crimop:.45;--whisk:#e4e4e7}
@media (prefers-color-scheme: light){svg{--bg:#f5f6f8;--bg2:#e7ebf0;--grid:#0284c7;--gridop:.06;--grain:#64748b;--grainop:.06;
--ink:#1e293b;--muted:#526077;--panel:#ffffff;--panelop:.86;--line:#cfd6e0;
--wall:#e9edf2;--frame:#b9c3d0;--sky1:#1e3a6e;--sky2:#5b7fc0;
--deskT:#d9c4a3;--desk:#c4a982;--deskE:#e6d5b8;--leg:#a88f6b;
--bezel:#1f2937;--screen:#0f172a;--kb:#e2e8f0;--key:#f8fafc;--keyT:#ffffff;
--acc:#0284c7;--amb:#d97706;--ok:#2f8a5f;--steam:#94a3b8;--mug:#ffffff;--mug2:#0284c7;
--glow:#38bdf8;--shadow:#334155;--shop:.22;--rim:#7cc8ec;--halo:.32;--crim:#7cc8ec;--crimop:0;--whisk:#27272a}}
text{font-family:ui-monospace,Menlo,Consolas,monospace}
.bg{fill:var(--bg)}.vg{stop-color:var(--bg2)}
.gd{stroke:var(--grid);opacity:var(--gridop)}
.gr{fill:var(--grain);opacity:var(--grainop)}
.ink{fill:var(--ink)}.mut{fill:var(--muted)}.acc{fill:var(--acc)}.amb{fill:var(--amb)}.okc{fill:var(--ok)}
.panel{fill:var(--panel);opacity:var(--panelop)}
.ln{stroke:var(--line)}
.wall{fill:var(--wall)}.frm{fill:var(--frame)}.s1{stop-color:var(--sky1)}.s2{stop-color:var(--sky2)}
.deskT{fill:var(--deskT)}.desk{fill:var(--desk)}.deskE{fill:var(--deskE)}.leg{fill:var(--leg)}
.bez{fill:var(--bezel)}.scr{fill:var(--screen)}.kb{fill:var(--kb)}.key{fill:var(--key)}
.mug{fill:var(--mug)}.mug2{fill:var(--mug2)}
.sh{fill:var(--shadow);opacity:var(--shop)}
.gl{stop-color:var(--glow)}
.steam{fill:none;stroke:var(--steam);stroke-width:2.2;stroke-linecap:round;stroke-dasharray:12 34;opacity:.55;animation:steam 3.4s linear infinite}
@keyframes steam{from{stroke-dashoffset:0}to{stroke-dashoffset:-46}}
.sway{transform-box:fill-box;transform-origin:50% 0;animation:sway 2.6s ease-out both}
@keyframes sway{0%{transform:rotate(0)}12%{transform:rotate(2.6deg)}30%{transform:rotate(-1.9deg)}48%{transform:rotate(1.2deg)}66%{transform:rotate(-.7deg)}84%{transform:rotate(.3deg)}100%{transform:rotate(0)}}
.barf{transform-box:fill-box;transform-origin:0 0;transform:scaleX(var(--t));animation:bar 1.4s cubic-bezier(.2,.8,.2,1) both}
@keyframes bar{from{transform:scaleX(var(--f))}to{transform:scaleX(var(--t))}}
.blink{animation:blink 5s steps(1) infinite}
@keyframes blink{0%,94%{opacity:1}95%,98%{opacity:0}}
.dotp{animation:dotp 1.4s ease-in-out infinite}
@keyframes dotp{50%{opacity:.35}}
.code{animation:code 52s linear infinite}
.T .code{animation-duration:26s}.B .code{animation-duration:9s}
@keyframes code{to{transform:translateY(-252px)}}
.logs{animation:logs 22s linear infinite}
.B .logs{animation-duration:3.6s}
@keyframes logs{to{transform:translateY(-112px)}}
.wave{animation:wave 6s linear infinite}
.B .wave{animation-duration:1.2s}
@keyframes wave{to{transform:translateX(-66px)}}
.wB{display:none}.B .wB{display:inline}.B .wI{display:none}
.svc{fill:var(--ok)}.B .svc{fill:var(--amb);animation:dotp .9s ease-in-out infinite}
.glint{animation:glint 7s ease-in-out infinite}
.B .glint{animation-duration:1.5s}
@keyframes glint{0%,60%{transform:translateX(-24px)}100%{transform:translateX(24px)}}
.furglow{opacity:.35}.B .furglow{opacity:.6}
.tail{transform-origin:84px 252px;animation:tail 3.2s ease-in-out infinite alternate}.B .tail{animation-duration:1.1s}
@keyframes tail{from{transform:rotate(-6deg)}to{transform:rotate(5deg)}}
.eyes{transform-origin:142px 140px;animation:blinkE 5.2s ease-in-out infinite}
.ec{display:none}.B .ec{display:inline}.B .eo{display:none}
.crim{stroke:var(--crim);opacity:var(--crimop)}.whisk{stroke:var(--whisk)}
.scrc{opacity:.3}.B .scrc{opacity:1}.B .face3{opacity:0}
.pwr{fill:var(--ok)}.B .pwr{fill:var(--acc);animation:dotp .9s ease-in-out infinite}.P2 .pwr{fill:var(--amb)}
.rgb{stroke:#f472b6;animation:rgb 4s linear infinite}.B .rgb{animation-duration:1.6s}
@keyframes rgb{0%,100%{stroke:#f472b6}33%{stroke:#38bdf8}66%{stroke:#a78bfa}}
.fan{animation:spin 2.4s linear infinite}.B .fan{animation-duration:.45s}
@keyframes spin{to{transform:rotate(360deg)}}
.ray{stroke:#f472b6;animation:rgb 4s linear infinite}.rays{opacity:.3}.B .rays{animation:ray 1s ease-in-out infinite}
@keyframes ray{0%,100%{opacity:.3}50%{opacity:1}}
.zip{opacity:0;stroke:var(--acc)}.P2 .zip{stroke:var(--amb)}.B .zip{animation:zip .9s ease-in-out infinite}
@keyframes zip{0%,100%{opacity:0}40%,70%{opacity:1}}
@keyframes blinkE{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.08)}}
.B .head{transform-origin:140px 178px;animation:headB .45s ease-in-out infinite alternate}
@keyframes headB{from{transform:translateY(0) rotate(-1.5deg)}to{transform:translateY(1.8px) rotate(1.5deg)}}
.kglow{opacity:.35}.T .kglow{opacity:.55}.B .kglow{opacity:.75;animation:dotp 1.1s ease-in-out infinite}
.led{opacity:0}.B .led{opacity:.9;animation:dotp 1.8s ease-in-out infinite}
.rim{fill:none;stroke-width:1.6;opacity:0}.B .rim{animation:rim 1.8s ease-in-out infinite}
@keyframes rim{50%{opacity:.85}}
.bob{animation:bob 3.6s ease-in-out infinite alternate}
@keyframes bob{from{transform:translateY(3.5px)}to{transform:translateY(-3.5px)}}
.tilt{transform-box:fill-box;transform-origin:50% 50%;animation:tilt 5s ease-in-out infinite alternate}
@keyframes tilt{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}
.T .lift,.B .lift{animation:lift .8s cubic-bezier(.3,1.4,.5,1) both}
@keyframes lift{to{transform:translateY(-7px)}}
.halo{opacity:var(--halo)}.T .halo{opacity:calc(var(--halo) + .15)}
.B .halo{animation:halo 1.8s ease-in-out infinite}
@keyframes halo{50%{opacity:calc(var(--halo) + .35)}}
.stk.new{transform-box:fill-box;transform-origin:50% 50%;animation:slap .7s cubic-bezier(.3,1.6,.5,1) both}
@keyframes slap{from{transform:scale(1.7) rotate(14deg);opacity:0}to{transform:scale(1) rotate(0);opacity:1}}
.tw{animation:tw 4s ease-in-out infinite}
@keyframes tw{50%{opacity:.35}}
.proc{opacity:.5}.P1 .proc,.P2 .proc,.P3 .proc,.P4 .proc{opacity:1}
@media (max-width:959px){.proc{display:none}}
.pg{fill:var(--panel);opacity:.62}.pe{fill:none;stroke:var(--line)}
.P1 .pe,.P3 .pe{stroke:var(--acc)}.P2 .pe{stroke:var(--amb)}.P4 .pe{stroke:#34d399}
.st{fill:var(--muted)}.P1 .st,.P3 .st{fill:var(--acc)}.P2 .st{fill:var(--amb)}.P4 .st{fill:#34d399}
.bus{stroke:var(--line);stroke-width:1.2}
.pk{fill:var(--acc);opacity:0}.P2 .pk{fill:var(--amb)}
.P1 .pk,.P2 .pk,.P3 .pk{opacity:1;animation:pk 1.8s linear infinite}
.P2 .pk{animation-duration:1.3s}.P3 .pk{animation-duration:.9s}.fast .pk{animation-duration:.6s}
@keyframes pk{from{transform:translateY(0)}to{transform:translateY(162px)}}
.sw{opacity:0;fill:#34d399}.P4 .sw{animation:sw 1.3s ease-in both}
@keyframes sw{0%{opacity:1;transform:translateY(0)}90%{opacity:1}100%{opacity:0;transform:translateY(162px)}}
.nh{opacity:0;fill:var(--acc)}.nr{fill:none;stroke:var(--line);stroke-width:1.2}.nf{fill:var(--muted);opacity:.25}.nl{fill:var(--muted)}
.B .nf{opacity:.4}
.on .nr{stroke:var(--acc)}.on .nf{fill:var(--acc);opacity:1}.on .nl{fill:var(--ink)}
.on .nh{animation:nh 1.2s ease-in-out infinite}@keyframes nh{50%{opacity:.4}}
.on.tl .nr{stroke:var(--amb)}.on.tl .nf,.on.tl .nh{fill:var(--amb)}
.ing .nr{stroke:var(--acc)}.ing .nf{fill:var(--acc);animation:ing 1.4s ease-out both}.ing .nl{fill:var(--ink)}
@keyframes ing{0%,45%{opacity:1}100%{opacity:.4}}
.P4 .nf{fill:#34d399;animation:okf 1s ease-out both}.P4 .nh{fill:#34d399;animation:okh 1s ease-out both}.P4 .nl{fill:var(--ink)}
.P4 .d1 .nf,.P4 .d1 .nh{animation-delay:.3s}.P4 .d2 .nf,.P4 .d2 .nh{animation-delay:.6s}.P4 .d3 .nf,.P4 .d3 .nh{animation-delay:.9s}
@keyframes okf{0%{opacity:.25}30%{opacity:1}100%{opacity:.7}}
@keyframes okh{0%{opacity:0}30%{opacity:.55}100%{opacity:0}}
.wv{fill:none;stroke:var(--muted);stroke-width:1.1;stroke-linejoin:round;animation:wv 7s linear infinite}
.P1 .wv,.P3 .wv{stroke:var(--acc)}.P2 .wv{stroke:var(--amb)}.P4 .wv{stroke:#34d399}
.P1 .wv{animation-duration:2.8s}.P2 .wv{animation-duration:1.9s}.P3 .wv{animation-duration:1.4s}.fast .wv{animation-duration:.8s}
@keyframes wv{to{transform:translateX(-270px)}}
.sg{fill:var(--muted);opacity:.22}.sg.lit{fill:var(--acc);opacity:1}.P2 .cpu .lit{fill:var(--amb)}
.sg.fl{animation:dotp .7s ease-in-out infinite}
.cl{fill:var(--muted)}.B .cl{fill:var(--ink);opacity:.85}.P4 .cl{fill:#34d399}
.con{animation:con 32s linear infinite}
.P1 .con{animation-duration:10s}.P2 .con{animation-duration:7s}.P3 .con{animation-duration:4.5s}.fast .con{animation-duration:3s}.P4 .con{animation-duration:6s}
@keyframes con{to{transform:translateY(-96px)}}
.lensg{opacity:0}.B .lensg{animation:lens 1.6s ease-in-out infinite}
@keyframes lens{0%,100%{opacity:.14}50%{opacity:.36}}
.lensc{fill:var(--acc)}.P2 .lensc{fill:var(--amb)}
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
// Drawn here, in the SVG, with CSS animation: drawn in the shader it cost the
// GPU too much and the app dropped the backdrop. The root's P0-P4 class (the
// phase) lights it; standby leaves it dim.

const STAGES = ['01 INGEST', '02 REASONING', '03 TOOL / EXEC', '04 STREAM'] as const
const STATUS = ['READY', 'THINKING', 'TOOL_USE', 'STREAMING', 'BUILD COMPLETE // 200 OK'] as const
const PROC_LOGS: readonly (readonly string[])[] = [
  ['[SYS] STANDBY // AWAITING PROMPT', '[BUS] IDLE  0 PKT/S', '[MEM] CONTEXT CACHE WARM', '[SYS] HEARTBEAT OK',
    '[SYS] STANDBY // AWAITING PROMPT', '[BUS] IDLE  0 PKT/S', '[MEM] CONTEXT CACHE WARM', '[SYS] HEARTBEAT OK'],
  ['[PROC] INDEXING WORKSPACE...', '[PROC] LOADING CONTEXT WINDOW', '[PLAN] DECOMPOSING TASK', '[PLAN] RANKING APPROACHES',
    '[PROC] REASONING STEP OK', '[MEM] RECALL CACHE HIT', '[PLAN] DRAFTING NEXT ACTION', '[PROC] CHECKING CONSTRAINTS'],
  ['[EXEC] RUNNING TOOL PIPELINE...', '[EXEC] SPAWN PROC PID 4021', '[FS] READ WORKSPACE FILES', '[EXEC] STDOUT 128 LINES',
    '[NET] GET /API/HEALTH 200', '[EXEC] EXIT CODE 0', '[FS] WRITE CHANGES', '[EXEC] COLLECTING RESULT'],
  ['[BUS] DISPATCHING DELTA CHUNKS', '[BUS] CHUNK 0X2F 512B', '[TOK] ENCODE STREAM OK', '[SYNC] 200 OK',
    '[BUS] FLUSH BUFFER', '[TOK] RATE NOMINAL', '[SYNC] ACK SEQ 1042', '[BUS] DELTA -> CLIENT'],
  ['[DONE] BUILD COMPLETE // 200 OK', '[SYNC] 200 OK', '[BUS] PIPELINE DRAINED', '[SYS] ALL STAGES GREEN',
    '[DONE] BUILD COMPLETE // 200 OK', '[SYNC] 200 OK', '[BUS] PIPELINE DRAINED', '[SYS] ALL STAGES GREEN'],
]
// In the module's own points, a tall panel filling the margin: the stages
// down the top, the throughput wave and the bars across, the console below.
const PANEL_W = 300
const PANEL_H = 620
const NODE_X = 22
const NODE_Y = 66
const NODE_DY = 54
const SUBLABELS = ['PROMPT + CONTEXT', 'PLAN + REASON', 'RUN TOOLS', 'SEND TOKENS'] as const
const WAVE_X = 15
const WAVE_W = 270
const WAVE_Y = 278
const WAVE_H = 88
const CON_Y = 454
const LINE_H = 12

// Two periods of the throughput wave, so it can slide by one: a heartbeat
// blip on standby, overlaid sines growing with the stream while it runs.
const procWave = (phase: number, rate: number) => {
  const mid = WAVE_Y + WAVE_H / 2
  if (phase === 0 || phase === 4) {
    let d = ''
    for (let o = 0; o <= WAVE_W; o += WAVE_W) {
      const x = WAVE_X + o
      d += `M${x},${mid}H${x + 118}L${x + 124},${mid - 4}L${x + 129},${mid + 5}L${x + 135},${mid - 22}L${x + 141},${mid + 10}L${x + 146},${mid}H${x + WAVE_W}`
    }
    return d
  }
  const amp = 6 + 26 * (phase === 3 ? 0.35 + 0.65 * rate / 100 : phase === 2 ? 0.6 : 0.4)
  const pts: string[] = []
  for (let u = 0; u <= WAVE_W * 2; u += 2) {
    const t = (u / WAVE_W) * Math.PI * 2
    const y = mid - amp * (0.55 * Math.sin(t * 2) + 0.3 * Math.sin(t * 5 + 1.3) + 0.15 * Math.sin(t * 11 + 0.4))
    pts.push(`${n(WAVE_X + u)},${n(y)}`)
  }
  return `M${pts.join('L')}`
}

// A bar of LED blocks across the panel, lit to a fraction; the last lit flicker.
const blocks = (y: number, f: number, cls: string) => {
  const count = WAVE_W / 5
  const lit = Math.round(Math.max(0, Math.min(1, f)) * count)
  let s = `<g class="${cls}">`
  for (let i = 0; i < count; i++) {
    s += `<rect x="${WAVE_X + i * 5}" y="${y}" width="3.6" height="6" rx=".6" class="sg${i < lit ? ' lit' : ''}${i < lit && i >= lit - 2 ? ' fl' : ''}"/>`
  }
  return `${s}</g>`
}

const proc = (st: SceneState) => {
  const phase = Math.max(0, Math.min(4, Math.round(st.phase)))
  // No measured rate reaches the picture (each would redraw it): streaming
  // shows a steady high level and the CSS keeps the bars alive.
  const rate = phase === 3 ? 70 : 0
  const cpu = [0.06, 0.45, 0.82, 0.35 + 0.4 * rate / 100, 0.2][phase] ?? 0
  const fast = phase === 3 && rate >= 50 ? ' fast' : ''
  const busEnd = NODE_Y + 3 * NODE_DY
  let s = `<svg x="12.5%" y="17%" width="19%" height="68%" viewBox="-24 0 324 ${PANEL_H + 5}" preserveAspectRatio="xMinYMin meet" overflow="visible" class="proc${fast}">`
  s += `<defs><clipPath id="pwc"><rect x="${WAVE_X}" y="${WAVE_Y}" width="${WAVE_W}" height="${WAVE_H}" rx="5"/></clipPath>`
  s += `<linearGradient id="pfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".1" stop-color="#fff"/><stop offset=".88" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`
  s += `<mask id="pfade"><rect x="12" y="${CON_Y + 4}" width="276" height="${PANEL_H - CON_Y - 22}" fill="url(#pfg)"/></mask></defs>`
  // Frosted glass.
  s += `<rect width="${PANEL_W}" height="${PANEL_H}" rx="12" class="pg"/><rect x=".5" y=".5" width="${PANEL_W - 1}" height="${PANEL_H - 1}" rx="11.5" class="pe"/>`
  s += `<text x="15" y="20" font-size="9" letter-spacing="1.2" class="mut">PROC // PIPELINE</text>`
  s += `<text x="15" y="38" font-size="11" font-weight="700" letter-spacing=".9" class="st">${STATUS[phase]}</text>`
  // The bus and its packets, and the green sweep when a turn completes.
  s += `<path d="M${NODE_X},${NODE_Y}V${busEnd}" class="bus"/>`
  for (let j = 0; j < 3; j++) {
    s += `<circle cx="${NODE_X}" cy="${NODE_Y}" r="2.6" class="pk" style="animation-delay:-${n(j / 3)}s"/>`
  }
  s += `<circle cx="${NODE_X}" cy="${NODE_Y}" r="4" class="sw"/>`
  // The four stages.
  STAGES.forEach((label, k) => {
    const y = NODE_Y + k * NODE_DY
    const on = phase === k && k > 0 ? ' on' : ''
    const ing = k === 0 && phase === 1 ? ' ing' : ''
    const amb = k === 2 ? ' tl' : ''
    s += `<g class="nd d${k}${on}${ing}${amb}"><circle cx="${NODE_X}" cy="${y}" r="12" class="nh"/><circle cx="${NODE_X}" cy="${y}" r="7" class="nr"/>`
    s += `<circle cx="${NODE_X}" cy="${y}" r="4.4" class="nf"/>`
    s += `<text x="40" y="${y}" font-size="10.5" letter-spacing=".7" class="nl">${label}</text>`
    s += `<text x="40" y="${y + 13}" font-size="7.5" letter-spacing=".6" class="mut">${SUBLABELS[k]}</text></g>`
  })
  // Throughput wave.
  s += `<text x="${WAVE_X}" y="${WAVE_Y - 8}" font-size="8" letter-spacing="1" class="mut">THROUGHPUT</text>`
  s += `<rect x="${WAVE_X}" y="${WAVE_Y}" width="${WAVE_W}" height="${WAVE_H}" rx="5" fill="none" class="pe" opacity=".7"/>`
  s += `<path d="M${WAVE_X},${WAVE_Y + WAVE_H / 2}H${WAVE_X + WAVE_W}" class="ln" stroke-width=".5" opacity=".6"/>`
  s += `<g clip-path="url(#pwc)"><path d="${procWave(phase, rate)}" class="wv"/></g>`
  // CPU and TOK/S.
  const barY = WAVE_Y + WAVE_H + 22
  s += `<text x="${WAVE_X}" y="${barY}" font-size="8" letter-spacing="1" class="mut">CPU</text>`
  s += `<text x="${WAVE_X + WAVE_W}" y="${barY}" font-size="8" class="mut" text-anchor="end">${Math.round(cpu * 100)}%</text>`
  s += blocks(barY + 5, cpu, 'cpu')
  s += `<text x="${WAVE_X}" y="${barY + 30}" font-size="8" letter-spacing="1" class="mut">TOK/S</text>`
  s += `<text x="${WAVE_X + WAVE_W}" y="${barY + 30}" font-size="8" class="mut" text-anchor="end">${phase === 3 ? 'LIVE' : '0'}</text>`
  s += blocks(barY + 35, phase === 3 ? Math.max(0.05, rate / 100) : 0, 'tok')
  // The console: the phase's lines, three times over, scrolling up by one set.
  s += `<text x="${WAVE_X}" y="${CON_Y - 8}" font-size="8" letter-spacing="1" class="mut">CONSOLE</text>`
  s += `<rect x="10" y="${CON_Y}" width="280" height="${PANEL_H - CON_Y - 12}" rx="7" class="pg"/>`
  const lines = PROC_LOGS[phase] ?? []
  s += `<g mask="url(#pfade)"><g class="con">`
  for (let i = 0; i < lines.length * 3; i++) {
    s += `<text x="20" y="${CON_Y + 20 + i * LINE_H}" font-size="8.4" letter-spacing=".3" class="cl">${lines[i % lines.length]}</text>`
  }
  s += `</g></g></svg>`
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
const SILHOUETTE = [CAT_BODY, CAT_HEAD].map(d => `<path d="${d}"/>`).join('')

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

const hud = (st: SceneState) => {
  const W = 168
  const p = Math.max(0, Math.min(100, st.percent))
  const status = st.busy ? 'BUILDING…' : st.typing ? 'TYPING…' : 'READY'
  const est = st.perPrompt === undefined ? 'no prompts yet' : `~${k(st.perPrompt)} / prompt`
  return `<svg x="${pct(HUD_BOX.x)}" y="${pct(HUD_BOX.y)}" width="${pct(HUD_BOX.w)}" height="${pct(HUD_BOX.h)}" viewBox="-24 -2 216 116" preserveAspectRatio="xMinYMin meet" overflow="visible"><g class="hud"><g class="sway">
<path d="M24,0V32M144,0V32" class="ln" stroke-width="1"/>
<rect x="20" y="0" width="8" height="2.5" rx="1" class="frm"/><rect x="140" y="0" width="8" height="2.5" rx="1" class="frm"/>
<rect x="0" y="32" width="${W}" height="78" rx="9" class="panel"/>
<rect x="0.5" y="32.5" width="${W - 1}" height="77" rx="8.5" fill="none" class="ln"/>
${pixelCat(66, 2)}
<text x="12" y="57" font-size="16" font-weight="700" class="ink">${Math.round(p)}%</text>
<text x="${12 + String(Math.round(p)).length * 9.6 + 14}" y="57" font-size="9" class="mut">context</text>
<rect x="12" y="63" width="${W - 24}" height="5" rx="2.5" class="ln" fill="none" stroke-width=".8"/>
<rect x="12" y="63" width="${W - 24}" height="5" rx="2.5" class="${p > 85 ? 'amb' : 'acc'} barf" style="--f:${n(st.fromPercent / 100)};--t:${n(p / 100)}"/>
<path d="M10,77H${W - 10}" class="ln" stroke-width=".8"/>
<circle cx="16" cy="93" r="3.2" class="${st.busy ? 'amb dotp' : st.typing ? 'acc' : 'okc'}"/>
<text x="25" y="96.5" font-size="9.5" font-weight="700" class="${st.busy ? 'amb' : 'ink'}" letter-spacing=".8">${status}</text>
<text x="${W - 12}" y="96.5" font-size="7.5" class="mut" text-anchor="end">${est}</text>
</g></g></svg>`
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
  // Each bobs and tilts on its own period and phase, so they never move in step.
  const bob = n(3.3 + slot * 0.41)
  const tilt = n(4.6 + slot * 0.57)
  return `<g transform="translate(${x} ${y})"><g class="lift" style="animation-delay:${n(slot * 0.06)}s">
<g class="bob" style="animation-duration:${bob}s;animation-delay:-${n(slot * 1.3)}s"><g class="tilt" style="animation-duration:${tilt}s;animation-delay:-${n(slot * 2.1)}s">
<radialGradient id="halo-${def.id}"><stop offset="0" stop-color="${def.bg}" stop-opacity=".8"/><stop offset=".55" stop-color="${def.bg}" stop-opacity=".25"/><stop offset="1" stop-color="${def.bg}" stop-opacity="0"/></radialGradient>
<ellipse rx="${n(w * 0.75 * STICKER_SCALE + 16)}" ry="${n(h * STICKER_SCALE + 10)}" fill="url(#halo-${def.id})" class="halo"/>
<g transform="scale(${STICKER_SCALE}) rotate(${rot})"><g class="stk${isNew ? ' new' : ''}">
<rect x="${n(-w / 2 - 3.5)}" y="${-h / 2 - 3.5}" width="${n(w + 7)}" height="${h + 7}" rx="6" class="rim" stroke="${def.bg}"/>
<rect x="${n(-w / 2 - 1.2)}" y="${-h / 2 + 1.2}" width="${n(w + 4)}" height="${h + 4}" rx="5" class="sh"/>
<rect x="${n(-w / 2 - 2)}" y="${-h / 2 - 2}" width="${n(w + 4)}" height="${h + 4}" rx="5" fill="#f8fafc" stroke="${INK}" stroke-width="1.3"/>
<rect x="${n(-w / 2)}" y="${-h / 2}" width="${w}" height="${h}" rx="3.5" fill="${def.bg}"/>
<text x="0" y="2.2" font-size="6.2" font-weight="700" fill="${def.fg}" text-anchor="middle" letter-spacing=".2">${def.label}</text>
<path d="M${n(-w / 2 + 2)},${-h / 2 + 1}h${n(w * 0.45)}l-5,4.5h${n(-w * 0.45 + 3)}Z" fill="#ffffff" opacity=".22"/>
</g></g></g></g></g></g>`
}

const stars = (p: number) => {
  const r = rand(2203)
  const count = 4 + Math.round(p * 22)
  let s = ''
  for (let i = 0; i < 26; i++) {
    const x = n(22 + r() * 90)
    const y = n(22 + r() * 62)
    const big = r() < 0.2
    const d = n(r() * 4)
    if (i < count) {
      s += `<circle cx="${x}" cy="${y}" r="${big ? 0.9 : 0.55}" fill="#f8fafc" class="tw" style="animation-delay:-${d}s"/>`
    }
  }
  return s
}

// A round PC fan behind the tower's glass: an RGB ring and three blades that
// spin, faster while Claude works.
const fan = (cx: number, cy: number, r: number, delay: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#f4f4f5" stroke="${INK}" stroke-width="1.4"/>` +
  `<circle cx="${cx}" cy="${cy}" r="${n(r - 1.8)}" fill="none" stroke-width="2.2" class="rgb" style="animation-delay:-${delay}s"/>` +
  `<g class="fan" style="transform-origin:${cx}px ${cy}px"><path d="M${cx},${cy}q${n(r * 0.2)},${n(-r * 0.75)} ${n(r * 0.62)},${n(-r * 0.38)}M${cx},${cy}q${n(r * 0.55)},${n(r * 0.55)} ${n(-r * 0.05)},${n(r * 0.72)}M${cx},${cy}q${n(-r * 0.75)},${n(r * 0.2)} ${n(-r * 0.6)},${n(-r * 0.4)}" fill="none" stroke="#a1a1aa" stroke-width="1.6" stroke-linecap="round"/></g>` +
  `<circle cx="${cx}" cy="${cy}" r="1.6" fill="${INK}"/>`

const workstation = (st: SceneState) => {
  const p = Math.max(0, Math.min(100, st.percent)) / 100
  const ink = (w = 2.4) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`

  // A doodled window with a night sky that deepens as the context fills.
  let s = `<rect x="14" y="14" width="106" height="92" rx="5" fill="#fafafa" ${ink(2.6)}/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="url(#sky)"/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="#030614" opacity="${n(0.1 + p * 0.6)}"/>`
  s += stars(p)
  s += `<path d="M96,32a9,9 0 1 0 6,15a7,7 0 1 1 -6,-15Z" fill="#fef3c7"/>`
  s += `<path d="M67,21V99M21,60H113" stroke="#fafafa" stroke-width="3"/><path d="M67,21V99M21,60H113" fill="none" ${ink(1.2)} opacity=".5"/>`
  s += `<rect x="21" y="21" width="92" height="78" rx="2" fill="none" ${ink(1.6)}/>`

  // The monitor, grey with a thick ink line: a big :3 while it waits, code
  // scrolling while Claude works. Coloured plugs and cables at its back.
  s += `<rect x="263" y="192" width="20" height="44" fill="#71717a" ${ink(2.4)}/>`
  s += `<path d="M236,244C238,236 246,234 273,234C300,234 308,236 310,244Z" fill="#71717a" ${ink(2.4)}/>`
  s += `<rect x="172" y="58" width="200" height="138" rx="9" fill="#52525b" ${ink(2.8)}/>`
  s += `<rect x="181" y="67" width="182" height="120" rx="4" fill="#27272a" ${ink(1.8)}/>`
  s += `<g clip-path="url(#cs1)"><g class="scrc"><rect x="180" y="${LIVE.y - 2}" width="184" height="7" fill="#38bdf8" opacity=".07"/>`
  s += `<g class="code">${codeLines()}</g></g>`
  s += `<text x="272" y="140" font-size="40" font-weight="700" fill="#d4d4d8" text-anchor="middle" class="face3">:3</text></g>`
  s += `<path d="M190,76l12,-6M190,86l7,-4" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity=".25"/>`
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
  // rays of coloured light that pulse while Claude works.
  s += `<g class="rays"><path d="M472,150l12,-6M474,166l14,0M472,182l12,6M470,136l8,-9M470,196l8,9" fill="none" stroke-width="2.4" stroke-linecap="round" class="ray"/></g>`
  s += `<rect x="384" y="118" width="86" height="132" rx="4" fill="#fafafa" ${ink(2.6)}/>`
  s += `<rect x="390" y="124" width="62" height="120" rx="2" fill="#e4e4e7" ${ink(1.4)}/>`
  s += fan(408, 140, 9, 0) + fan(408, 166, 9, 0.7) + fan(408, 192, 9, 1.4)
  s += `<rect x="424" y="132" width="22" height="30" rx="2" fill="#d4d4d8" ${ink(1.2)}/><path d="M428,138h14M428,143h14M428,148h10" fill="none" stroke="#a1a1aa" stroke-width="1.4" stroke-linecap="round"/>`
  s += `<rect x="422" y="176" width="26" height="9" rx="1.5" fill="#3f3f46" ${ink(1.2)}/><path d="M424,180.5h22" fill="none" stroke-width="1.6" class="rgb" style="animation-delay:-.4s"/>`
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
  // Eyes: big round ones that blink while it waits, happy arcs while Claude works.
  s += `<g class="eo"><g class="eyes"><ellipse cx="126" cy="138" rx="4.6" ry="5.4" fill="#d9f99d" ${ink(1.4)}/><ellipse cx="157" cy="138" rx="4.6" ry="5.4" fill="#d9f99d" ${ink(1.4)}/>`
  s += `<ellipse cx="127" cy="139" rx="2.4" ry="3.6" fill="${INK}"/><ellipse cx="158" cy="139" rx="2.4" ry="3.6" fill="${INK}"/>`
  s += `<circle cx="128" cy="136.6" r="1.1" fill="#fff"/><circle cx="159" cy="136.6" r="1.1" fill="#fff"/></g></g>`
  s += `<path class="ec" d="M120,140q6,-6 12,0M151,140q6,-6 12,0" fill="none" stroke="#f4f4f5" stroke-width="2.4" stroke-linecap="round"/>`
  // Pink cheeks, a tiny nose and an ω mouth on the white muzzle.
  s += `<ellipse cx="119" cy="160" rx="6" ry="3.4" fill="#fda4af" opacity=".8"/><ellipse cx="164" cy="160" rx="6" ry="3.4" fill="#fda4af" opacity=".8"/>`
  s += `<path d="M115.5,162l2,-4M119.5,162l2,-4M160.5,162l2,-4M164.5,162l2,-4" fill="none" stroke="#fb7185" stroke-width="1" stroke-linecap="round"/>`
  s += `<path d="M139.6,154.4l2,1.6l2,-1.6Z" fill="#fb7185" ${ink(1.2)}/>`
  s += `<path d="M135.2,159c1.2,3 5,3 6.4,0.2c1.4,2.8 5.2,2.8 6.4,-0.2" fill="none" ${ink(1.7)}/>`
  // Whiskers, two a side.
  s += `<path d="M102,150l-13,-2M102,156l-13,3M180,150l13,-3M180,156l13,2" fill="none" class="whisk" stroke-width="1.8" stroke-linecap="round"/>`
  s += `</g>`
  // Excitement marks by the head while Claude works, in the pipeline's color.
  s += `<g class="zip"><path d="M94,112l-8,-5M90,124l-10,-1M95,100l-5,-8" fill="none" stroke-width="2.4" stroke-linecap="round"/></g>`

  // The keyboard, white with an ink line, and a soft glow under it.
  s += `<ellipse cx="${KEYS.x + KEYS.w / 2}" cy="252" rx="78" ry="5" fill="url(#kglow)" class="kglow"/>`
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

  // A doodled mug with steam, and the espresso cups the context brings.
  s += `<path d="M22,224H50V244C50,249 46,251 41,251H31C26,251 22,249 22,244Z" fill="#fafafa" ${ink(2.2)}/><path d="M23,232H49" fill="none" stroke="#38bdf8" stroke-width="4"/>`
  s += `<path d="M50,229C60,229 60,243 50,243" fill="none" ${ink(2.2)}/><ellipse cx="36" cy="224.5" rx="13" ry="2.4" fill="#78350f" ${ink(1.4)}/>`
  s += `<g mask="url(#steamfade)"><path d="M30,220C25,210 35,202 30,192C25,182 35,174 30,164" class="steam"/>`
  s += `<path d="M37,220C32,209 42,201 37,190C32,180 42,172 37,160" class="steam" style="animation-delay:-1.2s"/>`
  s += `<path d="M44,220C40,211 48,203 44,194C40,185 48,178 44,168" class="steam" style="animation-delay:-2.3s"/></g>`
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
  s += `<rect x="8" y="261" width="${WS.w - 16}" height="2" fill="url(#ledg)" class="led"/>`

  // The stack's stickers, floating in the open space above.
  st.stack.slice(0, SLOTS).forEach((id, i) => {
    s += sticker(id, i, st.fresh.includes(id))
  })
  return s
}

/** The whole scene. */
export const scene = (st: SceneState): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" class="${st.busy ? 'B' : ''} ${st.typing ? 'T' : ''} P${Math.max(0, Math.min(4, Math.round(st.phase)))}">
<!-- desk backdrop -->
<style>${STYLE}</style>
<defs>
<radialGradient id="vig" cx="50%" cy="40%" r="80%"><stop offset="55%" class="vg" stop-opacity="0"/><stop offset="100%" class="vg" stop-opacity=".9"/></radialGradient>
<pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24,0V24M0,24H24" class="gd" stroke-width=".7"/></pattern>
<pattern id="grain" width="97" height="101" patternUnits="userSpaceOnUse"><g class="gr">${grain()}</g></pattern>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient>
<linearGradient id="glare" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".07"/><stop offset=".5" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
<radialGradient id="furglow" cx="1" cy=".35" r=".9"><stop offset="0" class="gl" stop-opacity=".55"/><stop offset="1" class="gl" stop-opacity="0"/></radialGradient>
<radialGradient id="deskglow"><stop offset="0" class="gl" stop-opacity=".35"/><stop offset="1" class="gl" stop-opacity="0"/></radialGradient>
<radialGradient id="kglow"><stop offset="0" stop-color="#38bdf8" stop-opacity=".9"/><stop offset=".6" stop-color="#a78bfa" stop-opacity=".35"/><stop offset="1" stop-color="#a78bfa" stop-opacity="0"/></radialGradient>
<linearGradient id="ledg"><stop offset="0" stop-color="#38bdf8"/><stop offset=".5" stop-color="#f59e0b"/><stop offset="1" stop-color="#38bdf8"/></linearGradient>
<linearGradient id="fade" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".25" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<mask id="steamfade"><rect x="18" y="158" width="36" height="66" fill="url(#fade)"/></mask>
<clipPath id="cs1"><rect x="180" y="66" width="184" height="122"/></clipPath>
<clipPath id="cat">${SILHOUETTE}</clipPath>
</defs>
<rect width="100%" height="100%" class="bg"/>
<rect width="100%" height="100%" fill="url(#grid)"/>
<rect width="100%" height="100%" fill="url(#grain)"/>
<rect width="100%" height="100%" fill="url(#vig)"/>
<!-- hanging plaque -->
${hud(st)}
<!-- process pipeline -->
${proc(st)}
<!-- workstation -->
<svg x="${pct(WS_BOX.x)}" y="${pct(WS_BOX.y)}" width="${pct(WS_BOX.w)}" height="${pct(WS_BOX.h)}" viewBox="0 0 ${WS.w} ${WS.h}" preserveAspectRatio="xMaxYMax meet" overflow="visible"><g class="ws">
${workstation(st)}
</g></svg>
</svg>`
