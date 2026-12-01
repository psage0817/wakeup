/* sound.js — the sounds of the night and the morning, with the Web Audio API.

   - the rain: the light spring rain recording, looped seamlessly (below, under "live"); the
     generated rain that follows is kept as the stand-in if the recording can't load
   - waking early: a calm, ambient chord with a few soft bells
   - the alarm: a bright bell phrase that repeats and grows, until the screen is tapped (or 5 minutes)

   The generated rain:

   Nothing is a recording or a loop you could hear repeat:
   - the wash: pink noise, band-limited to the soft middle of rain on glass, its intensity
     drifting slowly and at random (never on a rhythm)
   - the sizzle: a much quieter, higher layer of fine spray
   - a low bed: brown noise under it all, for distance and weight
   - patter: individual small drops ticking on the glass, each one a tiny filtered burst at its own
     pitch, loudness and place left to right, at a random (Poisson) rate around 9 a second
   - drips: every few seconds a soft, low drip somewhere on the pane
   The noise layers are long buffers (11–17 s, different lengths, crossfaded at the seam) so
   they never line up into a pattern, and everything event-like is scheduled at random.

   Starts quiet (30%) and fades in over 4 s. No thunder, nothing sudden.
   Browsers only allow sound after a tap, so the first tap on the screen starts it;
   SleepSound.render(seconds) makes an offline copy for listening tests. */
