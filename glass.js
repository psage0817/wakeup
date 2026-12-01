/* glass.js — rain on the bedroom window, drawn with WebGL.

   Adapted from the condensation glass on sagepark.design (js/glass.js), cut down and slowed
   for a screen that runs all night:
   - beads of water, each a tiny lens: the night outside shows through it magnified and upside
     down, with a dark rim and a faint cool highlight
   - mottled fog between the beads, thinner than on the site so the streaks read as rain
   - long tracks left by drops that ran earlier, with droplets stranded along them
   - every 10–20 seconds a drop gathers, grows and slides slowly down, clearing a trail that
     fogs back over in a few minutes; small beads creep and merge in between
   - a calm patch behind the time and the cards, so the type always sits on quiet glass
   - the arc: a lens over the finished glass (see LENS), the "rainbow in the rain"
   - always night: the scene is graded dark and cool, matching the comp's dimming layer
   - the view outside is drawn live, out of focus, modelled on the Figma prototype's footage:
     a pale facade, a bright gap between buildings, a dark block, mist drifting
     past and a street light breathing. It loops every 10 minutes, seamlessly, and stays sharp
     at any screen size because nothing is a video or a photo
   - water runs down the rivulets all the time, so something on the glass is always moving

   Gone from the site: the cities and time of day, the ocean, the train, the cursor light and
   view shift, wiping and the sticky note.

   SleepGlass.create({ width, height, arc, rim, onFail })
     arc: 'moon' flips the arc, round side down
     rim: 'rainbow' (Figma's Lateral lens aberration, the comp's look) or 'moon' (a moon surface with a
          halo); defaults to 'moon' for the flipped arc and 'rainbow' otherwise returns null when WebGL isn't available; the page
   then keeps its still gradient and dimming layer. */
