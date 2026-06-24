<p align="center">
  <img src="assets/defluff.png" alt="defluff" width="96">
</p>

<h1 align="center">defluff&nbsp;·&nbsp;YouTube</h1>

<p align="center"><strong>Play only the parts of a video that matter.</strong></p>

A static, build-free page. It plays **only** the timestamp ranges it's given —
seamlessly skipping everything in between — and shows each highlight's title and
summary in a collapsible strip above the player.

## Link formats

There are two ways to pass data to the page.

### 1. Compressed link (what the backend generates)

The full reel — video plus one entry per highlight (range + title + summary) — is
JSON, gzipped, and base64url-encoded into the URL **hash**:

```
https://<host>/#d=<base64url(gzip(json))>
```

```jsonc
// the JSON that gets gzipped
{
  "v": "dQw4w9WgXcQ",          // video id (or a full YouTube url)
  "h": [                       // one object per kept range
    { "s": 0,  "e": 5,  "title": "The hook",     "summary": "Multi-line text…\nnewlines preserved." },
    { "s": 45, "e": 60, "title": "The evidence", "summary": "…" },
    { "s": 90, "e": 95, "title": "The takeaway", "summary": "…" }
  ]
}
```

Each highlight: `s`/`e` are start/end in seconds; `title`/`summary` are shown
while that range plays (both optional). As each range starts, the header
crossfades to that highlight's text.

Why the hash + gzip: the summaries can be long, and raw URLs get truncated around
~2000 chars by some clients/proxies. The hash isn't sent to the server (so it
dodges request/proxy limits) and keeps the page **fully static** — nothing is
fetched at view time. gzip then buys a lot of room: a realistic multi-highlight
reel lands in a ~350–500 char URL.

#### How much fits

"Content" = all titles + summaries combined (video id + timestamps are
negligible after compression). Conservative measured capacity:

| URL budget | Near-incompressible floor | Typical English |
| --- | --- | --- |
| ~2,000 chars (share-safe everywhere) | ~1,600 chars | ~2,200–5,000 chars |
| ~8,000 chars (browser / most apps) | ~7,500 chars | ~10,000+ chars |

Non-ASCII (emoji, CJK) is multi-byte, so it fits fewer characters. Don't embed
incompressible blobs (image data, other URLs) in summaries.

#### Building it (Python — drop into the backend)

```python
import json, gzip, base64

def build_highlight_url(base, video_id, highlights):
    # highlights = [{"s": 0, "e": 5, "title": "...", "summary": "..."}, ...]
    payload = {"v": video_id, "h": highlights}
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    packed = base64.urlsafe_b64encode(gzip.compress(raw, 9)).rstrip(b"=").decode()
    return f"{base}/#d={packed}"
```

The page decodes it with the browser-native `DecompressionStream("gzip")` — no
JS library needed.

### 2. Plain query params (quick / hand-written links)

For simple links without per-range text:

```
https://<host>/?v=VIDEO_ID&s=0-5,45-60,2:00-2:10
```

| Param | Meaning |
| --- | --- |
| `v` | YouTube video. Bare 11-char id, or a full `watch?v=` / `youtu.be/` / `/embed/` / `/shorts/` link. Aliases: `video`, `id`, `url`. |
| `s` | Comma-separated `start-end` ranges to **keep**. Times in seconds (`45`) or `mm:ss` / `hh:mm:ss`. Alias: `segments`. |

Ranges are sorted automatically; anything outside them is skipped. Omit `s` to
play the whole video. With no per-range text the player runs immersive (full-bleed).

## Interface

- The title/summary strip takes ~15% of the height; the video fills the rest as
  the largest 16:9 box that fits.
- The **top-right toggle** collapses the strip so the video covers the whole
  viewport, and expands it again.

## Running

```sh
python3 -m http.server 8000
# then open http://localhost:8000/?v=dQw4w9WgXcQ&s=0-5,45-60,90-95
```

## Notes

- If the browser blocks autoplay-with-sound, a single tap on the **Play** screen
  starts it.
- Scrubbing into a skipped region jumps you forward to the next kept range.

The wordmark is shared with [Defluff](../defluff).
