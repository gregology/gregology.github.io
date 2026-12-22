#!/usr/bin/env python3
"""Make a video ready for _includes/video_player.html, and upload it.

    python3 _tools/video/video.py encode school-run ~/videos/school_run.mp4 --poster thumbnail.jpg \
        --captions school_run.srt
    python3 _tools/video/video.py upload school-run

`encode` renders the video for adaptive streaming (HLS): 360p, 720p and 1080p copies, none taller
than the original, each one MP4 file the player reads in 6 second pieces, plus the playlists
that list them, a WebP poster and, given an .srt, captions as WebVTT for the player's subtitles
button. Leave the captions out for a video that has them burned in, or they'd show twice. They go to _videos/<handle>/<hash>/, which git ignores, and
_data/videos.json records the folder and the video's size for the include. The hash is of the
rendered files, so a video that's encoded again gets a new folder, and the files can be cached
for a year without a stale copy ever meeting a new playlist.

`upload` copies that folder to the gregology-videos R2 bucket, served at
https://videos.gregology.net, through Cloudflare's API. It needs CLOUDFLARE_ACCOUNT_ID and a
CLOUDFLARE_API_TOKEN that can edit R2 in the environment. Files already in the bucket are skipped.

Needs ffmpeg and ffprobe. The choices behind the sizes and bitrates are in DECISIONS.md, "Videos
are hosted on R2, not YouTube".
"""
import argparse
import hashlib
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VIDEOS_DIR = ROOT / '_videos'
MANIFEST = ROOT / '_data' / 'videos.json'
BUCKET = 'gregology-videos'

# Short side in pixels, the frame rate it's capped at, and x264's quality and peak bitrate. The
# CRF keeps quiet scenes small; the peak keeps a busy scene from outrunning the connection the
# player chose the copy for.
LADDER = (
    (360, 30, 23, '800k'),
    (720, 60, 22, '3000k'),
    (1080, 60, 21, '5500k'),
)
SEGMENT_SECONDS = 6
KEYFRAME_SECONDS = 2
POSTER_WIDTH = 1280

CONTENT_TYPES = {
    '.m3u8': 'application/vnd.apple.mpegurl',
    '.mp4': 'video/mp4',
    '.webp': 'image/webp',
    '.vtt': 'text/vtt; charset=utf-8',
}


def probe(source):
    out = subprocess.run(
        ['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', str(source)],
        check=True, capture_output=True, text=True).stdout
    info = json.loads(out)
    video = next(s for s in info['streams'] if s['codec_type'] == 'video')
    num, den = video['r_frame_rate'].split('/')
    return {
        'width': int(video['width']),
        'height': int(video['height']),
        'fps': float(num) / float(den),
        'has_audio': any(s['codec_type'] == 'audio' for s in info['streams']),
        'duration': float(info['format']['duration']),
    }


def rungs(source_info):
    short_side = min(source_info['width'], source_info['height'])
    chosen = [rung for rung in LADDER if rung[0] <= short_side]
    # A video smaller than every rung still gets the smallest one
    return chosen or [LADDER[0]]


def encode_hls(source, source_info, out_dir):
    landscape = source_info['width'] >= source_info['height']
    chosen = rungs(source_info)
    count = len(chosen)

    splits = ''.join(f'[s{i}]' for i in range(count))
    filters = [f'[0:v]split={count}{splits}']
    args = []
    stream_map = []
    for i, (side, max_fps, crf, maxrate) in enumerate(chosen):
        scale = f'scale=-2:{side}' if landscape else f'scale={side}:-2'
        fps = min(source_info['fps'], max_fps)
        filters.append(f'[s{i}]{scale}:flags=lanczos,fps={fps:g}[v{i}]')
        args += [f'-crf:v:{i}', str(crf), f'-maxrate:v:{i}', maxrate,
                 f'-bufsize:v:{i}', f'{int(maxrate[:-1]) * 2}k']
        stream_map.append(f'v:{i},a:{i},name:{side}p' if source_info['has_audio'] else f'v:{i},name:{side}p')

    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-stats', '-y', '-i', str(source),
           '-filter_complex', ';'.join(filters)]
    for i in range(count):
        cmd += ['-map', f'[v{i}]']
    if source_info['has_audio']:
        for i in range(count):
            cmd += ['-map', '0:a:0']
        cmd += ['-c:a', 'aac', '-b:a', '128k', '-ac', '2']
    cmd += ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
            # Keyframes on a fixed clock, so every copy can switch to another at any piece's edge
            '-sc_threshold', '0', '-force_key_frames', f'expr:gte(t,n_forced*{KEYFRAME_SECONDS})',
            # The moov atom first, so the 720p file also plays straight through without the player
            '-movflags', '+faststart']
    cmd += args
    cmd += ['-f', 'hls', '-hls_time', str(SEGMENT_SECONDS), '-hls_playlist_type', 'vod',
            # One file a copy, read in byte ranges, rather than hundreds of little files
            '-hls_segment_type', 'fmp4', '-hls_flags', 'single_file+independent_segments',
            '-master_pl_name', 'master.m3u8', '-var_stream_map', ' '.join(stream_map),
            '-hls_segment_filename', str(out_dir / '%v.mp4'), str(out_dir / '%v.m3u8')]
    subprocess.run(cmd, check=True)
    return [f'{rung[0]}p' for rung in chosen]


