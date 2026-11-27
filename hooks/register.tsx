import { atom, read, update } from 'claude-code'
import type { CoreEngineInterface, Register, StateDollar, ThemeSetArgs, ThemeSound, Timer, TurnStepChunk } from 'claude-code'

import type { Activity, Desk, Proc } from '../types'
import { makeColors } from './make-colors.js'
import { PALETTE } from './palette'
import { HEAT_CELLS, scene } from './scene'
import { DEFAULT_STACK, SLOTS, addScores, scoreText, topStack } from './stickers'

// Built the way the theme examples build theirs: the theme, with its sound,
// is set once, as the session starts; the picture is a still SVG drawn again
// only when what it shows changes, and never while Claude works; everything
// that moves with the work is the shader's, fed by the Shader's values, which
// change without a redraw.

const PLUGIN = 'fullstack-cat-desk'

// What the picture shows: the context, the cost estimate and the stickers.
// (busy only holds the picture still while a turn runs; typing stays false.)
const desk = atom({ plugin: 'fullstack-cat-desk', key: 'desk' } as const, { percent: 0, busy: false, typing: false, costs: [], shown: [...DEFAULT_STACK] } as Desk, { shape: 'desk-1' })
// Keystrokes, for the shader alone.
const pulse = atom({ plugin: 'fullstack-cat-desk', key: 'pulse' } as const, { keys: 0 }, { shape: 'pulse-2' })
// What Claude is doing, for the shader alone. (rate stays 0.)
const proc = atom({ plugin: 'fullstack-cat-desk', key: 'proc' } as const, { phase: 0, rate: 0, done: 0 } as Proc, { shape: 'proc-1' })
// Every technology's running score; only the top few reach the desk.
const stack = atom({ plugin: 'fullstack-cat-desk', key: 'stack' } as const, {} as Record<string, number>, { shape: 'stack-1' })
// The activity widget: a heatmap cell per finished turn and the last turn's
// length. The picture shows it, so it changes only as a turn ends.
const activity = atom({ plugin: 'fullstack-cat-desk', key: 'activity' } as const, { cells: new Array<number>(HEAT_CELLS).fill(0), turns: 0, last: -1 } as Activity, { shape: 'activity-1' })

const KEEP_COSTS = 6
// The key count wraps here; desk.ts reads it mod the same (WRAP).
const KEY_WRAP = 64
// What Claude is doing; desk.ts lights each as its own value.
const PHASE = { standby: 0, thinking: 1, tool: 2, streaming: 3, complete: 4 } as const
// How long the completion shows before the pipeline goes back to standby.
const COMPLETE_MS = 2200
// Finished turns wrap here.
const DONE_WRAP = 8
// The shortest a phase shows before the next replaces it, so a run of tool
// calls doesn't strobe the status; the latest wins.
const PHASE_MIN_MS = 500

const { theme, problems } = makeColors(PALETTE)

// Sound plays only once the person turns it on from the speaker in the title
// bar. The app plays a cue on each event, so the work sounds like typing: a
// burst of keys on each tool call, a key and the return as a prompt goes, a
// chime when the build finishes. No ambience: changing one means setting the
// whole theme again.
// One keycap: a click of filtered noise.
const KEY = { wave: 'white', gain: 0.03, attack: 0.002, release: 0.018, filter: { type: 'bandpass', hz: 3000 } } as const
// A run of keys: a tick for each, a little different every time, a duller
// thock under them, and noise that rattles at the same pace.
const TICKS = { wave: 'square', notes: [2900, 3400, 2500, 3100, 3700, 2700, 3300], step: 0.06, gain: 0.012, attack: 0.002, release: 0.014, filter: { type: 'bandpass', hz: 3000 } } as const
const THOCKS = { wave: 'triangle', notes: [180, 150, 200, 165, 190, 140, 175], step: 0.06, gain: 0.03, attack: 0.002, release: 0.03, filter: { type: 'lowpass', hz: 600 } } as const
const RATTLE = { ...KEY, gain: 0.025, release: 0.4, tremolo: { hz: 16.7, depth: 1 } } as const
const SOUND: ThemeSound = {
  cues: {
    send: { layers: [{ ...KEY, gain: 0.07, filter: { type: 'bandpass', hz: 1800 } }, { ...KEY, gain: 0.05, release: 0.05, filter: { type: 'lowpass', hz: 700 } }, { wave: 'sine', notes: [660], gain: 0.03, attack: 0.002, release: 0.08 }] },
    tool: { layers: [TICKS, THOCKS, RATTLE] },
    done: { layers: [{ wave: 'bell', notes: [784, 988, 1319], step: 0.09, gain: 0.06, attack: 0.004, release: 0.9 }] },
    compact: { layers: [{ wave: 'pink', gain: 0.05, attack: 0.08, release: 0.5, filter: { type: 'lowpass', hz: 900 } }] },
    click: { layers: [{ ...KEY, gain: 0.05 }] },
  },
}

