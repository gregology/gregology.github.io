// Streams the videos from _includes/video_player.html at the size the connection and screen allow
// (HLS). Each <video> starts on its 720p copy, which plays without this script. Safari, and every
// browser on iPhone and iPad, plays the HLS playlist itself, so it just gets the playlist. Other
// browsers need hls.js, 120 KB, which loads only when someone starts a video: from pointing at
// one, so it's usually there by the time they press play. See DECISIONS.md, "Videos are hosted
// on R2, not YouTube".
(function () {
  'use strict';

  var videos = document.querySelectorAll('video[data-hls]');
  if (!videos.length) return;

  var HLS_SCRIPT = '/js/hls.light.min.js';
  var apple = /^Apple/.test(navigator.vendor || '');
  var mediaSource = window.MediaSource || window.ManagedMediaSource;
  var loading = null;

  function loadHls() {
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var script = document.createElement('script');
        script.src = HLS_SCRIPT;
        script.onload = function () { window.Hls && window.Hls.isSupported() ? resolve(window.Hls) : reject(); };
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }
    return loading;
  }

  function useNativeHls(video) {
    var source = video.querySelector('source');
    if (source) source.remove();
    video.src = video.getAttribute('data-hls');
  }

  function useHlsJs(video) {
    var started = false;

    function warm() { loadHls().catch(function () {}); }
    video.addEventListener('pointerenter', warm, { once: true });
    video.addEventListener('focus', warm, { once: true });
    video.addEventListener('touchstart', warm, { once: true, passive: true });

    video.addEventListener('play', function () {
      if (started) return;
      started = true;
      // Hold the 720p copy while hls.js arrives, then carry on from the same moment
      video.pause();
      var at = video.currentTime;
      loadHls().then(function (Hls) {
        var hls = new Hls({ capLevelToPlayerSize: true, startPosition: at });
        hls.on(Hls.Events.ERROR, function (event, data) {
          // Back to the 720p copy rather than a broken player
          if (data.fatal) { hls.destroy(); video.src = video.querySelector('source').src; video.play().catch(function () {}); }
        });
        hls.loadSource(video.getAttribute('data-hls'));
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, function () { video.play().catch(function () {}); });
      }, function () {
        video.play().catch(function () {});
      });
    });
  }

  for (var i = 0; i < videos.length; i++) {
    var video = videos[i];
    if (apple && video.canPlayType('application/vnd.apple.mpegurl')) useNativeHls(video);
    else if (mediaSource) useHlsJs(video);
    // Otherwise the 720p copy it started with
  }
})();
