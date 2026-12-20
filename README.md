# flight-game-dec20

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/chipgaodn/flight-game-dec20/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/chipgaodn/flight-game-dec20/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Cinderwing — Ashfall Survey.** Last light over a volcanic archipelago. You fly a twin-boom survey plane through ten glowing sensor rings — over caldera rims, through ash plumes that buffet the airframe, past lava-streaked flanks and a lighthouse point — then put her down northbound on the Saffra Flat strip before the light goes. A complete flight game in plain WebGL + canvas: procedural island terrain, animated sea with sun glitter, crater smoke and embers, a lit glass cockpit, generated engine/wind/chime audio, and no network requests, libraries or build step.

## How to fly

- **Mouse** steers (bank and pitch); **A/D** or **←/→** bank, **↑/↓** pitch
- **W/S**, **Shift/Ctrl** or the mouse wheel for throttle; **Space** is the ember boost (watch the heat)
- **C** switches chase / cockpit camera, **P** pauses, **R** restarts, **M** mutes
- Thread each gold ring — centred passes score more. Mind the stall below ~78 kt, the terrain warning, and ash-plume turbulence over the volcanoes. Crashes cost hull and air-start you over Saffra Flat; after the tenth ring, land on the strip for time and hull bonuses and a grade from C to S.

## Run it

```sh
node serve.ts
# then open http://localhost:8080 in desktop Chrome
```

Or hand the entry in exactly as the grader does:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---
<sub>Entered on [make.fun](https://make.fun/?ref=chipgaodn&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
