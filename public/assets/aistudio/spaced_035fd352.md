# SPACED — Design, Theme, RTDB Auth, Hosting & Quality Specification (v1.3.0)

> **Scope:** Mandatory baseline for every **SPACED** product (Android apps and GitHub Pages web apps), from everyday utilities (calculators, calendars, timers) to developer tools.
> **Nature:** AI-first builds, reviewed by one person. Pure monochrome, dark-theme first, ultra-lightweight.
> **Rule of authority:** This file + the attached reference images (**Component Sheet**, **Splash Screen**, **Auth Screen**) override all framework defaults, template styles, and AI aesthetic instincts.

---

## 1. Reference Image Fidelity (Read First)

Three reference sheets define the visual identity:
1. **Component Sheet** — colors, buttons/states, bottom nav, sidebar rail, whitespace & divider cards, modal sheet, inputs, toggles, Periodic Table badges.
2. **Splash Screen** — centered `APP NAME` above quiet `SPACED` on `#0E0E0E`.
3. **Auth Screen** — centered flat `12px` card on `#0E0E0E` with `SPACED / AUTH`, `SIGN IN`, `USERNAME` + `PASSWORD` inputs, `SHOW` toggle, `FORGOT PASSWORD?`, keyboard hint, solid inverted `SIGN IN` button, and outlined `CREATE AN ACCOUNT` button.

Rules:
- **Match them strictly** (contrast, whitespace, border thickness, icon weight, radii, typography).
- **Do not copy AI-image typos** (e.g., `"oecasional"`, `"ALFHA"`, duplicate `CANCEL`, corner watermarks, or placeholder domain `SPACED.DEV`). This markdown overrides stray text in any reference image.
- **Do not embellish.** Never add gradients, glowing states, drop shadows, extra cards, or decorative widgets.

---

## 2. Hard Bans (Zero Exceptions)

- **NO neon colors, glowing effects, bloom, outer-glow shadows, or colored halos.**
- **NO gradients** anywhere in UI, backgrounds, buttons, or logos.
- **NO emojis** anywhere in the UI (titles, labels, buttons, empty states, toasts, errors, splash screens, metadata).
- **NO colored logos.** The `SPACED` mark and every app logo/icon MUST be pure monochrome.
- **NO Material You / dynamic wallpaper color theming on Android.** Disable dynamic colors explicitly.
- **NO confirmation popups for harmless actions** (Clear, Reset, Dismiss, Sort, Copy). Execute immediately; offer terse inline/bottom `UNDO` when reversible. Reserve confirmations strictly for irreversible destructive actions (e.g., permanent record/account purge).
- **NO marketing clutter** (no onboarding carousels, promo banners, upsell cards, or decorative illustrations).
- **NO Firebase Authentication (`firebase/auth`)** — accounts live strictly in **Firebase Realtime Database**.
- **NO plaintext passwords** stored in RTDB, `localStorage`, or Android storage. Always hash with PBKDF2-HMAC-SHA256 + per-user random salt.
- **NO email field shown in the UI** (username-only accounts).
- **NO root-level open RTDB rules** (`".read": true` / `".write": true` at `/`).
- **NO root-absolute `/...` asset paths** on web (breaks GitHub Pages project subpaths).
- **NO Firebase Analytics / telemetry initialization** unless explicitly requested for a specific app.
- **NO bloated dependencies** or dead/stubbed controls.

---

## 3. Color System (Pure Monochrome, Dark-First)

### Dark Theme (Default)
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `bg-base` | `#0E0E0E` | App canvas / primary background |
| `bg-surface` | `#161616` | Elevated panels, auth card, sheets, inputs, bottom bars |
| `bg-surface-hover` | `#1E1E1E` | Hover / subtle pressed surface |
| `border-subtle` | `#262626` | Occasional single hairline dividers (`1px solid`) |
| `border-strong` | `#3A3A3A` | Focused input borders, active outlines, modal borders |
| `text-primary` | `#EAEAEA` | Primary text, main values, active icons |
| `text-secondary` | `#9A9A9A` | Secondary labels, metadata, inactive icons |
| `text-muted` | `#666666` | Hints, placeholders, disabled states |
| `btn-primary-bg` | `#EAEAEA` | Primary solid buttons & active segments (inverted) |
| `btn-primary-hover` | `#F5F5F5` | Primary button hover |
| `btn-primary-press` | `#CFCFCF` | Primary button pressed |
| `btn-primary-fg` | `#0E0E0E` | Text/icons inside primary inverted buttons |
| `btn-disabled-bg` | `#262626` | Disabled primary button fill |

