// The left and right arrow keys open a post's previous and next posts, the pager's links in
// _layouts/post.html (rel="prev" and rel="next"). See DECISIONS.md, "Arrow keys move between posts".
//
// The keys are left alone when they move something else: the caret in the comment form or any other
// field, a menu, tabs or a dialog (the Office Assistant's), a video player (_includes/video.html),
// an open album (_includes/album.html), or a box that scrolls sideways, such as a wide code block or table. With Alt, Ctrl, Shift or Meta they keep the browser's meaning (Alt+Left
// is Back).
//
// Chrome and Edge prerender both posts as the page loads (_includes/speculation-rules.html), so the
// key shows them at once. Other browsers ignore those rules; for them the posts' HTML is prefetched
// here instead.
(function () {
  'use strict';

  var links = {
    ArrowLeft: document.querySelector('a[rel~="prev"]'),
    ArrowRight: document.querySelector('a[rel~="next"]')
  };
  if (!links.ArrowLeft && !links.ArrowRight) return;

  var busy = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), ' +
    '[role="dialog"], [role="menu"], [role="menubar"], [role="tablist"], [role="listbox"], ' +
    '[role="slider"], [role="radiogroup"], [role="grid"], [role="tree"], audio, video, video-player, dialog';

  function scrollsSideways(element) {
    for (; element && element !== document.body && element !== document.documentElement;
         element = element.parentElement) {
      var overflow = getComputedStyle(element).overflowX;
      if ((overflow === 'auto' || overflow === 'scroll') && element.scrollWidth > element.clientWidth) {
        return true;
      }
    }
    return false;
  }

  document.addEventListener('keydown', function (event) {
    var link = links[event.key];
    if (!link || event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    var target = event.target;
    if (target.closest && (target.closest(busy) || scrollsSideways(target))) return;
    event.preventDefault();
    location.href = link.href;
  });

  var speculates = window.HTMLScriptElement && HTMLScriptElement.supports &&
    HTMLScriptElement.supports('speculationrules');
  if (!speculates) {
    [links.ArrowLeft, links.ArrowRight].forEach(function (link) {
      if (!link) return;
      var prefetch = document.createElement('link');
      prefetch.rel = 'prefetch';
      prefetch.href = link.href;
      document.head.appendChild(prefetch);
    });
  }
})();
