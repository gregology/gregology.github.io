// Comments (_includes/comments.html). The comments that existed when the site was deployed are
// in the page. Once the page has loaded and the browser is idle, this asks the comments
// service (gregology/gregology_api) for any posted since, which for most pages is none (204).
// It also shows the comment form. If the service can't be reached, readers see the comments
// from the deploy and no error.

(function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  // Written out in full so the build's unused-CSS step (_tools/reduce) keeps their rules
  var DEPTH_CLASSES = ['comment-depth-0', 'comment-depth-1', 'comment-depth-2', 'comment-depth-3'];
  // The tags _plugins/archived_comments.rb keeps. The service sanitises too; this is in case
  // it's ever compromised, since its HTML goes into this page.
  var LABEL_CLASSES = { owner: 'comment-label-owner', caution: 'comment-label-caution' };
  var ALLOWED = ['P', 'BR', 'A', 'IMG', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'BLOCKQUOTE',
    'CODE', 'PRE', 'UL', 'OL', 'LI'];
  var DROPPED = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH',
    'NOSCRIPT', 'FORM', 'LINK', 'META', 'BASE', 'TITLE', 'HEAD'];
  var IMAGE_SRC = /^\/img\/comments\/[\w-]+\.(png|jpe?g|gif|webp)$/;

  var section = document.getElementById('comments');
  if (!section || !section.dataset.api) { return; }
  var url = section.dataset.api.replace(/\/$/, '') + '/v1/threads' + section.dataset.thread;
  var list = section.querySelector('.comment-list');
  var heading = section.querySelector('.comments-heading');
  var form = section.querySelector('.comment-form');

  function depthOf(item) {
    var match = item.className.match(/comment-depth-(\d)/);
    return match ? Number(match[1]) : 0;
  }

  function sanitize(html) {
    var doc = new DOMParser().parseFromString('<body>' + html, 'text/html');
    clean(doc.body);
    var fragment = document.createDocumentFragment();
    while (doc.body.firstChild) { fragment.appendChild(document.adoptNode(doc.body.firstChild)); }
    return fragment;
  }

  function clean(node) {
    Array.prototype.slice.call(node.childNodes).forEach(function (child) {
      if (child.nodeType === Node.TEXT_NODE) { return; }
      if (child.nodeType !== Node.ELEMENT_NODE || DROPPED.indexOf(child.tagName) !== -1) {
        child.remove();
        return;
      }
      clean(child);
      var href = (child.getAttribute('href') || '').trim();
      var src = (child.getAttribute('src') || '').trim();
      while (child.attributes.length) { child.removeAttribute(child.attributes[0].name); }
      if (ALLOWED.indexOf(child.tagName) === -1) {
        child.replaceWith.apply(child, Array.prototype.slice.call(child.childNodes));
      } else if (child.tagName === 'A') {
        if (/^(https?:|mailto:)/i.test(href)) {
          child.setAttribute('href', href);
          child.setAttribute('rel', 'nofollow ugc noopener');
        } else {
          child.replaceWith.apply(child, Array.prototype.slice.call(child.childNodes));
        }
      } else if (child.tagName === 'IMG') {
        if (!IMAGE_SRC.test(src)) { child.remove(); return; }
        child.setAttribute('src', src);
        child.setAttribute('alt', 'Image posted with the comment');
        child.setAttribute('loading', 'lazy');
      }
    });
  }

  function element(tag, className, text) {
    var el = document.createElement(tag);
    if (className) { el.className = className; }
    if (text) { el.textContent = text; }
    return el;
  }

  function formatDate(iso) {
    var date = new Date(iso);
    return date.getUTCDate() + ' ' + MONTHS[date.getUTCMonth()] + ' ' + date.getUTCFullYear();
  }

  // The labels beside a name, such as "site owner", replacing any already there
  function setLabels(meta, labels) {
    meta.querySelectorAll('.comment-label').forEach(function (label) { label.remove(); });
    var last = meta.querySelector('.comment-author');
    (labels || []).forEach(function (label) {
      var style = LABEL_CLASSES[label.style];
      var el = element('span', 'comment-label' + (style ? ' ' + style : ''), label.text);
      last.after(' ', el);
      last = el;
    });
  }

  function render(comment, depth) {
    var item = element('li', 'comment ' + DEPTH_CLASSES[depth] +
      (comment.owner === true ? ' comment-by-owner' : ''));
    item.id = 'comment-' + comment.id;
    var meta = element('p', 'comment-meta');
    meta.appendChild(element('span', 'comment-author', comment.author));
    setLabels(meta, comment.labels);
    meta.appendChild(document.createTextNode(' '));
    var link = element('a', 'comment-date');
    link.href = '#comment-' + comment.id;
    var time = element('time', '', formatDate(comment.created_at));
    time.setAttribute('datetime', comment.created_at);
    link.appendChild(time);
    meta.appendChild(link);
    item.appendChild(meta);
    var body = element('div', 'comment-body');
    body.appendChild(sanitize(comment.message_html));
    item.appendChild(body);
    addReplyButton(item);
    return item;
  }

  // A reply goes after its parent and the parent's replies, one level deeper
  function insert(comment) {
    var parent = comment.parent && document.getElementById('comment-' + comment.parent);
    if (!parent || !list.contains(parent)) {
      list.appendChild(render(comment, 0));
      return;
    }
    var depth = depthOf(parent);
    var after = parent;
    while (after.nextElementSibling && depthOf(after.nextElementSibling) > depth) {
      after = after.nextElementSibling;
    }
    after.after(render(comment, Math.min(depth + 1, DEPTH_CLASSES.length - 1)));
  }

  function remove(id) {
    var item = document.getElementById('comment-' + id);
    if (!item || !list.contains(item)) { return; }
    var next = item.nextElementSibling;
    if (next && depthOf(next) > depthOf(item)) {
      // Its replies stay, under a placeholder, as in the archive
      item.replaceChildren(element('p', 'comment-deleted', 'This comment was deleted.'));
    } else {
      item.remove();
    }
  }

  function apply(changes) {
    (changes.comments || []).forEach(function (comment) {
      var existing = document.getElementById('comment-' + comment.id);
      var body = existing && existing.querySelector('.comment-body');
      if (body) {
        // Edited or labelled since the deploy
        body.replaceChildren(sanitize(comment.message_html));
        setLabels(existing.querySelector('.comment-meta'), comment.labels);
      } else if (!existing) {
        insert(comment);
      }
    });
    (changes.removed || []).forEach(remove);
    var count = list.querySelectorAll('.comment-body').length;
    heading.textContent = count + (count === 1 ? ' comment' : ' comments');
    heading.hidden = count === 0;
  }

  // Never rejects: a failure only means no newer comments are shown
  function fetchChanges(reload) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 5000);
    return fetch(url, { signal: controller.signal, cache: reload ? 'reload' : 'default' })
      .then(function (response) {
        if (response.status === 200) { return response.json().then(apply); }
      })
      .catch(function () {})
      .then(function () { clearTimeout(timer); });
  }

  // The first fetch is also what lets this reader comment: the service accepts a comment only
  // from an address that asked for the page's comments first. Started once, by whichever comes
  // first: the browser going idle after load, or the reader posting.
  var firstFetch = null;
  function fetchOnce() {
    if (!firstFetch) { firstFetch = fetchChanges(false); }
    return firstFetch;
  }

  // Replies

  var parentField = form.querySelector('[name=parent]');
  var replying = form.querySelector('.comment-replying');

  function addReplyButton(item) {
    if (!item.querySelector('.comment-body')) { return; }
    var button = element('button', 'comment-reply', 'Reply');
    button.type = 'button';
    button.addEventListener('click', function () {
      parentField.value = item.id.replace(/^comment-/, '');
      replying.querySelector('.comment-replying-to').textContent =
        item.querySelector('.comment-author').textContent;
      replying.hidden = false;
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form.querySelector('[name=body]').focus({ preventScroll: true });
    });
    item.appendChild(button);
  }

  function cancelReply() {
    parentField.value = '';
    replying.hidden = true;
  }

  replying.querySelector('.comment-reply-cancel').addEventListener('click', cancelReply);

  // Posting

  var status = form.querySelector('.comment-status');
  var submit = form.querySelector('.comment-submit');
  // Red, yellow and green. Written out in full so the unused-CSS step keeps their rules
  var FAILED = 'comment-status-failed';
  var HELD = 'comment-status-held';
  var POSTED = 'comment-status-posted';

  function say(message, outcome) {
    status.textContent = message;
    status.className = 'comment-status' + (outcome ? ' ' + outcome : '');
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var data = new URLSearchParams(new FormData(form));
    data.set('elapsed', (performance.now() / 1000).toFixed(1));
    submit.disabled = true;
    say('Posting…');
    fetchOnce()
      .then(function () { return fetch(url, { method: 'POST', body: data }); })
      .then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (answer) {
          if (response.status === 201 || response.status === 202) {
            form.querySelector('[name=body]').value = '';
            cancelReply();
            if (response.status === 202) {
              say('Awaiting moderation', HELD);
              return null;
            }
            say('Posted', POSTED);
            return fetchChanges(true);
          }
          if (answer.error && response.status < 500) {
            // A reason the reader can fix, such as a link, or just "Failed to post"
            say(answer.error, FAILED);
            var field = answer.field && form.querySelector('[name=' + answer.field + ']');
            if (field && field.type !== 'hidden') { field.focus(); }
          } else {
            say('Failed to post', FAILED);
          }
          return null;
        });
      })
      .catch(function () { say('Failed to post', FAILED); })
      .then(function () { submit.disabled = false; });
  });

  list.querySelectorAll('.comment').forEach(addReplyButton);
  form.hidden = false;

  // After the page has loaded and the browser has a moment, so it never slows the page down
  function whenIdle() {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(fetchOnce, { timeout: 3000 });
    } else {
      setTimeout(fetchOnce, 200);
    }
  }
  if (document.readyState === 'complete') {
    whenIdle();
  } else {
    window.addEventListener('load', whenIdle);
  }
})();
