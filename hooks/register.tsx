import { atom, read, update } from 'claude-code'
import type { CoreEngineInterface, Register, StateDollar, ThemeSetArgs, ThemeSound, Timer, TurnStepChunk } from 'claude-code'

import type { Desk, Proc } from '../types'
import { makeColors } from './make-colors.js'
import { PALETTE } from './palette'
import { scene } from './scene'
import { DEFAULT_STACK, SLOTS, addScores, scoreText, topStack } from './stickers'

const PLUGIN = 'fullstack-cat-desk'

// What the scene shows. It redraws when one of these changes: never on a
// keystroke, which only the shader hears through the pulse. (typing stays
// false: flipping it redrew the whole picture as the person started to type.)
const desk = atom({ plugin: 'fullstack-cat-desk', key: 'desk' } as const, { percent: 0, busy: false, typing: false, costs: [], shown: [...DEFAULT_STACK] } as Desk, { shape: 'desk-1' })
const pulse = atom({ plugin: 'fullstack-cat-desk', key: 'pulse' } as const, { keys: 0 }, { shape: 'pulse-2' })
// What Claude is doing, for the process pipeline the picture draws. Each
// change redraws the whole picture, so it changes as seldom as it can: no
// streaming rate (rate stays 0), and a phase holds for PHASE_MIN_MS.
const proc = atom({ plugin: 'fullstack-cat-desk', key: 'proc' } as const, { phase: 0, rate: 0, done: 0 } as Proc, { shape: 'proc-1' })
// Every technology's running score; only the top few reach the desk.
const stack = atom({ plugin: 'fullstack-cat-desk', key: 'stack' } as const, {} as Record<string, number>, { shape: 'stack-1' })

const KEEP_COSTS = 6
// The key count wraps here; desk.ts reads it mod the same (WRAP).
const KEY_WRAP = 64
// Process phases, as scene.ts draws them (its P0-P4 classes).
const PHASE = { standby: 0, thinking: 1, tool: 2, streaming: 3, complete: 4 } as const
// How long the completion pulse shows before the pipeline goes back to standby.
const COMPLETE_MS = 2200
// Finished turns wrap here.
const DONE_WRAP = 8
// The shortest a phase shows before the next replaces it. A run of tool
// calls flips between thinking and a tool many times a second; each flip
// would redraw the picture, so the flips in between are dropped and the
// latest wins.
const PHASE_MIN_MS = 900

const { theme, problems } = makeColors(PALETTE)

// Sound plays only once the person turns it on from the speaker in the title
// bar: short cues, a chime when the build finishes, and while Claude works the
// clatter of a mechanical keyboard. Changing the ambience means setting the
// whole theme again, so it changes only as a turn starts and ends, never on
// the person's own keystrokes.
const KEY = { wave: 'white', gain: 0.03, attack: 0.002, release: 0.018, filter: { type: 'bandpass', hz: 3000 } } as const
const CUES: ThemeSound['cues'] = {
  send: { layers: [{ ...KEY, gain: 0.07, filter: { type: 'bandpass', hz: 1800 } }, { wave: 'sine', notes: [660], gain: 0.03, attack: 0.002, release: 0.08 }] },
  tool: { layers: [{ ...KEY, gain: 0.04, filter: { type: 'highpass', hz: 4200 } }] },
  done: { layers: [{ wave: 'bell', notes: [784, 988, 1319], step: 0.09, gain: 0.06, attack: 0.004, release: 0.9 }] },
  compact: { layers: [{ wave: 'pink', gain: 0.05, attack: 0.08, release: 0.5, filter: { type: 'lowpass', hz: 900 } }] },
  click: { layers: [{ ...KEY, gain: 0.05 }] },
}

type Mood = 'idle' | 'work'
const SOUNDS: Record<Mood, ThemeSound> = {
  idle: { cues: CUES },
  // Typing: quick clicks (the keycaps), a duller thock under them, and now
  // and then the space bar.
  work: {
    ambience: {
      layers: [
        { ...KEY, scatter: 9, gain: 0.035, pan: 0.2 },
        { ...KEY, scatter: 6, gain: 0.028, filter: { type: 'bandpass', hz: 2100 }, pan: -0.2 },
        { ...KEY, scatter: 4, gain: 0.03, release: 0.03, filter: { type: 'lowpass', hz: 700 } },
        { ...KEY, scatter: 0.6, gain: 0.04, release: 0.05, filter: { type: 'bandpass', hz: 450 } },
      ],
      reverb: 0.06,
    },
    cues: CUES,
  },
}

