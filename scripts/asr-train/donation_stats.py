"""Counts the recitations people have shared (workers/recordings), without downloading audio.

Prints totals only (donors, clips, hours, verified hours, countries), never a donor id, ayah
text or recording, so it is safe to run in CI logs. "Verified" uses the same rule as
pull_donations.py: every word marked correct by the checker, and the person didn't say they
made mistakes. Uses the Cloudflare API token the recordings service deploys with.

Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   [R2_BUCKET=mihrab-recordings]
Usage: python scripts/asr-train/donation_stats.py
"""
from __future__ import annotations

import json
import os
import sys
import urllib.parse
import urllib.request
from collections import Counter

API = "https://api.cloudflare.com/client/v4/accounts/{account}/r2/buckets/{bucket}"


def get(url: str, token: str) -> bytes:
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main() -> None:
    token, account = os.environ["CLOUDFLARE_API_TOKEN"], os.environ["CLOUDFLARE_ACCOUNT_ID"]
    base = API.format(account=account, bucket=os.environ.get("R2_BUCKET", "mihrab-recordings"))
    keys: list[str] = []
    wav_bytes = 0
    cursor = ""
    while True:
        q = {"prefix": "clips/", "per_page": "1000"} | ({"cursor": cursor} if cursor else {})
        page = json.loads(get(f"{base}/objects?{urllib.parse.urlencode(q)}", token))
        if not page.get("success", False):
            sys.exit(f"Cloudflare API error: {page.get('errors')}")
        for o in page.get("result", []):
            if o["key"].endswith(".json"):
                keys.append(o["key"])
            elif o["key"].endswith(".wav"):
                wav_bytes += int(o.get("size", 0))
        info = page.get("result_info") or {}
        cursor = info.get("cursor") or ""
        if not info.get("is_truncated") or not cursor:
            break

    donors: set[str] = set()
    countries: Counter[str] = Counter()
    seconds = verified = 0.0
    clips = verified_clips = 0
    days: Counter[str] = Counter()
    for key in keys:
        _, donor, day, _ = key.split("/", 3)
        meta = json.loads(get(f"{base}/objects/{urllib.parse.quote(key, safe='')}", token))
        if meta.get("app") == "ci-check":
            continue
        s = float(meta.get("seconds") or 0)
        statuses = meta.get("statuses") or []
        sure = bool(statuses) and all(x == "correct" for x in statuses) and meta.get("selfConfirmed") is not False
        clips += 1
        seconds += s
        donors.add(donor)
        days[day[:7]] += 1
        countries[meta.get("country") or "?"] += 1
        if sure:
            verified_clips += 1
            verified += s

    report = [
        "### Shared recitations",
        "",
        "| Measure | Value |",
        "| --- | --- |",
        f"| Donors | {len(donors)} |",
        f"| Clips | {clips} |",
        f"| Hours shared | {seconds / 3600:.2f} |",
        f"| Clips verified by the checker | {verified_clips} |",
        f"| Hours verified | {verified / 3600:.2f} (training starts at about 5) |",
        f"| Countries | {len(countries)} |",
        f"| Storage used | {wav_bytes / 1e9:.2f} GB of 10 GB free |",
        f"| Clips by month | {', '.join(f'{m}: {n}' for m, n in sorted(days.items())) or 'none'} |",
    ]
    text = "\n".join(report)
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text + "\n")


if __name__ == "__main__":
    main()
