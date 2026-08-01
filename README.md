# YT Trackback

YT Trackback is a Chrome extension that helps you recover lost videos from your YT playlists. If you're like me and you don't use Spotify, Tidal, Deezer, or other popular music platforms, but instead carefully curate your playlists on YouTube, you've probably faced the frustrating moment when you open a playlist after a while, only to find that some videos are missing, with no way to know which ones! That's why I created YT Trackback: to help you identify, track, and recover information about unavailable videos in your YouTube playlists.

---

## Features

🎯 **Playlist Integrity**

- Scan any YouTube playlist for unavailable (deleted, private, or region-blocked) videos
- Detection is language-independent — it works no matter which language your YouTube UI uses

🧠 **Local Playlist Tracking**

- Every time you open a playlist, the extension silently remembers the titles of all available videos
- If one of them later disappears, its title is restored **instantly from local storage** — no archive lookup needed
- The earlier you install it and browse your playlists, the more titles it can protect

🕵️‍♂️ **Title Recovery**

- For videos that vanished before the extension could track them, it queries the Internet Archive (Wayback Machine)
- Oldest snapshots are tried first (they were taken while the video still existed) and post-deletion junk snapshots are skipped
- Every recovered title links to the archived page
- When nothing is found automatically, you get one-click manual lookups: Filmot, Google search by video ID, and the Wayback calendar

📋 **User Experience**

- Simple popup UI with real-time progress while the playlist is scanned
- Results are saved — reopen the popup any time to see the last scan
- Links open in a background tab, so the popup stays open while you check them

🔒 **Privacy-First**

- Everything is stored locally in your browser (`chrome.storage.local`)
- The only external requests go to the public Wayback Machine API

---

## Tech Stack

- **Platform:** Chrome Extension (Manifest V3), no dependencies
- **Languages:** JavaScript, HTML, CSS
- **APIs:**
  - Chrome Extensions API (background service worker, content script, popup)
  - Archive.org Wayback Machine (CDX API + archived snapshots)
- **Other:**
  - DOM scraping with structural (locale-independent) unavailable-video detection
  - Dynamic playlist scrolling for very large playlists

---

## How It Works

1. **Open a YouTube playlist** — if YouTube is hiding unavailable videos, enable "Show unavailable videos" in the playlist's ⋮ menu.
2. Click the YT Trackback icon and hit **"Find Missing Titles"**.
3. The extension **loads the entire playlist** (scrolling through it automatically) and detects unavailable videos.
4. For each missing video it first checks its **local snapshots** (titles it memorized on your earlier visits), then falls back to the **Wayback Machine**.
5. **Results are displayed and saved** — each recovered title links to the archived page, and unresolved videos get manual-lookup links (Filmot, Google, Wayback).

---

## Why I Built This

I love building and maintaining YouTube playlists, but YouTube doesn't tell you which videos have gone missing over time. This extension is for anyone who wants to preserve the integrity of their playlists and maybe even rediscover lost favorites. YT Trackback is my solution to a problem every YouTube curator eventually faces.

---

## Installation & Usage

1. Clone or download this repository.
2. Go to `chrome://extensions` in your browser.
3. Enable "Developer mode" (top right).
4. Click "Load unpacked" and select the project folder.
5. Open any YouTube playlist, click show unavailable videos (if there are any) and then click the YT Trackback icon to recover them!

> **Tip:** visit your playlists once right after installing — the extension will memorize every title, so any future loss is recovered instantly.
