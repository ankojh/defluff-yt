<p align="center">
  <img src="assets/defluff.png" alt="defluff" width="96">
</p>

<h1 align="center">defluff&nbsp;·&nbsp;YouTube</h1>

<p align="center"><strong>Play only the parts of a video that matter.</strong></p>

Open the page with a YouTube video and a list of timestamp ranges in the URL.
The video autoplays and plays **only** those ranges, seamlessly skipping
everything in between.

## Usage

```
index.html?v=VIDEO_ID&s=0-5,45-60,2:00-2:10
```

| Param | Meaning |
| --- | --- |
| `v` | YouTube video. Accepts a bare 11-char id, or pass a full link as `url=` (a `youtube.com/watch?v=…`, `youtu.be/…`, `/embed/…`, or `/shorts/…`). |
| `s` | Comma-separated `start-end` ranges to **keep**. Times are seconds (`45`) or `mm:ss` / `hh:mm:ss` (`2:00`, `1:02:05`). Aliases: `segments`, `t`. |

Ranges are sorted automatically, and anything outside them is skipped. Omit `s`
to just play the whole video.

### Example

```
index.html?v=dQw4w9WgXcQ&s=0-5,45-60,90-95
```

Plays seconds 0–5, then 45–60, then 90–95, then stops.

## Running

It's a single static page — no build step. Serve the folder with anything:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/?v=dQw4w9WgXcQ&s=0-5,45-60,90-95
```

## Notes

- If the browser blocks autoplay-with-sound, a single tap on the **Play** screen
  starts it.
- Manual scrubbing into a skipped region jumps you forward to the next kept range.

The wordmark is shared with [Defluff](../defluff).