### Light Theme (Optional Toggle Only — Pure Monochrome)
Default MUST always be Dark. Offer an optional monochrome Light toggle in Settings (stored globally under `spaced:theme` on web):
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `bg-base` | `#F4F4F4` | Canvas |
| `bg-surface` | `#FFFFFF` | Inputs / sheets / cards |
| `border-subtle` | `#E0E0E0` | Hairline dividers |
| `text-primary` | `#141414` | Primary text |
| `text-secondary` | `#5E5E5E` | Secondary text |
| `btn-primary-bg` | `#141414` | Inverted primary button |
| `btn-primary-fg` | `#F4F4F4` | Text/icons inside primary button |

### Muted Semantic Exception (Minimal Use Only)
Monochrome UI with desaturated accents strictly for errors, warnings, or irreversible destructive actions:
| Token | Dark Hex | Light Hex | Usage |
| :--- | :--- | :--- | :--- |
| `semantic-error` | `#B86B6B` | `#8E3B3B` | Error text, invalid input, `DELETE RECORD` / `CONFIRM PURGE` |
| `semantic-warn` | `#B59E6E` | `#7A6332` | Non-blocking warnings |
| `semantic-ok` | `#7E9E84` | `#3F6B48` | Sparse subtle status confirmation (optional) |

---

## 4. Typography, Formats & Voice

- **UI Font:** Clean neutral sans-serif (`Inter`, or platform system sans for zero font payload).
- **Data Font:** **`Space Mono`** — mandatory for all **numbers, calculations, dates, timestamps, keyboard hints, version tags, status element badges, and code blocks**.
  - Always apply `font-variant-numeric: tabular-nums;`.
- **Casing:**
  - **ALL UPPERCASE** for buttons, UI labels, nav items, section headers, and status badges (`CLEAR`, `SETTINGS`, `SIGN IN`, `ACCOUNT`, `BOOKMARKS`). Subtle letter-spacing (`0.04em`–`0.08em`).
  - **Sentence case** for body descriptions and multi-word error explanations.
- **Date & Time Defaults (India):**
  - **Date:** `DD/MM/YYYY` (e.g., `25/12/2026`) in `Space Mono`.
  - **Time:** **12-hour clock** (`h:mm AM/PM`, e.g., `6:14 PM`) in `Space Mono`.
- **Copy Voice — Ultra-Terse:**
  - Good: `0 items` · `Copied` · `Invalid JSON` · `No connection` · `Saved`
  - Bad: `Oops! Nothing here yet!` · `Successfully copied to your clipboard!`

---

## 5. Geometry, Density, Icons & Motion

- **Corner Radius:** `8px` for buttons, inputs, tags, badges; `12px` for cards, panels, sheets, auth card, modals.
- **Separation:** **Whitespace first.** Occasional single `1px solid` horizontal hairline dividers (`border-subtle`). **No nested wireframe boxes.** No drop shadows or elevation blurs.
- **Density (Adaptive):** Airy and calm for simple utilities (calculator, calendar); compact and focused for dev tools.
- **Icons:** Thin-stroke outline monochrome icons (Lucide or Phosphor Light, uniform `1.5px` stroke weight). Never mix filled and outlined families.
- **Motion:** Micro functional feedback only (`80ms–120ms` opacity/color transitions). Zero bounce, zero parallax, zero decorative loops. Respect `prefers-reduced-motion`.
- **Haptics (Android):** Off by default / minimal.

---

## 6. Shared App Shell & Unified Accounts (Firebase Realtime Database Only)

