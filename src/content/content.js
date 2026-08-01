// YT Trackback content script
console.log("[YT Trackback] content script loaded");

const VIDEO_ROW_SELECTOR = "ytd-playlist-video-renderer";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Messaging helpers — the popup may close at any moment, so every message to
// it has to swallow "receiving end does not exist" errors.

function safeSendMessage(message) {
  try {
    chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError);
  } catch (error) {
    // Extension context invalidated (e.g. extension was reloaded) — ignore
  }
}

function sendStatus(text) {
  safeSendMessage({ type: "searchProgress", data: { status: text } });
}

function sendVideoUpdate(data) {
  safeSendMessage({ type: "searchProgress", data });
}

// ---------------------------------------------------------------------------
// Local playlist tracking: whenever a playlist page is open, remember the
// titles of all currently available videos. If one of them later becomes
// unavailable, the title is recovered instantly from storage instead of the
// Wayback Machine.

function getPlaylistId() {
  return new URLSearchParams(location.search).get("list");
}

function getVideoId(row) {
  const link = row.querySelector('a#video-title, a[href*="watch?v="]');
  if (!link?.href) return null;
  try {
    return new URL(link.href).searchParams.get("v");
  } catch {
    return null;
  }
}

async function snapshotPlaylist() {
  const playlistId = getPlaylistId();
  if (!playlistId || !location.pathname.startsWith("/playlist")) return;
  const entries = [];
  for (const row of document.querySelectorAll(VIDEO_ROW_SELECTOR)) {
    if (classifyRow(row)) continue; // skip unavailable rows
    const videoId = getVideoId(row);
    const title = row.querySelector("#video-title")?.textContent?.trim();
    if (videoId && title) entries.push({ videoId, title });
  }
  if (entries.length === 0) return;
  try {
    const { snapshots = {} } = await chrome.storage.local.get("snapshots");
    const playlist = snapshots[playlistId] || { videos: {} };
    for (const { videoId, title } of entries) {
      playlist.videos[videoId] = { title, updatedAt: Date.now() };
    }
    playlist.updatedAt = Date.now();
    snapshots[playlistId] = playlist;
    await chrome.storage.local.set({ snapshots });
    console.log(
      `[YT Trackback] Remembered ${entries.length} titles for playlist ${playlistId}`
    );
  } catch (error) {
    console.error("[YT Trackback] Snapshot save failed:", error);
  }
}

let snapshotTimer = null;
function scheduleSnapshot() {
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(snapshotPlaylist, 3000);
}

// YouTube is a SPA — yt-navigate-finish fires on every in-app navigation
window.addEventListener("yt-navigate-finish", scheduleSnapshot);
scheduleSnapshot();

// ---------------------------------------------------------------------------
// Detecting unavailable videos

// Returns "private" | "deleted" | "unavailable" for unavailable rows,
// null for available ones.
function classifyRow(row) {
  const titleText = (row.querySelector("#video-title")?.textContent || "")
    .trim()
    .toLowerCase();
  if (titleText === "[private video]" || titleText === "private video") {
    return "private";
  }
  if (titleText === "[deleted video]" || titleText === "deleted video") {
    return "deleted";
  }
  if (
    titleText === "[unavailable video]" ||
    titleText === "[video unavailable]" ||
    titleText === "video unavailable"
  ) {
    return "unavailable";
  }
  // Structural fallback (works in any UI language): available rows always
  // have a channel link and a duration badge, unavailable ones have neither.
  const hasChannel = !!row.querySelector(
    "ytd-channel-name a[href], #channel-name a[href]"
  );
  const duration = row
    .querySelector(
      "ytd-thumbnail-overlay-time-status-renderer, badge-shape, .badge-shape-wiz__text"
    )
    ?.textContent?.trim();
  if (!hasChannel && !duration) return "unavailable";
  return null;
}

// ---------------------------------------------------------------------------
// Loading the full playlist (YouTube lazy-loads ~100 rows at a time)

