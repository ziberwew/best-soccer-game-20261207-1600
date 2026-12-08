[![Competition](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Rank](https://make.fun/badge/best-soccer-game-20261207-1600/ziberwew/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![Reward](https://make.fun/badge/best-soccer-game-20261207-1600/ziberwew/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

# HARBOUR LIGHTS — 7v7 Wind Derby, Canvas 2D: Pass, Press & Curl, 3 Tactical Plans, 90-Min Match + 5-Kick Shootout

A soccer game for the make.fun bounty **best-soccer-game-20261207-1600**.
Harbour Lights FC ("The Lanterns", amber and navy) meet Tidebreak United ("The
Breakers", teal and white) in a 7-a-side night derby at Lantern Quay, under the
harbour lights. Static files only — open `game/index.html` in a desktop
browser, no network, no build step. The match boots straight into kick-off.

## How to play

- **Move** — `WASD` or arrow keys. **Sprint** — hold `Shift` (drains stamina;
  tired players mis-pass). **Press** — hold `Space` to send the nearest mate
  hunting the ball. **Switch player** — `Tab`.
- **Pass** — `X` (ground pass to the best mate in your aim), `Z` for a through
  ball into space. **Shoot** — hold `C` to charge, release to strike; aim with
  your movement keys while charging, and the shot rises with power.
- **Tackle** — `V` when close to the carrier (wins the ball back up-field,
  never into your own goal). **Pause** — `P` or `Esc`. `R` restarts after
  full-time.
- **Set pieces** — mouse aim: move the mouse to place the target, `A`/`D` or
  `←`/`→` for curl, hold `C` for power, click or `Enter` to take it. Corners,
  free kicks and penalties all use the same designer.

## What makes it different

- **Harbour Wind** — gusts bend every airborne ball. A wind sock and a gust
  countdown sit on the HUD, and the wind holds off the sea all match while
  the teams swap ends at half-time — so the side that had it at their back
  now faces it, and the second half plays differently from the first.
- **Press & Stamina** — sprinting and pressing drain stamina; a tired player
  mis-passes, so you manage the tank across 90 minutes.
- **Momentum & Crowd** — a goal swings momentum and the crowd answers: a wave
  rolls around the stands, a flare lights, and the chant changes with the
  scoreline.
- **Set-Piece Designer** — every dead ball is aimed, curled and powered by
  hand, and the shot visibly rises over the wall.
- **A full match** — two 45-minute halves on a compressed clock, a half-time
  team talk with three tactical choices (each with a real trade-off),
  golden-goal extra time, and a penalty shoot-out if it is still level. The
  end screen shows the full stats table and the man of the match.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
# or open game/index.html directly in a desktop browser
```

## Test it

```sh
node ../sim-test.mjs                          # 51 checks: full matches, determinism, penalties
node game/tests/match-invariants.test.js      # 17 checks: goals, restarts, shoot-out rules
```

The screenshots are deterministic scripted frames (`?shot=1-cover|2-play|3-goal|4-end&seed=1`
in `game/src/shots.js`); retake them with any headless browser at 1280x720.

## Hand-in

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
into `/output` and writes `/output/dossier.json` with the vendored
`vendor/makefun-game.ts`. Outside the grader, `MAKEFUN_OUTPUT_DIR` stands in
for `/output`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```
