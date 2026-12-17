#!/usr/bin/env python3
"""Make small WebP copies of the images the built site shows.

Run `rake images`, which builds the site and then runs this. It reads every
local <img src> in _site, writes WebP copies 400, 800 and 1600 px wide (never
wider than the original) to img/sized/, plus smaller ones for an image shown as
the navbar avatar, and records each image's size and
copies in _data/images.json. _plugins/responsive_images.rb uses that file to
give each <img> its width, height and srcset when the site is built.

The originals stay where they are: links to the full-size photo still work.
An image is only processed again when its file changes, and copies of images
the site no longer shows are deleted.

Needs Pillow (pip install Pillow).
"""
import argparse
import hashlib
import io
import json
import os
import re
import sys
import urllib.parse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = 'img/sized'
MANIFEST = ROOT / '_data' / 'images.json'
WIDTHS = (400, 800, 1600)
# The navbar avatar (class="avatar-img") is a circle 50 px across on phones and 100 px wider
# (css/main.css), cropped to fill it. Its copies have a short side of 100 and 200 px, enough for
# both widths on screens with up to 2 and 4 device pixels per CSS pixel.
AVATAR_SIDES = (100, 200)
PHOTO_QUALITY = 75      # JPEG sources
GRAPHIC_QUALITY = 85    # PNG and GIF sources: screenshots and drawings, where text has to stay sharp
ANIMATION_QUALITY = 70
SKIP = ('img/sized/', 'agents/')  # already WebP; the assistant sprites are built by _tools/clippy

IMG = re.compile(r'<img\b[^>]*>')
IMG_SRC = re.compile(r'\bsrc=(["\'])(/[^/"\'][^"\']*)\1')
AVATAR_CLASS = re.compile(r'\bclass=(["\'])(?:[^"\']*\s)?avatar-img[\s"\']')


def shown_images(site, manifest):
    """Repo paths of the local raster images the built site shows, and which of them it shows as
    the navbar avatar.

    The built HTML already points listed images at their copies, so a copy
    counts as its original being shown.
    """
    original_of = {s.lstrip('/'): key.lstrip('/') for key, e in manifest.items() for _, s in e['srcset']}
    paths, avatars = set(), set()
    for page in Path(site).rglob('*.html'):
        for tag in IMG.findall(page.read_text(encoding='utf-8', errors='replace')):
            match = IMG_SRC.search(tag)
            if not match:
                continue
            path = urllib.parse.unquote(match.group(2).split('?')[0].split('#')[0]).lstrip('/')
            path = original_of.get(path, path)
            if path.lower().endswith(('.jpg', '.jpeg', '.png', '.gif', '.webp')) and not path.startswith(SKIP):
                if (ROOT / path).is_file():
                    paths.add(path)
                    if AVATAR_CLASS.search(tag):
                        avatars.add(path)
    return sorted(paths), avatars


def out_name(path, width):
    base, ext = os.path.splitext(path)  # the extension stays in the name: a.jpg and a.jpeg both exist
    stem = re.sub(r'[^A-Za-z0-9._/-]+', '-', base)
    return f'{OUT_DIR}/{stem}-{ext[1:].lower()}-{width}.webp'


def encode(image, graphic, **extra):
    """The smallest WebP for an image: lossy, or for graphics also lossless."""
    tries = [dict(quality=GRAPHIC_QUALITY if graphic else PHOTO_QUALITY, method=6)]
    if graphic:
        tries.append(dict(lossless=True, quality=100, method=4))
    best = None
    for options in tries:
        buf = io.BytesIO()
        image.save(buf, 'WEBP', **options, **extra)
        if best is None or buf.tell() < len(best):
            best = buf.getvalue()
    return best


