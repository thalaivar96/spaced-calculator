# SPACED / CALCULATOR

> **Version:** `v1.0.0` · **Status:** `[ He ]` (Alpha — lightweight testable build)  
> **Repository:** [github.com/thalaivar96/spaced-calculator](https://github.com/thalaivar96/spaced-calculator)

An ultra-lightweight, offline-first scientific calculator built with **pure vanilla HTML, CSS, and JavaScript** powered by [`@spaced/core`](https://github.com/thalaivar96/spaced-core) — zero UI frameworks, zero Firebase SDK bloat, and zero telemetry.

---

## Why This Exists

A modern phone calculator should open instantly, do exact math without floating-point quirks, and take up almost no storage. Many mainstream calculators ship as **10–11 MB+** binaries packed with animations, libraries, and background services.

**SPACED / CALCULATOR** takes the opposite path:

- **Zero UI framework overhead** — runs on standard DOM APIs and the lightweight [`@spaced/core`](https://github.com/thalaivar96/spaced-core) package (`v1.5.0`).
- **Zero math libraries** — exact decimal arithmetic powered by native JavaScript `BigInt`.
- **Zero Firebase SDK** — account authentication and calculation history sync use plain Cloud Firestore REST API v1 calls only (with sync preference toggles in RTDB).
- **Zero analytics or tracking** — history stays local on your device unless you explicitly toggle sync on.
- **Installable offline PWA** — works with no connection after the first load.

---

## Features

- **Real-time expression engine** — Evaluates live as you type with full operator precedence (`+`, `−`, `×`, `÷`, `^`, `!`, `%`, `±`) and never uses `eval()`.
- **Exact decimal math** — Uses `BigInt` scaled decimals so `0.1 + 0.2` equals `0.3` exactly, with live `"Undefined"` handling for divide-by-zero and invalid domains.
- **`Ans` recall token** — Tap `ANS` on the calculator toolbar to insert the previous result (persists across `AC`). Saved history entries expand `Ans` concretely so recalled items stay self-contained.
- **Smart clipboard paste** — Press `Ctrl+V` / `Cmd+V` to paste expressions directly; strips commas, spaces, currency symbols, and `=`, and normalizes operators, brackets, scientific notation, and function names (`sqrt`, `asin`, `acos`, `atan`, `abs`, `sin`, `cos`, `tan`, `log`, `ln`, `pi`).
- **Collapsible scientific keypad** — Clean basic pad by default; tap `SCI +` / `SCI −` for a smooth animated scientific drawer (slides down in portrait, expands side-by-side smoothly on desktop, always accessible in landscape).
  - Parentheses `(` `)` and implicit multiplication (`2(3+4) = 14`)
  - `2ND` inverse toggle (`sin/sin⁻¹`, `cos/cos⁻¹`, `tan/tan⁻¹`, `ln/eˣ`, `log/10ˣ`, `√/x²`, `1/x/|x|`)
  - Constants `π` and `e`, powers `^`, factorials `!`, clickable `DEG` / `RAD` badge
- **Tap-to-edit cursor & scrollable long expressions** — Place the blinking caret anywhere inside an expression to edit digits in place, delete multi-character function tokens (`sin(`) in a single backspace, or re-open an evaluated expression live. Long expressions stay scrollable via touch pan, mouse drag, or wheel.
- **Quick High Precision (`HP`) badge toggle** — Off by default; tap the `HP` badge next to `DEG`/`RAD` directly on the calculator display (removed from Settings for instant switching):
  - Up to **64 input digits** and **40 exact fractional digits** for `+`, `−`, `×`, `÷`, `√` (BigInt Newton-Raphson), `π`, and `e`
  - Exact `BigInt` integer powers and factorials up to `500!`
  - Clean multi-line wrapping with no clipped digits or scrollbars
  - *Note: Trigonometric and logarithmic functions (`sin`, `cos`, `tan`, `ln`, `log`) continue to use standard bounded floating-point precision.*
- **History with recall & single-item delete** — Keeps up to 50 calculations with date/time stamps (`DD/MM/YYYY · h:mm AM/PM`). Tap any entry to recall the exact expression, atom structure, and angle mode. Delete individual items or `CLEAR` all with an instant `UNDO` toast (no confirmation popup).
- **Privacy-first Firestore REST accounts & optional sync** — Authentication uses `@spaced/core/auth` against Cloud Firestore REST API v1 (`/accounts/{username}`) with client-side Web Crypto **PBKDF2-HMAC-SHA256** (`100,000` iterations, `16`-byte random salt, constant-time comparison). Optional history sync stores minimal expression atoms at `/accounts/{username}/calculator/history` in Firestore and is **OFF by default** (preference toggled via RTDB).
- **Pure monochrome UI & `InfinitySpace` canvas** — Dark theme by default with a Light toggle, `Space Mono` with `tabular-nums`, zero gradients, zero drop shadows, and zero emojis. Uses `@spaced/core`'s `InfinitySpace` halftone canvas on the sign-in screen, with an optional **`INFINITY SPACE`** toggle in **Settings / About** (default `OFF`) to extend it across the entire app. Mobile portrait, mobile landscape, and desktop all fit cleanly inside `100dvh` with internal scrollbars for History and Settings.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `0–9`, `.` | Insert digit or decimal |
| `+`, `-`, `*`, `/`, `^`, `!` | Insert operator / factorial |
| `(`, `)` | Insert parenthesis |
| `%` | Percent |
| `Enter` / `=` | Evaluate (repeat to reapply last operation) |
| `Ctrl+V` / `Cmd+V` | Smart paste expression from clipboard |
| `Backspace` | Delete atom before cursor |
| `ArrowLeft` / `ArrowRight` | Move cursor through expression |
| `Escape` | Clear (`AC`) |

---

## Project Structure

```text
index.html                  # App shell (relative ./ paths for GitHub Pages)
src/
  main.js                   # App entry, calculator UI, router & shortcuts via @spaced/core
  styles.css                # Imports @spaced/core/css + calculator & history styles
  math.js                   # BigInt decimal engine, parser, scientific & HP modes
  storage.js                  # Zero-dep IndexedDB adapter (history + prefs + migration)
  history.js                  # Normalization, 50-item cap, Firestore REST sync & RTDB prefs
public/
  manifest.json             # PWA manifest
  sw.js                     # Offline cache-first service worker
  icon*.png / .svg          # App icons
firestore.extension.rules   # Calculator subcollection rules merged with @spaced/core base rules
firestore.rules             # Generated via `npm run compose-rules`
tests/
  spaced.test.mjs           # Node built-in test runner suite
.github/workflows/
  deploy.yml                # Test, build, and deploy to GitHub Pages
```

---

## Running Locally

```bash
# Install dependencies (including @spaced/core)
npm install

# Run unit tests (Node built-in test runner)
node --test tests/spaced.test.mjs

# Compose Firestore rules from @spaced/core + firestore.extension.rules
npm run compose-rules

# Start dev server on port 3000
npm run dev

# Build production static site into dist/
npm run build
```

Vite bundles `src/` using `base: './'` with hash routing (`#/`, `#/history`, `#/about`), so `dist/` can be served directly from **GitHub Pages** or any static host with no server required. Pushing to `main` triggers `.github/workflows/deploy.yml` to test, build, and publish automatically.

---

## Release Status Roadmap

Following the SPACED elemental release scale:

- `[ H ]` — Prototype (initial build)
- **`[ He ]` — Alpha (`v1.0.0`, current)** — Lightweight testable build with scientific keypad, cursor editing, history, and optional 40-digit High Precision mode
- `[ C ]` — Core (upcoming) — Planned after full native Android implementation