Strict shared shell (splash, auth, header mark, tokens); flexible tool canvas layout inside each app.

### A. Splash Screen (Mandatory)
- Very short-lived (`~400ms–700ms`, matching `#0E0E0E` native splash to avoid any white flash).
- Centered stack matching the **Splash Screen** reference:
  1. **`APP NAME`** (bold, `#EAEAEA`, ALL UPPERCASE)
  2. **`SPACED`** (smaller, quiet, `#9A9A9A`, wide letter-spacing, directly below)
- No spinners, no taglines, no glow.

### B. Unified `SPACED` Account System — Realtime Database Only (Mandatory)
- **Database URL:** `https://spaced-2027-default-rtdb.asia-southeast1.firebasedatabase.app`
- **Project config reference (use only if RTDB SDK is needed):**
  ```js
  const firebaseConfig = {
    apiKey: "AIzaSyCVG0AHftIVsvG0aPdSgNAxja3jIt5g9MM",
    authDomain: "spaced-2027.firebaseapp.com",
    databaseURL: "https://spaced-2027-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "spaced-2027",
    storageBucket: "spaced-2027.firebasestorage.app",
    messagingSenderId: "166578243015",
    appId: "1:166578243015:web:555a494d20aefb66c585e2",
    measurementId: "G-W4T8T9BN4J"
  };
  ```
- **Lightweight default:** For simple web/Android apps that do not require live listeners, prefer direct **RTDB REST `fetch()` / HTTP calls** (`{databaseURL}/accounts/{username}.json` and `{databaseURL}/data/{username}/{appId}.json`) instead of bundling the full Firebase SDK. Use the RTDB SDK only when live realtime sync genuinely helps.
- **Do NOT import `firebase/auth` or `firebase/analytics`.**
- **Mandatory Login:** Every `SPACED` app requires sign-in (including Calculator and Calendar).

#### RTDB Data Schema
```text
/accounts/{username}
  username:   string   (exact normalized key)
  salt:       string   (16-byte random salt, hex or base64)
  hash:       string   (PBKDF2-HMAC-SHA256 derived key, 32 bytes, hex or base64)
  iterations: number   (100000)
  createdAt:  string   (ISO timestamp)

/data/{username}/{appId}/...
  (App-specific user data)
```

#### Password Hashing (Cross-Platform Identical — Zero Extra Libraries)
- **Username normalization:** `raw.trim().toLowerCase()`, must match `^[a-z0-9._-]{3,20}$`.
- **Password hashing:** **PBKDF2-HMAC-SHA256**, `100000` iterations, `16`-byte random salt, `256`-bit (`32`-byte) output, encoded consistently as lowercase **hex** (so Web and Android accounts interoperate seamlessly).
  - Web: native **Web Crypto API** (`crypto.subtle.importKey` + `crypto.subtle.deriveBits`, `crypto.getRandomValues`).
  - Android: native **`SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")`** + `SecureRandom`.
- **Compare hashes** using constant-time byte comparison.
- **Minimum password length:** `6` characters.

#### Sign-Up & Sign-In Flows
- **Sign up:**
  1. Check `/accounts/{username}.json`. If non-null → `Username taken`.
  2. Generate random `16`-byte salt + compute PBKDF2 hex hash.
  3. Write `/accounts/{username}.json` via `PUT` (RTDB rule blocks overwriting an existing account via `"!data.exists()"`).
  4. Save session locally (never store password or hash in session).
- **Sign in:**
  1. Read `/accounts/{username}.json`. If null → `Invalid credentials`.
  2. Derive PBKDF2 hash using stored `salt` and `iterations`, compare with stored `hash`.
  3. Match → save session locally. Mismatch → `Invalid credentials`.
- **Terse errors:** `Invalid username` · `Username taken` · `Password min 6 chars` · `Invalid credentials` · `No connection`
- **`FORGOT PASSWORD?`:** Display terse inline message (`Reset managed manually. Contact admin.`). Admin replaces the record directly in Firebase Console.

