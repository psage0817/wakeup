/* sleep.js
   - scales the 874 × 402 stage to fit the screen
   - the sleep timer: time slept since bedtime, and time left until the alarm
   - URL parameters for previewing:
       ?bed=00:10&wake=08:30   bedtime and alarm (24-hour), defaults are the comp's
       ?now=03:15              freeze the clock at that time
       ?demo                   run the night fast (about a minute for the whole night)
       ?demo=240               ... at a chosen speed (clock minutes per real second / 60)
       ?overlay  ?overlay=diff the comp on top, half-transparent or as a difference
   - double-tap or press F for fullscreen; press O to cycle the comp overlay */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var stage = document.getElementById('stage');
  var els = {
    slept: document.getElementById('slept'),
    left: document.getElementById('left'),
    bedtime: document.getElementById('bedtime'),
    wakeup: document.getElementById('wakeup'),
    clock: document.getElementById('clock'),
    wakeTime: document.getElementById('wakeTime'),
    wakeNote: document.getElementById('wakeNote'),
    overlay: document.getElementById('overlay')
  };

  /* ---------- fit the stage to the screen ---------- */

  // the notch / Dynamic Island / rounded corners, read from the browser's safe-area insets
  var probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;' +
    'padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px);';
  document.body.appendChild(probe);

  function fit() {
    var W = innerWidth, H = innerHeight;
    var s = Math.min(W / 874, H / 402);
    var root = document.documentElement.style;
    root.setProperty('--s', String(s));
    // keep the corner items clear of the insets: whatever part of an inset the black margin beside
    // the stage doesn't already cover, in the stage's own units
    var cs = getComputedStyle(probe), gap = (W - 874 * s) / 2;
    var l = Math.max(0, (parseFloat(cs.paddingLeft) || 0) - gap) / s;
    var r = Math.max(0, (parseFloat(cs.paddingRight) || 0) - gap) / s;
    root.setProperty('--safe-l', l.toFixed(1) + 'px');
    root.setProperty('--safe-r', r.toFixed(1) + 'px');
  }
  addEventListener('resize', fit);
  addEventListener('orientationchange', function () { setTimeout(fit, 250); });
  if (window.visualViewport) visualViewport.addEventListener('resize', fit);
  fit();

  /* ---------- like StandBy: keep the screen on ---------- */
  // the Screen Wake Lock API, where the browser has it; it's dropped whenever the page is hidden,
  // so it's asked for again when the page comes back, and on any tap (some browsers need one)
  var wakeLock = null;
  function keepAwake() {
    if (!('wakeLock' in navigator) || document.hidden || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* not allowed yet: the next tap tries again */ });
  }
  keepAwake();
  document.addEventListener('visibilitychange', keepAwake);
  addEventListener('pointerdown', keepAwake);

  /* ---------- the clock ---------- */

  var DAY = 1440;

  function parseHM(str, fallback) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(str || '');
    if (!m) return fallback;
    var h = +m[1], min = +m[2];
    if (h > 23 || min > 59) return fallback;
    return h * 60 + min;
  }

  var BED = parseHM(params.get('bed'), 10);        // 12:10 AM
  var WAKE = parseHM(params.get('wake'), 8 * 60 + 30); // 8:30 AM
  var NIGHT = ((WAKE - BED) % DAY + DAY) % DAY || DAY;  // minutes from bedtime to alarm
  var COMP_NOW = 8 * 60 + 3;                        // the comp's moment: 7 hr 53 min slept
  var DEMO_START = 8 * 60 + 29;                     // the prototype opens at 8:29 AM: the alarm goes off a minute later

  function sinceBed(minuteOfDay) { return ((minuteOfDay - BED) % DAY + DAY) % DAY; }

  function realMinute() {
    var d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  // Which minute to show. Outside the night and the morning after it (say, previewing at 2pm),
  // the real clock would read nonsense, so it shows the comp's moment instead.
  var frozen = parseHM(params.get('now'), null);
  var demoSpeed = params.has('demo') ? (+params.get('demo') || 480) : 0;
  var demoStart = performance.now();
  var MORNING = 180;                                // how long after the alarm the wake screen counts on
  var clockStart = Date.now();                      // when the prototype's clock read 8:29:00

  function minuteNow() {
    if (demoSpeed) {
      // the demo runs the night through to the alarm, then on into the morning
      var mins = (performance.now() - demoStart) / 1000 * demoSpeed / 60;
      return (BED + Math.floor(Math.min(mins, NIGHT + MORNING))) % DAY;
    }
    if (frozen !== null) return frozen;
    // ?live: the real clock (outside the night and the morning after, the comp's moment instead)
    if (params.has('live')) {
      var real = realMinute();
      return sinceBed(real) <= NIGHT + MORNING ? real : COMP_NOW;
    }
    // the prototype's clock: a live clock that reads 8:29 AM when the page opens and runs in real
    // time from there, so the alarm goes off a minute later
    var elapsed = Math.floor((Date.now() - clockStart) / 60000);
    return (DEMO_START + Math.min(elapsed, NIGHT + MORNING)) % DAY;
  }

  function clock12(minuteOfDay) {
    var h = Math.floor(minuteOfDay / 60), m = minuteOfDay % 60;
    var suffix = h < 12 ? 'AM' : 'PM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + suffix;
  }

  function duration(mins) {
    var h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + ' hr ' + m + ' min' : m + ' min';
  }

  function remaining(mins) {
    if (mins <= 0) return 'Alarm now';
    if (mins < 60) return mins + (mins === 1 ? ' minute left' : ' minutes left');
    return duration(mins) + ' left';
  }

  // the wake screen's line: how the time now relates to the alarm
  function relative(diff) {
    var n = Math.abs(diff);
    var amount = n < 60 ? n + (n === 1 ? ' minute' : ' minutes') : duration(n);
    if (diff === 0) return "It's time to wake up";
    return amount + (diff > 0 ? ' past Wakeup' : ' before Wakeup');
  }

  /* ---------- waking up ----------
     At the alarm time (or when the Wakeup card is tapped twice) the screen turns to morning.
     Snooze on the morning screen goes back to the night, and the alarm rings again five minutes later.
     Morning:
     the glass runs its sunrise (glass.js), the rain sound fades out, and the night's readout and
     cards give way to the wake comp's. Opened at or after the alarm, it is simply morning. */
  var SNOOZE_MIN = 5;
  // real milliseconds in one minute of the clock (the ?demo clock runs faster)
  function msPerMinute() { return demoSpeed ? 60000 / demoSpeed : 60000; }
  var day = window.SleepDay = {
    awake: false,
    // snoozed: back to the sleep screen, and the alarm rings again at this moment (ms, Date.now())
    snoozeUntil: 0,
    onWake: null,                                   // set by the glass once it exists
    onSleep: null,
    // snooze: back to sleep for five minutes, then the alarm again (and again, each time)
    snooze: function () {
      if (!day.awake) return;
      day.awake = false;
      day.snoozeUntil = Date.now() + SNOOZE_MIN * msPerMinute();
      stage.classList.remove('is-awake', 'no-transition');
      if (window.SleepSound) window.SleepSound.stopAlarm(1.5);
      if (window.SleepSound && window.SleepSound.started() && !window.SleepSound.muted()) window.SleepSound.fadeIn(6);
      if (day.onSleep) day.onSleep();
      render(true);
    },
    // kind: 'alarm' (the alarm time arrived: the alarm sounds) or 'early' (woken by hand: a calm chord)
    wake: function (transition, kind) {
      if (day.awake) return;
      day.awake = true;
      day.transition = !!transition;
      stage.classList.add('is-awake');
      if (!transition) stage.classList.add('no-transition');
      var snd = window.SleepSound;
      if (snd) {
        if (snd.started()) snd.fadeOut(transition ? 5 : 0.2);
        if (transition) { if (kind === 'alarm') snd.alarm(); else snd.calm(); }
      }
      if (day.onWake) day.onWake(transition);
      render(true);
    }
  };

  var last = -1, firstRender = true;
  function render(force) {
    var minute = minuteNow(), sb = sinceBed(minute);
    var snoozing = !day.awake && day.snoozeUntil > 0;
    // minutes until a snoozed alarm rings again, counted down as it goes
    var snoozeLeft = snoozing ? Math.max(0, Math.ceil((day.snoozeUntil - Date.now()) / msPerMinute())) : 0;
    var key = minute + (day.awake ? 'a' : 's') + snoozeLeft;
    if (key === last && !force) return;
    last = key;
    if (!day.awake) {
      // snoozing: the timer keeps counting, the line counts down to the next alarm, and the
      // Wakeup card shows when that is
      var slept = snoozing ? sb : Math.min(sb, NIGHT);
      els.slept.textContent = duration(slept);
      // the clock shows the same moment the timer does (in ?demo and ?now previews too)
      els.clock.textContent = clock12(minute);
      els.left.textContent = remaining(snoozing ? snoozeLeft : NIGHT - slept);
      els.wakeup.textContent = clock12(snoozing ? (minute + snoozeLeft) % DAY : WAKE);
      // the alarm: morning (with the sunrise, unless the page opened already past it)
      if (snoozing && Date.now() >= day.snoozeUntil) { day.snoozeUntil = 0; day.wake(true, 'alarm'); return; }
      if (sb >= NIGHT && !snoozing) { day.wake(!firstRender, 'alarm'); firstRender = false; return; }
    } else {
      els.wakeTime.textContent = clock12(minute);
      els.wakeNote.textContent = relative(sb > NIGHT + MORNING ? 0 : sb - NIGHT);
    }
    firstRender = false;
  }

  els.bedtime.textContent = clock12(BED);
  els.wakeup.textContent = clock12(WAKE);
  render();

  // one clock for both screens: it's checked every second, and anything showing the time
  // (the sleep screen's corner clock, timer and countdown, the wake screen's time and line) changes
  // the moment the minute does
  if (demoSpeed) setInterval(render, 50);
  else if (frozen === null) setInterval(render, 1000);

  // waking up early: the Wakeup card asks "Wake up now" on a first tap, and wakes on a second
  var wakeButton = document.getElementById('wakeButton'), askTimer = 0;
  if (wakeButton) {
    wakeButton.addEventListener('click', function () {
      if (day.awake) return;
      if (!wakeButton.classList.contains('is-asking')) {
        wakeButton.classList.add('is-asking');
        wakeButton.setAttribute('aria-label', 'Wake up now');
        clearTimeout(askTimer);
        askTimer = setTimeout(function () {
          wakeButton.classList.remove('is-asking');
          wakeButton.setAttribute('aria-label', 'Wakeup ' + clock12(WAKE) + '. Tap to wake up now');
        }, 4000);
      } else {
        clearTimeout(askTimer);
        wakeButton.classList.remove('is-asking');
        day.wake(true, 'early');
      }
    });
  }
  // snooze: the wake screen's card sends it back to sleep, with the alarm again in five minutes
  var snoozeButton = document.getElementById('snoozeButton');
  if (snoozeButton) snoozeButton.addEventListener('click', function () { day.snooze(); });

  // any tap opens the sound (so the alarm can play later), and silences a ringing alarm
  stage.addEventListener('pointerdown', function () {
    if (!window.SleepSound) return;
    window.SleepSound.unlock();
    if (window.SleepSound.alarmRinging()) window.SleepSound.stopAlarm(1.2);
  });

  // previews: ?wake=5 runs the sunrise 5 seconds after opening; W runs it now (early), A runs it as
  // the alarm, S snoozes
  if (params.has('wake')) setTimeout(function () { day.wake(true, 'early'); }, (+params.get('wake') || 3) * 1000);
  addEventListener('keydown', function (e) {
    if (e.key === 'w' || e.key === 'W') day.wake(true, 'early');
    // A: as if the alarm time had arrived (the alarm sounds)
    if (e.key === 'a' || e.key === 'A') day.wake(true, 'alarm');
    if (e.key === 's' || e.key === 'S') day.snooze();
  });

  /* ---------- fullscreen ---------- */

  function toggleFullscreen() {
    var doc = document, el = doc.documentElement;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
    } else {
      var req = el.requestFullscreen || el.webkitRequestFullscreen;
      var p = req && req.call(el);
      if (p && p.catch) p.catch(function () {});
    }
  }
  stage.addEventListener('dblclick', toggleFullscreen);

  // on a phone in the browser (not opened from the Home Screen), the first tap goes full screen and
  // holds landscape, where the browser allows it (Android); iPhone browsers don't, so there the
  // Home Screen app is the way to lose the browser's bars
  var standalone = (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) || navigator.standalone;
  var coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  if (coarse && !standalone) {
    addEventListener('pointerdown', function first() {
      removeEventListener('pointerdown', first);
      var el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req || document.fullscreenElement) return;
      var p = req.call(el, { navigationUI: 'hide' });
      if (p && p.then) p.then(function () {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
      }).catch(function () {});
    });
  }

  /* ---------- comp overlay ---------- */

  var overlayModes = [null, 'half', 'diff'];
  var overlayMode = params.has('overlay') ? (params.get('overlay') === 'diff' ? 'diff' : 'half') : null;
  function applyOverlay() {
    els.overlay.hidden = !overlayMode;
    els.overlay.dataset.mode = overlayMode || '';
  }
  applyOverlay();

  addEventListener('keydown', function (e) {
    if (e.key === 'f' || e.key === 'F') toggleFullscreen();
    if (e.key === 'o' || e.key === 'O') {
      overlayMode = overlayModes[(overlayModes.indexOf(overlayMode) + 1) % overlayModes.length];
      applyOverlay();
    }
  });
})();

