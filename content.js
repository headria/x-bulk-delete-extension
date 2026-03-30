(() => {
  "use strict";

  // Prevent double injection
  if (window.__xbd_loaded) return;
  window.__xbd_loaded = true;

  const state = {
    selected: new Set(),
    deleting: false,
    minimized: false,
  };

  // ── Utility: extract tweet ID from a tweet article element ──
  function getTweetId(article) {
    // Look for the status link which contains the tweet ID
    const links = article.querySelectorAll('a[href*="/status/"]');
    for (const link of links) {
      const match = link.href.match(/\/status\/(\d+)/);
      if (match) return match[1];
    }
    return null;
  }

  // ── Utility: get the authenticated user's screen name ──
  function getMyScreenName() {
    // From the side-nav profile link
    const navLink = document.querySelector(
      'a[data-testid="AppTabBar_Profile_Link"]'
    );
    if (navLink) {
      const match = navLink.href.match(/\/([^/]+)$/);
      if (match) return match[1];
    }
    // Fallback: check the page URL if we're on our own profile
    const urlMatch = location.pathname.match(/^\/([^/]+)\/?$/);
    if (urlMatch) return urlMatch[1];
    return null;
  }

  // ── Utility: get CSRF token and auth cookies for API calls ──
  function getCsrfToken() {
    const match = document.cookie.match(/ct0=([^;]+)/);
    return match ? match[1] : null;
  }

  // ── Delete a single tweet via X's internal GraphQL API ──
  async function deleteTweet(tweetId) {
    const csrf = getCsrfToken();
    if (!csrf) throw new Error("Not logged in or CSRF token not found");

    const response = await fetch(
      "https://x.com/i/api/graphql/VaenaVgh5q5ih7kvyVjgtg/DeleteTweet",
      {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrf,
          "x-twitter-active-user": "yes",
          "x-twitter-auth-type": "OAuth2Session",
          Authorization:
            "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA",
        },
        body: JSON.stringify({
          variables: { tweet_id: tweetId, dark_request: false },
          queryId: "VaenaVgh5q5ih7kvyVjgtg",
        }),
      }
    );

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Delete failed (${response.status}): ${text}`);
    }
    return true;
  }

  // ── Build the floating control panel ──
  function createPanel() {
    const panel = document.createElement("div");
    panel.id = "xbd-panel";
    panel.innerHTML = `
      <div id="xbd-fab-icon">🗑</div>
      <div id="xbd-panel-header">
        <h3>Bulk Delete</h3>
        <button id="xbd-minimize-btn" title="Minimize">−</button>
      </div>
      <div id="xbd-panel-content">
        <div id="xbd-counter">Selected: <span id="xbd-count">0</span></div>
        <div id="xbd-progress">
          <div id="xbd-progress-bar"><div id="xbd-progress-fill"></div></div>
          <div id="xbd-progress-text"></div>
        </div>
        <button class="xbd-btn" id="xbd-select-all-btn">Select All Visible</button>
        <button class="xbd-btn" id="xbd-deselect-btn">Deselect All</button>
        <button class="xbd-btn" id="xbd-scroll-btn">Scroll to Load More</button>
        <button class="xbd-btn" id="xbd-delete-btn" disabled>Delete Selected</button>
        <div id="xbd-status">Go to your profile to start</div>
      </div>
    `;
    document.body.appendChild(panel);

    // Minimize / restore
    document.getElementById("xbd-minimize-btn").addEventListener("click", () => {
      panel.classList.add("xbd-minimized");
      state.minimized = true;
    });

    panel.addEventListener("click", (e) => {
      if (state.minimized) {
        panel.classList.remove("xbd-minimized");
        state.minimized = false;
        e.stopPropagation();
      }
    });

    // Select all visible tweets
    document.getElementById("xbd-select-all-btn").addEventListener("click", () => {
      document.querySelectorAll("article[data-testid='tweet']").forEach((article) => {
        const id = getTweetId(article);
        if (id && isOwnTweet(article)) {
          state.selected.add(id);
          article.setAttribute("data-xbd-selected", "true");
          const cb = article.querySelector(".xbd-checkbox");
          if (cb) cb.classList.add("xbd-checked");
        }
      });
      updateCounter();
    });

    // Deselect all
    document.getElementById("xbd-deselect-btn").addEventListener("click", () => {
      state.selected.clear();
      document.querySelectorAll("[data-xbd-selected]").forEach((el) => {
        el.removeAttribute("data-xbd-selected");
      });
      document.querySelectorAll(".xbd-checkbox.xbd-checked").forEach((cb) => {
        cb.classList.remove("xbd-checked");
      });
      updateCounter();
    });

    // Scroll to load more
    document.getElementById("xbd-scroll-btn").addEventListener("click", () => {
      autoScroll();
    });

    // Delete selected
    document.getElementById("xbd-delete-btn").addEventListener("click", () => {
      if (state.deleting) return;
      const count = state.selected.size;
      if (count === 0) return;
      if (!confirm(`Are you sure you want to delete ${count} tweet(s)? This cannot be undone.`)) return;
      performBulkDelete();
    });
  }

  // ── Check if a tweet article belongs to the logged-in user ──
  function isOwnTweet(article) {
    const myName = getMyScreenName();
    if (!myName) return true; // If we can't determine, allow selection
    const userLinks = article.querySelectorAll('a[role="link"]');
    for (const link of userLinks) {
      if (link.href && link.href.includes(`/${myName}`)) return true;
    }
    return false;
  }

  // ── Add checkbox to a tweet article ──
  function addCheckbox(article) {
    if (article.querySelector(".xbd-checkbox-wrapper")) return;

    const tweetId = getTweetId(article);
    if (!tweetId) return;

    // Make sure the article is positioned for absolute placement
    const computed = getComputedStyle(article);
    if (computed.position === "static") {
      article.style.position = "relative";
    }

    const wrapper = document.createElement("div");
    wrapper.className = "xbd-checkbox-wrapper";

    const checkbox = document.createElement("div");
    checkbox.className = "xbd-checkbox";
    if (state.selected.has(tweetId)) {
      checkbox.classList.add("xbd-checked");
      article.setAttribute("data-xbd-selected", "true");
    }

    checkbox.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      if (state.selected.has(tweetId)) {
        state.selected.delete(tweetId);
        checkbox.classList.remove("xbd-checked");
        article.removeAttribute("data-xbd-selected");
      } else {
        state.selected.add(tweetId);
        checkbox.classList.add("xbd-checked");
        article.setAttribute("data-xbd-selected", "true");
      }
      updateCounter();
    });

    wrapper.appendChild(checkbox);
    article.appendChild(wrapper);
  }

  // ── Update the selected count display ──
  function updateCounter() {
    const countEl = document.getElementById("xbd-count");
    const deleteBtn = document.getElementById("xbd-delete-btn");
    if (countEl) countEl.textContent = state.selected.size;
    if (deleteBtn) {
      deleteBtn.disabled = state.selected.size === 0 || state.deleting;
      deleteBtn.textContent = state.selected.size > 0
        ? `Delete ${state.selected.size} Tweet(s)`
        : "Delete Selected";
    }
  }

  // ── Bulk delete with progress ──
  async function performBulkDelete() {
    state.deleting = true;
    const ids = [...state.selected];
    const total = ids.length;
    let deleted = 0;
    let failed = 0;

    const progressDiv = document.getElementById("xbd-progress");
    const progressFill = document.getElementById("xbd-progress-fill");
    const progressText = document.getElementById("xbd-progress-text");
    const statusEl = document.getElementById("xbd-status");
    const deleteBtn = document.getElementById("xbd-delete-btn");

    progressDiv.style.display = "block";
    deleteBtn.disabled = true;
    deleteBtn.textContent = "Deleting...";

    for (const id of ids) {
      try {
        await deleteTweet(id);
        deleted++;
        state.selected.delete(id);

        // Remove the tweet from DOM
        const article = findArticleByTweetId(id);
        if (article) {
          article.style.transition = "opacity 0.3s, max-height 0.3s";
          article.style.opacity = "0";
          article.style.maxHeight = "0";
          article.style.overflow = "hidden";
          setTimeout(() => article.remove(), 300);
        }
      } catch (err) {
        console.error(`Failed to delete tweet ${id}:`, err);
        failed++;
      }

      // Update progress
      const progress = ((deleted + failed) / total) * 100;
      progressFill.style.width = `${progress}%`;
      progressText.textContent = `${deleted + failed}/${total} processed (${deleted} deleted, ${failed} failed)`;

      // Rate limit: wait between deletes to avoid being blocked
      await sleep(1500 + Math.random() * 1000);
    }

    state.deleting = false;
    statusEl.textContent = `Done! Deleted ${deleted}, failed ${failed}`;
    deleteBtn.textContent = "Delete Selected";
    updateCounter();

    // Hide progress after a few seconds
    setTimeout(() => {
      progressDiv.style.display = "none";
      progressFill.style.width = "0%";
    }, 5000);
  }

  // ── Find article element by tweet ID ──
  function findArticleByTweetId(tweetId) {
    const articles = document.querySelectorAll("article[data-testid='tweet']");
    for (const article of articles) {
      if (getTweetId(article) === tweetId) return article;
    }
    return null;
  }

  // ── Auto-scroll to load more tweets ──
  async function autoScroll() {
    const statusEl = document.getElementById("xbd-status");
    statusEl.textContent = "Scrolling to load more tweets...";

    let prevCount = document.querySelectorAll("article[data-testid='tweet']").length;
    let noChangeRounds = 0;

    for (let i = 0; i < 15; i++) {
      window.scrollBy(0, window.innerHeight * 2);
      await sleep(1200);
      const newCount = document.querySelectorAll("article[data-testid='tweet']").length;
      if (newCount === prevCount) {
        noChangeRounds++;
        if (noChangeRounds >= 3) break;
      } else {
        noChangeRounds = 0;
      }
      prevCount = newCount;
      statusEl.textContent = `Loaded ${newCount} tweets...`;
    }

    statusEl.textContent = `${prevCount} tweets visible. Select and delete.`;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ── Observe DOM for new tweet articles ──
  function observeTweets() {
    const observer = new MutationObserver(() => {
      document.querySelectorAll("article[data-testid='tweet']").forEach(addCheckbox);
    });

    observer.observe(document.body, { childList: true, subtree: true });

    // Initial pass
    document.querySelectorAll("article[data-testid='tweet']").forEach(addCheckbox);
  }

  // ── Init ──
  function init() {
    createPanel();
    observeTweets();
    updateCounter();
  }

  // Wait for page to be ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
