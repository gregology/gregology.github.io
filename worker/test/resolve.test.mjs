// The 404 Worker's rules against a small made-up site. Run with: node --test worker/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResolver, editDistance } from '../resolve.js';

const resolve = createResolver({
  paths: [
    '/',
    '/404',
    '/posts/',
    '/secure/',
    '/feed.xml',
    '/codex/',
    '/2010/05/the-proposed-burqa-ban/',
    '/2013/09/last-day-in-nyc/',
    '/2025/09/llmpostor/',
    '/2026/02/400b-parameter-inference/',
    '/reference/koumpounophobia/',
    '/reference/phlegm/',
    '/reference/dicktionary/',
    '/reference/funnyoneliners/',
    '/tag/acroyoga/',
    '/wp-content/uploads/2012/04/IMAG1469.jpg',
    '/wp-content/uploads/2010/05/Greg-1987.rotated.jpeg',
    '/wp-content/uploads/2017/08/Fat Cat Rowing A Boat.gif',
    '/wp-content/uploads/2017/05/2017-05-31 20.54.23.png',
    '/wp-content/uploads/2017/05/2017-05-31 20.54.56.png',
    '/library/images/Gregsguidetochivalry/index.1.jpg',
    '/library/images/Gregsguidetowomen/index.1.jpg',
    '/img/sized/wp-content/uploads/2012/04/IMAG1469-jpg-400.webp',
  ],
  redirects: { '/Codex': '/codex/', '/contact-us': '/secure/' },
  gone: [
    { path: '^/2026/06/learning-to-read/?$' },
    { path: '^/.+\\.md\\.asc$', note: 'retired' },
  ],
});

const cases = [
  // [requested path, status, location, rule]
  ['/2026/06/learning-to-read/', 410, undefined, 'gone'],
  ['/2010/05/the-proposed-burqa-ban.md.asc', 410, undefined, 'gone'],
  ['/Codex', 301, '/codex/', 'redirect-list'],
  ['/contact-us/', 301, '/secure/', 'redirect-list'],
  ['/2026-02-400b-parameter-inference/', 301, '/2026/02/400b-parameter-inference/', 'dash-for-slash'],
  ['/2026-02-14-400b-parameter-inference', 301, '/2026/02/400b-parameter-inference/', 'dash-for-slash'],
  ['/glog/2010/05/15/the-proposed-burqa-ban/', 301, '/2010/05/the-proposed-burqa-ban/', 'wordpress-date'],
  // The wrong month: no rewrite fits, but the post's name is unique
  ['/glog/2010/09/28/the-proposed-burqa-ban/comment-page-1/', 302, '/2010/05/the-proposed-burqa-ban/', 'unique-slug'],
  ['/glog/tag/acroyoga/', 301, '/tag/acroyoga/', 'glog-prefix'],
  ['/glog/tag/acroyoga/feed/', 301, '/tag/acroyoga/', 'glog-prefix+wordpress-suffix'],
  ['/glog/2013/01/', 301, '/posts/#2013-ref', 'date-archive'],
  ['/2013/', 301, '/posts/#2013-ref', 'date-archive'],
  ['/1999/01/', 404],
  ['/2010/05/the-proposed-burqa-ban/feed/', 301, '/2010/05/the-proposed-burqa-ban/', 'wordpress-suffix'],
  ['/2013/09/last-day-in-nyc/2013-09-10-14-43-01/', 301, '/2013/09/last-day-in-nyc/', 'wordpress-attachment'],
  ['/wp-content/uploads/2012/04/IMAG1469-150x150.jpg', 301, '/wp-content/uploads/2012/04/IMAG1469.jpg', 'wordpress-thumbnail'],
  ['/wp-content/uploads/2010/05/Greg-1987.rotated-197x300.jpg', 301, '/wp-content/uploads/2010/05/Greg-1987.rotated.jpeg', 'wordpress-thumbnail+image-extension'],
  ['/2007/07/late-train/wp-content/uploads/2012/04/IMAG1469.jpg', 301, '/wp-content/uploads/2012/04/IMAG1469.jpg', 'relative-link'],
  ['/category/acroyoga', 301, '/tag/acroyoga/', 'category-to-tag'],
  ['/reference/koumpounophobia/|title=Koumpounophobia|first=Greg', 301, '/reference/koumpounophobia/', 'trailing-junk'],
  ['/reference/phlegm/)', 301, '/reference/phlegm/', 'trailing-junk'],
  ['/reference/dicktionary/\u00a0', 301, '/reference/dicktionary/', 'trailing-junk'],
  ['/codex/codex/', 301, '/codex/', 'repeated-segment'],
  ['/Reference/Phlegm/', 301, '/reference/phlegm/', 'case'],
  ['/codex/index.php', 301, '/codex/', 'old-extension'],
  // Guesses
  ['/koumpounophobia/', 302, '/reference/koumpounophobia/', 'unique-slug'],
  ['/2026/12/llmpostor/', 302, '/2025/09/llmpostor/', 'unique-slug'],
  ['/Gregtionary/dicktionary.php', 302, '/reference/dicktionary/', 'unique-slug'],
  ['/Jokes/Funnyoneliners.htm', 302, '/reference/funnyoneliners/', 'unique-slug'],
  ['/gregsguidetochivalry/index.1.jpg', 302, '/library/images/Gregsguidetochivalry/index.1.jpg', 'unique-file'],
  ['/wp-content/uploads/2017/08/Fat', 302, '/wp-content/uploads/2017/08/Fat Cat Rowing A Boat.gif', 'truncated-file'],
  ['/reference/phlem/', 302, '/reference/phlegm/', 'similar-slug'],
  // Nothing close enough, or more than one match: a plain 404
  ['/wp-content/uploads/2017/05/2017-05-31', 404],
  ['/images/index.1.jpg', 404],
  ['/.env', 404],
  ['/wp-login.php', 404],
  ['/api', 404],
  ['/reference/xyzzy/', 404],
];

for (const [path, status, location, rule] of cases) {
  test(`${path} -> ${status} ${location ?? ''}`, () => {
    const result = resolve(path);
    if (status === 404) return assert.equal(result, null, JSON.stringify(result));
    assert.equal(result?.status, status, JSON.stringify(result));
    assert.equal(result.location, location);
    assert.equal(result.rule, rule);
  });
}

test('percent-encoded paths are decoded before matching', () => {
  assert.equal(resolve('/reference/koumpounophobia/%7Ctitle%3DKoumpounophobia').location, '/reference/koumpounophobia/');
});

test('the gone note is passed on', () => {
  assert.equal(resolve('/a/b.md.asc').note, 'retired');
});

test('editDistance counts a swap of neighbours as one edit', () => {
  assert.equal(editDistance('phlem', 'phlegm'), 1);
  assert.equal(editDistance('phelgm', 'phlegm'), 1);
  assert.equal(editDistance('kitten', 'sitting'), 3);
});

test('scanners asking for .php files get no guesses', () => {
  for (const path of ['/about.php', '/wp-admin/about.php', '/s.php', '/wp-content/phlegm.php', '/reference/phlem.php']) {
    assert.equal(resolve(path), null, path);
  }
});
