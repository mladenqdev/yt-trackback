document.addEventListener("DOMContentLoaded", () => {
  const status = document.getElementById("status");
  const findMissingTitlesButton = document.getElementById("findMissingTitles");
  const unavailableVideos = document.getElementById("unavailableVideos");
  const progressItems = new Map(); // videoId -> DOM element

  function updateStatus(message, isError = false) {
    status.textContent = message;
    status.style.backgroundColor = isError ? "#fde8e8" : "#f0f9ff";
    status.style.color = isError ? "#dc2626" : "#0369a1";
  }

  function makeLink(href, text) {
    const link = document.createElement("a");
    link.href = href;
    link.className = "video-link";
    link.textContent = text;
    link.addEventListener("click", (event) => {
      // Open in a background tab — focusing a new tab would close the popup
      event.preventDefault();
      chrome.tabs.create({ url: href, active: false });
    });
    return link;
  }

  function appendLinks(container, video) {
    const links = document.createElement("div");
    links.className = "video-links";
    if (video.snapshot?.url) {
      links.appendChild(makeLink(video.snapshot.url, "archived page"));
    }
    if (video.source === "local") {
      const badge = document.createElement("span");
      badge.className = "source-badge";
      badge.textContent = "from local snapshot";
      links.appendChild(badge);
    }
    if (!video.title && video.videoId) {
      // Nothing recovered automatically — offer manual lookups
      links.appendChild(
        makeLink(`https://filmot.com/video/${video.videoId}`, "Filmot")
      );
      links.appendChild(
        makeLink(
          `https://www.google.com/search?q=%22${video.videoId}%22`,
          "Google"
        )
      );
      links.appendChild(
        makeLink(
          `https://web.archive.org/web/*/youtube.com/watch?v=${video.videoId}`,
          "Wayback"
        )
      );
    }
    if (links.childNodes.length > 0) container.appendChild(links);
  }

  function renderVideoItem(video, sequentialNumber) {
    const item = document.createElement("div");
    item.className = "video-item";

    const position = document.createElement("span");
    position.className = "position-number";
    position.textContent = `#${sequentialNumber} (${video.position})`;

    const content = document.createElement("div");
    content.className = "content";
    const title = document.createElement("div");
    title.className = "video-title";
    content.appendChild(title);

    if (video.searching) {
      title.textContent = `Unavailable video at position ${video.position}`;
      const searchStatus = document.createElement("div");
      searchStatus.className = "status-text";
      searchStatus.innerHTML = 'Fetching title <span class="loader"></span>';
      content.appendChild(searchStatus);
    } else {
      title.textContent =
        video.title ||
        `[${video.reason || video.status} video] (ID: ${video.videoId})`;
      appendLinks(content, video);
    }

    item.appendChild(position);
    item.appendChild(content);
    if (video.videoId) item.title = `Video ID: ${video.videoId}`;
    return item;
  }

  function updateProgressDisplay(data) {
    // Keyed by position, not videoId — the same video can appear at several
    // positions in one playlist
    const key = data.position;
    const existing = progressItems.get(key);
    const sequentialNumber = existing
      ? [...progressItems.keys()].indexOf(key) + 1
      : progressItems.size + 1;
    const item = renderVideoItem(data, sequentialNumber);
    if (existing) {
      existing.replaceWith(item);
    } else {
      unavailableVideos.appendChild(item);
    }
    progressItems.set(key, item);
  }

  function displayUnavailableVideos(videos) {
    unavailableVideos.innerHTML = "";
    progressItems.clear();
    if (!videos || videos.length === 0) {
      const empty = document.createElement("div");
      empty.className = "video-item";
      empty.textContent =
        "No unavailable videos found. If YouTube is hiding them, enable " +
        "'Show unavailable videos' in the playlist's ⋮ menu and scan again.";
      unavailableVideos.appendChild(empty);
      return;
    }
    videos.forEach((video, index) => {
      unavailableVideos.appendChild(renderVideoItem(video, index + 1));
    });
  }

  findMissingTitlesButton.addEventListener("click", async () => {
    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!tab?.url?.includes("youtube.com/playlist")) {
        updateStatus("Please open a YouTube playlist first", true);
        return;
      }
      unavailableVideos.innerHTML = "";
      progressItems.clear();
      updateStatus("Finding missing titles...");
      chrome.tabs.sendMessage(tab.id, { action: "findMissingTitles" }, () => {
        if (chrome.runtime.lastError) {
          updateStatus(
            "Could not reach the YouTube page. Refresh the tab and try again.",
            true
          );
        }
      });
    } catch (error) {
      updateStatus("Error: " + error.message, true);
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    switch (message.type) {
      case "searchProgress":
        if (message.data?.videoId) {
          updateProgressDisplay(message.data);
        } else if (message.data?.status) {
          updateStatus(message.data.status);
        }
        break;
      case "searchCompleted":
        updateStatus("Search complete!");
        displayUnavailableVideos(message.unavailableVideos);
        break;
      case "error":
        updateStatus("Error: " + message.error, true);
        break;
    }
  });

  // Show the results of the previous scan, if any
  chrome.storage.local.get("lastResults", ({ lastResults }) => {
    if (lastResults?.videos?.length) {
      updateStatus(
        `Last scan: ${new Date(lastResults.finishedAt).toLocaleString()}`
      );
      displayUnavailableVideos(lastResults.videos);
    } else {
      updateStatus("Ready to find missing titles");
    }
  });
});
