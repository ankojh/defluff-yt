"use strict";

// =========================================================================
// Highlight data can arrive two ways:
//
//   1. Compressed, self-contained link (what the backend generates):
//        /#d=<base64url(gzip(json))>
//      where json = { v, h }
//        v : YouTube video id (or full url)
//        h : [ { s, e, title, summary }, ... ]   one entry per kept range
//            s, e    : start / end in seconds
//            title   : shown in the header while this range plays
//            summary : shown in the header while this range plays
//
//   2. Plain query params (handy for quick / hand-written links, no per-range
//      text):
//        /?v=VIDEO_ID&s=0-5,45-60,2:00-2:10
//
// gzip keeps the (now per-range) text well under the ~2000-char URL budget,
// and the hash keeps the page fully static — nothing is fetched at view time.
// =========================================================================

// ---- parsing helpers -----------------------------------------------------

function extractVideoId(raw) {
  if (!raw) return null;
  raw = String(raw).trim();
  if (/^[\w-]{11}$/.test(raw)) return raw; // bare id
  try {
    const u = new URL(raw, location.href);
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/\/(embed|shorts|v)\/([\w-]{11})/);
    if (m) return m[2];
    if (/youtu\.be$/.test(u.hostname)) {
      const id = u.pathname.slice(1, 12);
      if (/^[\w-]{11}$/.test(id)) return id;
    }
  } catch (e) { /* not a URL */ }
  return null;
}

// "90", "1:30", "1:02:05" -> seconds
function parseTime(str) {
  if (str == null) return NaN;
  str = String(str).trim();
  if (str === "") return NaN;
  if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str);
  const parts = str.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// Normalize any supported segment source into [{start, end, title, summary}]
//  - array of highlight objects:  [{s, e, title, summary}, ...]
//  - "0-5,45-60,2:00-2:10" string (no per-range text)
function buildSegments(source) {
  let segs;
  if (Array.isArray(source)) {
    segs = source.map((h) => ({
      start: parseTime(h.s != null ? h.s : h.start),
      end: parseTime(h.e != null ? h.e : h.end),
      title: (h.title || "").trim(),
      summary: (h.summary || h.content || "").trim(),
    }));
  } else {
    segs = String(source || "")
      .split(",")
      .filter(Boolean)
      .map((range) => {
        const [a, b] = range.split("-");
        return { start: parseTime(a), end: parseTime(b), title: "", summary: "" };
      });
  }
  return segs
    .filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start)
    .sort((x, y) => x.start - y.start);
}

// ---- compressed payload decode ------------------------------------------

function base64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new TextDecoder().decode(buf);
}

async function readPayload() {
  // 1) compressed hash payload
  const hash = location.hash.replace(/^#/, "");
  const packed = new URLSearchParams(hash).get("d");
  if (packed) {
    try {
      const obj = JSON.parse(await gunzip(base64urlToBytes(packed)));
      return {
        videoId: extractVideoId(obj.v),
        segments: buildSegments(obj.h || obj.s),
      };
    } catch (e) {
      console.error("Could not decode highlight payload:", e);
    }
  }
  // 2) plain query params
  const p = new URLSearchParams(location.search);
  return {
    videoId: extractVideoId(p.get("v") || p.get("video") || p.get("id") || p.get("url")),
    segments: buildSegments(p.get("s") || p.get("segments")),
  };
}

// ---- DOM -----------------------------------------------------------------

const stage = document.getElementById("stage");
const startOverlay = document.getElementById("start");
const endOverlay = document.getElementById("end");
const errorOverlay = document.getElementById("error");
const progress = document.getElementById("progress");
const progressFill = document.getElementById("progress-fill");
const startLabel = document.getElementById("start-label");
const infoText = document.querySelector(".info-text");
const counterEl = document.getElementById("counter");
const titleEl = document.getElementById("title");
const summaryEl = document.getElementById("summary");

function showError(html) {
  startOverlay.hidden = true;
  endOverlay.hidden = true;
  errorOverlay.hidden = false;
  document.getElementById("error-text").innerHTML = html;
}

// ---- player state --------------------------------------------------------

let videoId = null;
let segments = [];
let totalKept = 0;
let shownIndex = -1; // which highlight's text is currently in the header
let player = null;
let ready = false;
let finished = false;
let seekGuardUntil = 0; // ignore the playhead briefly after a programmatic seek

// Show the title/summary for highlight `i`, with a quick crossfade.
function showHighlight(i) {
  if (i === shownIndex || !segments[i]) return;
  const first = shownIndex === -1;
  shownIndex = i;
  const h = segments[i];
  const apply = () => {
    counterEl.textContent = segments.length > 1 ? `Highlight ${i + 1} / ${segments.length}` : "";
    counterEl.style.display = counterEl.textContent ? "" : "none";
    titleEl.textContent = h.title;
    titleEl.style.display = h.title ? "" : "none";
    summaryEl.textContent = h.summary;
    summaryEl.style.display = h.summary ? "" : "none";
  };
  if (first) { apply(); return; }
  infoText.classList.add("swap");
  setTimeout(() => { apply(); infoText.classList.remove("swap"); }, 150);
}

// Draw the dividers between highlights on the progress bar.
function drawTicks() {
  if (totalKept <= 0) return;
  let acc = 0;
  for (let i = 0; i < segments.length - 1; i++) {
    acc += segments[i].end - segments[i].start;
    const tick = document.createElement("div");
    tick.className = "tick";
    tick.style.left = (acc / totalKept) * 100 + "%";
    progress.appendChild(tick);
  }
}

// ---- YouTube IFrame player ----------------------------------------------

function loadApi() {
  const tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
}

window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player("player", {
    videoId: videoId,
    playerVars: {
      autoplay: 1,
      controls: 1,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      iv_load_policy: 3,
    },
    events: { onReady: onReady, onStateChange: onStateChange },
  });
};

