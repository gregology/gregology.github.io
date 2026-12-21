#!/usr/bin/env python3
"""Moves comments between the comments service (gregology/gregology_api) and the build.

  comments.py snapshot           Before building: write every published comment to
                                 comments/<page>.json, and the snapshot's id to $GITHUB_OUTPUT.
  comments.py deployment <id>    After deploying: tell the service that snapshot is live, with
                                 the pages that take comments (written by the build).

Needs COMMENTS_BUILD_TOKEN. COMMENTS_API defaults to https://api.gregology.net.

If the service can't be reached, `snapshot` warns and leaves comments/ as it is (the workflow
restores the last snapshot there first), so the site still builds. A snapshot that's never
reported as deployed changes nothing, so running `snapshot` locally is safe.
"""

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COMMENTS = ROOT / "comments"
# Written by _plugins/archived_comments.rb
THREADS_FILE = ROOT / ".jekyll-cache" / "comment-threads.json"
API = os.environ.get("COMMENTS_API", "https://api.gregology.net").rstrip("/")


def call(path: str, body: dict) -> dict:
    request = urllib.request.Request(
        f"{API}{path}",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['COMMENTS_BUILD_TOKEN']}",
            "Content-Type": "application/json",
            "User-Agent": "gregology.net-deploy",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def relative_path(url: str) -> Path:
    """The same rule as ArchivedComments.relative_path: /2026/11/post/ -> 2026/11/post.json"""
    path = url.strip("/")
    for suffix in (".html", ".htm"):
        path = path.removesuffix(suffix)
    return Path(f"{path or 'index'}.json")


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
        result = call("/v1/build/snapshots", {"git_sha": git_sha()})
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError) as error:
        print(f"::warning::Couldn't fetch comments ({error}); building with the comments in "
              f"{COMMENTS.relative_to(ROOT)}/ as they are")
        output("snapshot_id", "")
        return

    if COMMENTS.exists():
        shutil.rmtree(COMMENTS)
    for url, comments in result["threads"].items():
        file = COMMENTS / relative_path(url)
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps({"url": url, "comments": comments}, indent=2,
                                   ensure_ascii=False) + "\n")
    count = sum(len(c) for c in result["threads"].values())
    print(f"Snapshot {result['snapshot_id']}: {count} comments on {len(result['threads'])} pages")
    output("snapshot_id", str(result["snapshot_id"]))


def deployment(snapshot_id: str) -> None:
    paths = json.loads(THREADS_FILE.read_text())
    body = {"snapshot_id": int(snapshot_id), "git_sha": git_sha(),
            "run_id": os.environ.get("GITHUB_RUN_ID"), "paths": paths}
    for attempt in range(1, 4):
        try:
            result = call("/v1/build/deployments", body)
            print(f"Deployment {result['deployment_id']} recorded: comments up to "
                  f"{result['watermark']} are live; {len(paths)} pages take comments")
            return
        except (urllib.error.URLError, TimeoutError) as error:
            print(f"Attempt {attempt}: {error}")
            time.sleep(10 * attempt)
    # The site is live either way. Until this is recorded, pages may fetch comments they
    # already show, which the page script skips.
    print("::error::Couldn't tell the comments service about this deployment")
    sys.exit(1)


if __name__ == "__main__":
    if sys.argv[1:2] == ["snapshot"]:
        snapshot()
    elif sys.argv[1:2] == ["deployment"] and len(sys.argv) == 3:
        deployment(sys.argv[2])
    else:
        sys.exit(__doc__)
