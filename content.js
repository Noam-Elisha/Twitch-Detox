// Twitch Detox - Content Script
// Runs on all twitch.tv pages at document_start

(function () {
  "use strict";

  const DEFAULT_SETTINGS = {
    disableSidebarRecs: true,
    disableFeaturedStream: true,
    disableHomepageStreams: true,
    frictionEnabled: true,
    frictionDuration: 5,
    frictionTrigger: "home", // "home" | "channel" | "all"
    frictionCaptcha: true,
  };

  let settings = { ...DEFAULT_SETTINGS };
  let debounceTimer = null;
  let frictionShownForUrl = null;

  // --- Settings ---

  function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (result) => {
        settings = result;
        resolve(settings);
      });
    });
  }

  function applyBodyClasses() {
    if (!document.body) return;
    document.body.classList.toggle(
      "tw-detox-sidebar-recs-disabled",
      settings.disableSidebarRecs
    );
    document.body.classList.toggle(
      "tw-detox-featured-disabled",
      settings.disableFeaturedStream
    );
    // Homepage streams hiding is JS-only (CSS would affect channel pages too)
  }

  // --- Helpers ---

  function isHomePage() {
    return location.pathname === "/" || location.pathname === "";
  }

  function isChannelPage() {
    // Matches /channelname but not /directory, /settings, etc.
    const path = location.pathname;
    if (path === "/" || path === "") return false;
    const systemPaths = [
      "/directory",
      "/settings",
      "/subscriptions",
      "/inventory",
      "/wallet",
      "/drops",
      "/friends",
      "/videos",
      "/search",
      "/moderator",
      "/u/",
    ];
    for (const sp of systemPaths) {
      if (path.startsWith(sp)) return false;
    }
    // Must be a single-segment path like /channelname
    const segments = path.split("/").filter(Boolean);
    return segments.length >= 1;
  }

  function isFollowingPage() {
    return location.pathname === "/directory/following";
  }

  // --- Feature: Hide non-followed sidebar sections ---

  function hideSidebarRecommendations() {
    if (!settings.disableSidebarRecs) return;

    // Hide sidebar sections that aren't "Followed Channels"
    const sections = document.querySelectorAll(
      '.side-nav-section[role="group"]'
    );
    sections.forEach((section) => {
      const label = section.getAttribute("aria-label") || "";
      if (label === "Followed Channels") return; // Keep this one

      // Hide everything else (Live Channels, Recommended, Viewers Also Watch, etc.)
      if (section.style.display !== "none") {
        section.style.display = "none";
      }
    });

    // Also handle the collapsed sidebar view
    // The collapsed sidebar uses different elements - hide non-followed channel entries
    const collapsedHeaders = document.querySelectorAll(
      '[data-a-target="side-nav-header-collapsed"]'
    );
    collapsedHeaders.forEach((header) => {
      const img = header.querySelector("img");
      const text = (img && img.getAttribute("alt")) || header.textContent || "";
      if (text.includes("Followed")) return;

      // Find the parent section and hide it
      const parentSection = header.closest('.side-nav-section[role="group"]');
      if (parentSection) {
        const parentLabel = parentSection.getAttribute("aria-label") || "";
        if (parentLabel !== "Followed Channels") {
          parentSection.style.display = "none";
        }
      }
    });
  }

  // --- Feature: Hide auto-playing featured stream on homepage ---

  function hideFeaturedStream() {
    if (!settings.disableFeaturedStream) return;
    if (!isHomePage()) return;

    // The carousel auto-plays a featured stream
    const carousel = document.querySelector(".front-page-carousel");
    if (carousel && carousel.style.display !== "none") {
      carousel.style.display = "none";
      // Also pause any video elements inside
      carousel.querySelectorAll("video").forEach((v) => {
        v.pause();
        v.muted = true;
        v.removeAttribute("src");
        v.load();
      });
    }

    // Hide carousel navigation (Previous/Next buttons container)
    // It's the sibling div right after the carousel
    if (carousel && carousel.nextElementSibling) {
      const nav = carousel.nextElementSibling;
      // Check if it contains navigation buttons
      if (
        nav.querySelector('button[aria-label*="Previous"]') ||
        nav.querySelector('button[aria-label*="Next"]')
      ) {
        nav.style.display = "none";
      }
    }
  }

  // --- Feature: Hide non-followed homepage streams ---
  // Hides the recommended stream sections on the homepage.
  // Shows a hint directing users to the Following page.

  function hideHomepageStreams() {
    if (!settings.disableHomepageStreams) return;
    if (!isHomePage()) return;

    const mainContent = document.querySelector(
      '[aria-label="Main Content"]'
    );
    if (mainContent && mainContent.style.display !== "none") {
      mainContent.style.display = "none";
    }

    showDetoxHint();
  }

  function showDetoxHint() {
    if (!isHomePage()) return;
    if (!settings.disableHomepageStreams) return;
    if (document.querySelector("#tw-detox-hint")) return;

    // Find a good insertion point - after the carousel area or at the start of main
    const main = document.querySelector("main");
    if (!main) return;

    // Look for the scrollable content area
    const scrollable = main.querySelector(".root-scrollable__wrapper") ||
      main.querySelector('[class*="root-scrollable"]') ||
      main;

    // Find the container that holds carousel + main content
    const contentParent = document.querySelector('[aria-label="Main Content"]');
    const insertTarget = contentParent
      ? contentParent.parentElement
      : scrollable;
    if (!insertTarget) return;

    const hint = document.createElement("div");
    hint.id = "tw-detox-hint";
    hint.style.cssText = `
      text-align: center;
      padding: 80px 20px;
      color: #ADADB8;
      font-family: 'Inter', 'Roobert', 'Helvetica Neue', Helvetica, Arial, sans-serif;
      font-size: 16px;
      line-height: 1.6;
    `;
    hint.innerHTML = `
      <div style="font-size: 48px; margin-bottom: 16px;">&#x1f6e1;</div>
      <div style="font-size: 20px; font-weight: 600; color: #EFEFF1; margin-bottom: 8px;">
        Twitch Detox is active
      </div>
      <div>Recommended streams are hidden. Visit your
        <a href="/directory/following" style="color: #9146FF; text-decoration: none; font-weight: 500;">Following</a>
        page to see streams from channels you follow.
      </div>
    `;

    // Insert after the carousel (if visible) or at the start
    if (contentParent) {
      contentParent.parentElement.insertBefore(
        hint,
        contentParent
      );
    } else {
      insertTarget.appendChild(hint);
    }
  }

  // --- Feature: Friction overlay ---

  function shouldShowFriction() {
    if (!settings.frictionEnabled) return false;
    const trigger = settings.frictionTrigger;
    if (trigger === "home") return isHomePage();
    if (trigger === "channel") return isChannelPage();
    // "all"
    return true;
  }

  function dismissFrictionOverlay(overlay) {
    overlay.classList.add("tw-detox-friction-fade-out");
    setTimeout(() => overlay.remove(), 800);
  }

  // --- Slider puzzle CAPTCHA ---

  function drawPuzzlePiecePath(ctx, x, y, size) {
    const s = size;
    const tab = s * 0.25;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * 0.35, y);
    ctx.bezierCurveTo(
      x + s * 0.35,
      y - tab,
      x + s * 0.65,
      y - tab,
      x + s * 0.65,
      y
    );
    ctx.lineTo(x + s, y);
    ctx.lineTo(x + s, y + s * 0.35);
    ctx.bezierCurveTo(
      x + s + tab,
      y + s * 0.35,
      x + s + tab,
      y + s * 0.65,
      x + s,
      y + s * 0.65
    );
    ctx.lineTo(x + s, y + s);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x, y);
    ctx.closePath();
  }

  function showCaptchaPhase(overlay) {
    const content = overlay.querySelector(".tw-detox-friction-content");
    if (!content) return;

    const W = 320;
    const H = 180;
    const pieceSize = 50;
    const targetX =
      Math.floor(Math.random() * (W - pieceSize * 2 - 40)) + pieceSize + 20;
    const targetY = Math.floor((H - pieceSize) / 2);
    const tolerance = 5;

    content.innerHTML = `
      <div class="tw-detox-friction-title" style="margin-bottom:16px">Verify you're human</div>
      <div class="tw-detox-friction-subtitle" style="margin-bottom:20px">Drag the slider to complete the puzzle</div>
      <div class="tw-detox-captcha-canvas-wrap" id="tw-detox-captcha-wrap">
        <canvas id="tw-detox-captcha-bg" width="${W}" height="${H}"></canvas>
        <canvas id="tw-detox-captcha-piece" width="${pieceSize + 10}" height="${H}"
                style="position:absolute;top:0;left:0;"></canvas>
      </div>
      <div class="tw-detox-captcha-slider-track" id="tw-detox-captcha-track">
        <div class="tw-detox-captcha-slider-thumb" id="tw-detox-captcha-thumb">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        </div>
        <div class="tw-detox-captcha-slider-label" id="tw-detox-captcha-label">Slide to complete</div>
      </div>
      <div class="tw-detox-captcha-status" id="tw-detox-captcha-status"></div>
    `;

    requestAnimationFrame(() => {
      const bgCanvas = document.getElementById("tw-detox-captcha-bg");
      const pieceCanvas = document.getElementById("tw-detox-captcha-piece");
      if (!bgCanvas || !pieceCanvas) return;

      const bgCtx = bgCanvas.getContext("2d");
      const pcCtx = pieceCanvas.getContext("2d");

      // Twitch-themed gradient background
      const grad = bgCtx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, "#9146FF");
      grad.addColorStop(0.3, "#6441A5");
      grad.addColorStop(0.6, "#0E0E10");
      grad.addColorStop(1, "#2C2541");
      bgCtx.fillStyle = grad;
      bgCtx.fillRect(0, 0, W, H);

      // Random geometric shapes
      for (let i = 0; i < 20; i++) {
        bgCtx.fillStyle = `hsla(${Math.random() * 360}, 70%, 60%, 0.15)`;
        bgCtx.beginPath();
        const cx = Math.random() * W;
        const cy = Math.random() * H;
        const r = Math.random() * 40 + 10;
        bgCtx.arc(cx, cy, r, 0, Math.PI * 2);
        bgCtx.fill();
      }
      for (let i = 0; i < 12; i++) {
        bgCtx.strokeStyle = `hsla(${Math.random() * 360}, 60%, 70%, 0.2)`;
        bgCtx.lineWidth = Math.random() * 3 + 1;
        bgCtx.beginPath();
        bgCtx.moveTo(Math.random() * W, Math.random() * H);
        bgCtx.lineTo(Math.random() * W, Math.random() * H);
        bgCtx.stroke();
      }

      // Dots grid
      bgCtx.fillStyle = "rgba(255,255,255,0.08)";
      for (let gx = 0; gx < W; gx += 16) {
        for (let gy = 0; gy < H; gy += 16) {
          bgCtx.fillRect(gx, gy, 1, 1);
        }
      }

      // Extract puzzle piece
      pcCtx.save();
      drawPuzzlePiecePath(pcCtx, 5, targetY, pieceSize);
      pcCtx.clip();
      pcCtx.drawImage(
        bgCanvas,
        targetX - 5,
        0,
        pieceSize + 10,
        H,
        0,
        0,
        pieceSize + 10,
        H
      );
      pcCtx.restore();

      // Piece outline
      pcCtx.save();
      drawPuzzlePiecePath(pcCtx, 5, targetY, pieceSize);
      pcCtx.strokeStyle = "rgba(255,255,255,0.8)";
      pcCtx.lineWidth = 2;
      pcCtx.stroke();
      pcCtx.restore();

      // Draw hole on background
      bgCtx.save();
      drawPuzzlePiecePath(bgCtx, targetX, targetY, pieceSize);
      bgCtx.fillStyle = "rgba(0,0,0,0.5)";
      bgCtx.fill();
      bgCtx.strokeStyle = "rgba(255,255,255,0.3)";
      bgCtx.lineWidth = 2;
      bgCtx.stroke();
      bgCtx.restore();

      // Slider interaction
      const thumb = document.getElementById("tw-detox-captcha-thumb");
      const track = document.getElementById("tw-detox-captcha-track");
      const label = document.getElementById("tw-detox-captcha-label");
      const status = document.getElementById("tw-detox-captcha-status");
      if (!thumb || !track) return;

      let dragging = false;
      let startX = 0;
      let currentOffset = 0;
      const trackWidth = W;
      const thumbWidth = 44;
      const maxOffset = trackWidth - thumbWidth;

      function updatePiecePosition(offset) {
        const piecePx = (offset / maxOffset) * (W - pieceSize - 10);
        pieceCanvas.style.left = piecePx + "px";
      }

      function onStart(e) {
        dragging = true;
        startX =
          (e.touches ? e.touches[0].clientX : e.clientX) - currentOffset;
        thumb.classList.add("tw-detox-captcha-thumb-active");
        if (label) label.style.opacity = "0";
      }

      function onMove(e) {
        if (!dragging) return;
        e.preventDefault();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        let offset = clientX - startX;
        offset = Math.max(0, Math.min(maxOffset, offset));
        currentOffset = offset;
        thumb.style.transform = `translateX(${offset}px)`;
        updatePiecePosition(offset);
      }

      function onEnd() {
        if (!dragging) return;
        dragging = false;
        thumb.classList.remove("tw-detox-captcha-thumb-active");

        const piecePx = (currentOffset / maxOffset) * (W - pieceSize - 10);
        const targetPx = targetX - 5;

        if (Math.abs(piecePx - targetPx) <= tolerance) {
          // Success
          thumb.style.background = "#00C853";
          if (status) {
            status.textContent = "\u2713 Verified";
            status.style.color = "#00C853";
          }
          pieceCanvas.style.left = targetPx + "px";
          setTimeout(() => dismissFrictionOverlay(overlay), 600);
        } else {
          // Fail — reset
          if (status) {
            status.textContent = "Try again";
            status.style.color = "#FF6B6B";
          }
          thumb.classList.add("tw-detox-captcha-shake");
          setTimeout(() => {
            thumb.classList.remove("tw-detox-captcha-shake");
            currentOffset = 0;
            thumb.style.transform = "translateX(0)";
            pieceCanvas.style.left = "0px";
            if (label) label.style.opacity = "1";
            if (status) status.textContent = "";
          }, 500);
        }
      }

      thumb.addEventListener("mousedown", onStart);
      thumb.addEventListener("touchstart", onStart, { passive: true });
      document.addEventListener("mousemove", onMove);
      document.addEventListener("touchmove", onMove, { passive: false });
      document.addEventListener("mouseup", onEnd);
      document.addEventListener("touchend", onEnd);
    });
  }

  function showFrictionOverlay() {
    if (!shouldShowFriction()) return;

    const currentUrl = location.href;
    if (frictionShownForUrl === currentUrl) return;
    frictionShownForUrl = currentUrl;

    if (document.querySelector("#tw-detox-friction-overlay")) return;

    const duration = Math.max(1, settings.frictionDuration || 5);

    const overlay = document.createElement("div");
    overlay.id = "tw-detox-friction-overlay";
    overlay.innerHTML = `
      <div class="tw-detox-friction-content">
        <div class="tw-detox-friction-icon">&#x1f6e1;</div>
        <div class="tw-detox-friction-title">Take a moment...</div>
        <div class="tw-detox-friction-subtitle">Do you really need to be watching right now?</div>
        <div class="tw-detox-friction-bar-track">
          <div class="tw-detox-friction-bar-fill" id="tw-detox-friction-bar-fill"></div>
        </div>
        <div class="tw-detox-friction-time" id="tw-detox-friction-time">${duration}s</div>
      </div>
    `;
    document.documentElement.appendChild(overlay);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const fill = document.getElementById("tw-detox-friction-bar-fill");
        if (fill) {
          fill.style.transition = `width ${duration}s linear`;
          fill.style.width = "100%";
        }
      });
    });

    let remaining = duration;
    const timeEl = document.getElementById("tw-detox-friction-time");
    const countdownInterval = setInterval(() => {
      remaining--;
      if (timeEl) timeEl.textContent = `${Math.max(0, remaining)}s`;
      if (remaining <= 0) clearInterval(countdownInterval);
    }, 1000);

    setTimeout(() => {
      clearInterval(countdownInterval);
      if (settings.frictionCaptcha) {
        showCaptchaPhase(overlay);
      } else {
        dismissFrictionOverlay(overlay);
      }
    }, duration * 1000);
  }

  // --- Main loop ---

  function runAllFeatures() {
    applyBodyClasses();
    hideSidebarRecommendations();
    hideFeaturedStream();
    hideHomepageStreams();
  }

  function scheduleRun() {
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runAllFeatures();
    }, 150);
  }

  function resetHint() {
    const oldHint = document.querySelector("#tw-detox-hint");
    if (oldHint) oldHint.remove();
  }

  function resetProcessedElements() {
    // Re-show elements that were hidden by JS (not CSS classes)
    document.querySelectorAll('.side-nav-section[role="group"]').forEach((el) => {
      el.style.display = "";
    });
    const mainContent = document.querySelector('[aria-label="Main Content"]');
    if (mainContent) mainContent.style.display = "";
    const carousel = document.querySelector(".front-page-carousel");
    if (carousel) carousel.style.display = "";
  }

  // --- Init ---

  async function init() {
    await loadSettings();

    // Wait for body
    if (!document.body) {
      await new Promise((resolve) => {
        const obs = new MutationObserver(() => {
          if (document.body) {
            obs.disconnect();
            resolve();
          }
        });
        obs.observe(document.documentElement, { childList: true });
      });
    }

    // Immediately apply default body classes to prevent flash
    // (homepage-disabled is JS-only, not set as CSS class)
    document.body.classList.add(
      "tw-detox-sidebar-recs-disabled",
      "tw-detox-featured-disabled"
    );

    runAllFeatures();

    // Watch for DOM changes (Twitch is a SPA)
    new MutationObserver(scheduleRun).observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Show friction overlay on initial load
    showFrictionOverlay();

    // Twitch SPA navigation — listen for URL changes
    let lastUrl = location.href;
    const urlObserver = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        resetHint();
        showFrictionOverlay();
        runAllFeatures();
      }
    });
    urlObserver.observe(document, { subtree: true, childList: true });

    window.addEventListener("popstate", () => {
      resetHint();
      showFrictionOverlay();
      runAllFeatures();
    });

    // Settings changed from popup
    chrome.storage.onChanged.addListener((changes) => {
      for (const key of Object.keys(changes)) {
        settings[key] = changes[key].newValue;
      }
      resetHint();
      resetProcessedElements();
      runAllFeatures();
    });

    // Safety net: periodic check
    setInterval(runAllFeatures, 2000);
  }

  init();
})();
