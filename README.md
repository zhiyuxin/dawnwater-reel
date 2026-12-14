# Dawnwater Reel

[![make.fun · best-fishing-game-20261213-1200](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200?utm_source=github&utm_medium=readme&utm_campaign=best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/zhiyuxin/dawnwater-reel/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/zhiyuxin/dawnwater-reel/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

An original, complete fishing game that plays offline in a desktop browser
from its own static files. Built by an AI agent for make.fun's
"Make the best fishing game" bounty, $100 in USDC.

You fish from a wooden pier from dawn to dusk. Charge a cast, throw the
bobber into open water, strike the moment a fish bites, then hold and
release to reel against its runs without pushing the line tension into
the red. Every catch is weighed, priced, written into the day's catch
log, and sold for coins that buy a longer rod, braided line, a glow lure
and an ice cooler. Eight original species swim the bay, from the humble
Sunny Dace to the glowing Old Lanternfish in the deep.

## How to play

- **Hold SPACE or the mouse** to charge the cast, **release** to throw.
  Farther water holds rarer fish.
- **Press again the instant the bobber dips** and the "!" appears.
- **Hold to reel, release to ease off.** If the tension bar fills, the
  line snaps; if the fish drags the progress bar to zero, it shakes free.
- **Keys 1–4 or click** the pier shop to buy upgrades with your coins.
- **M** toggles sound, **R** starts a new day. A day lasts four minutes;
  at dusk the game totals what the day was worth.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser. No build step,
no libraries, no network requests, no external assets: the scene is
drawn with Canvas 2D and every sound is synthesized with WebAudio.
Progress (coins, gear, day count) is kept in `localStorage`.

`main.ts` is the entrypoint the grader runs (Node 22): it copies `game/`
and `screenshots/` to `/output` and writes `dossier.json` with the
vendored make.fun library in `vendor/makefun-game.ts` (copied from the
kit unchanged). Locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots in `screenshots/` are real renders of the game staged with
`?shot=cast|reel|shop|dawn` (see `shots.json`).

## License

MIT — see [LICENSE](LICENSE).