def process(path, sha, avatar):
    source = ROOT / path
    original_size = source.stat().st_size
    image = Image.open(source)
    graphic = image.format != 'JPEG'
    extra = {'icc_profile': image.info['icc_profile']} if image.info.get('icc_profile') else {}
    entry = {'sha256': sha, 'srcset': []}
    if avatar:
        entry['avatar'] = True

    if getattr(image, 'n_frames', 1) > 1:
        # Animated GIF: one animated WebP at the original size. An animated WebP is used as it is:
        # encoding it again would only lose quality.
        entry['width'], entry['height'] = image.size
        if image.format == 'WEBP':
            return path, entry
        buf = io.BytesIO()
        image.save(buf, 'WEBP', save_all=True, quality=ANIMATION_QUALITY, method=4, allow_mixed=True,
                   loop=image.info.get('loop', 0), **extra)
        if buf.tell() < original_size:
            name = out_name(path, image.width)
            (ROOT / name).parent.mkdir(parents=True, exist_ok=True)
            (ROOT / name).write_bytes(buf.getvalue())
            entry['srcset'].append([image.width, '/' + name])
        return path, entry

    image = ImageOps.exif_transpose(image)
    image = image.convert('RGBA' if image.mode in ('RGBA', 'LA', 'PA') or 'transparency' in image.info else 'RGB')
    width, height = image.size
    entry['width'], entry['height'] = width, height
    widths = {w for w in WIDTHS if w < width} | {min(width, WIDTHS[-1])}
    if avatar:
        # The width at which the short side is AVATAR_SIDES, as the circle crops the long side
        widths |= {round(side * width / min(width, height)) for side in AVATAR_SIDES}
        widths = {w for w in widths if w <= width}
    for w in sorted(widths):
        resized = image if w == width else image.resize((w, round(height * w / width)), Image.LANCZOS)
        data = encode(resized, graphic, **extra)
        if w == width and len(data) >= original_size:
            continue  # a full-size copy that isn't smaller than the original is no use
        name = out_name(path, w)
        (ROOT / name).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / name).write_bytes(data)
        entry['srcset'].append([w, '/' + name])
    return path, entry


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--site', default=str(ROOT / '_site'), help='the built site to read (default: _site)')
    args = parser.parse_args()
    if not Path(args.site).is_dir():
        sys.exit(f'{args.site} not found: build the site first (rake images does both)')

    old = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}
    manifest, todo = {}, []
    paths, avatars = shown_images(args.site, old)
    for path in paths:
        sha = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()
        entry = old.get('/' + path)
        if (entry and entry['sha256'] == sha and entry.get('avatar', False) == (path in avatars)
                and all((ROOT / s.lstrip('/')).is_file() for _, s in entry['srcset'])):
            manifest['/' + path] = entry
        else:
            todo.append((path, sha, path in avatars))

    stems = {}
    for path in [p.lstrip('/') for p in manifest] + [p for p, _, _ in todo]:
        stems.setdefault(out_name(path, 0), set()).add(path)
    clashes = {n: p for n, p in stems.items() if len(p) > 1}
    if clashes:
        sys.exit(f'these images would share a copy name, rename one: {clashes}')

    with ProcessPoolExecutor() as pool:
        for i, (path, entry) in enumerate(pool.map(process, *zip(*todo)) if todo else [], 1):
            manifest['/' + path] = entry
            print(f'[{i}/{len(todo)}] {path}: {len(entry["srcset"])} copies', flush=True)

    keep = {s.lstrip('/') for e in manifest.values() for _, s in e['srcset']}
    removed = 0
    for f in (ROOT / OUT_DIR).rglob('*.webp') if (ROOT / OUT_DIR).exists() else []:
        if str(f.relative_to(ROOT)) not in keep:
            f.unlink()
            removed += 1
    for d in sorted((ROOT / OUT_DIR).rglob('*'), reverse=True) if (ROOT / OUT_DIR).exists() else []:
        if d.is_dir() and not any(d.iterdir()):
            d.rmdir()

    MANIFEST.write_text(json.dumps(dict(sorted(manifest.items())), indent=1) + '\n')
    print(f'{len(manifest)} images, {len(todo)} processed, {removed} stale copies removed')


if __name__ == '__main__':
    main()
