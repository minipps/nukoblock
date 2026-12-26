<p align="center"><img src="public/icon/128.png" width="96" alt="Nukoblock icon"></p>

# Nukoblock

[![CI](https://github.com/minipps/nukoblock/actions/workflows/ci.yml/badge.svg)](https://github.com/minipps/nukoblock/actions/workflows/ci.yml)
[![Release](https://github.com/minipps/nukoblock/actions/workflows/release.yml/badge.svg)](https://github.com/minipps/nukoblock/actions/workflows/release.yml)

A local-only browser extension for Chrome and Firefox that sets daily time budgets for sites, with weekly schedules, a pause before entering, hidden feeds, and an ASCII cat. The goal is using sites the way you meant to, not reaching zero.

<p align="center"><img src="docs/gate.png" width="720" alt="The pause page: an ASCII cat asks &quot;What brought you here?&quot; with a breathing timer before you can leave or pick how long to stay on youtube.com"></p>

| Popup                                                              | Watched sites                                                                        | Stats                                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| <img src="docs/popup.png" alt="Popup with today's usage per site"> | <img src="docs/options.png" alt="Settings: per-site policy, daily budget and nudge"> | <img src="docs/stats.png" alt="Settings: 7-day usage history, walk-aways and feelings"> |

## How it works

- Add sites from presets or paste domains/paths. New entries only count for 3 days, then get a suggested budget based on what you really use. You can also start at 30 min/day right away.
- Several sites can share one budget.
- Before a site opens, the cat asks something and you pick a visit of 5, 15 or 30 min, or leave. The page warns you at about 5 min and 1 min left.
- Rules can get stricter at any time, but today's never get looser than when the day began. Easier rules start the next day. Days run from 4:00 to 4:00.
- A paused or blocked tab keeps the page's title in its name, and shows a small grey picture of the page when the site allows it. Both survive a browser restart; they stay on your device, and pages no longer open are dropped after about a week.
- When a budget runs out you can get 5 more minutes after a wait. The wait doubles each time that day.
- Feeds can be hidden while the rest of the site works: YouTube home, Shorts and up-next; Reddit home, popular and all; the For You tab on Twitter / X; Instagram Reels.
- Planned breaks from the rules ("naps") start tomorrow at the earliest and end by themselves.
- An optional stand-up timer opens a tab after 45 min at the computer (or 10 to 240), with a short walk, a stretch and a reason. It can also send a notification and try to raise the browser when you're in another app.
- The stand-up timer pauses when you're idle for 2 min, and starts over after 5 min away. It waits for calls and full-screen videos in the browser; calls in other apps go unnoticed.
- Firefox on Linux often can't see input in other apps, so there the timer keeps counting while another app is in front, even if you've left.
- Sites can be greyed out to make them less engaging, always or only during a weekly window.
- Weekly windows override the base budget. Overnight windows count toward the day they start.
- Time counts for the focused tab while you're active, and for audible tabs. Multiple tabs of one site count once.
- Counting is approximate (30 s checkpoints). Usage, visits, walk-aways and the feelings you note are kept for 90 days.
- Everything stays in your browser. No telemetry, accounts or servers.
- This is a self-control tool, not tamper protection. Embedded content and private windows aren't covered.

## Development

Requires Node 22.12+.

```sh
npm ci
npm run dev             # dev build with reload
npm run check           # lint, format check, typecheck
npm test
npm run build           # Chrome → .output/chrome-mv3
npm run build:firefox   # Firefox → .output/firefox-mv3
```

Load the Chrome build via **Load unpacked** on `chrome://extensions`. For Firefox, use `about:debugging` → **This Firefox** → **Load Temporary Add-on** and pick `.output/firefox-mv3/manifest.json`.

Tests don't cover real browser behavior, so try both browsers by hand before releasing. Sites change their markup, so check hidden feeds too, logged in for Twitter / X and Instagram. The selectors are in `lib/feeds.ts`.

## Releasing

On a clean, up-to-date `main`:

```sh
npm run release -- patch   # or minor / major
git push --atomic origin main refs/tags/vX.Y.Z   # the script prints this
```

Pushing the tag builds the ZIPs, publishes a GitHub Release and submits the Firefox build to AMO.