/* ---------- the rain sound ---------- */
(function () {
  'use strict';
  var toggle = document.getElementById('soundToggle');
  if (!window.SleepSound || !toggle) return;

  // the toggle starts Off (browsers only allow sound after a tap) and turns the rain on and off
  function set(on) {
    if (on && !window.SleepSound.started()) window.SleepSound.start();
    else if (window.SleepSound.started()) window.SleepSound.setMuted(!on);
    toggle.setAttribute('aria-checked', String(on));
  }
  toggle.addEventListener('click', function () { set(toggle.getAttribute('aria-checked') !== 'true'); });
  addEventListener('keydown', function (e) {
    if (e.key === 'm' || e.key === 'M') set(toggle.getAttribute('aria-checked') !== 'true');
  });
})();

/* ---------- the rain on the window ---------- */
(function () {
  'use strict';
  var stage = document.getElementById('stage');
  // the moon version moves the readout, so it is marked before anything else, WebGL or not
  // the night's arc is the moon (the comp's arc flipped, round side down); window.SLEEP_ARC = 'arc'
  // brings back the comp's original arc, round side up, if it's ever wanted again
  var ARC = window.SLEEP_ARC || 'moon';
  stage.classList.toggle('is-moon', ARC === 'moon');

  // opening: lift the black curtain once the scene is ready (and, whatever happens, within 5 s)
  var opened = false;
  function open() { if (opened) return; opened = true; stage.classList.add('is-ready'); }
  setTimeout(open, 5000);
  // without WebGL: the still window and the comp's arc image, straight away
  function still() { stage.classList.remove('has-glass'); stage.classList.add('no-glass'); open(); }

  if (!window.SleepGlass) { still(); return; }
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  // the sunrise footage (the wake comp's, cropped to its framing): only ever drawn by the glass
  var video = document.createElement('video');
  video.muted = true; video.defaultMuted = true; video.loop = true; video.playsInline = true;
  // nothing loads at night: the footage starts loading only when it's time to wake
  video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.preload = 'none';
  video.setAttribute('aria-hidden', 'true');
  // kept in the page (some browsers only decode videos that are) but out of sight and out of the way
  video.style.cssText = 'position:absolute;left:-10px;top:-10px;width:1px;height:1px;opacity:0;pointer-events:none;';
  [['assets/sunrise.mp4', 'video/mp4'], ['assets/sunrise.webm', 'video/webm']].forEach(function (src) {
    var el = document.createElement('source'); el.src = src[0]; el.type = src[1]; video.appendChild(el);
  });
  document.body.appendChild(video);

  var glass = window.SleepGlass.create({
    width: 874, height: 402,
    video: video,
    arc: ARC,
    // the night arc's look: 'moon', or 'rainbow' (window.SLEEP_RIM, or ?rim=rainbow) for the lens rainbow
    rim: window.SLEEP_RIM || new URLSearchParams(location.search).get('rim') || undefined,
    onFail: still
  });
  if (!glass) { still(); return; }          // no WebGL: the still window stays
  // above the still window and its dimming layer: the glass does its own dimming
  stage.insertBefore(glass.canvas, stage.querySelector('.scrim').nextSibling);
  window.sleepGlass = glass;

  function scale() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--s')) || 1; }

  // the calm patch: everything the readout and the cards cover, in stage pixels
  function measureCalm() {
    var s = scale(), base = stage.getBoundingClientRect(), box = [1e9, 1e9, -1e9, -1e9];
    function grow(r) {
      box[0] = Math.min(box[0], (r.left - base.left) / s); box[1] = Math.min(box[1], (r.top - base.top) / s);
      box[2] = Math.max(box[2], (r.right - base.left) / s); box[3] = Math.max(box[3], (r.bottom - base.top) / s);
    }
    ['youSlept', 'slept', 'left'].forEach(function (id) {
      var rg = document.createRange(); rg.selectNodeContents(document.getElementById(id));
      grow(rg.getBoundingClientRect());
    });
    grow(document.querySelector('.times').getBoundingClientRect());
    glass.setCalm(box);
  }

  glass.resize(scale());
  measureCalm();
  stage.classList.add('has-glass');
  // the first frame is drawn: let it reach the screen, then fade the scene in
  requestAnimationFrame(function () { requestAnimationFrame(open); });
  addEventListener('resize', function () { glass.resize(scale()); measureCalm(); });
  setInterval(measureCalm, 60000);          // the readout changes width once a minute

  var upright = window.matchMedia && matchMedia('(orientation: portrait) and (pointer: coarse)');
  function run() {
    // paused while hidden, held upright (the turn screen covers it), or with reduced motion
    if (document.hidden || (reduce && reduce.matches) || (upright && upright.matches)) glass.stop(); else glass.start();
    if (window.SleepDay.awake) {
      if (document.hidden || (reduce && reduce.matches)) video.pause();
      else { var pl = video.play(); if (pl && pl.catch) pl.catch(function () {}); }
    }
  }

  // morning: the sunrise starts from the beginning of the footage as the transition begins
  function wake(transition) {
    var still = reduce && reduce.matches, begun = false;
    function begin() {
      if (begun || !window.SleepDay.awake) return;
      begun = true;
      try { video.currentTime = still ? 4 : 0; } catch (e) { /* not seekable yet */ }
      if (!still) { var pl = video.play(); if (pl && pl.catch) pl.catch(function () {}); }
      glass.wake(transition && !still ? 9000 : 0);
    }
    // the sunrise starts once the footage has its first frame (so it never rises into black),
    // or after two seconds whatever happens
    if (video.readyState >= 2) begin();
    else {
      video.preload = 'auto';
      video.addEventListener('loadeddata', begin, { once: true });
      video.load();
      setTimeout(begin, 2000);
    }
    // a still screen still needs the footage's first frame once it arrives
    video.addEventListener('loadeddata', function () { glass.redraw(); }, { once: true });
    video.addEventListener('seeked', function () { glass.redraw(); }, { once: true });
  }
  window.SleepDay.onWake = wake;
  window.SleepDay.onSleep = function () {
    var still = reduce && reduce.matches;
    glass.sleep(still ? 0 : 9000);
    // the footage stops once the night has taken over again
    setTimeout(function () { if (!window.SleepDay.awake) video.pause(); }, still ? 0 : 9500);
  };
  if (window.SleepDay.awake) wake(false);
  document.addEventListener('visibilitychange', run);
  if (upright && upright.addEventListener) upright.addEventListener('change', run);
  if (reduce && reduce.addEventListener) reduce.addEventListener('change', run);
  run();
})();
