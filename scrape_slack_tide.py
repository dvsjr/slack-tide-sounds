#!/usr/bin/env python3
import html
import json
import re
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin
from urllib.request import Request, urlopen


BASE = "https://widgets.spinitron.com"
SHOW_PATH = "/WOMR/show/252042/Slack-Tide-Sounds"
MERCH_URL = f"{BASE}/m/spin/merch"
TARGET_DATE = datetime(2022, 10, 11)
OUTFILE = Path("/private/tmp/slack_tide_sounds_playlists.md")
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"


def fetch(url, accept="text/html", retries=3):
    last_error = None
    for attempt in range(retries):
        try:
            req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
            with urlopen(req, timeout=30) as response:
                return response.read().decode("utf-8", "replace")
        except (HTTPError, URLError, TimeoutError) as exc:
            last_error = exc
            time.sleep(0.7 * (attempt + 1))
    raise RuntimeError(f"Could not fetch {url}: {last_error}")


def strip_tags(value):
    value = re.sub(r"<[^>]+>", "", value)
    return html.unescape(value).replace("\xa0", " ").strip()


def parse_playlist_list(page_html):
    playlists = []
    for block in re.findall(r'<div class="list-item" data-key="(\d+)">(.*?)</div>\s*</div>\s*</div>', page_html, re.S):
        playlist_id, item_html = block
        href_match = re.search(r'href="([^"]*/WOMR/pl/%s/[^"]*)"' % playlist_id, item_html)
        timeslot_match = re.search(r'<p class="timeslot">(.*?)</p>', item_html, re.S)
        dj_match = re.search(r'<p class="dj-name">\s*With\s*(.*?)\s*</p>', item_html, re.S)
        if not href_match or not timeslot_match:
            continue

        timeslot = strip_tags(timeslot_match.group(1))
        date_text = re.split(r"\s+\d{1,2}:\d{2}", timeslot, maxsplit=1)[0]
        try:
            date = datetime.strptime(date_text, "%b %d, %Y")
        except ValueError:
            continue

        dj = strip_tags(dj_match.group(1)) if dj_match else ""
        href = urljoin(BASE, href_match.group(1))
        playlists.append(
            {
                "id": playlist_id,
                "date": date,
                "date_text": date.strftime("%b %-d, %Y"),
                "timeslot": timeslot,
                "dj": dj,
                "url": href,
            }
        )
    return playlists


def collect_playlist_links():
    playlists_by_id = OrderedDict()
    page = 1
    while True:
        url = f"{BASE}{SHOW_PATH}" if page == 1 else f"{BASE}{SHOW_PATH}?page={page}"
        page_html = fetch(url)
        found = parse_playlist_list(page_html)
        if not found:
            break

        for playlist in found:
            playlists_by_id.setdefault(playlist["id"], playlist)

        if any(item["date"].date() <= TARGET_DATE.date() for item in found):
            break

        has_more = re.search(r'class="infpager infpager_next"[^>]+data-has-more="1"', page_html)
        if not has_more:
            break
        page += 1

    selected = []
    for playlist in playlists_by_id.values():
        selected.append(playlist)
        if playlist["date"].date() <= TARGET_DATE.date():
            break
    return selected


def parse_spins(playlist_html):
    spins = []
    for match in re.finditer(r'<tr[^>]+class="spin-item"[^>]+data-spin="([^"]*)"', playlist_html):
        raw = html.unescape(match.group(1))
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            continue
        artist = (data.get("a") or "").strip()
        song = (data.get("s") or "").strip()
        if not artist and not song:
            continue
        spins.append(
            {
                "isrc": (data.get("i") or "").strip(),
                "artist": artist,
                "song": song,
                "release": (data.get("r") or "").strip(),
            }
        )
    return spins


def spin_key(spin):
    return (spin["isrc"], spin["artist"], spin["song"], spin["release"])


def fetch_apple_link(spin):
    params = {
        "vendor": "apple",
        "i": spin["isrc"],
        "a": spin["artist"],
        "s": spin["song"],
        "r": spin["release"],
    }
    url = f"{MERCH_URL}?{urlencode({k: v for k, v in params.items() if v})}"
    try:
        body = fetch(url, accept="application/json")
        vendor_url = json.loads(body).get("vendorUrl") or ""
    except Exception:
        vendor_url = ""
    return vendor_url


def md_escape(text):
    return text.replace("[", "\\[").replace("]", "\\]")


def build_markdown(playlists):
    playlist_spins = []
    unique_spins = OrderedDict()

    for index, playlist in enumerate(playlists, 1):
        print(f"playlist {index}/{len(playlists)} {playlist['date_text']} {playlist['dj']}".strip(), flush=True)
        playlist_html = fetch(playlist["url"])
        spins = parse_spins(playlist_html)
        playlist_spins.append((playlist, spins))
        for spin in spins:
            unique_spins.setdefault(spin_key(spin), spin)

    print(f"resolving Apple links for {len(unique_spins)} unique tracks", flush=True)
    apple_links = {}
    completed = 0
    with ThreadPoolExecutor(max_workers=16) as executor:
        future_to_key = {
            executor.submit(fetch_apple_link, spin): key
            for key, spin in unique_spins.items()
        }
        for future in as_completed(future_to_key):
            key = future_to_key[future]
            try:
                apple_links[key] = future.result()
            except Exception:
                apple_links[key] = ""
            completed += 1
            if completed % 250 == 0 or completed == len(unique_spins):
                print(f"Apple links {completed}/{len(unique_spins)}", flush=True)

    lines = [
        "# Slack Tide Sounds Playlists",
        "",
        f"Source: [{BASE}{SHOW_PATH}]({BASE}{SHOW_PATH})",
        "",
    ]
    stats = {"songs": 0, "apple_links": 0, "missing_apple": 0}

    for playlist, spins in playlist_spins:
        heading = playlist["date_text"]
        if playlist["dj"]:
            heading += f" - {playlist['dj']}"
        lines.extend([f"## {heading}", ""])

        if not spins:
            lines.append("_No songs found on the playlist page._")
        for spin in spins:
            stats["songs"] += 1
            label = f"{md_escape(spin['artist'])} - {md_escape(spin['song'])}".strip(" -")
            link = apple_links.get(spin_key(spin), "")
            if link:
                stats["apple_links"] += 1
                lines.append(f"- {label} ([Download]({link}))")
            else:
                stats["missing_apple"] += 1
                lines.append(f"- {label}")
        lines.append("")

    OUTFILE.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    return stats


def main():
    playlists = collect_playlist_links()
    stats = build_markdown(playlists)
    print(
        json.dumps(
            {
                "playlists": len(playlists),
                "songs": stats["songs"],
                "apple_links": stats["apple_links"],
                "missing_apple": stats["missing_apple"],
                "outfile": str(OUTFILE.resolve()),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
