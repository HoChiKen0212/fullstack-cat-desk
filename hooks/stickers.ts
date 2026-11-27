// The sticker library and the stack detection that picks which ones show.
//
// Stickers are the mod's own art: a die-cut label with the technology's name
// in its usual color, never a project's logo. Add one by adding an entry here
// with a pattern that finds it.

export type StickerDef = {
  id: string
  label: string
  /** The label's fill and its text color. */
  bg: string
  fg: string
  /** What finds it in prompts, file paths, commands and code. */
  find: RegExp
}

export const STICKERS: readonly StickerDef[] = [
  // Frontend and mobile
  { id: 'react', label: 'React', bg: '#61dafb', fg: '#0b1220', find: /\breact\b|\.jsx\b|\buse(State|Effect|Memo|Ref)\b/gi },
  { id: 'next', label: 'Next.js', bg: '#111827', fg: '#ffffff', find: /\bnext\.?js\b|next\.config|\bnext (dev|build|start)\b|app\/(page|layout)\.tsx/gi },
  { id: 'ts', label: 'TypeScript', bg: '#3178c6', fg: '#ffffff', find: /\btypescript\b|\.tsx?\b|tsconfig|\btsc\b/gi },
  { id: 'tailwind', label: 'Tailwind', bg: '#38bdf8', fg: '#0b1220', find: /tailwind|class(Name)?="[^"]*\b(flex|grid|px-\d|text-(xs|sm|lg))/gi },
  { id: 'expo', label: 'Expo / RN', bg: '#4630eb', fg: '#ffffff', find: /\bexpo\b|react[- ]native/gi },
  // Backend and systems
  { id: 'node', label: 'Node.js', bg: '#339933', fg: '#ffffff', find: /\bnode(\.js)?\b|package\.json|\b(npm|pnpm|yarn|npx)\b|\bexpress\b/gi },
  { id: 'dotnet', label: 'C# / .NET', bg: '#7c3aed', fg: '#ffffff', find: /c#|\.csproj\b|\.cs\b|\.sln\b|\bdotnet\b|asp\.net|\.net\b|\bnuget\b/gi },
  { id: 'python', label: 'Python', bg: '#3776ab', fg: '#ffffff', find: /\bpython3?\b|\.py\b|\bpip\b|requirements\.txt|pyproject|\bdjango\b|\bfastapi\b/gi },
  { id: 'grpc', label: 'gRPC / API', bg: '#244c5a', fg: '#ffffff', find: /\bgrpc\b|\.proto\b|\bopenapi\b|\brest ?api\b|\bendpoint\b/gi },
  // Data and infrastructure
  { id: 'postgres', label: 'PostgreSQL', bg: '#336791', fg: '#ffffff', find: /postgres|\bpsql\b|\bpg_\w+/gi },
  { id: 'prisma', label: 'Prisma', bg: '#2d3748', fg: '#ffffff', find: /prisma/gi },
  { id: 'docker', label: 'Docker', bg: '#2496ed', fg: '#ffffff', find: /docker|compose\.ya?ml|\bcontainers?\b/gi },
  { id: 'aws', label: 'AWS', bg: '#ff9900', fg: '#111827', find: /\baws\b|\bs3\b|\blambda\b|cloudformation|\bcdk\b|\bec2\b/gi },
]

/** Shown in a fresh chat, before any stack is found. */
export const DEFAULT_STACK = ['ts', 'react', 'dotnet', 'docker'] as const

/** How many stickers fit on the bezels and stand. */
export const SLOTS = 5

const byId = new Map(STICKERS.map(s => [s.id, s]))
export const stickerOf = (id: string) => byId.get(id)

/**
 * Scores what a text mentions. `weight` says how much the source counts: a
 * prompt the person wrote counts most, a tool call's paths and commands next.
 * Each technology counts at most four hits a text, so one long paste can't
 * swamp the rest.
 */
export const scoreText = (text: string, weight: number): Record<string, number> => {
  const out: Record<string, number> = {}
  const t = text.slice(0, 20000)
  for (const s of STICKERS) {
    const hits = t.match(s.find)?.length ?? 0
    if (hits > 0) {
      out[s.id] = Math.min(4, hits) * weight
    }
  }
  return out
}

/** Adds new scores into the running ones. */
export const addScores = (into: Record<string, number>, more: Record<string, number>) => {
  const out = { ...into }
  for (const [id, v] of Object.entries(more)) {
    out[id] = (out[id] ?? 0) + v
  }
  return out
}

/** The stickers to show: the highest scores, or the default set before any. */
export const topStack = (scores: Record<string, number>): string[] => {
  const found = Object.entries(scores)
    .filter(([id, v]) => v > 0 && byId.has(id))
    .sort((a, b) => b[1] - a[1])
    .slice(0, SLOTS)
    .map(([id]) => id)
  return found.length > 0 ? found : [...DEFAULT_STACK]
}
