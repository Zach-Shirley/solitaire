# Solitaire

**Status: v1.0 (December 2026).** Playable on desktop and phones, installable, plays offline.

Klondike, Spider and FreeCell solitaire in a dark, smooth card room. Draw 1 or draw 3, unlimited undo, hints, auto-complete, a timer and the classic scoring.

**Play:** https://zach-shirley.github.io/solitaire/ · also in the [Foundry Arcade](https://foundry-arcade.vercel.app)

![Solitaire](docs/screenshot.png)

## How to play

- Build four foundations from Ace to King in each suit.
- On the table, stack cards downward in alternating colours. You can move a whole run. Only a King fills an empty column.
- **Drag** a card, or **tap** it to send it where it fits (foundation first). Tap the stock to draw.
- Score: +10 to a foundation, +5 waste to table or a flipped card, −15 off a foundation, −100 (draw 1) or −20 (draw 3) to recycle the waste, plus a time bonus on a win.
- Keys: `Space` draw · `H` hint · `Enter` play the hint · `U` or `Ctrl+Z` undo · `A` auto-complete · `N` new deal · `Esc` menu.
- "Replay this deal" restarts the same shuffle. Deals are random, so a few are unwinnable, as in any Klondike.

## Daily deal

The menu has a Daily deal button: one shared deal per day for each mode, with a streak counter.

## Spider and FreeCell

Pick the game from the menu. **Spider** has 1, 2 or 4 suits (104 cards, 10 columns): build King-to-Ace single-suit runs to clear them, deal a new row from the stock once no column is empty, eight runs to win. **FreeCell** has four free cells and four foundations with every card face up; runs move as far as your free cells and empty columns allow, and auto-complete offers itself once the rest is mechanical. Both have undo, hints (`H`, `Enter` plays it), drag and tap-to-move. Rules live in `src/multi.ts` with their own tests; the table UI is `src/pile.ts`.

## TriPeaks

Clear three peaks by tapping cards one rank above or below the face-up card. Optional K–A wrap, streak scoring.

## Run it locally

```
npm install
npm run dev        # http://127.0.0.1:5401
npm test
npm run build      # base "/"
BASE_PATH=/play/solitaire/ npm run build   # or: npx vite build --base=/play/solitaire/
```

On Git Bash for Windows, set `MSYS_NO_PATHCONV=1` before passing `BASE_PATH`, or the shell rewrites `/play/...` into a Windows path.

## How it works

Vite and TypeScript, no runtime dependencies. `src/engine.ts` holds the pure Klondike rules (deal from a seeded shuffle, legal moves, scoring, hints, auto-complete). `src/main.ts` draws the 52 cards as DOM elements moved with CSS transforms and handles pointer drag and tap. Card art, suit shapes and card back are drawn in CSS and SVG for this game. All music and effects are synthesised with Web Audio (`src/audio.ts`); there are no audio files. `build/pwa-plugin.ts` writes a service worker that precaches every built file relative to its own scope, so the same build works at `/` or under a sub-path.

## Verification

- `npm test`: 16 unit tests for the deal, run legality, king-only empty columns, scoring, stock and recycling, auto-complete and hints.
- Headless Chromium (Playwright) `scripts/smoke.mjs`: draw, undo, a real mouse drag move, auto-complete into the win screen, 375×667 and 667×375 touch layouts with no sideways scroll, and an offline reload. No console errors.
- A separate AI agent play-tested the live site in a browser.
- Not tested: real iOS and Android devices, and how the music sounds on phone speakers.

## Known limitations

- Deals are random, not guaranteed solvable.
- Undo is unlimited and free of score penalty.
- Records and the saved game live in this device's localStorage.

All rights reserved; source is public to read.
