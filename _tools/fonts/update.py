#!/usr/bin/env python3
"""Download the site's web fonts from Google Fonts and write css/fonts.css.

The site serves Lora and Open Sans itself instead of loading them from Google
(see DECISIONS.md). This fetches Google's stylesheet for them, saves every
font file it lists into fonts/, and writes css/fonts.css with the same
@font-face rules pointing at those copies. Each file covers one character
subset (latin, cyrillic, ...), and browsers only download the subsets a page
uses, as they did from Google.

Each rule's unicode-range is cut down to the characters its file can draw.
Google's ranges claim more: its math and symbols files claim arrows such as
← and →, which neither font has, so browsers downloaded them for every post's
Previous and Next links only to draw the arrows in a system font anyway.

Needs fontTools with Brotli, to read the files: pip install fonttools brotli
Run it from the repository root to update the fonts: python3 _tools/fonts/update.py
Then check the site and commit fonts/ and css/fonts.css.

_includes/head.html preloads fonts/lora-normal-latin.woff2 and
fonts/open-sans-normal-latin.woff2, so keep those names.
"""
import io
import re
import sys
import tempfile
import urllib.request
from pathlib import Path

try:
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit('needs fontTools with Brotli: pip install fonttools brotli')

FAMILIES = 'family=Lora:ital,wght@0,400..700;1,400..700&family=Open+Sans:ital,wght@0,300..800;1,300..800'
CSS_URL = f'https://fonts.googleapis.com/css2?{FAMILIES}&display=swap'
# Google picks the font format from the browser; a current one gets WOFF2
USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
FONT_DIR = Path('fonts')
CSS_FILE = Path('css/fonts.css')
FACE = re.compile(r'/\* ([a-z0-9-]+) \*/\s*@font-face \{(.*?)\}', re.S)


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def field(body, name):
    match = re.search(rf'{name}: ([^;]+);', body)
    if not match:
        sys.exit(f'no {name} in a @font-face rule from Google: {body.strip()}')
    return match.group(1).strip()


def parse_range(text):
    """The code points in a unicode-range value such as 'U+0000-00FF, U+0131'."""
    points = set()
    for part in text.split(','):
        first, _, last = part.strip().upper().removeprefix('U+').partition('-')
        points.update(range(int(first, 16), int(last or first, 16) + 1))
    return points


def format_range(points):
    """A unicode-range value for a set of code points, joining runs into spans."""
    spans, ordered = [], sorted(points)
    start = prev = ordered[0]
    for point in ordered[1:] + [None]:
        if point is not None and point == prev + 1:
            prev = point
            continue
        spans.append(f'U+{start:04X}' if start == prev else f'U+{start:04X}-{prev:04X}')
        if point is not None:
            start = prev = point
    return ', '.join(spans)


def main():
    if not CSS_FILE.parent.is_dir():
        sys.exit('run this from the repository root')

    css = fetch(CSS_URL).decode('utf-8')
    faces = FACE.findall(css)
    if not faces:
        sys.exit("Google's stylesheet had no @font-face rules")

    rules, files = [], {}
    with tempfile.TemporaryDirectory() as tmp:
        for subset, body in faces:
            family = field(body, 'font-family').strip("'\"")
            style = field(body, 'font-style')
            url = re.search(r'url\((https://fonts\.gstatic\.com/[^)]+\.woff2)\)', body)
            if not url:
                sys.exit(f'no WOFF2 file for {family} {style} {subset}')
            name = f"{family.lower().replace(' ', '-')}-{style}-{subset}.woff2"
            if name in files:
                sys.exit(f'two font files would be called {name}')

            data = fetch(url.group(1))
            if data[:4] != b'wOF2':
                sys.exit(f'{url.group(1)} is not a WOFF2 file')
            # Only claim the characters the file can draw, so a browser never downloads it for
            # a character it will draw in another font anyway
            drawn = parse_range(field(body, 'unicode-range')) & set(TTFont(io.BytesIO(data)).getBestCmap())
            if not drawn:
                print(f'skipped {name}: it draws none of the characters Google gives it')
                continue
            (Path(tmp) / name).write_bytes(data)
            files[name] = len(data)

            rules.append(
                f'/* {subset} */\n'
                '@font-face {\n'
                f"  font-family: '{family}';\n"
                f'  font-style: {style};\n'
                f"  font-weight: {field(body, 'font-weight')};\n"
                '  font-display: swap;\n'
                f'  src: url(/fonts/{name}) format("woff2");\n'
                f'  unicode-range: {format_range(drawn)};\n'
                '}\n'
            )

        # Everything downloaded: replace the old files
        FONT_DIR.mkdir(exist_ok=True)
        for old in FONT_DIR.glob('*.woff2'):
            if old.name not in files:
                old.unlink()
                print(f'removed {old}')
        for name in files:
            (FONT_DIR / name).write_bytes((Path(tmp) / name).read_bytes())

    CSS_FILE.write_text(
        '/* Lora and Open Sans, served from this site. Written by _tools/fonts/update.py from\n'
        '   Google Fonts: run that to update them rather than editing this file. Both fonts are\n'
        '   under the SIL Open Font License (fonts/*-OFL.txt). Rules are in Google\'s order, which\n'
        '   puts latin last so it wins where subsets overlap. Each unicode-range lists only the\n'
        '   characters its file can draw. */\n\n'
        + '\n'.join(rules)
    )
    print(f'{len(files)} font files, {sum(files.values()) // 1024} KB, and {CSS_FILE} written')


if __name__ == '__main__':
    main()