def make_poster(source, poster, out_dir):
    if poster:
        inputs = ['-i', str(poster)]
    else:
        # Without a poster, a frame a second in, past any fade from black
        inputs = ['-ss', '1', '-i', str(source)]
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *inputs, '-frames:v', '1',
                    '-vf', f"scale='min({POSTER_WIDTH},iw)':-2:flags=lanczos",
                    '-c:v', 'libwebp', '-quality', '80', str(out_dir / 'poster.webp')], check=True)


def folder_hash(folder):
    digest = hashlib.sha256()
    for path in sorted(folder.iterdir()):
        digest.update(path.name.encode())
        with path.open('rb') as f:
            for chunk in iter(lambda: f.read(1 << 20), b''):
                digest.update(chunk)
    return digest.hexdigest()[:10]


def load_manifest():
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text())
    return {}


def save_manifest(manifest):
    MANIFEST.write_text(json.dumps(dict(sorted(manifest.items())), indent=2) + '\n')


def encode(args):
    source = Path(args.source).expanduser()
    info = probe(source)
    VIDEOS_DIR.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=VIDEOS_DIR) as tmp:
        tmp = Path(tmp)
        copies = encode_hls(source, info, tmp)
        make_poster(source, args.poster and Path(args.poster).expanduser(), tmp)
        if args.captions:
            subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
                            '-i', str(Path(args.captions).expanduser()), str(tmp / 'captions.vtt')], check=True)
        version = folder_hash(tmp)
        final = VIDEOS_DIR / args.handle / version
        if final.exists():
            shutil.rmtree(final)
        final.parent.mkdir(exist_ok=True)
        tmp.rename(final)
        # TemporaryDirectory expects to delete it
        tmp.mkdir()

    sizes = {p.name: p.stat().st_size for p in final.iterdir()}
    manifest = load_manifest()
    manifest[args.handle] = {
        'path': f'{args.handle}/{version}',
        'width': info['width'],
        'height': info['height'],
        'duration': round(info['duration'], 2),
        # The copy linked to when the player can't stream, and without JavaScript
        'fallback': '720p.mp4' if '720p' in copies else f'{copies[-1]}.mp4',
        'captions': bool(args.captions),
    }
    save_manifest(manifest)
    print(f"{args.handle}: {final.relative_to(ROOT)}, {sum(sizes.values()) / 1e6:.1f} MB")
    for name, size in sorted(sizes.items()):
        print(f'  {name:16} {size / 1e6:8.1f} MB')


def r2_request(method, path, body=None, headers=None):
    url = (f"https://api.cloudflare.com/client/v4/accounts/{os.environ['CLOUDFLARE_ACCOUNT_ID']}"
           f"/r2/buckets/{BUCKET}/{path}")
    request = urllib.request.Request(url, data=body, method=method, headers={
        'Authorization': f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}", **(headers or {})})
    return urllib.request.urlopen(request)


def uploaded_keys(prefix):
    # A folder holds a handful of files, well inside one page of the listing
    with r2_request('GET', f'objects?prefix={prefix}/&per_page=1000') as response:
        return {item['key'] for item in json.load(response)['result']}


def upload(args):
    entry = load_manifest().get(args.handle)
    if not entry:
        sys.exit(f'{args.handle} is not in {MANIFEST.relative_to(ROOT)}: encode it first')
    folder = VIDEOS_DIR / entry['path']
    if not folder.is_dir():
        sys.exit(f'{folder.relative_to(ROOT)} is missing: encode it again on this machine')

    done = uploaded_keys(entry['path'])
    for path in sorted(folder.iterdir()):
        key = f"{entry['path']}/{path.name}"
        if key in done:
            print(f'  {key}: already uploaded')
            continue
        content_type = CONTENT_TYPES.get(path.suffix) or mimetypes.guess_type(path.name)[0]
        with path.open('rb') as body, r2_request('PUT', f'objects/{key}', body, {
            'Content-Type': content_type,
            'Content-Length': str(path.stat().st_size),
            # The folder's name changes whenever its files do, so they never go stale
            'Cache-Control': 'public, max-age=31536000, immutable',
        }):
            pass
        print(f'  {key}: uploaded, {path.stat().st_size / 1e6:.1f} MB')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    commands = parser.add_subparsers(dest='command', required=True)

    encode_parser = commands.add_parser('encode', help='render a video for streaming')
    encode_parser.add_argument('handle', help="the include's id, such as school-run")
    encode_parser.add_argument('source', help='the finished video')
    encode_parser.add_argument('--poster', help='the image shown before it plays (default: a frame 1 s in)')
    encode_parser.add_argument('--captions', help="an .srt of what's said, for a video without burned-in captions")
    encode_parser.set_defaults(run=encode)

    upload_parser = commands.add_parser('upload', help='copy an encoded video to R2')
    upload_parser.add_argument('handle')
    upload_parser.set_defaults(run=upload)

    args = parser.parse_args()
    args.run(args)


if __name__ == '__main__':
    main()
