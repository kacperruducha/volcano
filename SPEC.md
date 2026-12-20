# Volcano: specification (draft v1)

> A fuzz that lives inside the echo.

Volcano is a web guitar effect built on the Web Audio API. The guitar goes into
the computer through an audio interface, Volcano processes it, and the result
goes to the monitors or headphones. It is meant for playing at home and finding
one's own sound, not for a stage.

The sound idea: fuzz and delay where the fuzz sits **inside the delay's
feedback loop**. Every repeat goes through the fuzz again, so the repeats do not
just fade: they grow, break up, get darker and can keep themselves alive. Like
lava, the sound is easy to start and hard to stop.

---

## 1. Core ideas

1. **Fuzz in the loop (variant C).** Existing fuzz+delay pedals put the fuzz
   before or after the delay. Volcano re-fuzzes every repeat.
2. **Heat.** One control decides how strongly the repeats are re-fuzzed. Low
   heat: a fuzz with a normal echo. High heat: the loop feeds itself and erupts
   (self-oscillation).
3. **Cooling, not cutting.** The loop has a low-pass filter, so each repeat is
   darker than the one before (lava cooling down). The COOL control drains the
   loop over a second or two instead of cutting it.
4. **Endless at full REPEATS.** With REPEATS at maximum, the sound never dies:
   the fuzz in the loop holds it at a steady level (it cannot grow past the
   fuzz's ceiling), which keeps it musical and ear-safe.
5. **The light shows the sound.** The animation is driven by the engine (input
   level, energy circulating in the loop, eruption), not by knob positions.

## 2. Hardware (the user's setup)

Ibanez AF55 → Blackstar HT-5R MK III (emulated XLR out) or directly →
Focusrite Scarlett Solo (3rd gen) → USB → computer → Scarlett line outs →
monitors (Monkey Banana Gibbon AIR).

- The Scarlett Solo has two inputs: **1 = XLR** (from the amp), **2 = INST
  jack** (guitar directly). The browser sees them as the left and right channel
  of one device, so Volcano needs an **input channel selector**.
- Recommended: guitar directly into input 2 with INST on. The amp's emulated out
  is already distorted, which leaves less room for Volcano's own fuzz.
- Turn **Direct Monitor off** on the Scarlett, otherwise the dry guitar is heard
  together with the processed sound.

## 3. Signal flow

```
input ─► channel select ─► [OCTAVE] ─► FUZZ ─► TONE ─┬──────────────► dry/fuzz ─┐
                                                      │                          │
                                                      ▼                          ▼
                                    ┌──────────► loop sum ─► DELAY (TIME) ──► repeats ─► MIX ─► LEVEL ─► limiter ─► out
                                    │                              │
                                    └─ cool LP ◄─ HEAT fuzz ◄─ REPEATS ◄──┘
```

- FUZZ: asymmetric waveshaper with 4× oversampling.
- OCTAVE: full-wave rectifier before the fuzz (octave up, like an Octavia).
- Loop: REPEATS (feedback gain) → HEAT (second waveshaper, normalized so its
  ceiling is always 1) → low-pass (follows TONE) and a DC-blocking high-pass.
- A slow, small modulation of the delay time keeps the loop moving.
- Turning TIME while the loop rings bends the pitch (glide).
- A limiter at the output protects ears and speakers.

## 4. Controls (v1)

| Group | Control | What it does |
|---|---|---|
| Fuzz | FUZZ | Amount of fuzz on the guitar |
| Fuzz | TONE | Brightness of the fuzz and of the loop (darker = cools faster) |
| Fuzz | OCTAVE | Switch on/off: adds an octave up |
| Delay | TIME | 20–1500 ms, shown on the display |
| Delay | REPEATS | Feedback; at maximum the sound never ends |
| Delay | MIX | Balance between the fuzzed guitar and the repeats |
| Heat | HEAT | How strongly repeats are re-fuzzed; high = eruption |
| Heat | COOL | Hold: drains the loop smoothly. Esc: instant silence (panic) |
| Global | LEVEL | Output volume |
| Global | ON/OFF | Footswitch. OFF passes the clean guitar (bypass) and all lights go dark. ON plays a short power-on light show (like Boss X-series pedals) |
| Global | SIGNAL LED | Shows that a signal is coming in (green) and clipping (red) |

Decided:
- TIME can also be typed: click the display, type ms, Enter.
- COOL on the final interface is a footswitch: step on it and the lava cools,
  release it and it builds up again.
- TONE also works inside the loop: each repeat passes the same filter again,
  so a darker TONE makes the repeats cool faster.
- LEVEL is global (one output volume), not a fuzz control.
- BIAS/STAB from analog fuzzes is replaced by HEAT and COOL: the "temperature"
  group controls how much the sound breaks, which is Volcano's main idea.

Later (v2), after the sound works:
- **TAP + note value** (quarter, dotted eighth, eighth, triplet), as in the Boss
  DD-200: delay time = 60000 / BPM × note value. The display shows the BPM while
  tapping, then the time in ms. Tapping by mouse click or the space bar; a MIDI
  footswitch if available.
- Possibly OCTAVE inside the loop (each repeat climbs an octave).

## 5. Presets (digital layer)

Presets belong to the digital layer, not to the physical pedal. They show the
best and most interesting sides of the engine. They live in `src/presets.js`
and must be reviewed after every engine change; `tests/presets.html` renders a
note through each one and shows whether it decays or erupts. "Copy settings"
copies the current knob positions, so a sound found while playing can become a
preset.

## 6. Look (direction, not final)

- Realistic black metal enclosure with chipped paint and aluminium showing
  through, with the son's volcano drawing printed on it. The enclosure texture
  is rendered in Adobe Firefly by the user; ideally a blank, top-down,
  evenly lit enclosure without knobs, with the drawing laid over it in the
  browser (so the drawing stays faithful).
- A digital layer on top: knobs, a segment display for TIME, LEDs.
- **Light layer:** glowing segments with beveled ends (as in 7/14/16-segment
  displays), placed in a fixed, dense, organic-geometric pattern over and under
  the volcano drawing (one idea: the edges of a Voronoi pattern, denser in the
  cone). Only some light at a time; any can light. Colors yellow → orange →
  red. The pattern must be physically buildable (fixed segments, light pipes
  over RGB LEDs, a few brightness steps).
- Mapping to the engine (to design after the sound prototype):
  - input level → glow in the magma chamber under the volcano;
  - energy in the loop → lava height in the vent;
  - each repeat → a pulse rising up the vent, in the rhythm of TIME;
  - HEAT → color temperature (red → yellow);
  - self-oscillation → eruption above the crater;
  - COOL → the lava sinks and darkens.

## 7. Technical rules

- Plain HTML + JS (ES modules), no build step, no CDN.
- Sound starts only after a user gesture.
- `getUserMedia` with echoCancellation, noiseSuppression and autoGainControl
  off. AudioContext with `latencyHint: 'interactive'`. The UI shows the
  measured latency.
- Parameter changes via `setTargetAtTime`.
- Run: `python3 -m http.server 8001` in `instrumenty/`, then
  http://localhost:8001/Volcano/