async function loadAllVideos() {
  const countRows = () => document.querySelectorAll(VIDEO_ROW_SELECTOR).length;
  let lastCount = countRows();
  let stableRounds = 0;
  const startTime = Date.now();
  sendStatus(`Loading playlist videos (${lastCount} loaded)...`);
  while (stableRounds < 3 && Date.now() - startTime < 60000) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await sleep(1500);
    const count = countRows();
    if (count > lastCount) {
      lastCount = count;
      stableRounds = 0;
      sendStatus(`Loading playlist videos (${count} loaded)...`);
    } else {
      stableRounds++;
    }
  }
  window.scrollTo(0, 0);
  return countRows();
}

// ---------------------------------------------------------------------------
// Archive lookup via the background service worker

async function searchArchive(videoId) {
  try {
    const result = await chrome.runtime.sendMessage({
      type: "searchVideo",
      videoId,
    });
    if (result?.title) return result;
    if (result?.error) {
      console.log(
        `[YT Trackback] No archive hit for ${videoId}: ${result.error}`
      );
    }
  } catch (error) {
    console.error(
      `[YT Trackback] Archive search failed for ${videoId}:`,
      error
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Main scan

let scanInProgress = false;

async function findMissingTitles() {
  if (scanInProgress) {
    sendStatus("A scan is already running, please wait...");
    return;
  }
  scanInProgress = true;
  try {
    const playlistId = getPlaylistId();
    sendStatus("Scanning playlist...");
    const total = await loadAllVideos();
    if (total === 0) {
      safeSendMessage({
        type: "error",
        error:
          "No playlist videos found on this page — YouTube's layout may have changed.",
      });
      return;
    }

    // Remember every available title while the whole playlist is loaded
    await snapshotPlaylist();
    let known = {};
    try {
      const { snapshots = {} } = await chrome.storage.local.get("snapshots");
      known = snapshots[playlistId]?.videos || {};
    } catch (error) {
      console.error("[YT Trackback] Could not read local snapshots:", error);
    }

    const rows = document.querySelectorAll(VIDEO_ROW_SELECTOR);
    const missing = [];
    rows.forEach((row, index) => {
      const reason = classifyRow(row);
      if (!reason) return;
      const videoId = getVideoId(row);
      if (videoId) missing.push({ position: index + 1, videoId, reason });
    });

    console.log(
      `[YT Trackback] ${missing.length} unavailable video(s) out of ${total}`
    );
    sendStatus(
      `Found ${missing.length} unavailable video(s), recovering titles...`
    );

    const results = [];
    for (const video of missing) {
      const base = {
        videoId: video.videoId,
        position: video.position,
        reason: video.reason,
        status: video.reason,
        isUnavailable: true,
      };
      const local = known[video.videoId];
      if (local?.title) {
        results.push({ ...base, title: local.title, source: "local" });
        sendVideoUpdate({
          ...base,
          title: local.title,
          source: "local",
          searching: false,
        });
        continue;
      }
      sendVideoUpdate({ ...base, searching: true });
      const found = await searchArchive(video.videoId);
      if (found?.title) {
        results.push({
          ...base,
          title: found.title,
          source: found.source,
          snapshot: found.snapshot,
        });
        sendVideoUpdate({
          ...base,
          title: found.title,
          source: found.source,
          snapshot: found.snapshot,
          searching: false,
        });
      } else {
        results.push({ ...base, title: null, source: "none" });
        sendVideoUpdate({ ...base, searching: false });
      }
      await sleep(400); // be polite to archive.org
    }

    try {
      await chrome.storage.local.set({
        lastResults: { playlistId, finishedAt: Date.now(), videos: results },
      });
    } catch (error) {
      console.error("[YT Trackback] Could not persist results:", error);
    }
    safeSendMessage({ type: "searchCompleted", unavailableVideos: results });
  } catch (error) {
    console.error("[YT Trackback] Scan error:", error);
    safeSendMessage({ type: "error", error: error.message });
  } finally {
    scanInProgress = false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "findMissingTitles") {
    findMissingTitles();
    sendResponse({ received: true });
  }
});