// Frosted panels; leaving out the tint keeps each mode's own panel color.
const LOOK: ThemeSetArgs = { colors: theme, backdrop: { scene: 'cat-desk', glass: { blur: 14, opacity: 0.66 } } }

// Module state: stickers that just arrived, the bar's last fill, the context
// when the current turn began, and the timer that ends the completion.
let completeTimer: Timer | undefined
let barFrom = 0
let lastShown: string[] = []
let turnBefore: number | undefined
// When the phase last changed, and the change waiting its turn.
let phaseAt = 0
let phaseTimer: Timer | undefined
let phaseNext: number | undefined
// The picture last drawn and what it was drawn from, so a draw with the same
// inputs hands back the very same source and the app keeps the picture.
let still: { key: string; source: string; alt: string; count: number; head: number } | undefined
// What the turn under way has done so far, for its heatmap cell: when it
// began, its tool calls, and the keys typed since the last turn ended.
let turnAt: number | undefined
let toolCalls = 0
let keysTyped = 0

// How bright a turn's cell is, 1 to 4: its tool calls, and the typing that
// led to it (thirty keys count as one call).
const levelOf = (tools: number, keys: number, aborted: boolean) => {
  const work = tools + keys / 30
  if (aborted || work < 1) {
    return 1
  }
  return work < 4 ? 2 : work < 9 ? 3 : 4
}

// Sets the theme with its sound, or without if the sound is refused.
const setLook = async ($: CoreEngineInterface) => {
  try {
    return await $.theme.set({ ...LOOK, sound: SOUND })
  } catch (error) {
    $.ui.log(`${PLUGIN}: sound left out (${String(error)})`)
    return await $.theme.set(LOOK)
  }
}

const patch = async ($: StateDollar, change: Partial<Desk>) => {
  const now = await read($, desk)
  const changed = (Object.keys(change) as (keyof Desk)[]).some(key => JSON.stringify(now[key]) !== JSON.stringify(change[key]))
  if (changed) {
    await update($, desk, d => ({ ...d, ...change }))
  }
}

const setPercent = async ($: CoreEngineInterface, percent: number | undefined) => {
  await patch($, { percent: Math.max(0, Math.min(100, Math.round(percent ?? 0))) })
}

// Writes the process state when it changes, and only then.
const setProc = async ($: StateDollar, change: Partial<Proc>) => {
  const now = await read($, proc)
  if ((Object.keys(change) as (keyof Proc)[]).some(key => now[key] !== change[key])) {
    await update($, proc, p => ({ ...p, ...change }))
  }
}

// Drops a phase change waiting its turn.
const dropPending = () => {
  phaseTimer?.cancel()
  phaseTimer = undefined
  phaseNext = undefined
}

// Writes a phase at once: a turn starting or completing, which outranks
// anything waiting.
const forcePhase = async ($: StateDollar, change: Partial<Proc>) => {
  dropPending()
  phaseAt = performance.now()
  await setProc($, change)
}

// A phase from within the turn: at once if the last change is old enough,
// else after the rest of PHASE_MIN_MS, the latest asked for winning.
const setPhase = async ($: CoreEngineInterface, phase: number) => {
  if (phaseTimer === undefined && (await read($, proc)).phase === phase) {
    return
  }
  const wait = phaseAt + PHASE_MIN_MS - performance.now()
  if (wait <= 0) {
    await forcePhase($, { phase })
    return
  }
  phaseNext = phase
  phaseTimer ??= $.clock.after(wait, async () => {
    phaseTimer = undefined
    const next = phaseNext
    phaseNext = undefined
    if (next !== undefined) {
      phaseAt = performance.now()
      await setProc($, { phase: next })
    }
  })
}

