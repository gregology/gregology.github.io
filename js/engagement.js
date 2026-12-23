// Tells the visit recorder (gregology/stat) how a page was read: for how long, how far down, and
// how the reader moved. See DECISIONS.md, "Page views are recorded by our own service".
//
// _includes/stat.html sends the page view and sets window.stat, whose send() adds the view's id.
// Totals so far are sent each time the page is hidden, which is the last moment a phone promises
// a script, and once at CHECKPOINT in case even that doesn't come. The last ones sent are the
// largest. Nothing records which keys are pressed, or where the mouse went.
(function () {
  'use strict';
  if (!window.stat) return;

  var CHECKPOINT = 15000; // ms on screen
  var ACTIVE_FOR = 30000; // a reader counts as active this long after they last did something
  var PAUSE = 300;        // a mouse still for this long has paused
  var SAMPLE = 50;        // ms between the mouse positions compared
  var MOST_SENDS = 20;    // for each view, however often its tab is switched

  var view, timer;

  function now() { return performance.now(); }

  function start() {
    view = {
      sends: 0, sentAt: -1, visible: 0, shownAt: null, active: 0, activeFrom: null, first: null, scroll: 0,
      counts: { scrolls: 0, wheels: 0, touches: 0, clicks: 0, taps: 0, links: 0, keys: 0 },
      mouse: { moves: 0, distance: 0, net: 0, pauses: 0, speeds: 0, mean: 0, spread: 0, at: null, from: null }
    };
    if (!document.hidden) show();
  }

  function visibleFor() { return view.visible + (view.shownAt === null ? 0 : now() - view.shownAt); }

  function show() {
    if (view.shownAt !== null) return;
    view.shownAt = now();
    clearTimeout(timer);
    if (!view.sends) timer = setTimeout(function () { send('checkpoint'); }, Math.max(0, CHECKPOINT - view.visible));
  }

  function hide() {
    if (view.shownAt === null) return;
    measureScroll();
    addActive();
    view.activeFrom = null;
    endStroke();
    view.mouse.at = null;
    view.visible = visibleFor();
    view.shownAt = null;
    clearTimeout(timer);
    send('hidden');
  }

  // Counts the time since the reader last did something, up to ACTIVE_FOR
  function addActive() {
    if (view.activeFrom === null) return;
    view.active += Math.min(now() - view.activeFrom, ACTIVE_FOR);
    view.activeFrom = now();
  }

  function act(input) {
    if (view.shownAt === null) return;
    addActive();
    view.activeFrom = now();
    if (input && view.first === null) view.first = visibleFor();
  }

  // The part of the page that's read: the post or page, without the comments and the footer
  function article() {
    var main = document.querySelector('[role="main"]');
    if (!main) return null;
    var comments = main.querySelector('#comments');
    var box = main.getBoundingClientRect();
    var bottom = comments ? comments.getBoundingClientRect().top : box.bottom;
    return bottom > box.top ? { top: box.top, height: bottom - box.top } : null;
  }

  function measureScroll() {
    var box = article();
    if (!box) return;
    view.scroll = Math.max(view.scroll, Math.min(100, (innerHeight - box.top) / box.height * 100));
  }

  // The mouse. Its path is cut into strokes at each pause. A person's strokes curve and change
  // speed; a script's are straight and even, or it clicks without moving at all.
  function endStroke() {
    var mouse = view.mouse;
    if (mouse.from && mouse.at) mouse.net += Math.hypot(mouse.at.x - mouse.from.x, mouse.at.y - mouse.from.y);
    mouse.from = null;
  }

  function moveMouse(event) {
    var mouse = view.mouse, last = mouse.at, time = now();
    var here = { x: event.clientX, y: event.clientY, time: time };
    if (!last) { mouse.at = mouse.from = here; return; }
    // Browsers also report a move when the page moves under a still mouse
    if (here.x === last.x && here.y === last.y) return;
    mouse.moves++;
    act(true);
    var gap = time - last.time;
    if (gap < SAMPLE) return;
    if (gap >= PAUSE) {
      endStroke();
      mouse.pauses++;
      mouse.at = mouse.from = here;
      return;
    }
    var distance = Math.hypot(here.x - last.x, here.y - last.y), speed = distance / gap;
    mouse.distance += distance;
    // Welford's running mean and variance
    mouse.speeds++;
    var change = speed - mouse.mean;
    mouse.mean += change / mouse.speeds;
    mouse.spread += change * (speed - mouse.mean);
    mouse.at = here;
  }

  function mouseSummary() {
    var mouse = view.mouse;
    var net = mouse.net + (mouse.from && mouse.at ? Math.hypot(mouse.at.x - mouse.from.x, mouse.at.y - mouse.from.y) : 0);
    return {
      moves: mouse.moves,
      distance: Math.round(mouse.distance),
      pauses: mouse.pauses,
      // 1 is a perfectly straight line
      straightness: mouse.distance ? round(net / mouse.distance, 3) : null,
      // The standard deviation of its speed over the mean. 0 is a perfectly even speed
      speed_variation: mouse.speeds > 1 && mouse.mean ? round(Math.sqrt(mouse.spread / mouse.speeds) / mouse.mean, 3) : null
    };
  }

  function round(value, places) { return Number(value.toFixed(places)); }

  function send(reason) {
    var visible = visibleFor();
    if (view.sends >= MOST_SENDS || visible === view.sentAt) return;
    measureScroll();
    addActive();
    var box = article();
    view.sends++;
    view.sentAt = visible;
    window.stat.send('engagement', Object.assign({
      n: view.sends,
      reason: reason,
      visible_s: round(visible / 1000, 1),
      active_s: round(view.active / 1000, 1),
      first_input_s: view.first === null ? null : round(view.first / 1000, 1),
      scroll_pct: box ? Math.max(0, Math.round(view.scroll)) : null,
      // The article's length, in screens. 100% of a short page takes no scrolling
      screens: box ? round(box.height / innerHeight, 1) : null,
      mouse: mouseSummary()
    }, view.counts));
  }

  function on(name, handler) {
    // Captured, so a script that stops an event doesn't hide it. Passive, so scrolling never waits
    addEventListener(name, function (event) {
      if (view && event.isTrusted) handler(event);
    }, { capture: true, passive: true });
  }

  function count(name) { return function () { view.counts[name]++; act(true); }; }

  var pointer, measuring;
  on('scroll', function (event) {
    if (event.target !== document) return;
    view.counts.scrolls++;
    act(false);
    if (measuring) return;
    measuring = true;
    requestAnimationFrame(function () { measuring = false; measureScroll(); });
  });
  on('wheel', count('wheels'));
  on('pointermove', function (event) { if (event.pointerType === 'mouse') moveMouse(event); });
  on('pointerdown', function (event) {
    pointer = event.pointerType;
    if (pointer === 'touch') view.counts.touches++;
    act(true);
  });
  on('click', function (event) {
    // Pressing Enter on a link or button is a click with no detail
    if (event.detail) view.counts[pointer === 'touch' ? 'taps' : 'clicks']++;
    if (event.target.closest && event.target.closest('a[href]')) view.counts.links++;
    act(true);
  });
  on('keydown', function (event) { if (!event.repeat) count('keys')(); });

  document.addEventListener('visibilitychange', function () {
    if (!view) return;
    if (document.hidden) { hide(); } else { show(); }
  });
  addEventListener('pagehide', function () { if (view) hide(); });
  // A page brought back from memory is a new view (stat.html), so it starts again from zero
  addEventListener('pageshow', function (event) { if (event.persisted) start(); });

  if (document.prerendering) {
    document.addEventListener('prerenderingchange', start, { once: true });
  } else {
    start();
  }
})();
