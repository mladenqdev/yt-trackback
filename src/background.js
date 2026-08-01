// YT Trackback background service worker — recovers titles of unavailable
// videos from the Wayback Machine.

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "searchVideo") {
    console.log(`[YT Trackback] Search request for video: ${message.videoId}`);
    handleSearch(message.videoId).then(sendResponse);
    return true; // keep the message channel open for the async response
  }
});

const CDX_API = "https://web.archive.org/cdx/search/cdx";
const WAYBACK_WEB = "https://web.archive.org/web";

// Snapshots taken after deletion (or consent/login walls) carry one of these
// instead of the real video title — they must be skipped.
const GARBAGE_TITLES = new Set([
  "youtube",
  "before you continue to youtube",
  "sign in",
  "wayback machine",
  "internet archive",
  "error",
  "video unavailable",
  "404 not found",
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url, maxRetries = 2, initialDelay = 1500) {
  let delay = initialDelay;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (attempt >= maxRetries) throw error;
      await sleep(delay);
      delay *= 2;
    }
  }
}

// Returns [timestamp, original] pairs, oldest first — pre-deletion snapshots
// are the ones that still contain the real title.
async function fetchCdxSnapshots(pageUrl) {
  const cdxUrl =
    `${CDX_API}?url=${encodeURIComponent(pageUrl)}` +
    "&output=json&fl=timestamp,original" +
    "&filter=statuscode:200&filter=mimetype:text/html" +
    "&collapse=digest&limit=8";
  const response = await fetchWithRetry(cdxUrl);
  const data = await response.json();
  if (!Array.isArray(data) || data.length < 2) return [];
  return data.slice(1); // first row is the header
}

function decodeEntities(text) {
  const named = {
    "&amp;": "&",
    "&quot;": '"',
    "&apos;": "'",
    "&lt;": "<",
    "&gt;": ">",
    "&nbsp;": " ",
  };
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&(?:amp|quot|apos|lt|gt|nbsp);/g, (entity) => named[entity]);
}

function cleanTitle(raw) {
  let title = decodeEntities(raw).replace(/\s+/g, " ").trim();
  title = title.replace(/\s*-\s*YouTube$/i, "").trim();
  if (!title || GARBAGE_TITLES.has(title.toLowerCase())) return null;
  return title;
}

const TITLE_PATTERNS = [
  /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
  /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
  /<meta[^>]+name=["']title["'][^>]+content=["']([^"']+)["']/i,
  /<title[^>]*>([^<]+)<\/title>/i,
];

async function extractTitleFromSnapshot(timestamp, originalUrl) {
  // The id_ modifier serves the archived page without the Wayback toolbar
  const response = await fetchWithRetry(
    `${WAYBACK_WEB}/${timestamp}id_/${originalUrl}`
  );
  const html = await response.text();
  for (const pattern of TITLE_PATTERNS) {
    const match = html.match(pattern);
    const title = match && cleanTitle(match[1]);
    if (title) {
      console.log(`[YT Trackback] Recovered title: ${title}`);
      return { title, url: `${WAYBACK_WEB}/${timestamp}/${originalUrl}` };
    }
  }
  return null;
}

async function handleSearch(videoId) {
  const pageUrls = [
    `https://www.youtube.com/watch?v=${videoId}`,
    `https://youtu.be/${videoId}`,
  ];
  try {
    for (const pageUrl of pageUrls) {
      let snapshots;
      try {
        snapshots = await fetchCdxSnapshots(pageUrl);
      } catch (error) {
        console.error(`[YT Trackback] CDX error for ${pageUrl}:`, error);
        continue;
      }
      for (const [timestamp, originalUrl] of snapshots) {
        try {
          const result = await extractTitleFromSnapshot(timestamp, originalUrl);
          if (result) {
            return {
              title: result.title,
              source: "wayback",
              snapshot: { timestamp, url: result.url },
            };
          }
        } catch (error) {
          console.error("[YT Trackback] Snapshot fetch error:", error);
        }
        await sleep(300);
      }
    }
    return { title: null, error: "No usable snapshot found" };
  } catch (error) {
    console.error("[YT Trackback] Search error:", error);
    return { title: null, error: error.message };
  }
}
