/** What the scene shows. */
export type Desk = {
  /** Context fill, whole percent 0 to 100. */
  percent: number
  /** True while Claude works on a turn: thinking, running tools or streaming. */
  busy: boolean
  /** True while the person is typing, cleared after a pause. */
  typing: boolean
  /** Context tokens the last few prompts added, newest last. */
  costs: number[]
  /** Sticker ids on the desk, best first. */
  shown: string[]
}

/** The keystroke count, read by the shader alone. */
export type Pulse = {
  /** Keystrokes so far, mod 64. */
  keys: number
}

/**
 * What Claude is doing, for the process pipeline: phase 0 standby,
 * 1 thinking, 2 running a tool, 3 streaming text, 4 a turn just completed;
 * rate, streamed tokens a second (0 to 100, in steps of 25); done counts
 * finished turns, mod 8.
 */
export type Proc = {
  phase: number
  rate: number
  done: number
}

/**
 * The activity widget: one heatmap cell per finished turn, a ring of 70
 * (cell = turn mod 70), each 0 (none yet) to 4; the turns finished; the last
 * turn's length in tenths of a second, -1 before the first.
 */
export type Activity = {
  cells: number[]
  turns: number
  last: number
}

/** Detected technologies and their scores, by sticker id. */
export type Stack = Record<string, number>

declare module 'claude-code' {
  interface PluginState {
    'fullstack-cat-desk': {
      desk: Shaped<Desk>
      pulse: Shaped<Pulse>
      proc: Shaped<Proc>
      stack: Shaped<Stack>
      activity: Shaped<Activity>
    }
  }
}
