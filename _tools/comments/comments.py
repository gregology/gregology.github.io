#!/usr/bin/env python3
"""Moves comments between the comments service (gregology/comments) and the build.

  comments.py snapshot           Before building: write every published comment to
                                 _data/comments.json, and the snapshot's id to $GITHUB_OUTPUT.
  comments.py deployment <id>    After deploying: send the service the pages that take comments
                                 (written by the build), and tell it that snapshot is live.

Needs COMMENTS_TOKEN, this site's token.

If the service can't be reached, `snapshot` warns and leaves _data/comments.json as it is (the
workflow restores the last one there first), so the site still builds. A snapshot that's never
reported as deployed changes nothing, so running `snapshot` locally is safe.
"""

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVICE = "https://comments.gregology.net"
COMMENTS_FILE = ROOT / "_data" / "comments.json"
# Written by _plugins/archived_comments.rb
PAGES_FILE = ROOT / ".jekyll-cache" / "comment-pages.json"


def call(method: str, path: str, body: dict) -> dict:
    request = urllib.request.Request(
        f"{SERVICE}/v1/site/{path}",
        method=method,
        data=json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['COMMENTS_TOKEN']}",
            "Content-Type": "application/json",
            "User-Agent": "gregology.net-deploy",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def git_sha() -> str | None:
    if os.environ.get("GITHUB_SHA"):
        return os.environ["GITHUB_SHA"]
    try:
        return subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True,
                              text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def output(name: str, value: str) -> None:
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as file:
            file.write(f"{name}={value}\n")


def snapshot() -> None:
    try:
        result = call("POST", "snapshots", {"git_sha": git_sha()})
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as error:
        print(f"::warning::Couldn't fetch comments ({error}); building with "
              f"{COMMENTS_FILE.relative_to(ROOT)} as it is")
        output("snapshot_id", "")
        return

    threads = result["threads"]
    COMMENTS_FILE.write_text(json.dumps(threads, indent=2, ensure_ascii=False) + "\n")
    print(f"Snapshot {result['snapshot_id']}: {sum(map(len, threads.values()))} comments "
          f"in {len(threads)} threads")
    output("snapshot_id", str(result["snapshot_id"]))


def deployment(snapshot_id: str) -> None:
    pages = json.loads(PAGES_FILE.read_text())
    for attempt in range(1, 4):
        try:
            call("PUT", "pages", pages)
            result = call("POST", "deployments", {"snapshot_id": int(snapshot_id), "git_sha": git_sha(),
                                                  "run_id": os.environ.get("GITHUB_RUN_ID")})
            print(f"Deployment {result['deployment_id']} recorded: comments up to "
                  f"{result['watermark']} are live; {len(pages['pages'])} pages take comments")
            return
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"Attempt {attempt}: {error}")
            time.sleep(10 * attempt)
    # The site is live either way. Until this is recorded, new pages take no comments, and pages
    # may fetch comments they already show, which the page script puts in the same place.
    print("::error::Couldn't tell the comments service about this deployment")
    sys.exit(1)


if __name__ == "__main__":
    if sys.argv[1:2] == ["snapshot"]:
        snapshot()
    elif sys.argv[1:2] == ["deployment"] and len(sys.argv) == 3:
        deployment(sys.argv[2])
    else:
        sys.exit(__doc__)
