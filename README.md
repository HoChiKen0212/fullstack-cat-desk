# fullstack-cat-desk

A backdrop mod for Claude Code's desktop and mobile apps, in light and dark. A doodled tuxedo cat codes at a desk in the bottom-right corner: a monitor, a glass PC tower with RGB fans, a mug, a window whose night sky deepens as the context fills. Its paws strike and spring back with every key you press, and glyphs float up off the keyboard. While Claude works the cat types by itself with happy eyes and the LED strip under the desk glows; while it waits the monitor sleeps with a :3. Espresso cups and sticky notes collect as the context fills.

A plaque hangs top-left with the context fill, READY, BUILD or DONE, and an estimate of what a prompt costs. Under it a pipeline panel lights the stage Claude is on (thinking, a tool, streaming) with packets, a throughput wave and CPU and token bars, a turn timer that runs while Claude works, and a 12-bar token equalizer that dances through thinking, tools and streaming, then settles green as a turn ends.

Top-right, a developer activity card: a heatmap that lights a cell for each finished turn, brighter the more tools and typing went into it, with a ripple across the grid, and the next cell warming as you type; beside it a code minimap that scrolls faster as you type or Claude writes. It hides on a narrow window.

Die-cut stickers float above the desk, bobbing, and shy away from the pointer on springs, tilting as they go. They show the stack you work in, found from your prompts, the files Claude touches and the commands it runs. TypeScript, React, C# / .NET and Docker show until something else is found.

Sound is off until you turn it on from the speaker in the title bar. Each tool call plays a burst of keyboard typing, a prompt plays a key and return, and a finished turn a chime.

Built like the theme examples: the picture is a still SVG drawn again only when the context or the stickers change, never while Claude works; all that moves with the work is drawn on the GPU from the shader's values, and the theme is set once.

## Install

At the prompt of a terminal session:

```
/plugin install fullstack-cat-desk --marketplace HoChiKen0212/fullstack-cat-desk
```

Answer `y` to add the marketplace, then press Enter to pick the user scope.

From a shell:

```
claude plugin install fullstack-cat-desk --marketplace HoChiKen0212/fullstack-cat-desk
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `HoChiKen0212/fullstack-cat-desk`, then Add plugin.
