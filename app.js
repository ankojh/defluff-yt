"use strict";

// ---- URL parsing ---------------------------------------------------------

const params = new URLSearchParams(location.search);

function extractVideoId(raw) {
  if (!raw) return null;
  raw = raw.trim();
  // Bare 11-char id
  if (/^[\w-]{11}$/.test(raw)) return raw;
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
  str = str.trim();
  if (str === "") return NaN;
  if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str);
  const parts = str.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// "0-5,45-60,2:00-2:10" -> [{start, end}, ...] sorted, validated
function parseSegments(str) {
  if (!str) return [];
  return str
    .split(",")
    .map((range) => {
      const [a, b] = range.split("-");
      return { start: parseTime(a), end: parseTime(b) };
    })
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end > s.start)
    .sort((x, y) => x.start - y.start);
}

const videoId = extractVideoId(
  params.get("v") || params.get("video") || params.get("id") || params.get("url")
);
let segments = parseSegments(
  params.get("s") || params.get("segments") || params.get("t")
);

// ---- DOM -----------------------------------------------------------------

const stage = document.getElementById("stage");
const startOverlay = document.getElementById("start");
const endOverlay = document.getElementById("end");
const errorOverlay = document.getElementById("error");
const progressFill = document.getElementById("progress-fill");
const startLabel = document.getElementById("start-label");

function showError(html) {
  startOverlay.hidden = true;
  endOverlay.hidden = true;
  errorOverlay.hidden = false;
  document.getElementById("error-text").innerHTML = html;
}

if (!videoId) {
  showError(
    "Open this page with a YouTube video in the URL.<br><br>" +
    "<code>?v=VIDEO_ID&s=0-5,45-60,2:00-2:10</code><br><br>" +
    "<code>s</code> is a comma-separated list of <code>start-end</code> ranges to keep " +
    "(seconds or <code>mm:ss</code>). Everything else is skipped."
  );
}

if (segments.length === 0) {
  startLabel.textContent = "Play";
}

// ---- YouTube IFrame player ----------------------------------------------

let player = null;
let ready = false;
let finished = false;
let totalKept = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
let seekGuardUntil = 0; // ignore the playhead briefly after a programmatic seek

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
    events: {
      onReady: onReady,
      onStateChange: onStateChange,
    },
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
      segments = [{ start: 0, end: dur }];
      totalKept = dur;
    }
  }
  seekTo(segments.length ? segments[0].start : 0);
  // Attempt autoplay; if the browser blocks it, the start overlay stays
  // visible and a tap will start playback.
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

startOverlay.addEventListener("click", start);
endOverlay.addEventListener("click", start);

function finish() {
  if (finished) return;
  finished = true;
  stage.classList.remove("playing");
  try { player.pauseVideo(); } catch (e) {}
  endOverlay.hidden = false;
}

// ---- Segment enforcement loop -------------------------------------------

function tick() {
  if (ready && !finished && segments.length &&
      player.getPlayerState &&
      player.getPlayerState() === YT.PlayerState.PLAYING &&
      performance.now() >= seekGuardUntil) {

    const t = player.getCurrentTime();

    // First segment whose end is still ahead of us.
    let active = null;
    let playedBefore = 0;
    for (const s of segments) {
      if (t < s.end - 0.1) { active = s; break; }
      playedBefore += s.end - s.start;
    }

    if (!active) {
      finish();
    } else if (t < active.start - 0.3) {
      // In a skipped gap (or before the first segment) -> jump in.
      seekTo(active.start);
    } else {
      // Inside the active segment: update progress.
      if (totalKept > 0) {
        const played = playedBefore + Math.max(0, t - active.start);
        progressFill.style.width =
          Math.min(100, (played / totalKept) * 100) + "%";
      }
    }
  }
  requestAnimationFrame(tick);
}

if (videoId) {
  loadApi();
  requestAnimationFrame(tick);
}
