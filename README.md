# Sleep Mode

A standby screen for a phone charging on its side at night: rain on the window, a sleep timer, and
a sunrise when it's time to wake up. A working prototype in plain HTML, CSS and JavaScript with
WebGL and the Web Audio API — no framework, no build step.

- **`index.html`** — the arc version: the comp's rainbow lens arc over the rain
- **`moon.html`** — the moon version: the arc flipped, round side down, drawn as a moon

Both are laid out for a landscape iPhone 16 Pro (874 × 402) and scale to fit any screen.

## Run it

The pages load their media with `fetch` and WebGL, so they need to be served, not opened as files:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 (arc) or http://localhost:8000/moon.html (moon).

## What it does

**At night**
- Rain on the glass, drawn live with WebGL: drops that act as tiny lenses, rivulets with water
  running down them, and running drops with their own personalities (sprinters, steppers, crawlers,
  wanderers, hangers). Behind it, an out-of-focus city view modelled on the Figma prototype's rain footage.
- The arc: Figma's Lens distortion effect (Lateral mode) ported from its WGSL, or in the moon
  version a slightly glassy, rim-lit moon.
- "You slept for" and the time slept, the time left until the alarm, Bedtime and Wakeup cards,
  the current time, and a rain sound toggle (the light spring rain recording, looped seamlessly).

**Waking up** — at the alarm time, or with the Wakeup card ("Wake up now"):
- A sunrise over about nine seconds: the glass dries, the night gives way to the sunrise footage,
  the moon fades out, and the wake comp's rainbow arc rises into place.
- At the alarm time an alarm chime plays (it grows over half a minute, and stops on a tap or after
  five minutes); waking early plays a calm, ambient chord instead.
- **Snooze** goes back to the night, and the alarm rings again five minutes later, as often as needed.

## The clock

The prototype's clock opens at **8:29 AM** and runs in real time, so the alarm (8:30) goes off a
minute after opening. Browsers only allow sound after a tap, so tap the page once in that first
minute to hear the alarm.

| Option | |
|---|---|
| `?live` | follow the real clock through the night |
| `?now=03:15` | freeze the clock at a time |
| `?bed=23:30&wake=07:00` | bedtime and alarm (default 00:10 and 08:30) |
| `?demo` or `?demo=480` | run the night fast |
| `?wake=5` | start the sunrise 5 seconds after opening |
| `?rim=rainbow` | the moon version with the rainbow arc instead |
| `?overlay` / `?overlay=diff` | the Figma comp over the page, to check alignment |

Keys: **W** wake up early, **A** wake as the alarm, **S** snooze, **M** rain sound on/off,
**O** comp overlay, **F** fullscreen (or double-tap).

## Files

| | |
|---|---|
| `glass.js` | the WebGL window: night view, rain, drops, the arc lens and the moon, the sunrise |
| `sound.js` | the rain loop, the alarm and the calm wake sound (Web Audio) |
| `sleep.js` | the clock, sleep and wake states, snooze, controls |
| `sleep.css` | layout and type, in the Figma frame's coordinates |
| `saved/rainbow-lens.js` | the rainbow lens shader on its own, with its settings |
| `assets/sunrise.mp4`, `.webm`, `-poster.jpg` | the sunrise footage, cropped to the wake comp's framing and looped |
| `assets/rain-loop.wav` | the rain recording, rebuilt as a 41 s seamless loop |
| `assets/arc-figma-temp.png` | the comp's arc, shown only if WebGL isn't available |
| `ref/` | the Figma comps (sleep and wake), for the overlay and for reference |

## Credits

- The condensation technique in `glass.js` is adapted from the glass on sagepark.design.
- The arc's rainbow is Figma's Lens distortion shader, ported to WebGL 1.
- The sunrise footage and the rain recording were supplied for this prototype; check their licences
  before publishing or distributing it.
