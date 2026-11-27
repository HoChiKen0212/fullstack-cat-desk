// Dark: midnight slate-navy with off-white text, cyan accents and amber for
// what is active. Light: warm paper with slate ink, cobalt and copper-amber.
export const PALETTE = {
  label: 'Full-stack cat desk',
  roles: { accent: '#0284c7', danger: '#c2493f', success: '#2f8a5f', warning: '#d97706', pro: '#5b5fc7' },
  light: {
    roles: { accent: '#0284c7', danger: '#c2493f', success: '#2f8a5f', warning: '#d97706', pro: '#5b5fc7' },
    gray: {
      anchors: {
        'surface-0': '#eff1f4',
        'surface-1': '#f5f6f8',
        'surface-2': '#ffffff',
        'surface-3': '#ffffff',
        'text-primary': '#1e293b',
        'text-secondary': '#334155',
        'text-muted': '#526077',
      },
    },
  },
  dark: {
    roles: { accent: '#38bdf8', danger: '#f0938a', success: '#7ddc9f', warning: '#f59e0b', pro: '#a5b4fc' },
    gray: {
      anchors: {
        'surface-0': '#0b101b',
        'surface-1': '#0f1522',
        'surface-2': '#131a29',
        'surface-3': '#141b2b',
        'text-primary': '#eef2f8',
        'text-secondary': '#c8d1de',
        'text-muted': '#9aa6b8',
      },
    },
  },
} as const