// One piece of the response: thinking, text or a tool call sets the phase.
const observe = async ($: CoreEngineInterface, chunk: TurnStepChunk) => {
  if (chunk.kind === 'thinking') {
    await setPhase($, PHASE.thinking)
  } else if (chunk.kind === 'tool') {
    await setPhase($, PHASE.tool)
  } else if (chunk.kind === 'text') {
    await setPhase($, PHASE.streaming)
  }
}

const quiet = ($: CoreEngineInterface) => (error: unknown) => $.ui.log(`${PLUGIN}: process state skipped (${String(error)})`)

// Scores a text into the running stack and moves the stickers if the top changed.
const score = async ($: StateDollar, text: string, weight: number) => {
  if (text.trim() === '') {
    return
  }
  const more = scoreText(text, weight)
  if (Object.keys(more).length === 0) {
    return
  }
  await update($, stack, s => addScores(s, more))
  const shown = topStack(await read($, stack))
  const now = await read($, desk)
  if (shown.join() !== now.shown.join()) {
    await update($, desk, d => ({ ...d, shown }))
  }
}

// Older mentions count for less each prompt, so the stack follows the work.
const decay = async ($: StateDollar) => {
  await update($, stack, s => Object.fromEntries(Object.entries(s).map(([id, v]) => [id, v * 0.92]).filter(([, v]) => (v as number) > 0.2)))
}

// The strings in a tool call that name files, folders or commands.
const PATH_KEYS = ['file_path', 'path', 'notebook_path', 'command', 'pattern', 'glob', 'url', 'description']
const toolText = (e: object) =>
  PATH_KEYS.map(key => (e as Record<string, unknown>)[key])
    .filter((v): v is string => typeof v === 'string')
    .join('\n')

const average = (costs: readonly number[]) => {
  const good = costs.filter(c => c > 0)
  return good.length === 0 ? undefined : good.reduce((a, b) => a + b, 0) / good.length
}

