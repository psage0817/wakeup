/* saved/rainbow-lens.js
   The rainbow arc, saved on its own so it can be reused elsewhere: Figma's Lens distortion effect
   (Lateral mode) ported from its WGSL to WebGL 1, applied to the comp's half-ellipse.
   It is also still live in glass.js: the original arc uses it by default, and any version can
   switch to it with ?rim=rainbow (or window.SLEEP_RIM = 'rainbow').

   Settings used in the prototype (glass.js):
     frame (css px)  x 208, y 73, width 458.5, height 224
     aberration      0.1   (draws the rainbow rim)
     distortion      0.05  (half the aberration: centres the colour split on the outline)
     fill            0.62  (strength of the white fill; 1 = as in the comp)

   The fragment shader below is the complete lens pass. It samples the finished glass (uGlass)
   and draws the arc over it; uStyle 0 selects the rainbow. */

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
    'vec4 layerAt(vec2 q) {',
    '  vec2 lo = uFrame.xy, hi = uFrame.xy + uFrame.zw;',
    '  if (q.y > hi.y) return vec4(0.);',
    '  vec2 c = vec2(lo.x + uFrame.z * .5, hi.y);',
    '  vec2 e = (q - c) / vec2(uFrame.z * .5, uFrame.w);',
    // a crisp edge (Figma's colour split needs one), softening only slightly down the sides;
    // the wide, soft rainbow there comes from the aberration itself
    '  float up = clamp(-e.y / max(length(e), 1e-4), 0., 1.);',
    '  float feather = 1.5 + 10. * pow(1. - up, 1.5);',
    '  float edge = clamp((1. - length(e)) * uFrame.w / feather, 0., 1.);',
    '  edge = edge * edge * (3. - 2. * edge);',
    '  float yf = clamp((q.y - lo.y) / uFrame.w, 0., 1.);',
    '  float a = edge * .97 * (1. - pow(yf, 1.6)) * (1. - .5 * smoothstep(.75, 1., yf));',
    '  return vec4(vec3(mix(.83, .5, yf) * a), a);',
    '}',
    // Figma: centre of the frame, radius half its diagonal, distortion 1 + k (d² + d⁴)
    'vec2 distort(vec2 q, float k) {',
    '  vec2 c = uFrame.xy + uFrame.zw * .5;',
    '  float R = .5 * length(uFrame.zw);',
    '  vec2 cp = q - c; vec2 n = cp / R; float d2 = dot(n, n);',
    '  return c + cp * (1. + k * (d2 + d2 * d2));',
    '}',
    // the moon: the same half-ellipse with a clean edge and no rainbow, cool moonlight with soft
    // darker seas (maria) and a few faint pale craters, a little shading toward its edge, and the
    // same fade from its bright round side into the dark at its flat side. Premultiplied.
    'vec4 moonAt(vec2 q) {',
    '  vec2 lo = uFrame.xy, hi = uFrame.xy + uFrame.zw;',
    '  if (q.y > hi.y) return vec4(0.);',
    '  vec2 c = vec2(lo.x + uFrame.z * .5, hi.y);',
    '  vec2 e = (q - c) / vec2(uFrame.z * .5, uFrame.w);',
    '  float d = length(e);',
    '  float edge = clamp((1. - d) * uFrame.w / 1.4, 0., 1.);',
    '  float yf = clamp((q.y - lo.y) / uFrame.w, 0., 1.);',
    '  float a = edge * .97 * (1. - pow(yf, 1.5)) * (1. - .45 * smoothstep(.7, 1., yf));',
    // the surface, in the moon's own coordinates so it never moves
    '  vec2 m = (q - c) / 58.;',
    '  float seas = fbm(m * .9 + vec2(3.1, 7.4));',
    '  float fine = fbm(m * 3.2 + 11.);',
    '  vec3 col = vec3(.86, .885, .93);',
    '  col *= 1. - .22 * smoothstep(.42, .68, seas) - .07 * (fine - .5);',
    '  float crater = smoothstep(.78, .86, vnoise(m * 2.6 + 4.)) * .08;',
    '  col += crater;',
    // a little darker toward the rim, as a lit sphere is
    '  col *= mix(.8, 1., sqrt(clamp(1. - d * d, 0., 1.)));',
    '  return vec4(col * a, a);',
    '}',
    'vec4 figmaLens(vec2 q) {',
    '  float amount = uLens.x, chroma = (1. + abs(amount)) * uLens.y;',
    '  vec4 acc = vec4(0.); float wsum = 0.;',
    '  for (int i = 0; i < TAPS; i++) {',
    '    float fi = float(i) / float(TAPS - 1) - .5;',
    '    float win = 1. - abs(fi * 2.);',
    '    vec4 r = layerAt(distort(q, amount + (fi + .5) * chroma));',
    '    vec4 g = layerAt(distort(q, amount + fi * chroma));',
    '    vec4 b = layerAt(distort(q, amount + (fi - .5) * chroma));',
    '    float rs = r.a > .01 ? r.r / r.a : 1.;',
    '    float gs = g.a > .01 ? g.g / g.a : 1.;',
    '    float bs = b.a > .01 ? b.b / b.a : 1.;',
    '    float al = max(max(r.a, g.a), b.a);',
    '    acc += vec4(rs * al, gs * al, bs * al, al) * win; wsum += win;',
    '  }',
    '  return acc / max(wsum, 1e-4);',
    '}',
    'void main(){',
    '  vec2 px = vUv * uRes;',
    // flipped (the moon): mirror the arc top to bottom inside its frame, so its round side faces down
    '  vec2 q = px / uUnit;',
    '  if (uFlip > .5) q.y = 2. * uFrame.y + uFrame.w - q.y;',
    '  vec3 base = glassAt(px);',
    // only the frame and a margin around it can be touched by the effect
    '  if (q.x < uFrame.x - 24. || q.x > uFrame.x + uFrame.z + 24. || q.y < uFrame.y - 12. || q.y > uFrame.y + uFrame.w) { gl_FragColor = vec4(base, 1.); return; }',
    '  vec4 O = uStyle > .5 ? moonAt(q) : figmaLens(q);',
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
    '  vec3 through = mix(base, L, inside);',
    // Figma's layer over it in screen mode, eased off where it meets the sides and the bottom of its frame
    // so the frame's straight edges never show
    '  float sides = smoothstep(-20., 4., min(q.x - uFrame.x, uFrame.x + uFrame.z - q.x)) * smoothstep(0., 22., uFrame.y + uFrame.w - q.y);',
    '  float grey = dot(O.rgb, vec3(.333));',
    '  vec3 layer = vec3(grey) * uFill + (O.rgb - vec3(grey)) * 1.1;',
    '  vec3 col = 1. - (1. - through) * (1. - clamp(layer, 0., 1.) * sides);',
    // the moon's light on the glass around it: a faint halo, strongest off its bright round side
    '  if (uStyle > .5) {',
    '    float beyond = max(0., d - 1.) * uFrame.w;',
    '    float halo = exp(-beyond / 16.) * .16 + exp(-beyond / 46.) * .07;',
    '    col += vec3(.72, .78, .88) * halo * (1. - smoothstep(.15, .95, yf)) * step(1., d) * sides;',
    '  }',
    '  gl_FragColor = vec4(col, 1.);',
    '}'
  ].join('\n');