(function () {
  'use strict';

  var VOLUME = 0.3;          // the default level, 0..1
  var FADE_IN = 4;           // seconds

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // a stereo noise buffer whose end crossfades into its start, so looping it leaves no seam
  function noiseBuffer(ctx, seconds, kind, seed) {
    var sr = ctx.sampleRate, n = Math.round(sr * seconds), fade = Math.round(sr * 0.5);
    var buf = ctx.createBuffer(2, n, sr);
    for (var ch = 0; ch < 2; ch++) {
      var r = rng(seed * 7 + ch * 131), d = new Float32Array(n + fade);
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (var i = 0; i < n + fade; i++) {
        var w = r() * 2 - 1;
        if (kind === 'pink') {
          // Paul Kellet's pink filter
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        } else if (kind === 'brown') {
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        } else {
          d[i] = w;
        }
      }
      var out = buf.getChannelData(ch);
      for (var j = 0; j < n; j++) out[j] = d[j];
      for (var k = 0; k < fade; k++) {
        var t = k / fade;
        out[k] = d[k] * Math.sqrt(t) + d[n + k] * Math.sqrt(1 - t);
      }
    }
    return buf;
  }

  function loop(ctx, buffer, at) {
    var s = ctx.createBufferSource();
    s.buffer = buffer; s.loop = true;
    s.start(at, Math.random() * buffer.duration);
    return s;
  }

  function filter(ctx, type, freq, q) {
    var f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; if (q !== undefined) f.Q.value = q;
    return f;
  }

  function chain(nodes) {
    for (var i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }

  /* Builds the rain into ctx, ending at dest. Returns { master, schedule(until), stop() }:
     schedule() queues the random events (patter, drips, intensity drift) up to a time. */
  function build(ctx, dest, startAt) {
    var R = rng((Date.now() & 0xffff) + 7);
    var t0 = startAt;

    var master = ctx.createGain();
    master.gain.setValueAtTime(0, t0);
    master.gain.linearRampToValueAtTime(VOLUME, t0 + FADE_IN);
    // a gentle limiter, so a cluster of drops can never jump out
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 3;
    comp.attack.value = 0.01; comp.release.value = 0.3;
    master.connect(comp); comp.connect(dest);

    var pink = noiseBuffer(ctx, 13.7, 'pink', 1);
    var pink2 = noiseBuffer(ctx, 11.3, 'pink', 2);
    var brown = noiseBuffer(ctx, 16.9, 'brown', 3);
    var white = noiseBuffer(ctx, 2.0, 'white', 4);

    // the wash
    var wash = ctx.createGain(); wash.gain.value = 0.5;
    chain([loop(ctx, pink, t0), filter(ctx, 'highpass', 380, 0.5), filter(ctx, 'lowpass', 4200, 0.4), wash, master]);
    // the sizzle
    var sizzle = ctx.createGain(); sizzle.gain.value = 0.16;
    chain([loop(ctx, pink2, t0), filter(ctx, 'highpass', 3200, 0.5), filter(ctx, 'lowpass', 11000, 0.5), sizzle, master]);
    // the low bed
    var bed = ctx.createGain(); bed.gain.value = 0.1;
    chain([loop(ctx, brown, t0), filter(ctx, 'lowpass', 420, 0.5), bed, master]);

    var nextPatter = t0 + 0.5, nextDrip = t0 + 2 + R() * 3, nextDrift = t0 + 3;

    function patter(at) {
      // one small drop on the glass: a few milliseconds of noise at its own pitch and place
      var src = ctx.createBufferSource(); src.buffer = white;
      var bp = filter(ctx, 'bandpass', 1800 + Math.pow(R(), 1.3) * 5200, 1.1 + R() * 1.4);
      var g = ctx.createGain(), peak = 0.05 + Math.pow(R(), 2.2) * 0.2, decay = 0.006 + R() * 0.03;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.0015);
      g.gain.setTargetAtTime(0, at + 0.0015, decay / 3);
      var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) pan.pan.value = (R() * 2 - 1) * 0.85;
      chain(pan ? [src, bp, g, pan, master] : [src, bp, g, master]);
      src.start(at, R() * 1.9, 0.08);
    }

    function drip(at) {
      // a soft, low drip somewhere on the pane: a sine that falls a little in pitch, very quiet
      var o = ctx.createOscillator(), g = ctx.createGain(), f = 700 + R() * 700;
      o.type = 'sine';
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, at + 0.07);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.035 + R() * 0.03, at + 0.004);
      g.gain.setTargetAtTime(0, at + 0.004, 0.045);
      var lp = filter(ctx, 'lowpass', 2200, 0.3);
      var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (pan) pan.pan.value = (R() * 2 - 1) * 0.7;
      chain(pan ? [o, lp, g, pan, master] : [o, lp, g, master]);
      o.start(at); o.stop(at + 0.4);
    }

    function schedule(until) {
      while (nextPatter < until) {
        patter(nextPatter);
        // a Poisson rate that itself drifts a little: about 9 drops a second
        nextPatter += -Math.log(1 - R()) / (7 + R() * 4);
      }
      while (nextDrip < until) {
        drip(nextDrip);
        nextDrip += 2.5 + R() * 5.5;
      }
      while (nextDrift < until) {
        // the rain gets a little heavier or lighter, slowly, never on a beat
        wash.gain.setTargetAtTime(0.4 + R() * 0.2, nextDrift, 2.5 + R() * 2);
        sizzle.gain.setTargetAtTime(0.12 + R() * 0.08, nextDrift, 3 + R() * 2);
        nextDrift += 4 + R() * 6;
      }
    }

    return { master: master, schedule: schedule };
  }

  /* ---------- live ----------
     The rain is the recording (assets/rain-loop.wav: a 41 s loop built from the light spring rain
     recording, its pieces shuffled and crossfaded, its end crossfaded into its start, so it never
     audibly repeats or clicks). Played as a looping buffer, so the loop is sample-accurate. If the
     file can't be loaded, the generated rain above stands in. */
  var RAIN_URL = 'assets/rain-loop.wav';
  var RAIN_LEVEL = 0.22;       // the recording's level (it sits around -27 dBFS before this; 0.22 is about -40 dBFS)
  var rainBytes = null;
  try {
    fetch(RAIN_URL).then(function (r) { return r.ok ? r.arrayBuffer() : null; })
      .then(function (b) { rainBytes = b; }).catch(function () {});
  } catch (e) { /* no fetch: the generated rain will be used */ }

  var ctx = null, rain = null, muted = false, synthTimer = 0, alarmOut = null;

  function ensureCtx() {
    // (an offline context, used for the listening copies, starts by rendering, not by resuming)
    if (ctx) { if (ctx.state === 'suspended' && !ctx.startRendering) ctx.resume(); return ctx; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    // on an iPhone, play through the silent switch, as an alarm clock should (Safari 16.4+)
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* older Safari */ }
    ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // the first tap anywhere opens the sound, so the alarm can play later on its own
  function unlock() { try { ensureCtx(); } catch (e) { /* no audio */ } }

  function decode(bytes) {
    return new Promise(function (ok, fail) {
      var r = ctx.decodeAudioData(bytes.slice(0), ok, fail);
      if (r && r.then) r.then(ok, fail);
    });
  }

  function start() {
    if (rain) { ensureCtx(); return true; }
    if (!ensureCtx()) return false;
    try {
      var t0 = ctx.currentTime + 0.05;
      var master = ctx.createGain();
      master.gain.setValueAtTime(0, t0);
      master.gain.linearRampToValueAtTime(RAIN_LEVEL, t0 + FADE_IN);
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 3;
      comp.attack.value = 0.01; comp.release.value = 0.3;
      master.connect(comp); comp.connect(ctx.destination);
      rain = { master: master };

      function useRecording(buffer) {
        var src = ctx.createBufferSource();
        src.buffer = buffer; src.loop = true;
        src.connect(master);
        src.start(ctx.currentTime + 0.02, Math.random() * buffer.duration);
      }
      function useGenerated() {
        var g = build(ctx, master, ctx.currentTime + 0.02);
        g.schedule(ctx.currentTime + 0.4);
        synthTimer = setInterval(function () { g.schedule(ctx.currentTime + 0.4); }, 120);
      }
      var load = rainBytes ? Promise.resolve(rainBytes)
        : fetch(RAIN_URL).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      load.then(decode).then(useRecording).catch(useGenerated);
      return true;
    } catch (e) { console.warn('Rain sound unavailable:', e); rain = null; return false; }
  }

  function ramp(to, seconds) {
    if (!rain) return;
    var g = rain.master.gain, now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(to, now + seconds);
  }
  function setMuted(m) { muted = m; ramp(m ? 0 : RAIN_LEVEL, m ? 0.8 : 2); }
  // the morning: the rain fades away (the sound itself stays open for the wake sounds)
  function fadeOut(seconds) { ramp(0, seconds); }
  // back to sleep: the rain fades back in (unless it was muted)
  function fadeIn(seconds) { ensureCtx(); ramp(muted ? 0 : RAIN_LEVEL, seconds); }

  /* ---------- waking ----------
     Both are made here, from sine tones: no files. */

  // a little room around the morning sounds: a short, soft reverb
  function room(c) {
    var len = Math.round(c.sampleRate * 2.4), ir = c.createBuffer(2, len, c.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = ir.getChannelData(ch), r = rng(91 + ch);
      for (var i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    var conv = c.createConvolver(); conv.buffer = ir;
    return conv;
  }
  function voices(c, dest) {
    var dry = c.createGain(), wet = c.createGain(), rv = room(c);
    dry.gain.value = 0.8; wet.gain.value = 0.32;
    var input = c.createGain();
    input.connect(dry); dry.connect(dest);
    input.connect(rv); rv.connect(wet); wet.connect(dest);
    return input;
  }
  // a bell: a few sine partials, a quick strike and a long, soft ring
  function bell(c, dest, t, f, peak, ring) {
    [[1, 1], [2.0, 0.28], [2.76, 0.16], [5.4, 0.05]].forEach(function (pt, k) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f * pt[0];
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak * pt[1], t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ring / (1 + k * 0.8));
      o.connect(g); g.connect(dest);
      o.start(t); o.stop(t + ring + 0.1);
    });
  }
  // a warm chord that swells in and dies away slowly
  function pad(c, dest, t, freqs, peak, rise, hold, fall) {
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 0.3;
    var g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + rise);
    g.gain.setValueAtTime(peak, t + rise + hold);
    g.gain.linearRampToValueAtTime(0, t + rise + hold + fall);
    lp.connect(g); g.connect(dest);
    freqs.forEach(function (f, i) {
      [-5, 5].forEach(function (cents) {
        var o = c.createOscillator();
        o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = cents;
        o.connect(lp); o.start(t); o.stop(t + rise + hold + fall + 0.1);
      });
    });
  }
  var NOTE = { F3: 174.61, A3: 220, C4: 261.63, E4: 329.63, G4: 392, C5: 523.25, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5 };

  // waking early: calm and ambient: a warm chord swells in, three soft bells, and it fades away (~10 s)
  function calm() {
    if (!ensureCtx()) return;
    var out = ctx.createGain(); out.gain.value = 0.55; out.connect(ctx.destination);
    var v = voices(ctx, out), t = ctx.currentTime + 0.1;
    pad(ctx, v, t, [NOTE.F3, NOTE.A3, NOTE.C4, NOTE.E4, NOTE.G4], 0.045, 2.6, 2.4, 4.5);
    bell(ctx, v, t + 0.9, NOTE.A5, 0.05, 3.2);
    bell(ctx, v, t + 1.9, NOTE.C6, 0.045, 3.2);
    bell(ctx, v, t + 3.1, NOTE.E6, 0.04, 3.6);
  }

  // the alarm: a bright four-note bell phrase over a morning chord, repeating every 2.6 s and
  // growing a little louder over the first quarter minute. It rings until the screen is tapped, or for
  // at most ALARM_MAX seconds. The phrases are queued a moment ahead as it rings, not all at once.
  var ALARM_MAX = 300, ALARM_EVERY = 2.6;
  var alarmTimer = 0, alarmEnd = 0;
  function alarm() {
    if (!ensureCtx()) return;
    stopAlarm(0);
    // about 7 dB louder than before, through a limiter so the louder bells never clip
    var lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
    lim.connect(ctx.destination);
    var out = ctx.createGain(); out.gain.value = 2.2; out.connect(lim);
    alarmOut = out;
    var v = voices(ctx, out), t0 = ctx.currentTime + 0.15, k = 0;
    var phrase = [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6];
    pad(ctx, v, t0, [NOTE.C4, NOTE.E4, NOTE.G4], 0.035, 3, 4, 5);
    function queue(until) {
      while (alarmOut === out && t0 + k * ALARM_EVERY < until && k * ALARM_EVERY < ALARM_MAX) {
        var t = t0 + k * ALARM_EVERY, level = 0.1 + 0.15 * Math.min(1, k / 6);
        phrase.forEach(function (f, i) { bell(ctx, v, t + i * 0.19, f, level * (i === 3 ? 1.1 : 1), 1.6); });
        k++;
      }
    }
    queue(ctx.currentTime + 6);
    if (ctx.startRendering) { queue(t0 + ALARM_MAX); return; }     // an offline copy: all of it now
    clearInterval(alarmTimer);
    alarmTimer = setInterval(function () { queue(ctx.currentTime + 6); }, 1000);
    // after five minutes it stops by itself
    alarmEnd = setTimeout(function () { if (alarmOut === out) stopAlarm(2); }, ALARM_MAX * 1000);
  }
  function stopAlarm(seconds) {
    clearInterval(alarmTimer); clearTimeout(alarmEnd);
    if (!alarmOut) return;
    var out = alarmOut, now = ctx.currentTime;
    alarmOut = null;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(out.gain.value, now);
    out.gain.linearRampToValueAtTime(0, now + Math.max(0.01, seconds));
    setTimeout(function () { try { out.disconnect(); } catch (e) { /* gone */ } }, Math.max(0.01, seconds) * 1000 + 100);
  }
  function alarmRinging() { return !!alarmOut; }

  /* ---------- offline: a copy to listen to (and to check levels) ----------
     render(s): the generated rain; renderWake('alarm' | 'calm', s): a waking sound */
  function render(seconds) {
    var sr = 44100, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var off = new OAC(2, Math.round(sr * seconds), sr);
    var r = build(off, off.destination, 0);
    r.schedule(seconds);
    return off.startRendering();
  }
  function renderWake(kind, seconds) {
    var sr = 44100, OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var off = new OAC(2, Math.round(sr * seconds), sr), live = ctx, liveAlarm = alarmOut;
    ctx = off;
    if (kind === 'alarm') alarm(); else calm();
    alarmOut = liveAlarm; ctx = live;
    return off.startRendering();
  }

  window.SleepSound = {
    start: start,
    started: function () { return !!rain; },
    muted: function () { return muted; },
    setMuted: setMuted,
    fadeOut: fadeOut,
    fadeIn: fadeIn,
    unlock: unlock,
    calm: calm,
    alarm: alarm,
    stopAlarm: stopAlarm,
    alarmRinging: alarmRinging,
    render: render,
    renderWake: renderWake
  };
})();
