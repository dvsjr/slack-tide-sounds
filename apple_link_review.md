# Apple Link Review

Reviewed: 2026-09-03

## Finding

The missing `Download` links in `slack_tide_sounds_playlists.md` are primarily a processing limitation, not evidence that the Spinitron pages lacked Apple links.

The source pages render an Apple button for every song row, but the button is static HTML like:

```html
<a class="buy-link" href="#" ... data-vendor="apple">
```

The final Apple Music URL is resolved later by Spinitron's browser JavaScript. The first scraper only called Spinitron's server-side `/m/spin/merch?vendor=apple...` endpoint, which returned URLs for only a small subset of songs.

## Counts

- Playlists checked: 198
- Song rows in Spinitron pages: 8,863
- Apple buttons in Spinitron pages: 8,863
- Pages where song rows and Apple buttons differed: 0
- `Download` links captured in the original Markdown: 254

## Spot Checks

- `Sep 1, 2026 - Bruce`: `Patio - Boy Scout` had no `Download` link in the Markdown, but the Spinitron page has an Apple button for the row.
- `Oct 11, 2022 - Indira Ganesan`: the page has 34 song rows and 34 Apple buttons. The first row, `The Zombies - Time of the Season`, has an Apple button in the page source.

## Additional Audit

I also tested Apple/iTunes public search as a fallback. It successfully found `Patio - Boy Scout`, but a broad concurrent audit of all missing entries triggered `403 Forbidden` responses from Apple's public search API. Because of that rate limiting, `apple_link_audit.csv` should be read as an experimental audit, not as a definitive list of songs unavailable on Apple Music.

## Conclusion

The current Markdown is complete for songs and dates, but incomplete for Apple Music URLs. To fully populate the Apple links, the next best approach is to use Apple Music catalog search in a slower, cached, resumable pass, ideally with official Apple Music API credentials or a carefully rate-limited public iTunes search fallback.
