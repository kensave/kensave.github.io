# Portfolio scroll benchmark

From the repository root, serve the working tree on loopback in one terminal.

```sh
python3 -m http.server 18765 --bind 127.0.0.1
```

With desktop Chrome installed, run both versions sequentially from a second terminal. The baseline replays the four relevant files from Git over the same local site. Keep the machine on the same power settings for both runs.

```sh
npm install --prefix /tmp/portfolio-scroll-tools playwright@1.62.1
export PLAYWRIGHT_PATH=/tmp/portfolio-scroll-tools/node_modules/playwright
BENCH_REF=489f08b node benchmarks/scroll.cjs
CHECK_SCROLL=1 node benchmarks/scroll.cjs
```

Each case sends 24 six-pixel wheel steps or a 144-pixel touch drag. The transcript case starts at the bottom of three `/work` responses and scrolls toward earlier output. The page and footer cases scroll the document. Motion is enabled during measurement. The harness verifies movement in every candidate trial when `CHECK_SCROLL` is set. Set `REPEATS=7` for a longer run.

Results are medians of three trials in headless Chrome with 4× CPU throttling. Wheel uses a 1280 × 900 desktop viewport. Touch uses a 390 × 844 mobile viewport with a 3× device pixel ratio. First-scroll delay runs from the first input event timestamp to the first observed scroll event on the intended surface. Frame intervals come from requestAnimationFrame. Main-thread time is Chrome’s TaskDuration delta per wall-clock second. These figures do not measure physical touch-to-display latency or Safari’s compositor.

## Measured scroll results

Baseline commit `489f08b` and local candidate, Chrome 158.0.8127.37 on Apple Silicon. Values below are baseline → candidate.

| Gesture and surface | First scroll event (ms) | p95 frame interval (ms) | Main-thread work (ms/s) |
|---|---:|---:|---:|
| wheel page | 50 → 33.4 | 16.8 → 16.8 | 655.5 → 104.5 |
| wheel transcript | 49.6 → 33.9 | 16.7 → 16.7 | 723.6 → 148.1 |
| wheel footer | 49.8 → 49.1 | 16.8 → 16.7 | 644.5 → 88.8 |
| touch page | 55.3 → 66 | 16.8 → 16.7 | 287.9 → 44.8 |
| touch transcript | 33.8 → 33.4 | 16.7 → 16.7 | 337.3 → 95.5 |
| touch footer | 66.1 → 66 | 16.8 → 16.8 | 277.1 → 47.4 |

Page-touch onset was slower in this sample despite reduced main-thread work. The same measurements on a physical iPhone would be needed to establish real Safari responsiveness.

## Typing latency

```sh
BENCH_REF=489f08b node benchmarks/typing.cjs
node benchmarks/typing.cjs
```

The typing harness sends a 25-character draft at 55 ms intervals. It timestamps keydown, observes when xterm's visible prompt DOM contains each cumulative prefix, then timestamps the following animation frame. Each case pools 75 keys across three trials and verifies the final draft exactly. The next-frame number is a rendering opportunity, not a hardware display timestamp. Both viewports use synthetic keyboard events via Chrome's input protocol. This excludes iOS keyboard prediction, IME composition, and actual GPU/CPU model inference. The desktop loading case uses a stub worker with progress updates every 150 ms.

| Layout and activity | Median key → DOM (ms) | p95 key → DOM (ms) | p95 key → next frame (ms) |
|---|---:|---:|---:|
| desktop idle | 40.5 → 8.4 | 55.2 → 16.4 | 72.3 → 33.1 |
| desktop stream | 37.9 → 8.5 | 45.6 → 17.5 | 68.2 → 32.3 |
| desktop loading | 30.8 → 10.1 | 44.2 → 21.6 | 59.2 → 37.5 |
| phone idle | 31 → 9.2 | 38.8 → 17 | 58.8 → 33 |
| phone stream | 31.4 → 9.4 | 39.7 → 17.1 | 55.9 → 33.1 |

## Leave-open typing regression

This test leaves the animated welcome screen open in a focused Chrome tab for three real minutes at 4× CPU throttling. It measures the size of the terminal's live accessibility text and post-GC JS heap at one-minute intervals. At each interval, it times eight successive keydowns until the prompt DOM contains the correct draft. It does not submit the draft or load a model during the timed run.

```sh
BENCH_REF=ab6e53d node benchmarks/idle.cjs
CHECK_IDLE=1 node benchmarks/idle.cjs
PHONE=1 CHECK_IDLE=1 node benchmarks/idle.cjs
```

Use `SOAK_SECONDS` to extend the run. `CHECK_IDLE` checks that announcement text stays below 1,024 characters for this fixture and that a real reply is still exposed through the accessible transcript. The phone run uses a mobile Chrome viewport and synthetic keys. The heap measurement excludes native browser and GPU memory.

Desktop results from the three-minute foreground run. Times label scheduled checkpoints. Each pair is published baseline → fix.

| Checkpoint | Hidden live text (characters) | Median key → DOM (ms) | Slowest sampled key (ms) | Post-GC JS heap (MiB) |
|---|---:|---:|---:|---:|
| 0 min | 0 → 0 | 16.2 → 15.9 | 17.3 → 25.3 | 31.4 → 31.2 |
| 1 min | 134,997 → 325 | 16.2 → 16.2 | 16.6 → 17 | 31.3 → 31.2 |
| 2 min | 165,332 → 105 | 1,049.5 → 16 | 1,241.2 → 17.4 | 31.3 → 30.9 |
| 3 min | 177,640 → 161 | 15.7 → 16.2 | 1,345.5 → 16.4 | 31.4 → 31 |