#### Session Persistence & Scope Rules
- **Web (GitHub Pages shared SSO):** Store session under the **shared** `localStorage` key **`spaced:session`** as `{ "username": "...", "signedInAt": "..." }`. Signing in on one GitHub Pages `SPACED` app automatically keeps the user signed in across sibling apps under the same `<github-user>.github.io` origin.
- **Android:** Persist `{ username, signedInAt }` locally per app (`SharedPreferences` / `DataStore`).
- **`LOG OUT`:** Clears `spaced:session` (and never wipes synced RTDB data).
- **Offline tolerance:** Once signed in locally, allow offline use of simple utilities (Calculator, Calendar, local tools) during brief connectivity drops; surface `No connection` only when an RTDB read/write is actually attempted.
- **Security awareness note:** Do not store sensitive personal/financial data in RTDB under this client-only model (since `auth == null` cannot enforce per-user RTDB access cryptographically). Remind users not to reuse real passwords.

#### Recommended Baseline RTDB Rules
```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "accounts": {
      ".read": false,
      "$username": {
        ".read": true,
        ".write": "!data.exists()",
        ".validate": "newData.hasChildren(['username', 'salt', 'hash', 'iterations', 'createdAt']) && newData.child('username').val() === $username && newData.child('salt').isString() && newData.child('hash').isString() && newData.child('iterations').isNumber() && newData.child('iterations').val() >= 100000"
      }
    },
    "data": {
      "$username": {
        "$appId": {
          ".read": true,
          ".write": "root.child('accounts').child($username).exists()"
        }
      }
    }
  }
}
```
*(No directory listing on `/` or `/accounts`; existing account records cannot be overwritten client-side; only an existing username can have app data written under `/data/{username}/{appId}`. Admin edits/resets happen via Firebase Console.)*

#### Auth UI (Match the `Auth Screen` Reference)
- Centered flat `#161616` card (`12px` radius, `1px` `#262626` border) on `#0E0E0E`.
- Top label: `SPACED / AUTH` · Title: `SIGN IN` · Sub-label: `ENTER YOUR SPACED CREDENTIALS`.
- Fields: `USERNAME` (`autocapitalize="none"`, `spellcheck="false"`) + `PASSWORD` with inline `SHOW` / `HIDE` toggle.
- Row below password: `FORGOT PASSWORD?` (underlined ghost link) + adaptive shortcut (`[ ⌘ + ↵ ]` on macOS, `[ CTRL + ↵ ]` on Windows/Linux, hidden on touch devices).
- Buttons: Solid inverted `SIGN IN` + outlined `CREATE AN ACCOUNT` (switches cleanly into sign-up mode).
- Bottom meta line in `Space Mono`: `SESSION: SECURE · V{version}` (omit `SPACED.DEV` unless a custom domain is finalized).

### C. Header Mark, Navigation & Scope
- **Header mark (visible on main screen):** Quiet top label — `SPACED / {APP NAME}` (`SPACED` in `#9A9A9A`, app name in `#EAEAEA`).
- **Thumb-zone first (Mobile):** Anchor primary actions and bottom navigation bar at the bottom. Only **one** active nav item at a time (bright `#EAEAEA` icon/text + single horizontal `2px` underline bar).
- **One app = one job:** Strict single-purpose utility scope.

### D. Mandatory `ABOUT` Section
Display inside `Settings / About` (and directory listings):
- App Name & Periodic Table Status Badge
- **Version** (`vX.Y.Z`, in `Space Mono`)
- **Launch Date** (`DD/MM/YYYY`, in `Space Mono`)
- **Source Code Link** (`SOURCE` — links to GitHub repo)
- Active Username & `LOG OUT`
- Theme Toggle (`DARK` / `LIGHT`)
- Export/Import controls when relevant to that app (app-dependent; plain JSON/CSV/text preferred)

---

## 7. Status System — Periodic Table Badges

Render as pure monochrome bordered badges in `Space Mono`, `8px` radius, `1px solid #3A3A3A` border (no color fills):