// Frosted panels; leaving out the tint keeps each mode's own panel color.
const LOOK: ThemeSetArgs = { colors: theme, backdrop: { scene: 'cat-desk', glass: { blur: 14, opacity: 0.66 } } }

// Module state: stickers that just arrived, the bar's last fill, the context
// when the current turn began, and the timer that ends the completion pulse.
let completeTimer: Timer | undefined
let barFrom = 0
let lastShown: string[] = []
let fresh: string[] = []
let turnBefore: number | undefined
// When the phase last changed, and the change waiting its turn.
let phaseAt = 0
let phaseTimer: Timer | undefined
let phaseNext: number | undefined

// Which ambience is set, and whether sound was refused (then the look is set
// once, silent, and never again).
let mood: Mood | undefined
let soundOk = true

// Every set names the whole theme again, so it is set only when the mood
// changes: at the session's start, and as a turn starts and ends.
const setLook = async ($: CoreEngineInterface, next: Mood) => {
  if (mood === next || (!soundOk && mood !== undefined)) {
    return
  }
  mood = next
  if (soundOk) {
    try {
      return await $.theme.set({ ...LOOK, sound: SOUNDS[next] })
    } catch (error) {
      soundOk = false
      $.ui.log(`${PLUGIN}: sound left out (${String(error)})`)
    }
  }
  return await $.theme.set(LOOK)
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
    mood = undefined
    const set = await setLook($, 'idle')
    if (set !== undefined && !set.isDrawn) {
      $.ui.status(set.reason)
    }
    await setPercent($, context.percent)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      await setPercent($, e.context.percent)
    }
    return next(e)
  })

  // The main loop's turns: Claude takes the keyboard and the desk sprints.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const { context } = await $.session.usage()
      turnBefore = context.tokens
      await patch($, { busy: true, typing: false })
      await setLook($, 'work')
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
      const now = await read($, desk)
      const costs = before !== undefined && context.tokens !== undefined ? [...now.costs, context.tokens - before].slice(-KEEP_COSTS) : now.costs
      await patch($, { busy: false, costs, percent: Math.max(0, Math.min(100, Math.round(context.percent ?? now.percent))) })
      await setLook($, 'idle')
      const p = await read($, proc)
      await forcePhase($, { phase: PHASE.complete, rate: 0, done: (p.done + 1) % DONE_WRAP })
      completeTimer?.cancel()
      completeTimer = $.clock.after(COMPLETE_MS, async () => {
        completeTimer = undefined
        if ((await read($, proc)).phase === PHASE.complete) {
          await setProc($, { phase: PHASE.standby })
        }
      })
      if (!e.isAborted && typeof e.answer === 'string') {
        await score($, e.answer, 0.5)
      }
    }
    return result
  })

  // Every keystroke counts, with no debounce: the shader strikes the next paw
  // for each one it sees. The count goes first, before the edit lands, so the
  // paw moves as soon as the key does. Only the shader's value changes: the
  // picture and the theme stay as they are, so the paws never wait on a redraw.
  on('prompt.edit', async ($, e, next) => {
    void update($, pulse, p => ({ keys: (p.keys + 1) % KEY_WRAP })).catch(() => undefined)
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
    const shown = d.shown.slice(0, SLOTS)

    // A sticker that wasn't there last draw slaps on; the first draw has none new.
    if (shown.join() !== lastShown.join()) {
      fresh = lastShown.length === 0 ? [] : shown.filter(id => !lastShown.includes(id))
      lastShown = shown
    }
    const from = barFrom
    barFrom = d.percent
    const status = d.busy ? 'Claude is building' : d.typing ? 'you are typing' : 'ready'

    return (
      <Shader module="./desk.ts" values={{ keys: p.keys, busy: d.busy ? 1 : 0, stickers: shown.length }}>
        <Svg
          source={scene({ percent: d.percent, fromPercent: from, busy: d.busy, typing: d.typing, perPrompt: average(d.costs), stack: shown, fresh, phase: pr.phase, rate: pr.rate })}
          alt={`A developer cat at a desk with two monitors, ${status}; context ${d.percent}% full; stickers: ${shown.join(', ')}`}
          isInteractive
        />
      </Shader>
    )
  })
}
