// Navbar behaviour, from Dean Attali's Beautiful Jekyll (2016), without jQuery

(function () {
  function init() {
    var navbar = document.querySelector('.navbar');
    var mainNavbar = document.getElementById('main-navbar');
    if (!navbar) { return; }

    // Shorten the navbar after scrolling a little bit down
    function shortenNavbar() {
      navbar.classList.toggle('top-nav-short', window.scrollY > 50);
    }
    window.addEventListener('scroll', shortenNavbar, { passive: true });
    shortenNavbar();

    if (!mainNavbar) { return; }

    // On mobile, hide the avatar when expanding the navbar menu
    mainNavbar.addEventListener('show.bs.collapse', function () {
      navbar.classList.add('top-nav-expanded');
    });
    mainNavbar.addEventListener('hidden.bs.collapse', function () {
      navbar.classList.remove('top-nav-expanded');
    });

    // On mobile, clicking a multi-level menu shows its child links and hides any other menu's
    mainNavbar.addEventListener('click', function (e) {
      var clicked = e.target.closest('.navlinks-parent');
      if (!clicked) { return; }
      mainNavbar.querySelectorAll('.navlinks-parent').forEach(function (parent) {
        if (parent === clicked) {
          parent.parentElement.classList.toggle('show-children');
        } else {
          parent.parentElement.classList.remove('show-children');
        }
      });
    });

    // Make each nested menu at least as wide as the longest word in its links. Measured again
    // whenever web fonts finish loading, as the words are usually first measured in a fallback font.
    var menus = mainNavbar.querySelectorAll('.navlinks-container');
    var list = mainNavbar.querySelector('ul');
    if (menus.length === 0 || !list) { return; }

    sizeMenus(menus, list);
    if (document.fonts) {
      document.fonts.addEventListener('loadingdone', function () { sizeMenus(menus, list); });
    }
  }

  function sizeMenus(menus, list) {
    // Each word goes in its own hidden but laid-out item, as jQuery's width() measured an element
    // with display: none. All of them are added before any is measured, and the widths are all
    // read before any menu is changed, so the browser lays the page out once, not once per word.
    var fragment = document.createDocumentFragment();
    var measured = Array.prototype.map.call(menus, function (menu) {
      var items = [];
      menu.querySelectorAll('.navlinks-children a').forEach(function (link) {
        link.textContent.trim().split(/\s+/).forEach(function (word) {
          var fakeMenu = document.createElement('li');
          fakeMenu.className = 'fake-menu';
          fakeMenu.style.cssText = 'display: block; position: absolute; visibility: hidden;';
          var fakeLink = document.createElement('a');
          fakeLink.textContent = word;
          fakeMenu.appendChild(fakeLink);
          fragment.appendChild(fakeMenu);
          items.push(fakeMenu);
        });
      });
      return items;
    });
    list.appendChild(fragment);

    var widths = measured.map(function (items) {
      return items.reduce(function (max, item) {
        return Math.max(max, parseFloat(getComputedStyle(item).width));
      }, 0);
    });

    measured.forEach(function (items, i) {
      items.forEach(function (item) { item.remove(); });
      menus[i].style.minWidth = widths[i] + 'px';
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