| Atomic # | Badge | Meaning |
| :---: | :---: | :--- |
| 1 | `[ H ]` | Prototype — early AI build |
| 2 | `[ He ]` | Alpha — lightweight testable build |
| 3 | `[ Li ]` | Beta — actively changing |
| 4 | `[ Be ]` | RC — release candidate / hardening |
| 5 | `[ B ]` | Stable — reviewed for daily use |
| 6 | `[ C ]` | Core — essential daily driver |
| 10 | `[ Ne ]` | Archived — frozen complete |

---

## 8. Platform Technical Standards

### Weight & Performance
- **Ultra-lightweight priority** (minimal deps, prefer REST `fetch()` over heavy Firebase SDK for simple apps, small APK/bundle, fast cold start) without losing quality.

### Web Standards — GitHub Pages (Mandatory)
- **Origin & subpath safety:** Hosted as GitHub Pages project sites (`https://<github-user>.github.io/<repo>/`). Use **relative `./` paths** for all scripts, stylesheets, icons, manifests, and service workers. Never assume root `/`.
- **Routing:** Hash routing (`#/settings`, `#/about`) or in-memory view state—never root `pushState` paths that 404 on refresh.
- **Storage namespacing:** Prefix app-specific `localStorage` / `IndexedDB` keys with `spaced:{appId}:`. Only two shared global keys exist across sibling apps: **`spaced:session`** and **`spaced:theme`**.
- **PWA / installable:** `manifest.json` with `"start_url": "./"`, `"scope": "./"`, `"display": "standalone"`, `"theme_color": "#0E0E0E"`, `"background_color": "#0E0E0E"`, monochrome icons, and a service worker with a **unique cache name** (`spaced-{appId}-v{version}`).
- **Responsive & accessible:** Cleanly usable down to **`360px` width** (no horizontal overflow); keyboard shortcuts (`Enter`, `Esc`, arrow keys) with visible monochrome focus rings.

### Android Standards (Mandatory)
- Material You dynamic colors disabled.
- Clean system back gesture / button navigation.
- Edge-to-edge + cutout + `IME` keyboard insets respected (never overlap controls or hide inputs).
- Survives screen rotation and backgrounding without losing input state.
- Native dark splash `#0E0E0E` (no white flash).
- Haptics off by default.
- Identical PBKDF2-HMAC-SHA256 (`100000` iterations, `16`-byte salt, `32`-byte lowercase hex) so accounts created on Android sign straight into Web and vice versa.

---

## 9. Solo Review Gate (Checklist Before Shipping)

- [ ] Matches all 3 reference sheets (Component Sheet, Splash Screen, Auth Screen).
- [ ] Pure monochrome dark default (`#0E0E0E` / `#EAEAEA`), optional light toggle works, zero neon/glows/gradients/shadows/emojis.
- [ ] `Space Mono` + `tabular-nums` on numbers, dates (`DD/MM/YYYY`), 12-hour times (`h:mm AM/PM`), versions, codes, and badges.
- [ ] Labels/buttons/nav are `ALL UPPERCASE`; copy is ultra-terse.
- [ ] Short splash (`APP NAME` over `SPACED`) with zero white flash.
- [ ] RTDB-only username auth works (zero `firebase/auth`, zero Analytics, zero plaintext passwords), PBKDF2-HMAC-SHA256 hex matches across Web & Android, `FORGOT PASSWORD?` shows manual reset note, `spaced:session` persists across GitHub Pages apps, `LOG OUT` works, data scoped to `/data/{username}/{appId}/`.
- [ ] One app = one job; zero dead buttons; no confirm popups for harmless actions.
- [ ] Core edge cases tested (floating-point math, leap years/rollovers, malformed dev inputs).
- [ ] Web (GitHub Pages): relative `./` paths, hash routing, namespaced storage, unique SW cache, `360px` clean, keyboard shortcuts, PWA installable.
- [ ] Android: Material You off, haptics off by default, back gesture + insets + rotation verified.
- [ ] `ABOUT` shows Version, Launch Date (`DD/MM/YYYY`), Source Code Link, Username, and Periodic Table badge.