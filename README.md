# Twitch Detox

A Chrome extension that detoxes your Twitch experience by removing recommended channels, auto-playing streams, and homepage distractions — while keeping your followed channels intact.

## Features

- **Hide Sidebar Recommendations** — Removes "Live Channels", "Recommended Channels", "Recommended Categories", and other non-followed sections from the sidebar. Your "Followed Channels" section stays visible.
- **Hide Featured Stream** — Removes the auto-playing featured/promoted stream carousel at the top of the Twitch homepage.
- **Hide Homepage Streams** — Removes all recommended streams and categories from the homepage, showing a hint to visit your Following page instead.
- **Friction Overlay** — Adds an optional delay before Twitch loads, with configurable duration, trigger pages, and an optional slider puzzle CAPTCHA.

## Installation

1. Download or clone this repository
2. Open `chrome://extensions` in Chrome
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select this folder
5. Visit [twitch.tv](https://www.twitch.tv) — the extension is active immediately

## How It Works

- **CSS-first approach** — Critical hiding rules run at `document_start` before any content renders, preventing flash of unwanted content
- **SPA-aware** — Uses MutationObserver and URL change detection to handle Twitch's single-page app navigation
- **Real-time settings** — All toggles in the popup apply instantly via Chrome Storage sync
- **Safe scoping** — Sidebar and carousel hiding uses CSS; homepage content hiding is JS-only to avoid accidentally hiding content on channel/following pages

## Tech Stack

- Chrome Extension Manifest V3
- Vanilla JavaScript, HTML, CSS
- Chrome Storage Sync API
- MutationObserver for SPA navigation
