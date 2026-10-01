#!/usr/bin/env python3
import csv
import json
import re
import string
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from difflib import SequenceMatcher
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


SOURCE = Path("slack_tide_sounds_playlists.md")
OUT_MD = Path("/private/tmp/slack_tide_sounds_playlists_with_apple_search.md")
OUT_CSV = Path("/private/tmp/apple_link_audit.csv")
ITUNES_SEARCH = "https://itunes.apple.com/search"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"


def normalize(value):
    value = value.lower()
    value = value.replace("&", "and")
    value = value.translate(str.maketrans("", "", string.punctuation))
    return re.sub(r"\s+", " ", value).strip()


def similarity(left, right):
    return SequenceMatcher(None, normalize(left), normalize(right)).ratio()


def fetch_json(url, retries=3):
    error = None
    for attempt in range(retries):
        try:
            req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urlopen(req, timeout=8) as response:
                return json.loads(response.read().decode("utf-8", "replace"))
        except Exception as exc:
            error = exc
            time.sleep(0.5 * (attempt + 1))
    return {"error": str(error), "results": []}


def best_itunes_match(artist, title):
    query = f"{artist} {title}"
    url = f"{ITUNES_SEARCH}?{urlencode({'term': query, 'entity': 'song', 'country': 'US', 'limit': '5'})}"
    data = fetch_json(url)
    best = None
    for item in data.get("results", []):
        candidate_artist = item.get("artistName", "")
        candidate_title = item.get("trackName", "")
        artist_score = similarity(artist, candidate_artist)
        title_score = similarity(title, candidate_title)
        score = (artist_score * 0.45) + (title_score * 0.55)
        if not best or score > best["score"]:
            best = {
                "score": score,
                "artist_score": artist_score,
                "title_score": title_score,
                "artist": candidate_artist,
                "title": candidate_title,
                "url": item.get("trackViewUrl", ""),
            }

    if best and best["url"] and best["artist_score"] >= 0.82 and best["title_score"] >= 0.84:
        return best
    return best or {"score": 0, "artist_score": 0, "title_score": 0, "artist": "", "title": "", "url": ""}


def parse_missing(lines):
    missing = []
    current_heading = ""
    for line_no, line in enumerate(lines, 1):
        if line.startswith("## "):
            current_heading = line[3:].strip()
            continue
        if not line.startswith("- ") or "[Download](" in line:
            continue
        entry = line[2:].strip()
        if " - " not in entry:
            continue
        artist, title = entry.split(" - ", 1)
        missing.append(
            {
                "line_no": line_no,
                "heading": current_heading,
                "artist": artist.replace("\\[", "[").replace("\\]", "]"),
                "title": title.replace("\\[", "[").replace("\\]", "]"),
                "entry": entry,
            }
        )
    return missing


def main():
    lines = SOURCE.read_text(encoding="utf-8").splitlines()
    missing = parse_missing(lines)
    unique = {}
    for item in missing:
        unique.setdefault((normalize(item["artist"]), normalize(item["title"])), item)

    print(f"missing entries: {len(missing)}")
    print(f"unique artist/title queries: {len(unique)}")

    results = {}
    with ThreadPoolExecutor(max_workers=40) as executor:
        future_to_key = {
            executor.submit(best_itunes_match, item["artist"], item["title"]): key
            for key, item in unique.items()
        }
        for done, future in enumerate(as_completed(future_to_key), 1):
            key = future_to_key[future]
            try:
                results[key] = future.result()
            except Exception as exc:
                results[key] = {"score": 0, "artist_score": 0, "title_score": 0, "artist": "", "title": "", "url": "", "error": str(exc)}
            if done % 250 == 0 or done == len(unique):
                print(f"searched {done}/{len(unique)}", flush=True)

    line_updates = {}
    audit_rows = []
    added = 0
    for item in missing:
        key = (normalize(item["artist"]), normalize(item["title"]))
        result = results[key]
        status = "added" if result.get("url") and result.get("artist_score", 0) >= 0.82 and result.get("title_score", 0) >= 0.84 else "unmatched"
        if status == "added":
            added += 1
            line_updates[item["line_no"]] = f"- {item['entry']} ([Download]({result['url']}))"
        audit_rows.append(
            {
                "status": status,
                "playlist": item["heading"],
                "source_artist": item["artist"],
                "source_title": item["title"],
                "matched_artist": result.get("artist", ""),
                "matched_title": result.get("title", ""),
                "artist_score": f"{result.get('artist_score', 0):.3f}",
                "title_score": f"{result.get('title_score', 0):.3f}",
                "apple_url": result.get("url", "") if status == "added" else "",
                "best_candidate_url": result.get("url", ""),
            }
        )

    new_lines = [
        line_updates.get(index, line)
        for index, line in enumerate(lines, 1)
    ]
    OUT_MD.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    with OUT_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(audit_rows[0].keys()))
        writer.writeheader()
        writer.writerows(audit_rows)

    print(json.dumps({"original_missing": len(missing), "added": added, "still_unmatched": len(missing) - added}, indent=2))
    print(str(OUT_MD))
    print(str(OUT_CSV))


if __name__ == "__main__":
    main()