function seekTo(seconds) {
  seekGuardUntil = performance.now() + 350;
  player.seekTo(seconds, true);
}

function onReady() {
  ready = true;
  // No segments given -> play the whole video as one segment.
  if (segments.length === 0) {
    const dur = player.getDuration() || 0;
    if (dur > 0) {
      segments = [{ start: 0, end: dur, title: "", summary: "" }];
      totalKept = dur;
    }
  }
  seekTo(segments.length ? segments[0].start : 0);
  player.playVideo();
}

function start() {
  finished = false;
  startOverlay.hidden = true;
  endOverlay.hidden = true;
  if (segments.length) seekTo(segments[0].start);
  player.playVideo();
}

function onStateChange(e) {
  if (e.data === YT.PlayerState.PLAYING) {
    startOverlay.hidden = true;
    endOverlay.hidden = true;
    stage.classList.add("playing");
  } else if (e.data === YT.PlayerState.ENDED) {
    finish();
  }
}

function finish() {
  if (finished) return;
  finished = true;
  stage.classList.remove("playing");
  try { player.pauseVideo(); } catch (e) {}
  endOverlay.hidden = false;
}

// ---- segment enforcement loop -------------------------------------------

function tick() {
  if (ready && !finished && segments.length &&
      player.getPlayerState &&
      player.getPlayerState() === YT.PlayerState.PLAYING &&
      performance.now() >= seekGuardUntil) {

    const t = player.getCurrentTime();

    // First highlight whose end is still ahead of us.
    let active = null;
    let activeIndex = -1;
    let playedBefore = 0;
    for (let i = 0; i < segments.length; i++) {
      if (t < segments[i].end - 0.1) { active = segments[i]; activeIndex = i; break; }
      playedBefore += segments[i].end - segments[i].start;
    }

    if (!active) {
      finish();
    } else {
      showHighlight(activeIndex);
      if (t < active.start - 0.3) {
        // In a skipped gap (or before the first highlight) -> jump in.
        seekTo(active.start);
      } else if (totalKept > 0) {
        const played = playedBefore + Math.max(0, t - active.start);
        progressFill.style.width = Math.min(100, (played / totalKept) * 100) + "%";
      }
    }
  }
  requestAnimationFrame(tick);
}

// ---- boot ----------------------------------------------------------------

(async function boot() {
  const data = await readPayload();
  videoId = data.videoId;
  segments = data.segments;
  totalKept = segments.reduce((sum, s) => sum + (s.end - s.start), 0);

  startOverlay.addEventListener("click", start);
  endOverlay.addEventListener("click", start);

  if (segments.length === 0) startLabel.textContent = "Play";

  // Show the header (and its collapse toggle) when any highlight carries text.
  if (segments.some((s) => s.title || s.summary)) {
    document.getElementById("info").hidden = false;
    document.body.classList.add("has-info");
    const toggle = document.getElementById("toggle");
    toggle.addEventListener("click", () => {
      const collapsed = document.body.classList.toggle("collapsed");
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.setAttribute("aria-label", collapsed ? "Show details" : "Hide details");
    });
    showHighlight(0);
  }

  drawTicks();

  if (!videoId) {
    showError(
      "Open this page with a YouTube video in the link.<br><br>" +
      "<code>?v=VIDEO_ID&s=0-5,45-60,2:00-2:10</code><br><br>" +
      "Rich highlights use a compressed <code>#d=…</code> link generated by the backend."
    );
    return;
  }

  loadApi();
  requestAnimationFrame(tick);
})();
