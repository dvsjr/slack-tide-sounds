#!/usr/bin/env python3
"""Append new WOMR playlist metadata while preserving existing song IDs."""

import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo

from scrape_slack_tide import BASE, SHOW_PATH, fetch, fetch_apple_link, parse_playlist_list, parse_spins, spin_key


ARCHIVE = Path(__file__).resolve().parent / "slack-tide-site" / "archive.md"
EPISODE_HEADING = re.compile(r"^## (\w{3} \d{1,2}, \d{4})(?: - (.+))?$", re.MULTILINE)
CATALOG_LINK = re.compile(r"^- (.+?) \(\[Download\]\(https://music\.apple\.com/[^\s]+\)\)$", re.MULTILINE)
HAS_NEXT_PAGE = re.compile(r'class="infpager infpager_next"[^>]+data-has-more="1"')


def one_line(text):
    return " ".join(text.split())


def song_key(label):
    return one_line(unicodedata.normalize("NFKC", label).lower())


def missing_playlists(existing, today):
    # Revisit recent broadcasts in case WOMR posted a playlist late.
    cutoff = max(date for date, _ in existing) - timedelta(days=28)
    seen = set()
    page_number = 1
    while True:
        url = f"{BASE}{SHOW_PATH}"
        if page_number > 1:
            url += f"?page={page_number}"
        listing = fetch(url)
        playlists = parse_playlist_list(listing)
        if not playlists or not any(playlist["id"] not in seen for playlist in playlists):
            raise RuntimeError(f"No new playlist listings could be read from page {page_number}.")
        for playlist in playlists:
            if playlist["id"] in seen:
                continue
            seen.add(playlist["id"])
            date = playlist["date"].date()
            host = one_line(playlist["dj"])
            if cutoff <= date < today and (date, host) not in existing:
                yield playlist
        if min(playlist["date"].date() for playlist in playlists) <= cutoff or not HAS_NEXT_PAGE.search(listing):
            break
        page_number += 1


def catalog_link(spin):
    url = fetch_apple_link(spin)
    if not isinstance(url, str) or any(char.isspace() for char in url):
        return ""
    try:
        link = urlsplit(url)
    except ValueError:
        return ""
    track_ids = parse_qs(link.query).get("i", [])
    if (
        link.scheme != "https"
        or link.netloc != "music.apple.com"
        or not link.path.startswith("/us/album/")
        or not re.fullmatch(r"[0-9]+", ",".join(track_ids))
    ):
        return ""
    return urlunsplit((link.scheme, link.netloc, link.path, urlencode({"i": track_ids[0]}), ""))


def main():
    archive = ARCHIVE.read_text(encoding="utf-8")
    existing = {
        (datetime.strptime(date, "%b %d, %Y").date(), host or "")
        for date, host in EPISODE_HEADING.findall(archive)
    }
    if not existing:
        raise RuntimeError("The archive contains no recognizable episode headings.")
    today = datetime.now(ZoneInfo("America/New_York")).date()
    playlists = sorted(missing_playlists(existing, today), key=lambda item: (item["date"], item["id"]))
    known_links = {song_key(label) for label in CATALOG_LINK.findall(archive)}
    new_episodes = []
    new_tracks = {}
    for playlist in playlists:
        host = one_line(playlist["dj"])
        key = (playlist["date"].date(), host)
        if key in existing:
            continue
        spins = [
            spin for spin in parse_spins(fetch(playlist["url"]))
            if spin["artist"] and spin["song"]
        ]
        if not spins:
            print(f"No tracks yet for {playlist['date_text']}. This episode will be checked again.")
            continue
        existing.add(key)
        new_episodes.append((playlist, host, spins))
        for spin in spins:
            label = f"{one_line(spin['artist'])} - {one_line(spin['song'])}"
            if song_key(label) not in known_links:
                new_tracks.setdefault(spin_key(spin), spin)

    if not new_episodes:
        print("No new episodes with track listings.")
        return

    with ThreadPoolExecutor(max_workers=6) as executor:
        apple_links = dict(zip(new_tracks, executor.map(catalog_link, new_tracks.values())))
    lines = [archive.rstrip("\n")]
    for playlist, host, spins in new_episodes:
        heading = f"## {playlist['date_text']}"
        lines.extend(["", f"{heading} - {host}" if host else heading, ""])
        for spin in spins:
            label = f"{one_line(spin['artist'])} - {one_line(spin['song'])}"
            link = apple_links.get(spin_key(spin))
            lines.append(f"- {label} ([Download]({link}))" if link else f"- {label}")
        print(f"Added {playlist['date_text']}: {len(spins)} tracks.")

    temporary = ARCHIVE.with_suffix(".md.tmp")
    temporary.write_text("\n".join(lines) + "\n", encoding="utf-8")
    temporary.replace(ARCHIVE)


if __name__ == "__main__":
    main()
