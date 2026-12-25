# SPACED / CALCULATOR

> **Version:** `v1.0.0` · **Status:** `[ He ]` (Alpha — lightweight testable build)  
> **Repository:** [github.com/thalaivar96/spaced-calculator](https://github.com/thalaivar96/spaced-calculator)

An ultra-lightweight, offline-first scientific calculator built with **pure vanilla HTML, CSS, and JavaScript** — zero runtime frameworks, zero bundler bloat, zero third-party SDKs, and zero telemetry.

---

## Why This Exists

A modern phone calculator should open instantly, do exact math without floating-point quirks, and take up almost no storage. Many mainstream calculators ship as **10–11 MB+** binaries packed with animations, libraries, and background services.

**SPACED / CALCULATOR** takes the opposite path:

- **Zero framework overhead** — runs directly on standard browser APIs.
- **Zero math libraries** — exact decimal arithmetic powered by native JavaScript `BigInt`.
- **Zero Firebase SDK** — optional account & history sync uses plain REST calls only.
- **Zero analytics or tracking** — history stays local on your device unless you explicitly toggle sync on.
- **Installable offline PWA** — works with no connection after the first load.

### Actual Footprint

Measured from the production `dist/` output (18 files):

| Metric | SPACED / CALCULATOR | Typical ~11 MB Calculator | Difference |
| --- | ---: | ---: | ---: |
| **Uncompressed (raw)** | **160.8 KB** | ~11,264 KB | **~70× smaller** |
| **Transfer (gzipped)** | **41.4 KB** | ~11,264 KB | **~270× smaller** |

Main files inside `dist/`:

- `js/app.js` — `48.0 KB` raw / `11.7 KB` gz
- `js/math.js` — `46.3 KB` raw / `10.5 KB` gz
- `styles.css` — `30.8 KB` raw / `5.9 KB` gz
- `js/history.js` — `7.7 KB` raw / `2.1 KB` gz
- Remaining auth, crypto, format, icons, manifest, HTML & service worker — `< 28 KB` raw combined

---

## Features

- **Real-time expression engine** — Evaluates live as you type with full operator precedence (`+`, `−`, `×`, `÷`, `^`, `!`, `%`, `±`) and never uses `eval()`.
- **Exact decimal math** — Uses `BigInt` scaled decimals so `0.1 + 0.2` equals `0.3` exactly, with live `"Undefined"` handling for divide-by-zero and invalid domains.
- **Collapsible scientific keypad** — Clean basic pad by default; tap `SCI +` / `SCI −` for a smooth animated scientific drawer (slides down in portrait, expands side-by-side smoothly on desktop, always accessible in landscape).
  - Parentheses `(` `)` and implicit multiplication (`2(3+4) = 14`)
  - `2ND` inverse toggle (`sin/sin⁻¹`, `cos/cos⁻¹`, `tan/tan⁻¹`, `ln/eˣ`, `log/10ˣ`, `√/x²`, `1/x/|x|`)
  - Constants `π` and `e`, powers `^`, factorials `!`, clickable `DEG` / `RAD` badge
- **Tap-to-edit cursor** — Place the blinking caret anywhere inside an expression to edit digits in place, delete multi-character function tokens (`sin(`) in a single backspace, or re-open an evaluated expression live.
- **Optional High Precision (`HP`) mode** — Off by default; toggle in **Settings / About**:
  - Up to **64 input digits** and **40 exact fractional digits** for `+`, `−`, `×`, `÷`, `√` (BigInt Newton-Raphson), `π`, and `e`
  - Exact `BigInt` integer powers and factorials up to `500!`
  - Subtle `HP` indicator badge next to `DEG`/`RAD` and clean multi-line wrapping with no clipped digits or scrollbars
  - *Note: Trigonometric and logarithmic functions (`sin`, `cos`, `tan`, `ln`, `log`) continue to use standard bounded floating-point precision.*
- **History & full recall** — Keeps up to 50 calculations with date/time stamps (`DD/MM/YYYY · h:mm AM/PM`). Tap any entry to recall the exact expression, atom structure, and angle mode.
- **Privacy-first accounts & optional sync** — Username/password hashing runs client-side with Web Crypto **PBKDF2-HMAC-SHA256** (`100,000` iterations, `16`-byte random salt, constant-time comparison). Cloud history sync via Firebase Realtime Database REST is **OFF by default**.
- **Pure monochrome UI** — Dark theme by default with a Light toggle, `Space Mono` with `tabular-nums`, zero gradients, zero drop shadows, and zero emojis. Mobile portrait, mobile landscape, and desktop all fit cleanly inside `100dvh` with internal scrollbars for History and Settings.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `0–9`, `.` | Insert digit or decimal |
| `+`, `-`, `*`, `/`, `^`, `!` | Insert operator / factorial |
| `(`, `)` | Insert parenthesis |
| `%` | Percent |
| `Enter` / `=` | Evaluate (repeat to reapply last operation) |
| `Backspace` | Delete atom before cursor |
| `ArrowLeft` / `ArrowRight` | Move cursor through expression |
| `Escape` | Clear (`AC`) |

---

## Project Structure

```text
index.html           # App shell (relative ./ paths for GitHub Pages)
public/
  styles.css         # Monochrome design tokens, responsive layout & transitions
  manifest.json      # PWA manifest
  sw.js              # Offline cache-first service worker
  icon*.png / .svg   # App icons
  js/
    app.js           # Hash router (#/, #/history, #/about), UI & keyboard wiring
    math.js          # BigInt decimal engine, parser, scientific & HP modes
    history.js       # Normalization, 50-item cap, local/REST sync
    auth.js          # REST auth against Realtime Database
    crypto.js        # Web Crypto PBKDF2-HMAC-SHA256 & constant-time compare
    format.js        # Date/time formatting & input validation
    icons.js         # Minimal inline SVG icon helpers
    theme.js         # Dark/Light theme persistence
tests/
  spaced.test.mjs    # Node built-in test runner suite
.github/workflows/
  deploy.yml         # Test, build, and deploy to GitHub Pages
```

---

## Running Locally

```bash
# Install dev tooling
npm install

# Run unit tests (Node built-in test runner)
node --test tests/spaced.test.mjs

# Start dev server on port 3000
npm run dev

# Build production static site into dist/
npm run build
```

Because the runtime code lives in `public/` using relative `./` paths and hash routing (`#/`, `#/history`, `#/about`), `dist/` can be served directly from **GitHub Pages** or any static host with no server required. Pushing to `main` triggers `.github/workflows/deploy.yml` to test, build, and publish automatically.

---

## Release Status Roadmap

Following the SPACED elemental release scale:

- `[ H ]` — Prototype (initial build)
- **`[ He ]` — Alpha (`v1.0.0`, current)** — Lightweight testable build with scientific keypad, cursor editing, history, and optional 40-digit High Precision mode
- `[ C ]` — Core (upcoming) — Planned after full native Android implementation