// The still picture for the desk as it is: the same source as last time
// unless the context, the estimate or the stickers changed. A sticker that
// wasn't there last draw slaps on; the first draw has none new.
const picture = (d: Desk, a: Activity) => {
  const shown = d.shown.slice(0, SLOTS)
  const perPrompt = average(d.costs)
  const key = JSON.stringify([d.percent, perPrompt === undefined ? -1 : Math.round(perPrompt / 100), shown, a.cells.join(''), a.turns, a.last])
  if (still !== undefined && still.key === key) {
    return still
  }
  const fresh = lastShown.length === 0 ? [] : shown.filter(id => !lastShown.includes(id))
  lastShown = shown
  const from = barFrom
  barFrom = d.percent
  still = {
    key,
    source: scene({ percent: d.percent, fromPercent: from, perPrompt, stack: shown, fresh, cells: a.cells, turns: a.turns, last: a.last < 0 ? undefined : a.last / 10 }),
    alt: `A tuxedo cat coding at a desk, a process pipeline beside it, an activity heatmap of ${a.turns} turns; context ${d.percent}% full; stickers: ${shown.join(', ')}`,
    count: shown.length,
    // The cell the next turn lights; the shader blooms the one before it.
    head: a.turns % HEAT_CELLS,
  }
  return still
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpainted = problems.find(line => line.startsWith("Desktop won't paint"))
    if (unpainted !== undefined) {
      $.ui.toast(unpainted)
    }
    const { context } = await $.session.usage()
    // State is the session's, so a new chat starts from the default stickers
    // and a reload keeps what was found.
    const shown = topStack(await read($, stack))
    await update($, desk, d => ({ ...d, busy: false, typing: false, shown }))
    await forcePhase($, { phase: PHASE.standby, rate: 0 })
    lastShown = []
    still = undefined
    const set = await setLook($)
    if (!set.isDrawn) {
      $.ui.status(set.reason)
    }
    await setPercent($, context.percent)
    return next(e)
  })

  // The context climbs while Claude works; the picture takes it up when the
  // turn ends (it is held still till then).
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      await setPercent($, e.context.percent)
    }
    return next(e)
  })

  // The main loop's turns: Claude takes the keyboard.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const { context } = await $.session.usage()
      turnBefore = context.tokens
      turnAt = performance.now()
      toolCalls = 0
      await patch($, { busy: true, typing: false })
      completeTimer?.cancel()
      completeTimer = undefined
      await forcePhase($, { phase: PHASE.thinking, rate: 0 })
    }
    return next(e)
  })

  // Each model request streams its response: the pieces say whether Claude
  // is thinking, calling a tool or writing text. They pass on untouched.
  on('turn.step', async function* ($, e, next) {
    void setPhase($, PHASE.thinking).catch(quiet($))
    const stream = next(e)
    let item = await stream.next()
    while (item.done !== true) {
      void observe($, item.value).catch(quiet($))
      yield item.value
      item = await stream.next()
    }
    return item.value
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) {
      const { context } = await $.session.usage()
      const before = turnBefore
      turnBefore = undefined
      if (!e.isAborted && typeof e.answer === 'string') {
        await score($, e.answer, 0.5).catch((error: unknown) => $.ui.log(`${PLUGIN}: stack scoring skipped (${String(error)})`))
      }
      // The turn's heatmap cell and length, written while the picture is
      // still held, so the one redraw below shows them too.
      const took = turnAt === undefined ? undefined : (performance.now() - turnAt) / 1000
      const level = levelOf(toolCalls, keysTyped, e.isAborted)
      turnAt = undefined
      toolCalls = 0
      keysTyped = 0
      await update($, activity, a => {
        const cells = a.cells.length === HEAT_CELLS ? [...a.cells] : new Array<number>(HEAT_CELLS).fill(0)
        cells[a.turns % HEAT_CELLS] = level
        return { cells, turns: a.turns + 1, last: took === undefined ? a.last : Math.min(9999, Math.round(took * 10)) }
      }).catch((error: unknown) => $.ui.log(`${PLUGIN}: activity skipped (${String(error)})`))
      const now = await read($, desk)
      const costs = before !== undefined && context.tokens !== undefined ? [...now.costs, context.tokens - before].slice(-KEEP_COSTS) : now.costs
      // One redraw for the turn: the new context, estimate and stickers.
      await patch($, { busy: false, costs, percent: Math.max(0, Math.min(100, Math.round(context.percent ?? now.percent))) })
      const p = await read($, proc)
      await forcePhase($, { phase: PHASE.complete, rate: 0, done: (p.done + 1) % DONE_WRAP })
      completeTimer?.cancel()
      completeTimer = $.clock.after(COMPLETE_MS, async () => {
        completeTimer = undefined
        if ((await read($, proc)).phase === PHASE.complete) {
          await setProc($, { phase: PHASE.standby })
        }
      })
    }
    return result
  })

  // Every keystroke counts, with no debounce: the shader strikes the next paw
  // for each one it sees. The count goes first, before the edit lands, so the
  // paw moves as soon as the key does. Only the shader's value changes.
  on('prompt.edit', async ($, e, next) => {
    void update($, pulse, p => ({ keys: (p.keys + 1) % KEY_WRAP })).catch(() => undefined)
    keysTyped++
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const result = await next(e)
    // Scoring never holds up or fails a send.
    void decay($)
      .then(() => score($, e.text, 3))
      .catch((error: unknown) => $.ui.log(`${PLUGIN}: stack scoring skipped (${String(error)})`))
    return result
  })

  // Tool calls name files and run commands: .tsx, dotnet, docker compose...
  // A running tool lights the TOOL / EXEC stage until it returns.
  on('tool.call', async ($, e, next) => {
    void setPhase($, PHASE.tool).catch(quiet($))
    toolCalls++
    const result = await next(e)
    void setPhase($, PHASE.thinking).catch(quiet($))
    void score($, toolText(e), 1.5).catch((error: unknown) => $.ui.log(`${PLUGIN}: stack scoring skipped (${String(error)})`))
    return result
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== 'cat-desk' || e.props.plugin !== PLUGIN) {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)
    const d = await read($, desk)
    const p = await read($, pulse)
    const pr = await read($, proc)
    const a = await read($, activity)
    // While Claude works the picture holds still: what changed waits for the
    // turn's end.
    const pic = d.busy && still !== undefined ? still : picture(d, a)
    const phase = Math.round(pr.phase)

    return (
      <Shader
        module="./desk.ts"
        values={{ keys: p.keys, think: phase === PHASE.thinking ? 1 : 0, tool: phase === PHASE.tool ? 1 : 0, stream: phase === PHASE.streaming ? 1 : 0, done: phase === PHASE.complete ? 1 : 0, stickers: pic.count, head: pic.head }}
      >
        <Svg source={pic.source} alt={pic.alt} isInteractive />
      </Shader>
    )
  })
}
