# SPACED / THEME

Standalone, drop-in design system, shell layout, tiny vanilla JS utilities, PWA templates, and reusable auth kit shared across **SPACED** apps.

This folder sits outside `public/` so it does **not** affect the calculator's production bundle (`dist/` stays unchanged).

---

## Folder Structure

```text
spaced-theme/
  css/
    tokens.css               # Dark (default) & Light pure monochrome tokens
    base.css                 # Reset, Inter/Space Mono, focus rings, [hidden], reduced-motion
    shell.css                # Splash, 100dvh .shell, pinned .top-header, .page-main internal scroll, About sections
    components.css           # Buttons, inputs, toggles/switches, status badge, metadata rows, toasts
    spaced-theme.css         # Single-file @import entry bundling the 4 CSS layers above
  js/
    theme.js                 # spaced:theme persistence, data-theme & meta theme-color sync
    icons.js                 # Thin-stroke 1.5px monochrome SVG icon helpers
    format.js                # India date/time defaults (DD/MM/YYYY · h:mm AM/PM) & platform helper
    toast.js                 # Flat monochrome toast notification with optional UNDO/action button
    status.js                # Elemental status scale ([ H ] -> [ He ] -> [ Li ] -> [ Be ] -> [ B ] -> [ C ])
  pwa/
    manifest.template.json   # Relative ./ standalone manifest template
    sw.template.js           # Offline cache-first service worker template (unique cache name)
  auth/                      # Standalone Sign In / Create Account kit (zero Firebase SDK)
    README.md
    demo.html
    spaced-auth.css
    auth-view.js
    auth.js
    crypto.js
    validation.js
    theme.js
```

---

## Quick Start in a New SPACED App

1. Copy `spaced-theme/` into your project.
2. Link the single CSS bundle (plus `Inter` and `Space Mono` fonts if desired):
   ```html
   <link rel="stylesheet" href="./spaced-theme/css/spaced-theme.css" />
   ```
   *(If your app uses login, also link `./spaced-theme/auth/spaced-auth.css` — or just use `auth-view.js` alongside `spaced-theme.css`.)*
3. Initialize theme and status metadata:
   ```js
   import { applyTheme, readTheme, toggleTheme } from './spaced-theme/js/theme.js';
   import { getStatusMeta } from './spaced-theme/js/status.js';
   import { showToast } from './spaced-theme/js/toast.js';

   let theme = applyTheme(readTheme());
   const status = getStatusMeta('He'); // { code: 'He', badge: '[ He ]', label: 'ALPHA', ... }
   showToast('Ready');
   ```
4. Optionally mount login from `./spaced-theme/auth/`:
   ```js
   import { readSession } from './spaced-theme/auth/auth.js';
   import { createAuthView } from './spaced-theme/auth/auth-view.js';

   if (!readSession()) {
     root.appendChild(
       createAuthView({
         appVersion: 'v0.1.0',
         onAuthenticated: (session) => startApp(session),
       })
     );
   }
   ```
5. Copy `pwa/manifest.template.json` and `pwa/sw.template.js`, replacing `{app}`, `{version}`, `APPNAME`, and description.

---

## Design Rules

- Pure monochrome (`#0E0E0E` / `#EAEAEA` dark default, `#F4F4F4` / `#141414` light toggle)
- Zero gradients, zero drop shadows, zero glow/neon, zero emojis
- `Space Mono` with `tabular-nums` for numbers, timestamps, badges, and versions
- `100dvh` viewport lock on app screens with internal scrollbars inside `.page-main`
- Relative `./` paths and unique service worker cache names per app
