// Shows an album's items one at a time, as big as the screen. Version 1. Each site serves its own
// copy of the files in this folder, viewer/ in gregology/media. AGENTS.md there says how to use them.
//
// The items are side by side in a strip that scrolls and stops at each, so swiping is the browser's
// own scrolling, and so is pinching to zoom.

const SETTLED = 120; // ms without scrolling
const LOOKED_AT = 150; // ms on an item, which holding down an arrow key doesn't give it

export class Viewer {
  // `on` says what the page does when something happens. `close()` has to call `hide()`. The rest is
  // up to the page: `shown(name)` as soon as an item is there, `seen(name, label)` once it was looked
  // at, and `panel(id)` to fill and show what a button in the bar opens, by its `aria-controls`.
  constructor(dialog, on) {
    this.dialog = dialog;
    this.on = on;
    this.name = null; // The item it shows, or null while it's closed
    this.slides = [];
    this.panel = null; // The id of what's open over it, if anything is
    const find = (selector) => dialog.querySelector(selector);
    this.strip = find('.strip');
    this.place = find('.place');
    this.before = find('.before');
    this.after = find('.after');
    this.buttons = new Map([...dialog.querySelectorAll('.bar [aria-controls]')].map((button) => (
      [button.getAttribute('aria-controls'), button])));

    let timer;
    this.strip.addEventListener('scroll', () => {
      if (!this.name) return;
      this.load(this.nearest());
      clearTimeout(timer);
      timer = setTimeout(() => this.settle(), SETTLED);
    }, { passive: true });

    const act = (element, action) => element.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || !this.name) return;
      event.preventDefault();
      action();
    });
    act(find('.close'), () => on.close());
    act(this.before, () => this.step(-1));
    act(this.after, () => this.step(1));
    for (const [panel, button] of this.buttons) act(button, () => this.open(this.panel === panel ? null : panel));

    dialog.addEventListener('cancel', (event) => { // Escape, or Android's Back button
      event.preventDefault();
      if (this.panel) this.open(null);
      else on.close();
    });
    // A browser may insist. This comes a moment later, when it may have been opened again.
    dialog.addEventListener('close', () => { if (this.name && !dialog.open) on.close(); });
    dialog.addEventListener('keydown', (event) => {
      // The video player and the comment form have uses of their own for these
      if (event.defaultPrevented || event.target.closest('input, textarea')) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const by = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[event.key];
      if (!by) return;
      event.preventDefault();
      this.step(by);
    });
    dialog.addEventListener('pointerup', (event) => { // Beside the photo, with a mouse
      if (event.pointerType === 'mouse' && event.button === 0 && event.target.matches('.stage')) on.close();
    });

    visualViewport?.addEventListener('resize', () => {
      const enlarged = visualViewport.scale > 1.05;
      if (enlarged && !this.strip.classList.contains('enlarged')) this.go(this.nearest()); // Two fingers move it a little
      this.strip.classList.toggle('enlarged', enlarged);
      const image = this.name && this.slides[this.at].querySelector('img');
      if (enlarged && image) image.sizes = '9999px'; // The sharpest there is
    });
    // Turning the screen leaves the strip scrolled as far as it was, which is now between two items
    let width = 0;
    new ResizeObserver(() => {
      if (this.name && this.strip.clientWidth !== width) this.go(this.at);
      width = this.strip.clientWidth;
    }).observe(this.strip);
  }

  // `figures` are the album's items, in its rows. `play` starts one that's a video.
  show(name, figures, { play = false, panel = null } = {}) {
    const at = figures.findIndex((figure) => figure.dataset.name === name);
    if (at < 0) return; // Then the page stays as it was sent
    if (this.slides.length !== figures.length) {
      const sent = this.strip.querySelector('.slide'); // By the server, and maybe loaded already
      this.slides = figures.map((figure) => (
        figure.dataset.name === sent?.dataset.name ? sent : slideOf(figure)));
      this.strip.replaceChildren(...this.slides);
      for (const button of this.buttons.values()) button.hidden = false;
    }
    this.figures = figures;
    if (!this.dialog.matches(':modal')) {
      this.dialog.removeAttribute('open');
      this.dialog.showModal();
    }
    this.name = name;
    this.at = null;
    this.load(at);
    this.go(at);
    this.settle();
    if (panel) this.open(panel);
    if (play) this.slides[at].querySelector('video-player')?.play();
  }

  hide() {
    this.pause();
    this.name = null;
    clearTimeout(this.looking);
    this.open(null);
    this.dialog.close();
    // Back to the item in the rows
    const link = this.figures[this.at].querySelector('a');
    const box = link.getBoundingClientRect();
    if (box.top < 0 || box.bottom > innerHeight) link.scrollIntoView({ block: 'center' });
    link.focus({ preventScroll: true, focusVisible: false });
  }

  go(at) {
    this.strip.scrollTo({ left: at * this.strip.clientWidth, behavior: 'instant' });
  }

  nearest() {
    return Math.min(Math.max(Math.round(this.strip.scrollLeft / this.strip.clientWidth), 0), this.slides.length - 1);
  }

  step(by) {
    this.go(Math.min(Math.max(this.at + by, 0), this.slides.length - 1));
    this.settle();
  }

  pause() {
    for (const video of this.strip.querySelectorAll('video')) video.pause();
  }

  // Once an item has come to a stop
  settle() {
    const at = this.nearest();
    if (!this.name || at === this.at) return;
    if (this.at !== null) this.pause();
    this.at = at;
    const slide = this.slides[at];
    this.name = slide.dataset.name;
    const label = slide.querySelector('img')?.alt ?? slide.querySelector('video').getAttribute('aria-label');
    // For screen readers, what changed
    this.place.replaceChildren(`${at + 1} of ${this.slides.length}`, make('span', `: ${label}`, { className: 'unseen' }));
    // So the Tab key doesn't reach a player that's out of sight
    for (const each of this.slides) each.inert = each !== slide;
    for (const [link, next] of [[this.before, this.slides[at - 1]], [this.after, this.slides[at + 1]]]) {
      link.hidden = !next;
      if (next && 'href' in link) link.href = next.dataset.page;
    }
    this.load(at);
    for (const next of [at + 1, at - 1]) this.load(next, 'low');
    clearTimeout(this.looking);
    this.looking = setTimeout(() => this.on.seen?.(this.name, label), LOOKED_AT);
    this.on.shown?.(this.name);
    if (this.panel) this.open(this.panel);
  }

  load(at, priority = 'high') {
    const image = this.slides[at]?.querySelector('img[data-srcset]');
    if (!image) return;
    image.fetchPriority = priority;
    // The one from the rows, until the bigger one is here
    const small = this.figures[at].querySelector('img');
    if (small.complete && small.currentSrc) image.style.backgroundImage = `url("${small.currentSrc}")`;
    image.srcset = image.dataset.srcset;
    image.src = image.dataset.src;
    delete image.dataset.srcset;
  }

  // What's over the item: a panel's id, or null for nothing
  open(panel) {
    this.panel = panel;
    for (const [id, button] of this.buttons) {
      button.setAttribute('aria-expanded', id === panel);
      if (id !== panel) document.getElementById(id).hidden = true;
    }
    if (panel) this.on.panel(panel);
  }
}

export function make(name, text = '', given = {}) {
  const element = Object.assign(document.createElement(name), given);
  if (text) element.textContent = text;
  return element;
}

function slideOf(figure) {
  const small = figure.querySelector('img');
  const slide = make('figure', '', { className: 'slide' });
  slide.dataset.name = figure.dataset.name;
  slide.dataset.page = figure.querySelector('a').getAttribute('href');
  const stage = make('div', '', { className: 'stage' });
  const player = figure.querySelector('template')?.content.cloneNode(true).querySelector('video-player');
  const main = player ?? make('img', '', { alt: small.alt });
  const [width, height] = ['width', 'height'].map((name) => (player ? player.querySelector('video') : small).getAttribute(name));
  slide.style.setProperty('--shape', width / height);
  slide.style.setProperty('--width', `${width}px`);
  if (!player) {
    main.setAttribute('width', width);
    main.setAttribute('height', height);
    main.sizes = `min(100vw, calc(100vh * ${width / height}))`;
    main.dataset.srcset = small.srcset;
    main.dataset.src = small.src;
  }
  stage.append(main);
  slide.append(stage);
  const caption = figure.querySelector('figcaption');
  if (caption) slide.append(caption.cloneNode(true));
  return slide;
}
