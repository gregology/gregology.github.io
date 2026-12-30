// A video's player. Version 2. Each site serves its own copy of the files in this folder, player/ in
// gregology/media. AGENTS.md there says what goes inside a <video-player>.
//
// Until a video is played it's the poster, a play button and its length. Then it gets its own
// controls: play, a seek bar, volume, time, subtitles (when the video has them), a menu for quality
// and speed, picture-in-picture and fullscreen. They hide while it plays and the pointer is still.
//
// It streams at the size the connection and screen allow (HLS). Safari, and every browser on
// iPhone and iPad, plays the playlist itself. Other browsers need hls.js, 120 KB, which loads
// only when someone points at or touches a video. The fallback copy, one MP4, plays in browsers with
// neither, and wherever the stream fails.
(function () {
  'use strict';

  var HLS_SCRIPT = new URL('hls.light.min.js', document.currentScript.src).href; // Beside this one
  var HIDE_AFTER_MS = 2500;
  var STREAM_WITHIN_MS = 8000; // Without a sign of the stream by then, the fallback copy plays
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var apple = /^Apple/.test(navigator.vendor || '');
  var mediaSource = window.MediaSource || window.ManagedMediaSource;
  var loading = null;

  // Icons drawn on a 24 px grid, filled with currentColor
  var ICONS = {
    play: 'M8 5.6c0-1 1-1.5 1.8-1l9.4 6.4c.7.5.7 1.5 0 2l-9.4 6.4c-.8.5-1.8 0-1.8-1z',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    replay: 'M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
    volume: 'M4 9h3.5L12 5v14l-4.5-4H4zM15 8.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2zM17.5 6a8.5 8.5 0 0 1 0 12l-1.4-1.4a6.5 6.5 0 0 0 0-9.2z',
    muted: 'M4 9h3.5L12 5v14l-4.5-4H4zM15.3 9.7l1.4-1.4 2.3 2.3 2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3-1.4 1.4-2.3-2.3-2.3 2.3-1.4-1.4 2.3-2.3z',
    captions: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm1.5 5.2v3.6c0 .9.7 1.7 1.7 1.7h1.6c.9 0 1.7-.8 1.7-1.7V13H9v.5H7.5v-3H9v.5h1.5v-.8c0-.9-.8-1.7-1.7-1.7H7.2c-1 0-1.7.8-1.7 1.7zm7 0v3.6c0 .9.7 1.7 1.7 1.7h1.6c.9 0 1.7-.8 1.7-1.7V13H16v.5h-1.5v-3H16v.5h1.5v-.8c0-.9-.8-1.7-1.7-1.7h-1.6c-1 0-1.7.8-1.7 1.7z',
    settings: 'M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
    pip: 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2v10h16V7zm7 5h8v4h-8z',
    fullscreen: 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z',
    exitFullscreen: 'M8 4h2v6H4V8h4zm6 0h2v4h4v2h-6zM4 14h6v6H8v-4H4zm10 0h6v2h-4v4h-2z'
  };

  function icon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + ICONS[name] + '"/></svg>';
  }

  function el(tag, className, attributes) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    for (var key in attributes) node.setAttribute(key, attributes[key]);
    return node;
  }

  function button(className, label, iconName) {
    var node = el('button', 'video-player-button ' + className, { type: 'button', 'aria-label': label, title: label });
    node.innerHTML = icon(iconName);
    return node;
  }

  function setIcon(node, name, label) {
    node.innerHTML = icon(name);
    node.setAttribute('aria-label', label);
    node.title = label;
  }

  function clock(seconds) {
    if (!isFinite(seconds)) seconds = 0;
    seconds = Math.floor(seconds);
    var m = Math.floor(seconds / 60);
    var s = seconds % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function loadHls() {
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        if (!mediaSource) return reject();
        var script = document.createElement('script');
        script.src = HLS_SCRIPT;
        script.onload = function () { window.Hls && window.Hls.isSupported() ? resolve(window.Hls) : reject(); };
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    return loading;
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement;
  }

  // iPhones and iPads set the volume with their buttons only: video.volume can't change
  function volumeIsSettable() {
    var probe = document.createElement('video');
    probe.volume = 0.5;
    return probe.volume === 0.5;
  }
  var canSetVolume = volumeIsSettable();

  function setUp(player) {
    var video = player.querySelector('video');
    var start = player.querySelector('.video-player-start');
    var track = video.textTracks && video.textTracks[0];
    var duration = parseFloat(video.getAttribute('data-duration')) || 0;
    var stream = video.getAttribute('data-hls');
    var fallback = video.querySelector('source').src;
    var hls = null;
    var streaming = true; // Until the stream fails
    var overdue = null; // The timer for the stream's first sign of life
    var started = false;
    var hideTimer = null;
    var tappedAwake = false;

    if (apple && video.canPlayType('application/vnd.apple.mpegurl')) video.src = stream;

    // --- The control bar ---
    var bar = el('div', 'video-player-controls');
    var seek = el('input', 'video-player-seek', { type: 'range', min: 0, max: duration, step: 'any', value: 0, 'aria-label': 'Seek' });
    var row = el('div', 'video-player-row');
    var playButton = button('video-player-play', 'Play (k)', 'play');
    var muteButton = button('video-player-mute', 'Mute (m)', 'volume');
    var volume = el('input', 'video-player-volume', { type: 'range', min: 0, max: 1, step: 0.05, value: 1, 'aria-label': 'Volume' });
    var time = el('span', 'video-player-time', { 'aria-live': 'off' });
    var spacer = el('span', 'video-player-spacer');
    var captionsButton = track ? button('video-player-captions', 'Subtitles (c)', 'captions') : null;
    var settingsButton = button('video-player-settings', 'Settings', 'settings');
    var pipButton = document.pictureInPictureEnabled && !video.disablePictureInPicture ? button('video-player-pip', 'Picture in picture', 'pip') : null;
    var fullscreenButton = button('video-player-fullscreen', 'Fullscreen (f)', 'fullscreen');
    var menu = el('div', 'video-player-menu', { role: 'menu', hidden: '' });
    var spinner = el('div', 'video-player-spinner', { 'aria-hidden': 'true' });
    var subtitles = el('div', 'video-player-subtitles', { 'aria-hidden': 'true' });

    row.appendChild(playButton);
    row.appendChild(muteButton);
    if (canSetVolume) row.appendChild(volume);
    row.appendChild(time);
    row.appendChild(spacer);
    if (captionsButton) { captionsButton.setAttribute('aria-pressed', 'false'); row.appendChild(captionsButton); }
    row.appendChild(settingsButton);
    if (pipButton) row.appendChild(pipButton);
    row.appendChild(fullscreenButton);
    bar.appendChild(seek);
    bar.appendChild(row);
    player.appendChild(subtitles);
    player.appendChild(spinner);
    player.appendChild(bar);
    player.appendChild(menu);
    settingsButton.setAttribute('aria-haspopup', 'menu');
    settingsButton.setAttribute('aria-expanded', 'false');

    // --- Streaming ---
    function warm() { if (!video.src) loadHls().catch(function () {}); }
    player.addEventListener('pointerenter', warm, { once: true });
    player.addEventListener('focusin', warm, { once: true });
    player.addEventListener('touchstart', warm, { once: true, passive: true });

    // The big play button shows until it's started
    function setStarted(on) {
      started = on;
      player.classList.toggle('is-started', on);
    }

    function setWaiting(on) {
      spinner.classList.toggle('is-waiting', on);
    }

    function stopTimer() {
      clearTimeout(overdue);
      overdue = null;
    }

    function play() {
      setStarted(true);
      if (video.error) loadFallback(); // Another try, from the same place
      if (!video.readyState) {
        setWaiting(true);
        if (streaming && !overdue && !(hls && hls.levels.length)) overdue = setTimeout(fail, STREAM_WITHIN_MS);
      }
      if (video.src) begin();
      else loadHls().then(attachHls, function () { if (streaming) fail(); });
    }

    function begin() {
      video.play().catch(function (error) {
        // Browsers can refuse to start a video that nobody pressed play on in this page
        if (error.name === 'NotAllowedError') showStart();
      });
    }

    function attachHls(Hls) {
      if (video.src) return;
      hls = new Hls({ capLevelToPlayerSize: true });
      hls.on(Hls.Events.MANIFEST_PARSED, stopTimer);
      hls.on(Hls.Events.ERROR, function (event, data) {
        // hls.js tries again by itself, for up to a minute. That's too long before the first picture.
        if (data.fatal || !video.readyState) fail();
      });
      hls.loadSource(stream);
      hls.attachMedia(video);
      begin();
    }

    // What's playing can't go on, or never came
    function fail() {
      if (!streaming) return showStart();
      var playing = !video.paused || overdue;
      loadFallback();
      if (!playing) return;
      setWaiting(true);
      begin();
    }

    function loadFallback() {
      var at = video.currentTime;
      stopTimer();
      streaming = false;
      if (hls) hls.destroy();
      hls = null;
      video.src = fallback;
      video.currentTime = at;
    }

    function showStart() {
      stopTimer();
      setWaiting(false);
      video.pause();
      setStarted(false);
      start.focus({ preventScroll: true });
    }

    video.addEventListener('loadedmetadata', stopTimer);
    video.addEventListener('pause', stopTimer);
    video.addEventListener('error', fail);

    function togglePlay() {
      if (video.paused || video.ended) play();
      else video.pause();
    }

    start.addEventListener('click', function (event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      play();
      playButton.focus({ preventScroll: true });
    });
    // The player takes focus, so its keys work after a click; a tap on a phone first shows the controls
    player.setAttribute('tabindex', '-1');
    video.addEventListener('pointerdown', function (event) { tappedAwake = event.pointerType !== 'mouse' && !player.classList.contains('is-awake'); });
    video.addEventListener('click', function () {
      if (!player.contains(document.activeElement)) player.focus({ preventScroll: true });
      if (!started) return;
      if (tappedAwake && !video.paused) wake();
      else togglePlay();
    });
    video.addEventListener('dblclick', toggleFullscreen);
    playButton.addEventListener('click', togglePlay);

    // --- Showing and hiding the controls ---
    // Controls stay while it's paused, the menu is open or a keyboard user is in them
    function wake() {
      player.classList.add('is-awake');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        if (!video.paused && menu.hidden && !player.querySelector(':focus-visible')) player.classList.remove('is-awake');
      }, HIDE_AFTER_MS);
    }
    player.addEventListener('pointermove', wake);
    player.addEventListener('pointerdown', wake);
    player.addEventListener('focusin', wake);
    // A mouse leaving hides them at once. A finger "leaves" every time it lifts, before its tap
    // counts, so for touch they stay until the timer.
    player.addEventListener('pointerleave', function (event) {
      if (event.pointerType === 'mouse' && !video.paused && menu.hidden) player.classList.remove('is-awake');
    });

    // --- Playback state ---
    function showTime() {
      var total = video.duration || duration;
      time.textContent = clock(video.currentTime) + ' / ' + clock(total);
      if (document.activeElement !== seek) seek.value = video.currentTime;
      seek.max = total;
      var played = total ? video.currentTime / total * 100 : 0;
      var buffered = 0;
      for (var i = 0; i < video.buffered.length; i++) {
        if (video.buffered.start(i) <= video.currentTime) buffered = video.buffered.end(i);
      }
      seek.style.setProperty('--played', played + '%');
      seek.style.setProperty('--buffered', (total ? buffered / total * 100 : 0) + '%');
    }
    video.addEventListener('timeupdate', showTime);
    video.addEventListener('progress', showTime);
    video.addEventListener('loadedmetadata', showTime);
    video.addEventListener('durationchange', showTime);
    showTime();

    video.addEventListener('play', function () {
      setStarted(true);
      setIcon(playButton, 'pause', 'Pause (k)');
      player.classList.add('is-playing');
      wake();
    });
    video.addEventListener('pause', function () {
      setIcon(playButton, 'play', 'Play (k)');
      player.classList.remove('is-playing');
      player.classList.add('is-awake');
    });
    video.addEventListener('ended', function () { setIcon(playButton, 'replay', 'Play again (k)'); });
    video.addEventListener('waiting', function () { setWaiting(true); });
    ['playing', 'canplay', 'pause'].forEach(function (name) {
      video.addEventListener(name, function () { setWaiting(false); });
    });

    seek.addEventListener('input', function () {
      video.currentTime = parseFloat(seek.value);
      showTime();
    });

    // --- Volume ---
    function showVolume() {
      var silent = video.muted || video.volume === 0;
      setIcon(muteButton, silent ? 'muted' : 'volume', silent ? 'Unmute (m)' : 'Mute (m)');
      volume.value = video.muted ? 0 : video.volume;
      volume.style.setProperty('--played', (video.muted ? 0 : video.volume * 100) + '%');
    }
    muteButton.addEventListener('click', function () {
      if (video.muted || video.volume === 0) { video.muted = false; if (video.volume === 0) video.volume = 1; }
      else video.muted = true;
    });
    volume.addEventListener('input', function () {
      video.volume = parseFloat(volume.value);
      video.muted = video.volume === 0;
    });
    video.addEventListener('volumechange', showVolume);
    showVolume();

    // --- Subtitles ---
    // Drawn here rather than by the browser, which would put them behind the controls
    var showing = false;

    function showSubtitles() {
      subtitles.textContent = '';
      for (var i = 0; showing && track.activeCues && i < track.activeCues.length; i++) {
        subtitles.appendChild(el('div', 'video-player-subtitle')).appendChild(track.activeCues[i].getCueAsHTML());
      }
    }

    function toggleCaptions() {
      showing = !showing;
      captionsButton.setAttribute('aria-pressed', String(showing));
      captionsButton.classList.toggle('is-on', showing);
      showSubtitles();
    }

    if (track) {
      track.mode = 'hidden';
      track.addEventListener('cuechange', showSubtitles);
      captionsButton.addEventListener('click', toggleCaptions);
      // Picture-in-picture and an iPhone's fullscreen have only the video, so there the browser draws them
      ['enterpictureinpicture', 'webkitbeginfullscreen'].forEach(function (name) {
        video.addEventListener(name, function () { track.mode = showing ? 'showing' : 'hidden'; });
      });
      ['leavepictureinpicture', 'webkitendfullscreen'].forEach(function (name) {
        video.addEventListener(name, function () { track.mode = 'hidden'; });
      });
    }

    // --- Settings: quality and speed ---
    function menuItem(label, checked, choose) {
      var item = el('button', 'video-player-menu-item', { type: 'button', role: 'menuitemradio', 'aria-checked': String(checked) });
      item.textContent = label;
      item.addEventListener('click', function () { choose(); closeMenu(); settingsButton.focus(); });
      return item;
    }

    function menuGroup(heading) {
      var group = el('div', 'video-player-menu-group', { role: 'group', 'aria-label': heading });
      group.appendChild(el('div', 'video-player-menu-heading', { 'aria-hidden': 'true' })).textContent = heading;
      menu.appendChild(group);
      return group;
    }

    function buildMenu() {
      menu.innerHTML = '';
      if (hls && hls.levels && hls.levels.length > 1) {
        var quality = menuGroup('Quality');
        var auto = hls.autoLevelEnabled;
        var playing = hls.levels[hls.currentLevel];
        quality.appendChild(menuItem('Auto' + (auto && playing ? ' (' + playing.height + 'p)' : ''), auto, function () { hls.currentLevel = -1; }));
        hls.levels.map(function (level, index) { return { level: level, index: index }; })
          .sort(function (a, b) { return b.level.height - a.level.height; })
          .forEach(function (entry) {
            quality.appendChild(menuItem(entry.level.height + 'p', !auto && hls.currentLevel === entry.index, function () { hls.currentLevel = entry.index; }));
          });
      }
      var speed = menuGroup('Speed');
      SPEEDS.forEach(function (rate) {
        speed.appendChild(menuItem(rate === 1 ? 'Normal' : rate + '×', video.playbackRate === rate, function () { video.playbackRate = rate; }));
      });
    }

    function openMenu() {
      buildMenu();
      menu.hidden = false;
      settingsButton.setAttribute('aria-expanded', 'true');
      var checked = menu.querySelector('[aria-checked="true"]');
      (checked || menu.querySelector('button')).focus();
    }

    function closeMenu() {
      menu.hidden = true;
      settingsButton.setAttribute('aria-expanded', 'false');
      wake();
    }

    settingsButton.addEventListener('click', function () { menu.hidden ? openMenu() : closeMenu(); });
    document.addEventListener('pointerdown', function (event) {
      if (!menu.hidden && !menu.contains(event.target) && !settingsButton.contains(event.target)) closeMenu();
    });
    menu.addEventListener('keydown', function (event) {
      var items = Array.prototype.slice.call(menu.querySelectorAll('button'));
      var index = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        var next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
        settingsButton.focus();
      }
    });

    // --- Picture-in-picture and fullscreen ---
    if (pipButton) {
      pipButton.addEventListener('click', function () {
        if (document.pictureInPictureElement === video) document.exitPictureInPicture();
        else video.requestPictureInPicture().catch(function () {});
      });
    }

    function toggleFullscreen() {
      if (fullscreenElement()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else if (player.requestFullscreen || player.webkitRequestFullscreen) {
        (player.requestFullscreen || player.webkitRequestFullscreen).call(player);
      } else if (video.webkitEnterFullscreen) {
        // iPhone: only the video itself can go fullscreen, in Safari's own player
        video.webkitEnterFullscreen();
      }
    }
    fullscreenButton.addEventListener('click', toggleFullscreen);
    function showFullscreen() {
      var on = fullscreenElement() === player;
      player.classList.toggle('is-fullscreen', on);
      setIcon(fullscreenButton, on ? 'exitFullscreen' : 'fullscreen', on ? 'Exit fullscreen (f)' : 'Fullscreen (f)');
    }
    document.addEventListener('fullscreenchange', showFullscreen);
    document.addEventListener('webkitfullscreenchange', showFullscreen);

    // --- Keyboard, while focus is in the player ---
    player.addEventListener('keydown', function (event) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      var key = event.key.toLowerCase();
      var target = event.target;
      // Space and Enter press a focused button or link, and arrows move a focused slider or menu
      var pressable = target.tagName === 'BUTTON' || target.tagName === 'A';
      var moves = target.type === 'range' || menu.contains(target);
      if (key === 'k' || (key === ' ' && !pressable)) togglePlay();
      else if (key === 'm') muteButton.click();
      else if (key === 'f') toggleFullscreen();
      else if (key === 'c' && track) toggleCaptions();
      else if ((key === 'arrowleft' || key === 'arrowright') && !moves && started) {
        var total = video.duration || duration;
        video.currentTime = Math.max(0, Math.min(total, video.currentTime + (key === 'arrowleft' ? -5 : 5)));
      } else return;
      event.preventDefault();
      wake();
    });

    return play;
  }

  // One that's added to the page later works too
  customElements.define('video-player', class extends HTMLElement {
    connectedCallback() {
      if (!this.play) this.play = setUp(this); // For the page's own scripts
    }
  });
})();
