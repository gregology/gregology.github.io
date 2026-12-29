// Comments on a page. Version 1. Each site serves its own copy of this file and comments.css, from
// page/ in gregology/comments. AGENTS.md there says what a page needs.
//
// <comment-thread address="..."> is one thread. It may hold comments from when the site was built.
// Once the page has loaded and the browser is idle, one request asks the service what has changed
// since in all the page's threads. If the service can't be reached, readers see the comments that
// came with the page and no error.

(() => {
  const { service, page } = document.currentScript.dataset;
  const api = `${service}/v1`;

  const day = new Intl.DateTimeFormat('en-GB',
    { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  // Class names are written out in full, here and below, so a build that drops unused CSS sees them
  const LABEL_CLASSES = { owner: 'comment-label-owner', caution: 'comment-label-caution' };
  const FAILED = 'comment-status-failed', HELD = 'comment-status-held', POSTED = 'comment-status-posted';

  const FORM = `
    <h3 class="comment-form-heading">Leave a comment</h3>
    <p class="comment-replying" hidden>Replying to <span class="comment-replying-to"></span>.
      <button type="button" class="comment-reply-cancel">Cancel</button></p>
    <input type="hidden" name="parent">
    <label class="comment-field">Name
      <input class="comment-input" name="author" maxlength="80" autocomplete="name" required></label>
    <label class="comment-field">Comment
      <textarea class="comment-input" name="body" rows="5" maxlength="5000" required></textarea></label>
    <p class="comment-help">Plain text only. Links aren't allowed.</p>
    <!-- Hidden from people; a bot that fills it in is caught -->
    <div class="comment-website" aria-hidden="true"><label>Website
      <input name="website" tabindex="-1" autocomplete="off"></label></div>
    <button class="comment-submit">Post comment</button>
    <p class="comment-status" role="status"></p>`;

  // What the service last said, by thread, and the threads on the page to show it in
  let news = {};
  const threads = new Set();

  // Never rejects: a failure only means that nothing newer is shown
  async function ask(cache) {
    try {
      const response = await fetch(`${api}/pages/${page}`, { cache, signal: AbortSignal.timeout(5000) });
      if (!response.ok) { return; }
      news = response.status === 204 ? {} : (await response.json()).threads;
    } catch { return; }
    const id = location.hash.slice(1);
    const missing = id && !document.getElementById(id);
    threads.forEach((thread) => thread.draw());
    // The page was opened with a link to a comment that has only just arrived
    if (missing && scrollY === 0) { document.getElementById(id)?.scrollIntoView(); }
  }

  function create(tag, className, text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  // Comments

  const ALLOWED = new Set(['P', 'BR', 'A', 'IMG', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'BLOCKQUOTE',
    'CODE', 'PRE', 'UL', 'OL', 'LI']);
  const DROPPED = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH',
    'NOSCRIPT', 'FORM', 'LINK', 'META', 'BASE', 'TITLE', 'HEAD']);
  const IMAGE = /^\/img\/comments\/[\w-]+\.(png|jpe?g|gif|webp)$/;

  // The service sends safe HTML. This is in case it's ever compromised, since it goes in this page.
  function clean(node) {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) { continue; }
      const tag = child.nodeName.toUpperCase();
      if (child.nodeType !== Node.ELEMENT_NODE || DROPPED.has(tag)) {
        child.remove();
        continue;
      }
      clean(child);
      const href = child.getAttribute('href')?.trim() ?? '', src = child.getAttribute('src')?.trim() ?? '';
      [...child.attributes].forEach(({ name }) => child.removeAttribute(name));
      if (tag === 'IMG') {
        if (!IMAGE.test(src)) { child.remove(); continue; }
        Object.assign(child, { loading: 'lazy', alt: 'Image posted with the comment', src });
      } else if (tag === 'A' && /^(https?:|mailto:)/i.test(href)) {
        Object.assign(child, { href, rel: 'nofollow ugc noopener' });
      } else if (tag === 'A' || !ALLOWED.has(tag)) {
        child.replaceWith(...child.childNodes);
      }
    }
  }

  function render(comment) {
    const item = create('li', 'comment');
    item.id = `comment-${comment.id}`;
    if (comment.deleted) {
      item.append(create('p', 'comment-deleted', 'This comment was deleted.'));
      return item;
    }
    if (comment.owner) { item.classList.add('comment-by-owner'); }
    const meta = create('p', 'comment-meta');
    meta.append(create('span', 'comment-author', comment.author), ' ');
    for (const { text, style } of comment.labels) {
      const label = create('span', 'comment-label', text);
      if (LABEL_CLASSES[style]) { label.classList.add(LABEL_CLASSES[style]); }
      meta.append(label, ' ');
    }
    const time = create('time', '', day.format(new Date(comment.created_at)));
    time.dateTime = comment.created_at;
    const link = create('a', 'comment-date');
    link.href = `#${item.id}`;
    link.append(time);
    meta.append(link);
    const html = new DOMParser().parseFromString(`<body>${comment.message_html}`, 'text/html').body;
    clean(html);
    const body = create('div', 'comment-body');
    body.append(...html.childNodes);
    item.append(meta, body, replyButton());
    return item;
  }

  function replyButton() {
    const button = create('button', 'comment-reply', 'Reply');
    button.type = 'button';
    return button;
  }

  // Replies are in a list inside the comment they answer
  function repliesTo(item) {
    const list = item.querySelector(':scope > .comment-replies') ?? create('ol', 'comment-replies');
    item.append(list);
    return list;
  }

  // Bring a list of comments up to date
  function update(list, comments) {
    const items = new Map([...list.querySelectorAll('.comment')].map((item) => [item.id, item]));
    const added = [];
    for (const comment of comments) {
      const item = render(comment), before = items.get(item.id);
      items.set(item.id, item);
      if (before) {
        item.append(...before.querySelectorAll(':scope > .comment-replies'));
        before.replaceWith(item);
      } else {
        added.push([item, comment.parent]);
      }
    }
    for (const [item, parent] of added) {
      const answers = items.get(`comment-${parent}`);
      (answers ? repliesTo(answers) : list).append(item);
    }
    // A deleted comment keeps its place only while a reply needs it. The deepest go first.
    for (const item of [...list.querySelectorAll('.comment')].reverse()) {
      const deleted = item.querySelector(':scope > .comment-deleted');
      if (deleted && !item.querySelector('.comment')) { item.remove(); }
    }
  }

  // Threads

  class CommentThread extends HTMLElement {
    connectedCallback() {
      if (!this.form) { this.build(); }
      threads.add(this);
      this.draw();
    }

    disconnectedCallback() { threads.delete(this); }

    build() {
      this.heading = this.querySelector('.comments-heading') ?? create('h2', 'comments-heading');
      this.list = this.querySelector('.comment-list') ?? create('ol', 'comment-list');
      this.list.querySelectorAll('.comment-body').forEach((body) => body.after(replyButton()));
      // What came with the page. It's never changed: each answer is shown on top of a copy of it.
      this.built = this.list.cloneNode(true);
      this.form = create('form', 'comment-form');
      this.form.innerHTML = FORM;
      this.replaceChildren(this.heading, this.list, this.form);

      this.form.addEventListener('submit', (event) => {
        event.preventDefault();
        this.post();
      });
      this.addEventListener('click', ({ target }) => {
        if (target.matches('.comment-reply')) { this.replyTo(target.closest('.comment')); }
        if (target.matches('.comment-reply-cancel')) { this.replyTo(null); }
      });
    }

    get address() { return this.getAttribute('address'); }

    draw() {
      const comments = news[this.address] ?? [];
      const drawn = JSON.stringify(comments);
      if (drawn === this.drawn) { return; }
      this.drawn = drawn;
      const list = this.built.cloneNode(true);
      update(list, comments);
      this.list.replaceWith(list);
      this.list = list;
      const count = list.querySelectorAll('.comment-body').length;
      this.heading.textContent = count === 1 ? '1 comment' : `${count} comments`;
      this.heading.hidden = count === 0;
    }

    replyTo(item) {
      const { parent, body } = this.form.elements;
      parent.value = item?.id.replace('comment-', '') ?? '';
      this.form.querySelector('.comment-replying').hidden = !item;
      if (!item) { return; }
      this.form.querySelector('.comment-replying-to').textContent =
        item.querySelector('.comment-author').textContent;
      this.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      body.focus({ preventScroll: true });
    }

    say(message, outcome = '') {
      const status = this.form.querySelector('.comment-status');
      status.textContent = message;
      status.className = `comment-status ${outcome}`;
    }

    async post() {
      const { form } = this, submit = form.querySelector('.comment-submit');
      const data = new URLSearchParams(new FormData(form));
      data.set('elapsed', (performance.now() / 1000).toFixed(1));
      submit.disabled = true;
      this.say('Posting…');
      try {
        // The service accepts a comment only from an address that has asked for this page. Asking
        // now covers a reader whose address has changed since the page loaded.
        await ask('reload');
        const response = await fetch(`${api}/threads/${this.address}`, { method: 'POST', body: data });
        const answer = await response.json();
        if (response.ok) {
          form.elements.body.value = '';
          this.replyTo(null);
          this.say(answer.message, answer.status === 'published' ? POSTED : HELD);
          if (answer.status === 'published') { await ask('reload'); }
        } else {
          // A reason the reader can fix, such as a link, or just "Failed to post"
          this.say(answer.error ?? 'Failed to post', FAILED);
          if (answer.field) { form.elements[answer.field]?.focus(); }
        }
      } catch {
        this.say('Failed to post', FAILED);
      }
      submit.disabled = false;
    }
  }

  customElements.define('comment-thread', CommentThread);

  // After the page has loaded and the browser has a moment, so it never slows the page down
  function whenIdle() {
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => ask('default'), { timeout: 3000 });
    } else {
      setTimeout(() => ask('default'), 200);
    }
  }
  if (document.readyState === 'complete') {
    whenIdle();
  } else {
    addEventListener('load', whenIdle);
  }
})();
