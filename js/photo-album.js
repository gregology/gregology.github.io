// For other sites' pages: the pictures in a <photo-album> open in the viewer, over the page. Without
// this script each is a link to its own page.
import { Viewer, make } from './viewer.js';

const icon = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const INSIDE = `
  <div class="strip" tabindex="-1" autofocus></div>
  <div class="bar">
    <button type="button" class="close" aria-label="Close">${icon('M6 6l12 12M18 6L6 18')}</button>
    <p class="place" role="status"></p>
  </div>
  <button type="button" class="step before" aria-label="Previous">${icon('M15 5l-7 7 7 7')}</button>
  <button type="button" class="step after" aria-label="Next">${icon('M9 5l7 7-7 7')}</button>`;

customElements.define('photo-album', class extends HTMLElement {
  constructor() {
    super();
    this.addEventListener('click', (event) => {
      const figure = event.target.closest('.tiles a')?.closest('figure');
      // Opening it in another tab works as for any link
      if (!figure || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      this.viewer ??= this.makeViewer();
      history.pushState({ photoAlbum: true }, ''); // So the Back button closes it
      this.viewer.show(figure.dataset.name, [...this.querySelectorAll('.tiles figure')], { play: true });
    });
  }

  makeViewer() {
    const dialog = make('dialog', '', { className: 'viewer', innerHTML: INSIDE });
    dialog.setAttribute('aria-label', this.getAttribute('aria-label') ?? 'Album');
    document.body.append(dialog);
    const viewer = new Viewer(dialog, {
      close() {
        if (history.state?.photoAlbum) history.back(); // popstate does the rest
        else viewer.hide();
      },
    });
    addEventListener('popstate', () => { if (viewer.name) viewer.hide(); });
    return viewer;
  }
});