(function () {
  'use strict';

  var VERT =
    'attribute vec2 aPos;' +
    'varying vec2 vUv;' +
    'void main(){ vUv = vec2(aPos.x * .5 + .5, .5 - aPos.y * .5); gl_Position = vec4(aPos, 0., 1.); }';

  var FRAG = [
    'precision PRECISION float;',
    'uniform sampler2D uScene, uBlur, uBeads, uMask, uNoise, uTrail, uFlow, uVideo;',
    // waking up: uSun crossfades the night view to the sunrise footage, uDry dries the glass
    'uniform float uSun, uDry;',
    // how far the rivulets' water has flowed (in noise cells, wraps at 64)
    'uniform float uFlowA;',
    'uniform vec2 uRes;',
    'uniform float uFog, uLight, uAspect, uBeadR, uMagnify, uFogMix, uUnit;',
    'uniform vec3 uFogCol, uHi, uGrade;',
    'uniform vec4 uDrops[NDROPS];',
    'uniform vec2 uLightPos;',
    // quiet glass behind the type: (left, top, right, bottom) in device pixels
    'uniform vec4 uCalm;',
    'varying vec2 vUv;',
    'float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y); }',
    // noise that repeats every P cells down the glass, so the flowing water never jumps when it wraps
    'float pnoise(vec2 p, float P) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); float y0 = mod(i.y, P), y1 = mod(i.y + 1., P);',
    '  return mix(mix(hash2(vec2(i.x, y0)), hash2(vec2(i.x + 1., y0)), f.x), mix(hash2(vec2(i.x, y1)), hash2(vec2(i.x + 1., y1)), f.x), f.y); }',
    'vec3 sceneSharp(vec2 p) { vec3 n = texture2D(uScene, p).rgb; return uSun > 0. ? mix(n, texture2D(uVideo, p).rgb, uSun) : n; }',
    'vec3 sceneSoft(vec2 p) { vec3 n = texture2D(uBlur, p).rgb; return uSun > 0. ? mix(n, texture2D(uVideo, p).rgb, uSun) : n; }',
    'void main(){',
    '  vec2 uv = vUv;',
    '  vec2 px = uv * uRes;',
    // trails left by running drops: clear glass that slowly fogs back over
    '  float raw = texture2D(uMask, uv).a;',
    '  float clear = smoothstep(.02, .55, raw);',
    // each bead pixel knows its offset from the bead centre (rg), water thickness (b) and outline (a)
    '  vec4 b = texture2D(uBeads, uv);',
    '  vec2 off = (b.rg * 2. - 1.) * uBeadR;',
    '  float h = b.b;',
    '  float cov = b.a;',
    // beads hang on along the edges of a trail
    '  float edge = smoothstep(.04, .2, raw) * (1. - smoothstep(.26, .46, raw));',
    '  float keep = clamp(1. - clear + edge * .95, 0., 1.);',
    '  cov *= keep;',
    // water running down the rivulets: swellings that travel down the stream, bending the light as they pass
    '  vec4 fw = texture2D(uFlow, uv);',
    '  float fl = fw.a * keep;',
    '  if (fl > .01) {',
    // each rivulet runs at its own speed (1, 2 or 3 times the base) and has its own rhythm
    '    float spd = floor(fw.g * 4. + .5), off0 = fw.b * 37.;',
    '    float ph = mod(uFlowA * spd, 64.);',
    '    float s1 = pnoise(vec2(px.x / (5. * uUnit), px.y / (16. * uUnit) - ph + off0), 64.);',
    '    float s2 = pnoise(vec2(px.x / (3. * uUnit) + 3., px.y / (9. * uUnit) - mod(ph * 2., 64.) + off0), 64.);',
    '    float pulse = s1 * .65 + s2 * .35;',
    '    h = mix(h, h * (.7 + .7 * pulse), fl);',
    '    off += vec2(0., (pulse - .5) * 4. * uUnit) * fl;',
    '  }',
    // the calm patch: a soft-edged area whose outline wanders, so it never reads as a shape
    '  vec2 cIn = min(px - uCalm.xy, uCalm.zw - px);',
    '  float sd = min(cIn.x, cIn.y) >= 0. ? min(cIn.x, cIn.y) : -length(max(-cIn, 0.));',
    '  float wander = (vnoise(px / (70. * uUnit)) * .65 + vnoise(px / (26. * uUnit) + 7.3) * .35 - .5) * 34. * uUnit;',
    '  float calm = smoothstep(-46. * uUnit, 16. * uUnit, sd + wander) * step(1., uCalm.z - uCalm.x);',
    '  cov *= 1. - calm * .6;',
    // beads that are alive: creeping, growing, running. w holds stretch (whole part) and opacity (fraction)
    '  for (int i = 0; i < NDROPS; i++) {',
    '    vec4 d = uDrops[i];',
    '    if (d.w > 0.) {',
    '      float st = floor(d.w / 2.) / 8.;',
    '      float da = d.w - floor(d.w / 2.) * 2.;',
    '      vec2 rel = px - d.xy;',
    '      vec2 q = rel / vec2(d.z, d.z * 1.06);',
    // a moving drop is drawn out above, like water running down glass
    '      if (q.y < 0.) q.y /= 1. + st * 1.7;',
    '      float r2 = dot(q, q);',
    '      if (r2 < 1.) {',
    '        float a = (1. - smoothstep(.8, 1., r2)) * da;',
    '        off = mix(off, q * d.z, a); h = mix(h, pow(1. - r2, .62), a); cov = max(cov, a);',
    '      }',
    '    }',
    '  }',
    '  float dd = sqrt(clamp(1. - pow(max(h, 1e-4), 1.613), 0., 1.));',
    '  vec2 dir = length(off) > 1e-3 ? normalize(off) : vec2(0.);',
    '  vec2 n = dir * dd;',
    '  float mott = texture2D(uNoise, uv * vec2(uAspect, 1.) * 1.3).r;',
    '  float mott2 = texture2D(uNoise, uv * vec2(uAspect, 1.) * 5.1 + .37).r;',
    // the look map: each drop's character (r = rim darkness, g = rim width) and old tracks (b)
    '  vec4 lk = texture2D(uTrail, uv);',
    '  float trail = lk.b;',
    '  float has = step(.02, lk.r + lk.g);',
    '  float rimDark = mix(.55, lk.r, has);',
    '  float rimWide = mix(.5, lk.g, has);',
    '  float fogAmt = clamp(uFog * (1. - clear) * (1. - trail * .7) * (.9 + .22 * mott + .08 * mott2), 0., 1.);',
    '  fogAmt = max(fogAmt, calm * .5 * (1. - clear));',
    // the glass dries as the sun comes up: the water and the fog go
    '  fogAmt *= 1. - uDry;',
    '  vec3 sharp = sceneSharp(uv);',
    '  vec3 soft = sceneSoft(uv);',
    '  float grain = texture2D(uNoise, uv * vec2(uAspect, 1.) * 38.).r - .5;',
    '  vec3 fogged = mix(soft, uFogCol, uFogMix + .08 * mott) * (1. + grain * .03);',
    '  vec3 glass = mix(sharp, fogged, fogAmt);',
    // each bead is a tiny lens: a sharp, upside-down miniature of the scene around it, squeezed at the edge
    '  float fish = 1. + .55 * dd * dd;',
    '  vec2 look = (px - off * (1. + uMagnify * fish)) / uRes;',
    '  vec3 through = mix(sceneSharp(look), sceneSoft(look), .12);',
    '  vec3 drop = through * (1.06 - .08 * dd);',
    // water bends light away near the rim: a dark ring with a thin brighter lip inside it
    '  float ringStart = mix(.82, .4, rimWide);',
    '  float ring = smoothstep(ringStart, .98, dd);',
    '  float lip = smoothstep(ringStart - .14, ringStart + .04, dd) * (1. - smoothstep(ringStart + .06, ringStart + .2, dd));',
    '  drop = mix(drop, drop * mix(.58, .2, rimDark) + uFogCol * .03, ring * mix(.4, .95, rimDark));',
    '  drop += lip * mix(.05, .14, rimDark) * (.5 + uLight);',
    // a faint, cool highlight from somewhere up and to the left: a street light, not the sun
    '  vec3 N = normalize(vec3(n * 1.2, sqrt(max(1. - dd * dd, 0.)) + .05));',
    '  vec2 toLight = (uLightPos - px) / uRes.y;',
    '  vec3 L = normalize(vec3(toLight * 1.6, .55));',
    '  vec3 Hv = normalize(L + vec3(0., 0., 1.));',
    '  float ndh = max(dot(N, Hv), 0.);',
    '  float spec = pow(ndh, 160.) * (.45 + 1.1 * uLight) * mix(.6, 1.35, rimDark);',
    '  float sheen = pow(ndh, 10.) * .05;',
    "  float caustic = smoothstep(.55, .95, dd) * smoothstep(.3, .9, dot(dir, -normalize(toLight + 1e-4))) * .14 * (.25 + uLight);",
    '  drop += uHi * (spec + sheen + caustic);',
    '  cov *= 1. - uDry;',
    '  vec3 col = mix(glass, drop, cov);',
    '  float under = texture2D(uBeads, uv - vec2(0., 2.5) / uRes).a * keep;',
    '  col *= 1. - under * (1. - cov) * .1 * fogAmt;',
    // night: everything dimmed and cooled, the comp's 59% dimming layer folded into the glass;
    // morning: the wake comp's lighter 39% layer (uGrade moves between the two as the sun comes up)
    '  gl_FragColor = vec4(col * uGrade, 1.);',
    '}'
  ].join('\n');

  /* The night outside, out of focus. Drawn into two small textures every frame: a sharper one
     for the glass and the drops, and a softer one for the fog. uSoft widens every edge.
     Every motion in it repeats exactly every 600 s (uT runs 0..600), so it never jumps. */
  var SCENE = [
    'precision PRECISION float;',
    'uniform float uT, uSoft, uAspect;',
    'varying vec2 vUv;',
    'float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y); }',
    'float fbm(vec2 p) { return vnoise(p) * .55 + vnoise(p * 2.1 + 3.7) * .3 + vnoise(p * 4.3 + 9.1) * .15; }',
    'const float TAU = 6.2831853;',
    // n turns every 600 s
    'float w(float n) { return uT * TAU / 600. * n; }',
    // a soft vertical band: 1 at x, falling off over w (plus the target's softness)
    'float band(float x, float at, float wd) { return 1. - smoothstep(wd, wd + .02 + uSoft, abs(x - at)); }',
    'void main(){',
    // a render target stores rows bottom-up: flip, so the glass reads the scene the right way up
    '  vec2 uv = vec2(vUv.x, 1. - vUv.y);',
    '  float x = uv.x, y = uv.y;',
    '  vec2 p = vec2(x * uAspect, y);',
    // modelled on the Figma prototype's footage, in its framing: a pale steel-blue facade on the left (no columns or floors, just soft light),
    // a bright gap of sky and street in the middle, a dark building with lit windows on the right
    '  vec3 facade = vec3(.36, .53, .67), gap = vec3(.47, .66, .83), dark = vec3(.05, .07, .10);',
    '  vec3 c = facade;',
    // the facade: darker at the far left, then only soft, uneven light, no columns or floors,
    // so it reads as a building far out of focus rather than a pattern
    '  c *= mix(.62, 1., smoothstep(.0, .09, x));',
    '  float blot = fbm(p * vec2(1.1, .7) + 11.3) * .6 + fbm(p * vec2(2.3, 1.4) + 4.1) * .4;',
    '  c *= .8 + .32 * blot;',
    // one broad, soft shadow where the building turns a corner, not evenly spaced bands
    '  c *= 1. - .18 * (1. - smoothstep(.0, .09 + uSoft, abs(x - .24 - (vnoise(vec2(y * 2., 3.)) - .5) * .05)));',
    // the bright gap between the buildings
    '  float g = smoothstep(.41 - uSoft, .47, x) * (1. - smoothstep(.57, .63 + uSoft, x));',
    '  c = mix(c, gap, g);',
    // a lamp post in front of the gap
    '  c *= 1. - .45 * band(x, .352, .004) * smoothstep(.28, .36, y);',
    '  c *= 1. - .35 * (1. - smoothstep(.0, .035 + uSoft, length((p - vec2(.352 * uAspect, .30)) * vec2(1., 1.6))));',
    // the dark building on the right: its edge leans a little, its face falls off to near black
    '  float edge = .615 + (y - .5) * .05;',
    '  float bld = smoothstep(edge - .015 - uSoft, edge + .06 + uSoft, x);',
    '  vec3 face = mix(vec3(.20, .28, .37), dark, smoothstep(.0, .14, x - edge));',
    '  face = mix(face, vec3(.03, .04, .06), smoothstep(.2, .38, x - edge));',
    // no window grid: just soft, uneven light across its face, fading into the dark
    '  face *= .8 + .45 * fbm(p * vec2(1.6, 2.4) + 5.2);',
    '  c = mix(c, face, bld);',
    // the street in front: dark hedges and parked cars across the middle and right, the left stays pale
    '  float hedge = fbm(vec2(p.x * 5., 1.3)) - .5;',
    '  float ground = smoothstep(.70 - uSoft, .84 + uSoft, y + hedge * .07) * smoothstep(.12, .42, x);',
    '  c = mix(c, vec3(.08, .11, .15), ground * .85);',
    // one soft street light low in the gap, breathing very slowly
    '  float d = length((p - vec2(.515 * uAspect, .70)) * vec2(1., 1.4));',
    '  c += vec3(.30, .38, .48) * exp(-d * d / (.006 + uSoft * .02)) * (.85 + .15 * sin(w(3.)));',
    // weather: mist drifting past in a slow circle, so the light on the buildings is never quite still
    '  vec2 drift = vec2(cos(w(1.)), sin(w(1.))) * .6;',
    '  float m = fbm(p * 1.2 + drift);',
    '  c *= .9 + .2 * m;',
    '  gl_FragColor = vec4(c, 1.);',
    '}'
  ].join('\n');

  /* The arc, as Figma drew it: a half-ellipse layer (458.5 × 224, flat side at y 297) put through
     Figma's Lens distortion effect in Lateral mode, ported from its WGSL.
     How the rainbow happens: each colour channel samples the layer through a slightly different
     lens strength (red stronger, blue weaker), across a window of kernel taps. Where a channel's
     sample falls outside the layer, Figma counts that channel as full brightness, so the outermost
     ring (only blue still inside) comes out pale yellow and the next one in comes out pink. The
     split grows with distance from the frame's centre (dist² + dist⁴), so the rim is thin at the
     top and wide and soft down the sides, and samples that leave the frame count as empty, so it
     fades away low on the sides.
     The layer is then laid over the window in screen mode: the window shows through, magnified a
     little and lightly frosted, lifted toward white near the top. */
  var LENS = [
    'precision PRECISION float;',
    'uniform sampler2D uGlass;',
    'uniform vec2 uRes;',
    'uniform float uUnit;',
    'uniform vec3 uGrade;',
    // the layer's frame in css px (x, y, width, height), and Figma's settings: distortion, aberration
    'uniform vec4 uFrame;',
    'uniform vec2 uLens;',
    // 1 for the flipped arc, round side down, like a moon
    'uniform float uFlip;',
    // how the arc is drawn: 0 = the rainbow lens (Figma's Lateral aberration, kept as is), 1 = a moon
    'uniform float uStyle;',
    // waking: the morning arc's frame, how far it has risen, and how much of the night's arc is left
    'uniform vec4 uFrame2;',
    'uniform float uRise, uSleepVis;',
    'float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y); }',
    'float fbm(vec2 p) { return vnoise(p) * .5 + vnoise(p * 2.03 + 5.1) * .27 + vnoise(p * 4.1 + 1.7) * .15 + vnoise(p * 8.3 + 9.2) * .08; }',
    'varying vec2 vUv;',
    'const int TAPS = 18;',
    // how strong the white fill is (1 = as in the comp); the moon version is a little dimmer
    'uniform float uFill;',
    'vec3 glassAt(vec2 px) { return texture2D(uGlass, vec2(px.x / uRes.x, 1. - px.y / uRes.y)).rgb; }',
    'vec3 frost(vec2 at, float r) {',
    '  vec3 c = glassAt(at) * 2.;',
    '  c += glassAt(at + vec2(r, 0.)) + glassAt(at - vec2(r, 0.)) + glassAt(at + vec2(0., r)) + glassAt(at - vec2(0., r));',
    '  c += glassAt(at + vec2(.7, .7) * r) + glassAt(at + vec2(-.7, .7) * r) + glassAt(at + vec2(.7, -.7) * r) + glassAt(at + vec2(-.7, -.7) * r);',
    '  return c / 10.;',
    '}',
    // the layer before the effect, premultiplied: the half-ellipse filling the frame, grey getting
    // darker and more transparent toward its flat side (measured from the comp), nothing outside the frame
    'vec4 layerAt(vec2 q, vec4 fr) {',
    '  vec2 lo = fr.xy, hi = fr.xy + fr.zw;',
    '  if (q.y > hi.y) return vec4(0.);',
    '  vec2 c = vec2(lo.x + fr.z * .5, hi.y);',
    '  vec2 e = (q - c) / vec2(fr.z * .5, fr.w);',
    // a crisp edge (Figma's colour split needs one), softening only slightly down the sides;
    // the wide, soft rainbow there comes from the aberration itself
    '  float up = clamp(-e.y / max(length(e), 1e-4), 0., 1.);',
    '  float feather = 1.5 + 10. * pow(1. - up, 1.5);',
    '  float edge = clamp((1. - length(e)) * fr.w / feather, 0., 1.);',
    '  edge = edge * edge * (3. - 2. * edge);',
    '  float yf = clamp((q.y - lo.y) / fr.w, 0., 1.);',
    '  float a = edge * .97 * (1. - pow(yf, 1.6)) * (1. - .5 * smoothstep(.75, 1., yf));',
    '  return vec4(vec3(mix(.83, .5, yf) * a), a);',
    '}',
    // Figma: centre of the frame, radius half its diagonal, distortion 1 + k (d² + d⁴)
    'vec2 distort(vec2 q, float k, vec4 fr) {',
    '  vec2 c = fr.xy + fr.zw * .5;',
    '  float R = .5 * length(fr.zw);',
    '  vec2 cp = q - c; vec2 n = cp / R; float d2 = dot(n, n);',
    '  return c + cp * (1. + k * (d2 + d2 * d2));',
    '}',
    // the moon: the same half-ellipse with a clean edge and no rainbow, no halo and no haze: an even,
    // plain cool fill with only the faintest grain, a little shading toward its edge, and the
    // same fade from its bright round side into the dark at its flat side. Premultiplied.
    'vec4 moonAt(vec2 q) {',
    '  vec2 lo = uFrame.xy, hi = uFrame.xy + uFrame.zw;',
    '  if (q.y > hi.y) return vec4(0.);',
    '  vec2 c = vec2(lo.x + uFrame.z * .5, hi.y);',
    '  vec2 e = (q - c) / vec2(uFrame.z * .5, uFrame.w);',
    '  float d = length(e);',
    '  float edge = clamp((1. - d) * uFrame.w / 1.4, 0., 1.);',
    '  float yf = clamp((q.y - lo.y) / uFrame.w, 0., 1.);',
    // the light gathers in the round rim (the bottom 15% or so of the moon) and falls away fast, so
    // the face behind the readout stays dim; a soft band of light runs along the whole curved edge,
    // fading toward the flat side, and a faint body keeps the disc readable
    '  float rimLight = pow(1. - smoothstep(0., .32, yf), 1.3);',
    '  float inPx = (1. - d) * uFrame.w;',
    '  float band = (1. - smoothstep(0., 22., inPx)) * (1. - smoothstep(.45, 1., yf));',
    '  float a = edge * min(1., .95 * rimLight + .32 * band + .09 * (1. - yf));',
    // the surface, in the moon's own coordinates so it never moves
    '  vec2 m = (q - c) / 58.;',
    '  float fine = fbm(m * 3.2 + 11.);',
    '  vec3 col = vec3(.86, .885, .93);',
    '  col *= 1. - .025 * (fine - .5);',
    // a little darker toward the rim, as a lit sphere is
    '  col *= mix(.8, 1., sqrt(clamp(1. - d * d, 0., 1.)));',
    '  return vec4(col * a, a);',
    '}',
    'vec4 figmaLens(vec2 q, vec4 fr) {',
    '  float amount = uLens.x, chroma = (1. + abs(amount)) * uLens.y;',
    '  vec4 acc = vec4(0.); float wsum = 0.;',
    '  for (int i = 0; i < TAPS; i++) {',
    '    float fi = float(i) / float(TAPS - 1) - .5;',
    '    float win = 1. - abs(fi * 2.);',
    '    vec4 r = layerAt(distort(q, amount + (fi + .5) * chroma, fr), fr);',
    '    vec4 g = layerAt(distort(q, amount + fi * chroma, fr), fr);',
    '    vec4 b = layerAt(distort(q, amount + (fi - .5) * chroma, fr), fr);',
    '    float rs = r.a > .01 ? r.r / r.a : 1.;',
    '    float gs = g.a > .01 ? g.g / g.a : 1.;',
    '    float bs = b.a > .01 ? b.b / b.a : 1.;',
    '    float al = max(max(r.a, g.a), b.a);',
    '    acc += vec4(rs * al, gs * al, bs * al, al) * win; wsum += win;',
    '  }',
    '  return acc / max(wsum, 1e-4);',
    '}',
    // the night's arc (the moon, or the rainbow lens), drawn over the window at px
    'vec3 sleepArc(vec2 px, vec3 base) {',
    // flipped (the moon): mirror the arc top to bottom inside its frame, so its round side faces down
    '  vec2 q = px / uUnit;',
    '  if (uFlip > .5) q.y = 2. * uFrame.y + uFrame.w - q.y;',
    // only the frame and a margin around it can be touched by the effect
    '  if (q.x < uFrame.x - 24. || q.x > uFrame.x + uFrame.z + 24. || q.y < uFrame.y - 12. || q.y > uFrame.y + uFrame.w) return base;',
    '  vec4 O = uStyle > .5 ? moonAt(q) : figmaLens(q, uFrame);',
    // inside the arc the window is seen through the glass: magnified a little, lightly frosted,
    // at its own brightness near the top, handing back to the dimmed window toward the flat side
    '  vec2 c = vec2(uFrame.x + uFrame.z * .5, uFrame.y + uFrame.w);',
    // the same centre on screen (the flat side is at the top of the frame when flipped)
    '  vec2 cs = vec2(c.x, uFlip > .5 ? uFrame.y : c.y);',
    '  vec2 e = (q - c) / vec2(uFrame.z * .5, uFrame.w);',
    '  float d = length(e);',
    '  float yf = clamp((q.y - uFrame.y) / uFrame.w, 0., 1.);',
    '  float low = smoothstep(.2, .95, yf);',
    '  float upI = clamp(-e.y / max(d, 1e-4), 0., 1.);',
    '  float inside = clamp((1. - d) * uFrame.w / (2. + 60. * pow(1. - upI, 1.5)), 0., 1.) * step(e.y, 0.);',
    '  vec2 at = px + (cs * uUnit - px) * .16 * (1. - d * d) * (1. - low);',
    '  vec3 L = frost(at, 1. * uUnit);',
    '  vec3 up = L / uGrade * .56;',
    '  up = mix(vec3(dot(up, vec3(.299, .587, .114))), up, .35);',
    // toward the flat side it becomes exactly the window outside, so no edge or box shows there
    '  L = mix(up, base, low);',
    '  float lift = uStyle > .5 ? 1. - smoothstep(.04, .36, yf) : 1.;',
    '  vec3 behind = base;',
    // the arc ends a little sooner than the comp's: everything it draws fades out over the last
    // part of its height toward the flat side (the bottom of the arc, the top of the moon)
    '  float endFade = 1. - smoothstep(.56, .84, yf);',
    '  float inPx = (1. - d) * uFrame.w;',
    // the moon is ever so slightly glassy: the rain behind it bends a little, most near its edge
    // (at the window's own brightness, nothing is lifted), before the light is laid over it
    '  if (uStyle > .5 && inside > 0.) {',
    '    vec2 dirS = normalize(vec2(e.x * uFrame.w, -e.y * uFrame.z * .5 * (uFlip > .5 ? -1. : 1.)) + 1e-5);',
    '    vec2 bend = (cs * uUnit - px) * .06 * (1. - d * d) - dirS * (1. - smoothstep(0., 16., inPx)) * 3. * uUnit;',
    '    behind = mix(base, glassAt(px + bend), inside * endFade);',
    '  }',
    '  vec3 through = mix(behind, L, inside * lift * endFade);',
    // Figma's layer over it in screen mode, eased off where it meets the sides and the bottom of its frame
    // so the frame's straight edges never show
    '  float sides = smoothstep(-20., 4., min(q.x - uFrame.x, uFrame.x + uFrame.z - q.x)) * smoothstep(0., 22., uFrame.y + uFrame.w - q.y);',
    '  float grey = dot(O.rgb, vec3(.333));',
    '  vec3 layer = vec3(grey) * uFill + (O.rgb - vec3(grey)) * 1.1;',
    '  vec3 col = 1. - (1. - through) * (1. - clamp(layer, 0., 1.) * sides * endFade);',
    // and its edge catches the light like the rim of a glass: a thin bright line along the curve,
    // a touch stronger low on the left, plus a very faint sheen across that side of the moon
    '  if (uStyle > .5) {',
    '    float curve = 1. - smoothstep(.55, 1., yf);',
    '    float rimLine = exp(-max(inPx, 0.) / 1.1) * step(0., inPx) * curve * (.22 + .14 * smoothstep(.2, -.6, e.x));',
    '    float sheen = smoothstep(-.9, -.2, e.x) * (1. - smoothstep(-.2, .35, e.x)) * smoothstep(.0, .3, inPx / uFrame.w) * curve * .035;',
    '    col += vec3(.88, .92, 1.) * (rimLine + sheen) * sides * endFade;',
    '  }',
    // waking: it simply fades out
    '  col = mix(base, col, uSleepVis);',
    '  return col;',
    '}',
    // the morning's arc: the wake comp's rainbow lens over the sunrise, rising from its flat side
    'vec3 wakeArc(vec2 px, vec3 col) {',
    '  vec2 q = px / uUnit;',
    '  if (q.x < uFrame2.x - 24. || q.x > uFrame2.x + uFrame2.z + 24. || q.y < uFrame2.y - 12. || q.y > uFrame2.y + uFrame2.w) return col;',
    '  vec4 O = figmaLens(q, uFrame2);',
    '  float yf = clamp((q.y - uFrame2.y) / uFrame2.w, 0., 1.);',
    '  float sides = smoothstep(-20., 4., min(q.x - uFrame2.x, uFrame2.x + uFrame2.z - q.x)) * smoothstep(0., 22., uFrame2.y + uFrame2.w - q.y);',
    '  float rise = smoothstep(-.12, .12, uRise * 1.3 - .15 - (1. - yf)) * smoothstep(0., .35, uRise);',
    '  float grey = dot(O.rgb, vec3(.333));',
    '  vec3 layer = vec3(grey) * uFill + (O.rgb - vec3(grey)) * 1.1;',
    '  return 1. - (1. - col) * (1. - clamp(layer, 0., 1.) * sides * rise);',
    '}',
    'void main(){',
    '  vec2 px = vUv * uRes;',
    '  vec3 col = glassAt(px);',
    '  if (uSleepVis > 0.) col = sleepArc(px, col);',
    '  if (uRise > 0.) col = wakeArc(px, col);',
    '  gl_FragColor = vec4(col, 1.);',
    '}'
  ].join('\n');

  function rng(seed) {
    var a = seed;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* Bead sprites: each pixel stores its offset from the bead's centre (rg, scaled by RMAX),
     the water's thickness (b) and the outline (a), so the shader can make every bead a lens. */
  var RMAX = 24;
  function beadSpriteFor(rad, bs, cache) {
    var key = 'b' + rad + '@' + bs;
    if (cache[key]) return cache[key];
    var R2 = rad * bs, S = Math.ceil(R2 * 2) + 2;
    var c = document.createElement('canvas'); c.width = c.height = S;
    var g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var qx = (x + 0.5 - S / 2) / R2, qy = (y + 0.5 - S / 2) / R2, r = Math.sqrt(qx * qx + qy * qy);
        var i = (y * S + x) * 4;
        if (r >= 1) { d[i + 3] = 0; continue; }
        d[i] = (qx * rad / RMAX * 0.5 + 0.5) * 255;
        d[i + 1] = (qy * rad / RMAX * 0.5 + 0.5) * 255;
        d[i + 2] = Math.pow(1 - r * r, 0.62) * 255;
        d[i + 3] = Math.min(1, (1 - r) * R2 * 1.3) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    return (cache[key] = c);
  }
  // a heavy drop that has started to sag: round at the bottom, drawn out and narrower at the top
  var TOP = 1.7;
  function dropSpriteFor(rad, bs, cache) {
    var key = 'd' + rad + '@' + bs;
    if (cache[key]) return cache[key];
    var R2 = rad * bs, Wd = Math.ceil(R2 * 2) + 2, Hd = Math.ceil(R2 * (1 + TOP)) + 2, cy = TOP * R2 + 1;
    var c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
    var g = c.getContext('2d'), img = g.createImageData(Wd, Hd), d = img.data;
    for (var y = 0; y < Hd; y++) {
      for (var x = 0; x < Wd; x++) {
        var qx = (x + 0.5 - Wd / 2) / R2, qy = (y + 0.5 - cy) / R2;
        var sy = qy < 0 ? qy / TOP : qy;
        var narrow = qy < 0 ? 1 - 0.45 * (-qy / TOP) : 1;
        var ex = qx / narrow, r = Math.sqrt(ex * ex + sy * sy);
        var i = (y * Wd + x) * 4;
        if (r >= 1) { d[i + 3] = 0; continue; }
        d[i] = (Math.max(-1, Math.min(1, qx * rad / RMAX)) * 0.5 + 0.5) * 255;
        d[i + 1] = (Math.max(-1, Math.min(1, qy * rad / RMAX)) * 0.5 + 0.5) * 255;
        d[i + 2] = Math.pow(1 - r * r, 0.62) * (qy < 0 ? 0.7 + 0.3 * (1 + sy) : 1) * 255;
        d[i + 3] = Math.min(1, (1 - r) * R2 * 1.1) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    c.cy = cy;
    return (cache[key] = c);
  }
  function bucket(rad) { return Math.max(0.5, Math.round(rad * 2) / 2); }

  // one-off bead with a wobbly outline; parts are overlapping circles that melt into one drop
  function blobSprite(parts, bs, rnd, flat) {
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    var waves = parts.map(function (p) {
      minX = Math.min(minX, p[0] - p[2] * 1.3); maxX = Math.max(maxX, p[0] + p[2] * 1.3);
      minY = Math.min(minY, p[1] - p[2] * 1.3); maxY = Math.max(maxY, p[1] + p[2] * 1.3);
      var a = 0.03 + rnd() * 0.11;
      return [a, rnd() * 6.28, a * (0.3 + rnd() * 0.6), rnd() * 6.28, a * rnd() * 0.5, rnd() * 6.28];
    });
    var ox = Math.floor(minX * bs) - 1, oy = Math.floor(minY * bs) - 1;
    var Wd = Math.ceil(maxX * bs) - ox + 2, Hd = Math.ceil(maxY * bs) - oy + 2;
    var c = document.createElement('canvas'); c.width = Wd; c.height = Hd;
    var g = c.getContext('2d'), img = g.createImageData(Wd, Hd), d = img.data;
    for (var y = 0; y < Hd; y++) {
      for (var x = 0; x < Wd; x++) {
        var px = (x + ox + 0.5) / bs, py = (y + oy + 0.5) / bs, f = 0, best = 0, bi = 0;
        for (var k = 0; k < parts.length; k++) {
          var p = parts[k], dx = px - p[0], dy = py - p[1], d2 = dx * dx + dy * dy + 1e-6;
          var th = Math.atan2(dy, dx), w = waves[k];
          var rr = p[2] * (1 + w[0] * Math.sin(2 * th + w[1]) + w[2] * Math.sin(3 * th + w[3]) + w[4] * Math.sin(5 * th + w[5]));
          var contrib = rr * rr / d2;
          f += contrib;
          if (contrib > best) { best = contrib; bi = k; }
        }
        var i = (y * Wd + x) * 4;
        if (f <= 1) { d[i + 3] = 0; continue; }
        var q = parts[bi], ex = px - q[0], ey = py - q[1], rad = q[2];
        d[i] = (Math.max(-1, Math.min(1, ex / RMAX)) * 0.5 + 0.5) * 255;
        d[i + 1] = (Math.max(-1, Math.min(1, ey / RMAX)) * 0.5 + 0.5) * 255;
        d[i + 2] = Math.pow(1 - 1 / f, flat) * 255;
        d[i + 3] = Math.min(1, (1 - 1 / Math.sqrt(f)) * rad * bs * 1.4) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    c.ox = ox; c.oy = oy;
    return c;
  }

  // soft, wandering noise for the fog (tileable)
  function noiseTexture() {
    var S = 256, out = document.createElement('canvas'); out.width = out.height = S;
    var o = out.getContext('2d'), r = rng(21);
    [[8, 0.6], [16, 0.3], [32, 0.15]].forEach(function (lv) {
      var n = lv[0], small = document.createElement('canvas'); small.width = small.height = n;
      var s = small.getContext('2d'), im = s.createImageData(n, n);
      for (var i = 0; i < n * n; i++) { var v = r() * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
      s.putImageData(im, 0, 0);
      o.globalAlpha = lv[1]; o.imageSmoothingEnabled = true; o.imageSmoothingQuality = 'high';
      for (var ty = -1; ty <= 1; ty++) for (var tx = -1; tx <= 1; tx++) o.drawImage(small, tx * S, ty * S, S, S);
    });
    o.globalAlpha = 1;
    return out;
  }

  function create(opts) {
    var W = opts.width, H = opts.height;            // the stage, in CSS pixels (874 × 402)
    var canvas = document.createElement('canvas');
    canvas.className = 'glass';
    canvas.setAttribute('aria-hidden', 'true');
    var gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false }) ||
             canvas.getContext('experimental-webgl');
    if (!gl) return null;

    function shader(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
      return s;
    }
    var maxVec = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) || 16;
    var NDROPS = maxVec >= 64 ? 16 : 8;
    var hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    var frag = FRAG.replace(/NDROPS/g, String(NDROPS)).replace('PRECISION', hp && hp.precision > 0 ? 'highp' : 'mediump');
    var vs = shader(gl.VERTEX_SHADER, VERT), fs = shader(gl.FRAGMENT_SHADER, frag);
    if (!vs || !fs) return null;
    var prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos'); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    var sfs = shader(gl.FRAGMENT_SHADER, SCENE.replace('PRECISION', hp && hp.precision > 0 ? 'highp' : 'mediump'));
    if (!sfs) return null;
    var sceneProg = gl.createProgram(); gl.attachShader(sceneProg, vs); gl.attachShader(sceneProg, sfs);
    gl.bindAttribLocation(sceneProg, 0, 'aPos'); gl.linkProgram(sceneProg);
    if (!gl.getProgramParameter(sceneProg, gl.LINK_STATUS)) return null;
    var lfs = shader(gl.FRAGMENT_SHADER, LENS.replace('PRECISION', hp && hp.precision > 0 ? 'highp' : 'mediump'));
    if (!lfs) return null;
    var lensProg = gl.createProgram(); gl.attachShader(lensProg, vs); gl.attachShader(lensProg, lfs);
    gl.bindAttribLocation(lensProg, 0, 'aPos'); gl.linkProgram(lensProg);
    if (!gl.getProgramParameter(lensProg, gl.LINK_STATUS)) return null;
    var LU = {};
    ['uGlass', 'uRes', 'uUnit', 'uGrade', 'uFrame', 'uLens', 'uFlip', 'uFill', 'uStyle', 'uFrame2', 'uRise', 'uSleepVis'].forEach(function (k) { LU[k] = gl.getUniformLocation(lensProg, k); });
    var SU = {};
    ['uT', 'uSoft', 'uAspect'].forEach(function (k) { SU[k] = gl.getUniformLocation(sceneProg, k); });
    gl.useProgram(prog);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    var U = {};
    ['uScene', 'uBlur', 'uBeads', 'uMask', 'uNoise', 'uTrail', 'uRes', 'uFog', 'uLight', 'uAspect', 'uBeadR', 'uMagnify',
     'uFogMix', 'uUnit', 'uFogCol', 'uHi', 'uGrade', 'uDrops', 'uLightPos', 'uCalm', 'uFlow', 'uFlowA', 'uVideo', 'uSun', 'uDry'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });

    function texture(unit, repeat) {
      var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
      return t;
    }
    var T = { scene: texture(0), blur: texture(1), beads: texture(2), mask: texture(3), noise: texture(4, true), trail: texture(5), flow: texture(6), glass: texture(7) };
    // the sunrise footage needs a ninth texture unit; nearly every device has 16 (without one the
    // morning keeps the night view behind the rainbow)
    var canVideo = (gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) || 8) > 8;
    T.video = canVideo ? texture(8) : null;
    gl.uniform1i(U.uScene, 0); gl.uniform1i(U.uBlur, 1); gl.uniform1i(U.uBeads, 2);
    gl.uniform1i(U.uMask, 3); gl.uniform1i(U.uNoise, 4); gl.uniform1i(U.uTrail, 5); gl.uniform1i(U.uFlow, 6); gl.uniform1i(U.uVideo, canVideo ? 8 : 0);
    gl.uniform1f(U.uSun, 0); gl.uniform1f(U.uDry, 0);
    function upload(unit, tex, source) {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    try { upload(4, T.noise, noiseTexture()); } catch (e) { return null; }

    /* ---------- the look of the night ---------- */
    // how wide a view each bead takes in: bigger shows a smaller, more distant world
    gl.uniform1f(U.uMagnify, 3.4);
    // thin fog, so the streaks and drops carry the picture, as in the comp
    gl.uniform1f(U.uFog, 0.34);
    gl.uniform1f(U.uFogMix, 0.3);
    gl.uniform3f(U.uFogCol, 0.30, 0.36, 0.44);
    // a faint, cool glint: the light of a street lamp somewhere up and to the left
    gl.uniform1f(U.uLight, 0.24);
    gl.uniform3f(U.uHi, 0.62, 0.70, 0.86);
    // the comp's dimming layer (black at 59%) with a touch of cool
    gl.uniform3f(U.uGrade, 0.39, 0.41, 0.44);
    gl.useProgram(lensProg);
    gl.uniform1i(LU.uGlass, 7);
    gl.uniform1f(LU.uRise, 0); gl.uniform1f(LU.uSleepVis, 1);
    gl.uniform3f(LU.uGrade, 0.39, 0.41, 0.44);
    gl.useProgram(prog);
    gl.uniform1f(U.uAspect, W / H);

    var spriteCache = {}, dpr = 1, bs = 1, sized = false;
    var trailC = document.createElement('canvas'), flowC = document.createElement('canvas');
    // trails of running drops: drawn at half size, fogging back over a little at a time
    var maskC = document.createElement('canvas'), mctx = maskC.getContext('2d'), maskDirty = true;
    maskC.width = Math.round(W / 2); maskC.height = Math.round(H / 2);
    var calmBox = [0, 0, 0, 0];

    /* ---------- the scene outside, out of focus, rendered into two small textures ---------- */
    function target(unit, tex) { return { unit: unit, tex: tex, fb: gl.createFramebuffer(), w: 0, h: 0 }; }
    var sharpT = target(0, T.scene), softT = target(1, T.blur);
    function sizeTarget(t, w, h) {
      t.w = Math.max(8, Math.round(w)); t.h = Math.max(8, Math.round(h));
      gl.activeTexture(gl.TEXTURE0 + t.unit); gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) throw new Error('scene target incomplete');
    }
    var glassT = target(7, T.glass);
    function sizeScene() {
      sizeTarget(glassT, canvas.width, canvas.height);
      // the window is out of focus anyway: a third of the glass's resolution, and a tenth for the fog
      sizeTarget(sharpT, canvas.width / 3, canvas.height / 3);
      sizeTarget(softT, canvas.width / 10, canvas.height / 10);
    }
    var t0 = performance.now();
    function drawScene(now) {
      gl.useProgram(sceneProg);
      gl.uniform1f(SU.uT, ((now - t0) / 1000) % 600);
      gl.uniform1f(SU.uAspect, W / H);
      [[sharpT, 0.006], [softT, 0.05]].forEach(function (pair) {
        var t = pair[0];
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
        gl.viewport(0, 0, t.w, t.h);
        gl.uniform1f(SU.uSoft, pair[1]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(prog);
    }

    /* ---------- the beads ---------- */
    function makeBeads() {
      var c = document.createElement('canvas'); c.width = Math.round(W * bs); c.height = Math.round(H * bs);
      var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      var r = rng(5), area = W * H;
      var tc = trailC; tc.width = c.width; tc.height = c.height;
      var tg = tc.getContext('2d');
      tg.fillStyle = '#000'; tg.fillRect(0, 0, tc.width, tc.height);
      tg.lineCap = 'round'; tg.lineJoin = 'round';
      flowC.width = c.width; flowC.height = c.height;
      var fg = flowC.getContext('2d');
      fg.clearRect(0, 0, flowC.width, flowC.height);
      fg.lineCap = 'round'; fg.lineJoin = 'round'; fg.strokeStyle = '#fff';

      var CHARACTERS = [[0.18, 0.2], [0.35, 0.3], [0.5, 0.45], [0.62, 0.55], [0.78, 0.68], [0.95, 0.85], [0.85, 0.4], [0.3, 0.7]];
      function character() {
        var u = r(), idx = u < 0.12 ? 0 : u < 0.3 ? 1 : u < 0.5 ? 2 : u < 0.68 ? 3 : u < 0.82 ? 4 : u < 0.9 ? 5 : u < 0.96 ? 6 : 7;
        return CHARACTERS[idx];
      }
      function silhouette(spr, ch, key) {
        if (key && spriteCache[key]) return spriteCache[key];
        var sc = document.createElement('canvas'); sc.width = spr.width; sc.height = spr.height;
        var sg = sc.getContext('2d');
        sg.drawImage(spr, 0, 0);
        sg.globalCompositeOperation = 'source-in';
        sg.fillStyle = 'rgb(' + Math.round(ch[0] * 255) + ',' + Math.round(ch[1] * 255) + ',0)';
        sg.fillRect(0, 0, sc.width, sc.height);
        if (key) spriteCache[key] = sc;
        return sc;
      }
      function bead(x, y, rad) {
        if (rad < 1.2) {
          var spr = beadSpriteFor(bucket(rad), bs, spriteCache);
          var sx = 0.85 + r() * 0.3, sy = 0.85 + r() * 0.3;
          g.save(); g.translate(x * bs, y * bs); g.rotate(r() * Math.PI); g.scale(sx, sy);
          g.drawImage(spr, -spr.width / 2, -spr.height / 2);
          g.restore();
          return;
        }
        var b = Math.round(rad * 2) / 2, v = Math.floor(r() * 8), key = 'p' + b + '_' + v + '@' + bs;
        if (!spriteCache[key]) {
          var sr = rng(Math.round(b * 200) * 13 + v * 977 + 7);
          spriteCache[key] = blobSprite([[0, 0, b]], bs, sr, 0.45 + sr() * 0.45);
        }
        var ps = spriteCache[key], ch = character();
        var px = Math.round(x * bs) + ps.ox, py = Math.round(y * bs) + ps.oy;
        g.drawImage(ps, px, py);
        tg.drawImage(silhouette(ps, ch, key + '#' + ch.join()), px, py);
      }
      function blob(x, y, parts) {
        var spr = blobSprite(parts, bs, r, 0.45 + r() * 0.45);
        var px = Math.round(x * bs) + spr.ox, py = Math.round(y * bs) + spr.oy;
        g.drawImage(spr, px, py);
        var ch = character(); if (parts[0][2] > 6 && ch[0] < 0.4 && r() < 0.6) ch = CHARACTERS[4];
        tg.drawImage(silhouette(spr, ch), px, py);
      }
      function merged(x, y, rad) {
        var parts = [[0, 0, rad]], n = r() < 0.65 ? 1 : 2;
        for (var m = 0; m < n; m++) {
          var ang = r() * 6.28, dist = rad * (0.75 + r() * 0.55);
          parts.push([Math.cos(ang) * dist, Math.sin(ang) * dist * 0.85, rad * (0.4 + r() * 0.45)]);
        }
        blob(x, y, parts);
      }

      // patches of glass busier than others; the right side of the comp is the busiest
      var GX = 9, GY = 6, grid = [];
      for (var gi = 0; gi < (GX + 1) * (GY + 1); gi++) grid.push(r());
      function density(x, y) {
        var fx = x / W * GX, fy = y / H * GY, ix = Math.min(GX - 1, Math.floor(fx)), iy = Math.min(GY - 1, Math.floor(fy));
        var tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        var a = grid[iy * (GX + 1) + ix], b2 = grid[iy * (GX + 1) + ix + 1], c2 = grid[(iy + 1) * (GX + 1) + ix], d2 = grid[(iy + 1) * (GX + 1) + ix + 1];
        return ((a * (1 - tx) + b2 * tx) * (1 - ty) + (c2 * (1 - tx) + d2 * tx) * ty) * 0.75 + 0.25 * (x / W);
      }
      function spot(lowBias) {
        for (var t2 = 0; t2 < 6; t2++) {
          var x = r() * W, y = Math.pow(r(), lowBias) * H;
          if (r() < 0.25 + 0.95 * density(x, y)) return [x, y];
        }
        return [r() * W, r() * H];
      }

      // rain rather than condensation: less mist, more medium and large drops, many more old tracks
      var nMist = Math.round(area * 0.01), nSmall = Math.round(area * 0.0048), nMed = Math.round(area * 0.0016),
          nBig = Math.round(area * 0.00014), nDrip = Math.round(area * 0.00009);
      var i, pt;
      for (i = 0; i < nMist; i++) { pt = spot(1); bead(pt[0], pt[1], 0.45 + r() * 0.75); }
      for (i = 0; i < nSmall; i++) { pt = spot(0.9); bead(pt[0], pt[1], 1.2 + 2.3 * Math.pow(r(), 1.5)); }
      for (i = 0; i < nMed; i++) {
        pt = spot(0.8);
        var mr = 2.6 + 3.6 * Math.pow(r(), 1.3);
        if (r() < 0.25) merged(pt[0], pt[1], mr * 0.8); else bead(pt[0], pt[1], mr);
      }
      for (i = 0; i < nBig; i++) {
        pt = spot(0.6);
        var br = 5.5 + 6 * Math.pow(r(), 1.6);
        if (r() < 0.45) merged(pt[0], pt[1], br * 0.75); else blob(pt[0], pt[1], [[0, 0, br]]);
      }

      // a stream of water, drawn as one continuous ribbon: every pixel stores its sideways
      // offset from the stream's centre and the water's thickness there, so the whole streak
      // bends the scene like a long lens. w(f) is its width along the path (0 top, 1 bottom)
      function stream(pts, w, rimCh, flows) {
        var minX = 1e9, maxX = -1e9, wMax = 0, k;
        for (k = 0; k < pts.length; k++) { minX = Math.min(minX, pts[k][0]); maxX = Math.max(maxX, pts[k][0]); }
        for (k = 0; k <= 20; k++) wMax = Math.max(wMax, w(k / 20));
        var X0 = Math.max(0, Math.floor((minX - wMax - 2) * bs)), X1 = Math.min(c.width, Math.ceil((maxX + wMax + 2) * bs));
        var Y0 = Math.max(0, Math.floor(pts[0][1] * bs)), Y1 = Math.min(c.height, Math.ceil(pts[pts.length - 1][1] * bs));
        if (X1 > X0 && Y1 > Y0) {
          var img = g.getImageData(X0, Y0, X1 - X0, Y1 - Y0), d = img.data, IW = X1 - X0, seg = 0;
          for (var py = Y0; py < Y1; py++) {
            var yy = (py + 0.5) / bs;
            while (seg < pts.length - 2 && pts[seg + 1][1] < yy) seg++;
            var A = pts[seg], B = pts[seg + 1], t = Math.max(0, Math.min(1, (yy - A[1]) / ((B[1] - A[1]) || 1)));
            // smooth between path points, so the stream bends rather than kinks
            var te = t * t * (3 - 2 * t);
            var cx = A[0] + (B[0] - A[0]) * te, rad = w((seg + t) / (pts.length - 1));
            if (rad < 0.45) continue;
            var R2 = rad * bs, xa = Math.max(X0, Math.floor(cx * bs - R2 - 1)), xb = Math.min(X1, Math.ceil(cx * bs + R2 + 1));
            for (var px = xa; px < xb; px++) {
              var q = ((px + 0.5) / bs - cx) / rad, aq = Math.abs(q);
              if (aq >= 1) continue;
              var alpha = Math.min(1, (1 - aq) * R2 * 1.3) * 255, i = ((py - Y0) * IW + (px - X0)) * 4;
              if (alpha <= d[i + 3]) continue;
              d[i] = (q * rad / RMAX * 0.5 + 0.5) * 255;
              d[i + 1] = 127.5;
              d[i + 2] = Math.pow(1 - q * q, 0.62) * 255;
              d[i + 3] = alpha;
            }
          }
          g.putImageData(img, X0, Y0);
        }
        var last = pts[pts.length - 1];
        // the look map: give the whole stream one character
        tg.save(); tg.globalCompositeOperation = 'lighter';
        tg.strokeStyle = 'rgb(' + Math.round(rimCh[0] * 255) + ',' + Math.round(rimCh[1] * 255) + ',0)';
        tg.lineCap = 'round'; tg.lineJoin = 'round';
        for (var k4 = 1; k4 < pts.length; k4++) {
          tg.lineWidth = Math.max(1, w(k4 / (pts.length - 1)) * 2) * bs;
          tg.beginPath(); tg.moveTo(pts[k4 - 1][0] * bs, pts[k4 - 1][1] * bs); tg.lineTo(pts[k4][0] * bs, pts[k4][1] * bs); tg.stroke();
        }
        tg.restore();
        // the rivulets keep running: mark where their water flows, how fast (g) and its own offset (b)
        if (flows) {
          fg.strokeStyle = 'rgb(255,' + Math.round(flows / 4 * 255) + ',' + Math.round(r() * 255) + ')';
          for (var k6 = 1; k6 < pts.length; k6++) {
            fg.lineWidth = Math.max(1, w(k6 / (pts.length - 1)) * 2.2) * bs;
            fg.beginPath(); fg.moveTo(pts[k6 - 1][0] * bs, pts[k6 - 1][1] * bs); fg.lineTo(pts[k6][0] * bs, pts[k6][1] * bs); fg.stroke();
          }
        }
        return last;
      }
      // a path that finds its own way down: small random sideways steps
      function path(x, yTop, yBottom, steps, jitter) {
        var pts = [], wx = 0, vx = 0;
        for (var k = 0; k <= steps; k++) {
          var f = k / steps;
          // drift with a little momentum, so the stream meanders instead of jittering
          vx = vx * 0.6 + (r() - 0.5) * jitter * 0.7;
          wx += vx;
          pts.push([x + wx, yTop + (yBottom - yTop) * f]);
        }
        return pts;
      }
      // the clear track a drop leaves: no beads and no fog in it
      function clearTrack(pts, w) {
        [['destination-out', g], ['source-over', tg]].forEach(function (pair) {
          var ctx2 = pair[1]; ctx2.save(); ctx2.globalCompositeOperation = pair[0];
          ctx2.strokeStyle = ctx2 === tg ? '#0000ff' : 'rgba(0,0,0,1)';
          ctx2.lineCap = 'round';
          for (var k2 = 1; k2 < pts.length; k2++) {
            var along = k2 / pts.length;
            if (ctx2 === tg) ctx2.globalAlpha = 0.12 + 0.88 * along;
            ctx2.lineWidth = Math.max(1.1, w(along)) * bs;
            ctx2.beginPath(); ctx2.moveTo(pts[k2 - 1][0] * bs, pts[k2 - 1][1] * bs); ctx2.lineTo(pts[k2][0] * bs, pts[k2][1] * bs); ctx2.stroke();
          }
          ctx2.restore();
        });
      }

      // rivulets: thin streams that run the full height of the glass, mostly on the left as in the comp
      // rivulets: spread across the whole window, one to each slice of its width (placed anywhere
      // within its slice, so they never line up), most running the full height, some starting partway down
      var nRiv = Math.round(area * 0.00004);
      for (i = 0; i < nRiv; i++) {
        var rx = W * (i + 0.12 + r() * 0.76) / nRiv, rw = 2.6 + r() * 2.6;
        var rTop = r() < 0.3 ? H * (0.15 + r() * 0.45) : -20;
        var rp = path(rx, rTop, H + 20, 44, 6.5);
        var wob = r() * 6.28;
        clearTrack(rp, function (f) { return rw * 3; });
        stream(rp, function (f) { return rw * (0.75 + 0.35 * Math.sin(f * 19 + wob)); }, CHARACTERS[3 + Math.floor(r() * 3)], 1 + Math.floor(r() * 3));
        // droplets scattered beside the streak, mostly small, a few bigger, thinning out with distance
        for (var k5 = 0; k5 < 14; k5++) {
          var sp5 = rp[1 + Math.floor(r() * (rp.length - 2))];
          var side = r() < 0.5 ? -1 : 1, away = rw * (1.4 + Math.pow(r(), 1.6) * 6);
          bead(sp5[0] + side * away, sp5[1] + (r() - 0.5) * 6, 0.6 + Math.pow(r(), 2.2) * 3.4);
        }
        // and a couple of drops sitting on the streak itself, where the water has gathered
        for (var k7 = 0; k7 < 2; k7++) {
          var sp7 = rp[3 + Math.floor(r() * (rp.length - 6))];
          if (sp7[1] > 0) blob(sp7[0], sp7[1], [[0, 0, rw * (1.1 + r() * 0.6)]]);
        }
      }

      // old tracks: a heavy drop that ran partway down, a thin stream behind it, droplets stranded along it
      for (i = 0; i < nDrip; i++) {
        var dx = W * (0.02 + r() * 0.96), dr = 3 + r() * 4.5, dy = H * (0.2 + Math.pow(r(), 0.55) * 0.85);
        var run = 50 + Math.pow(r(), 0.7) * 240;
        var pts = path(dx, dy - dr * 1.2 - run, dy - dr * 0.6, 18, 3.4);
        pts[pts.length - 1][0] = dx;
        clearTrack(pts, function (f) { return dr * (0.5 + 1.0 * f); });
        stream(pts, function (f) { return dr * (0.2 + 0.42 * Math.pow(f, 1.3)); }, CHARACTERS[2 + Math.floor(r() * 4)]);
        for (var k3 = 0; k3 < 10; k3++) {
          var sp = pts[Math.floor(r() * (pts.length - 2))];
          bead(sp[0] + (r() - 0.5) * dr * 2.4, sp[1] + (r() - 0.5) * 4, 0.6 + Math.pow(r(), 1.8) * 2.2);
        }
        if (dy < H + dr) {
          var tdr = dropSpriteFor(bucket(dr), bs, spriteCache);
          var rot = (r() - 0.5) * 0.12;
          g.save(); g.translate(dx * bs, dy * bs); g.rotate(rot);
          g.drawImage(tdr, -tdr.width / 2, -tdr.cy);
          g.restore();
          tg.save(); tg.translate(dx * bs, dy * bs); tg.rotate(rot);
          tg.drawImage(silhouette(tdr, CHARACTERS[5 - Math.floor(r() * 2)]), -tdr.width / 2, -tdr.cy);
          tg.restore();
        }
      }
      upload(5, T.trail, tc);
      upload(6, T.flow, flowC);
      upload(2, T.beads, c);
    }

    /* ---------- drops that are alive ----------
       runners: every 10–20 s a drop gathers, grows, and slides slowly down, clearing a trail
       creepers: beads that sit still, then now and then creep a little way down and grow */
    var R = rng(Date.now() & 0xffff);
    var drops = [], creepers = [], creepTarget = 10;
    var nextDrop = 0;
    function inCalm(x, y) {
      return x > calmBox[0] - 10 && x < calmBox[2] + 10 && y > calmBox[1] - 10 && y < calmBox[3] + 10;
    }
    /* Every running drop has a personality: how big it is, how fast it can go, how often it
       sticks and for how long, how much it sways and drifts sideways, and how far it gets
       before it runs out of water.
       - sprinter: big and heavy, rarely stops, runs the whole height of the glass
       - stepper: stick-slip, it lurches, stops, gathers itself and lurches again
       - crawler: small and slow, inching down at a slant, giving up a short way down
       - wanderer: meanders side to side, as if it's looking for the easiest way down
       - hanger: swells slowly in one place, trembles, then lets go all at once */
    var KINDS = {
      sprinter: { w: 0.18, r: [6.5, 9.5], grow: [1200, 2200], v: [85, 140], accel: 220, hold: [200, 600], stick: 0.08, sway: [0.4, 1.2], hz: [0.25, 0.5], drift: [-3, 3], travel: [1.0, 1.4] },
      stepper:  { w: 0.26, r: [4, 6.5],   grow: [900, 1800],  v: [45, 80],   accel: 420, hold: [300, 1100], stick: 0.6, sway: [0.2, 0.6], hz: [0.3, 0.6], drift: [-2, 2], travel: [0.4, 0.85] },
      crawler:  { w: 0.2,  r: [2.4, 4],   grow: [800, 1500],  v: [9, 20],    accel: 30,  hold: [0, 400],    stick: 0.15, sway: [0.2, 0.5], hz: [0.2, 0.4], drift: [-9, 9], travel: [0.12, 0.3] },
      wanderer: { w: 0.22, r: [4.5, 7],   grow: [1000, 2000], v: [30, 55],   accel: 110, hold: [200, 800],  stick: 0.25, sway: [4, 9],     hz: [0.12, 0.3], drift: [-4, 4], travel: [0.5, 1.1] },
      hanger:   { w: 0.14, r: [7, 10],    grow: [4000, 7000], v: [110, 170], accel: 520, hold: [0, 0],      stick: 0.04, sway: [0.3, 0.8], hz: [0.3, 0.5], drift: [-2, 2], travel: [0.9, 1.4] }
    };
    function pick() {
      var u = R(), acc = 0;
      for (var k in KINDS) { acc += KINDS[k].w; if (u < acc) return k; }
      return 'stepper';
    }
    function between(a) { return a[0] + R() * (a[1] - a[0]); }
    function makeDrop(kind, x, y, r0, now) {
      var K = KINDS[kind];
      return { kind: kind, K: K, x: x, y: y, x0: x, r: r0, rMax: Math.max(r0, between(K.r)), born: now, last: now,
        grow: r0 > 0 ? 400 : between(K.grow), vy: 0, vMax: between(K.v), stuck: between(K.hold), sway: between(K.sway),
        hz: between(K.hz), ph: R() * 6.28, drift: between(K.drift), travel: between(K.travel) * H, went: 0, gain: 0,
        lx: x, ly: y, a: 1, st: 0 };
    }
    function spawnDrop(now) {
      if (drops.length >= 6) return;
      var kind = pick(), sx, sy, tries = 0;
      // sprinters and hangers start high so they have room to run; crawlers can start anywhere
      var top = kind === 'crawler' ? 0.8 : kind === 'stepper' ? 0.5 : 0.3;
      do { sx = W * (0.04 + R() * 0.92); sy = H * (0.02 + R() * top); tries++; } while (inCalm(sx, sy) && tries < 8);
      drops.push(makeDrop(kind, sx, sy, 0, now));
    }
    // a creeper that has grown heavy enough lets go, as a stepper or a crawler
    function breakFree(c, now) {
      if (drops.length >= 7) return false;
      drops.push(makeDrop(c.rT > 5.5 ? 'stepper' : 'crawler', c.x, c.y, c.r, now));
      return true;
    }
    function addCreeper(now) {
      var x, y, tries = 0;
      do { x = W * (0.03 + R() * 0.94); y = H * (0.05 + R() * 0.85); tries++; } while (inCalm(x, y) && tries < 8);
      creepers.push({ x: x, y: y, r: 0, rT: 1.6 + 5 * Math.pow(R(), 1.4), a: 0, next: now + 1000 + R() * 6000, move: null, stretch: 0 });
    }
    function clearAt(x0, y0, r, x1, y1) {
      mctx.save();
      mctx.globalCompositeOperation = 'source-over';
      mctx.strokeStyle = '#fff'; mctx.lineCap = 'round';
      mctx.lineWidth = Math.max(1, r * 2) / 2;
      mctx.beginPath(); mctx.moveTo(x0 / 2, y0 / 2); mctx.lineTo(x1 / 2, y1 / 2); mctx.stroke();
      mctx.restore();
      maskDirty = true;
    }
    // trails fog back over: a full trail is gone in about two minutes
    var lastRegrow = 0;
    function regrow(now) {
      if (now - lastRegrow < 2000) return;
      lastRegrow = now;
      mctx.save(); mctx.globalCompositeOperation = 'destination-out';
      mctx.fillStyle = 'rgba(0,0,0,0.03)'; mctx.fillRect(0, 0, maskC.width, maskC.height);
      mctx.restore();
      maskDirty = true;
    }

    function updateRunners(now) {
      if (now > nextDrop && !daytime(now)) { spawnDrop(now); nextDrop = now + 2200 + R() * 3800; }
      drops = drops.filter(function (d) {
        var K = d.K, dt = Math.min(0.06, Math.max(0, (now - d.last) / 1000)), t = now - d.born;
        d.last = now;
        if (t < d.grow) {
          // gathering: it swells in place; a hanger trembles as it gets too heavy to hold
          d.r = d.rMax * Math.pow(t / d.grow, 0.6);
          if (d.kind === 'hanger' && t > d.grow * 0.6) d.x = d.x0 + Math.sin(t / 1000 * 55) * 0.35 * (t / d.grow - 0.6) / 0.4;
          d.st = 0;
        } else if (d.went >= d.travel) {
          // out of water: it stops where it is and slowly becomes part of the glass
          d.vy = 0; d.st = 0;
          d.a -= dt * 0.25;
        } else {
          if (d.stuck > 0) {
            // held by the glass for a moment
            d.stuck -= dt * 1000;
            d.vy = Math.max(0, d.vy - 600 * dt);
          } else {
            d.vy = Math.min(d.vMax, d.vy + K.accel * dt);
            // now and then it catches on the glass and stops (steppers often, sprinters rarely)
            if (R() < K.stick * dt) d.stuck = between(K.hold.map(function (v) { return v || 150; }));
          }
          var dy = d.vy * dt;
          d.y += dy; d.went += dy;
          // its own way down: a slow sway at its own rhythm, a slant, and a little jitter
          var s = Math.sin((t / 1000) * d.hz * 6.28 + d.ph);
          d.x = d.x0 + s * d.sway + d.drift * (d.went / H) + (R() - 0.5) * 0.15;
          // it picks up water from the glass, swallows beads in its path, and loses some as it goes
          creepers.forEach(function (c) {
            if (!c.dying && Math.hypot(c.x - d.x, c.y - d.y) < d.r + c.r * 0.6) { c.dying = true; c.swallowed = true; d.gain += c.r * 0.3; }
          });
          d.r = Math.max(1.6, Math.min(d.rMax * 1.5, d.rMax * (1 - 0.3 * d.went / d.travel) + d.gain));
          // the faster it runs, the longer its tail
          d.st = d.vy > 2 ? Math.min(0.9, 0.25 + d.vy / 160) : 0;
          if (Math.hypot(d.x - d.lx, d.y - d.ly) > 0.4) { clearAt(d.lx, d.ly, d.r * 0.8, d.x, d.y); d.lx = d.x; d.ly = d.y; }
        }
        d.cx = d.x; d.cy = d.y; d.cr = d.r;
        return d.a > 0 && d.y < H + 20;
      });
    }

    function updateCreepers(now) {
      for (var i = 0; i < creepers.length; i++) {
        var a = creepers[i]; if (a.dying || a.a < 1) continue;
        for (var j = i + 1; j < creepers.length; j++) {
          var b = creepers[j]; if (b.dying || b.a < 1) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.9) {
            var big = a.r >= b.r ? a : b, small = big === a ? b : a;
            big.rT = Math.sqrt(big.rT * big.rT + small.rT * small.rT); big.r = big.rT;
            big.x += (small.x - big.x) * 0.25; big.y += (small.y - big.y) * 0.25;
            small.dying = true; small.swallowed = true;
          }
        }
      }
      if (creepers.length < creepTarget && R() < 0.02 && !daytime(now)) addCreeper(now);
      creepers = creepers.filter(function (c) {
        // a new bead condenses slowly
        if (!c.dying && c.a < 1) { c.a = Math.min(1, c.a + 0.006); c.r = c.rT * c.a; }
        if (c.dying) { if (c.swallowed) return false; c.a -= 0.02; c.r *= 0.99; return c.a > 0; }
        if (c.move) {
          var m = c.move, f = Math.min(1, (now - m.t0) / m.dur);
          var e = 1 - Math.pow(1 - f, 3);
          var nx = m.x0 + m.dx * e, ny = m.y0 + m.dy * e;
          if (ny - c.y > 0.35) clearAt(c.x, c.y, c.r * 0.6, nx, ny);
          c.x = nx; c.y = ny; c.stretch = Math.min(0.6, (1 - f) * m.dy / 14);
          if (f >= 1) {
            c.move = null; c.stretch = 0;
            c.rT += R() * 0.35; c.r = c.rT;
            c.next = now + 2500 + R() * 8000;
          }
        } else if (now > c.next) {
          if (c.rT > 4.6 && R() < 0.35 && breakFree(c, now)) return false;
          c.move = { t0: now, dur: 600 + R() * 1200, x0: c.x, y0: c.y, dy: (1 + R() * 6) * (c.rT / 4), dx: (R() - 0.5) * 1.6 };
        }
        return c.y < H - 4;
      });
    }

    function updateDrops(now) {
      updateRunners(now); updateCreepers(now); regrow(now);
      var data = new Float32Array(NDROPS * 4), i = 0;
      function put(x, y, r, a, st) {
        if (i >= NDROPS || r <= 0.2) return;
        data[i * 4] = x * dpr; data[i * 4 + 1] = y * dpr; data[i * 4 + 2] = r * dpr;
        data[i * 4 + 3] = Math.floor(Math.max(0, Math.min(0.99, st)) * 8) * 2 + Math.max(0, Math.min(1, a));
        i++;
      }
      drops.forEach(function (d) { put(d.cx, d.cy, d.cr, d.a, d.st); });
      creepers.forEach(function (c) { put(c.x, c.y, c.r, c.a, c.stretch); });
      gl.uniform4fv(U.uDrops, data);
    }

    /* ---------- drawing, capped at 30 fps and paused while hidden ---------- */
    var raf = 0, running = false, lastFrame = 0, failed = false, frameMs = [];
    /* ---------- waking up ----------
       One timeline, p from 0 to 1 over WAKE_MS, drives it all:
         the glass dries           0.00 – 0.45
         the sun comes up behind   0.08 – 0.60   (the night view crossfades to the footage, the
                                                  night's 59% dimming lifts to the morning's 39%)
         the night's arc fades out 0.12 – 0.50
         the rainbow rises         0.40 – 0.95 */
    var WAKE_MS = 9000;
    // the timeline runs from 'from' to 'to' (0 night, 1 morning) over ms, so it can go either way:
    // waking runs it forward, going back to sleep runs it back from wherever it is
    var tl = { from: 0, to: 0, start: 0, ms: 1 };
    // the wake comp: its arc's frame (x, y, width, height, css px) and its dimming
    var ARC2 = [126, 61, 621.5, 303.6];
    var NIGHT_GRADE = [0.39, 0.41, 0.44], DAY_GRADE = [0.61, 0.61, 0.61];
    function ease(a, b, p) { var t = Math.min(1, Math.max(0, (p - a) / (b - a))); return t * t * (3 - 2 * t); }
    function wakeP(now) {
      var t = Math.min(1, Math.max(0, (now - tl.start) / tl.ms));
      return tl.from + (tl.to - tl.from) * t;
    }
    // no new rain while it's morning or on the way there
    function daytime(now) { return tl.to > 0 || wakeP(now) > 0.02; }
    function runTo(to, ms) {
      var now = performance.now();
      tl = { from: wakeP(now), to: to, start: now, ms: ms > 0 ? ms : 1 };
      if (!(ms > 0)) tl.start = now - 2;
      if (!running) frame(now);
    }
    function uploadVideo() {
      var v = opts.video;
      if (!T.video || !v || v.readyState < 2) return;
      try { upload(8, T.video, v); } catch (e) { /* a frame that isn't ready yet: try again next time */ }
    }
    // the arc's frame, from the comp, in css px: x, y, width, height
    var ARC = [208, 73, 458.5, 224];
    // Figma's Lens distortion settings. The aberration draws the rainbow rim; the distortion is half of
    // it, which centres the colour split on the comp's outline, so the arc's edge sits right on it with
    // the rainbow straddling it (the layer isn't cut off at the frame's top, which flattened the arc)
    var LENS_ABERRATION = 0.1, LENS_DISTORTION = LENS_ABERRATION * 0.5;
    function frame(now) {
      var p = wakeP(now), sun = ease(0.08, 0.6, p);
      if (sun > 0) uploadVideo();
      drawScene(now);
      gl.uniform1f(U.uSun, T.video ? sun : 0);
      gl.uniform1f(U.uDry, ease(0, 0.45, p));
      var grade = NIGHT_GRADE.map(function (n, i) { return n + (DAY_GRADE[i] - n) * sun; });
      gl.uniform3f(U.uGrade, grade[0], grade[1], grade[2]);
      if (maskDirty) { upload(3, T.mask, maskC); maskDirty = false; }
      // the rivulets' water: a base of 16 css px a second down the glass (each stream runs 1-3x that),
      // in 16 px noise cells, wrapping at 64
      gl.uniform1f(U.uFlowA, (((now - t0) / 1000) * 16 / 16) % 64);
      if (running) updateDrops(now);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uUnit, dpr);
      gl.uniform1f(U.uBeadR, RMAX * dpr);
      gl.uniform4f(U.uCalm, calmBox[0] * dpr, calmBox[1] * dpr, calmBox[2] * dpr, calmBox[3] * dpr);
      gl.uniform2f(U.uLightPos, W * 0.16 * dpr, -H * 0.5 * dpr);
      // the glass into its target...
      gl.bindFramebuffer(gl.FRAMEBUFFER, glassT.fb);
      gl.viewport(0, 0, glassT.w, glassT.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // ...then onto the screen, with the arc as a lens over it
      gl.useProgram(lensProg);
      gl.uniform2f(LU.uRes, canvas.width, canvas.height);
      gl.uniform1f(LU.uUnit, dpr);
      gl.uniform4f(LU.uFrame, ARC[0], ARC[1], ARC[2], ARC[3]);
      gl.uniform2f(LU.uLens, LENS_DISTORTION, LENS_ABERRATION);
      gl.uniform1f(LU.uFlip, opts.arc === 'moon' ? 1 : 0);
      gl.uniform1f(LU.uFill, opts.arc === 'moon' ? 0.62 : 0.62);
      // the moon version is drawn as a moon; the rainbow lens stays available as opts.rim = 'rainbow'
      gl.uniform1f(LU.uStyle, (opts.rim || (opts.arc === 'moon' ? 'moon' : 'rainbow')) === 'moon' ? 1 : 0);
      gl.uniform3f(LU.uGrade, grade[0], grade[1], grade[2]);
      gl.uniform4f(LU.uFrame2, ARC2[0], ARC2[1], ARC2[2], ARC2[3]);
      gl.uniform1f(LU.uSleepVis, 1 - ease(0.12, 0.5, p));
      gl.uniform1f(LU.uRise, ease(0.4, 0.95, p));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.useProgram(prog);
    }
    function loop(now) {
      raf = 0;
      if (!running || failed) return;
      raf = requestAnimationFrame(loop);
      if (now - lastFrame < 32) return;
      lastFrame = now;
      try {
        var t0 = performance.now();
        frame(now);
        if (frameMs.length < 120) frameMs.push(performance.now() - t0);
      } catch (e) { failed = true; console.warn('Rain stopped, using the still window instead:', e); if (opts.onFail) opts.onFail(); }
    }

    var api = {
      canvas: canvas,
      // render size: the stage's on-screen size in device pixels, at most 2x
      resize: function (scale) {
        var nd = Math.min(2, Math.max(1, scale * (window.devicePixelRatio || 1)));
        // (a new canvas is already 300 wide, so track whether this has run rather than trusting its size)
        if (sized && Math.abs(nd - dpr) < 0.01) return;
        sized = true;
        dpr = nd; bs = Math.min(dpr, 1.5);
        canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
        sizeScene(); makeBeads();
        frame(performance.now());
      },
      setCalm: function (box) { calmBox = box; if (!running) frame(performance.now()); },
      start: function () {
        if (running || failed) return;
        running = true; lastFrame = 0;
        if (!nextDrop) nextDrop = performance.now() + 1500;
        raf = requestAnimationFrame(loop);
      },
      stop: function () { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; },
      // wake up: the sunrise transition (ms to run it over; 0 = already awake, no transition)
      wake: function (ms) { if (tl.to !== 1) runTo(1, ms); },
      // back to sleep: the sunrise in reverse (the rainbow sinks, the moon returns, the rain comes back)
      sleep: function (ms) { if (tl.to !== 0) runTo(0, ms); },
      awake: function () { return tl.to === 1; },
      // draw one frame now (for a still screen, e.g. with reduced motion, once the footage has a frame)
      redraw: function () { frame(performance.now()); },
      // a quick look at how long each frame takes to issue (the GPU's own time isn't visible here)
      // what each running drop is doing right now (for tuning in the console)
      drops: function () { return drops.map(function (d) { return { kind: d.kind, x: +d.x.toFixed(1), y: +d.y.toFixed(1), r: +d.r.toFixed(1), v: +d.vy.toFixed(0), stuck: d.stuck > 0, went: +d.went.toFixed(0) }; }); },
      stats: function () { var s = frameMs.slice().sort(function (a, b) { return a - b; }); return { frames: s.length, medianMs: s[s.length >> 1] || 0 }; }
    };
    return api;
  }

  window.SleepGlass = { create: create };
})();
