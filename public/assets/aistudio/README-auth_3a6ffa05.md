# SPACED / AUTH

Standalone, reusable copy of the **SPACED** Sign In & Create Account system (HTML, CSS, Web Crypto hashing, validation, theme tokens, and Firebase Realtime Database REST logic).

This folder is intentionally kept separate from `public/` so it does **not** add any bytes to the calculator's production build while giving future SPACED apps an identical, drop-in login flow.

---

## Files

| File | Purpose |
| --- | --- |
| `spaced-auth.css` | Exact SPACED monochrome design tokens (Dark default + Light), inputs, buttons, auth card, responsive `<= 375px` rules |
| `auth-view.js` | Reusable `createAuthView()` DOM component (Sign In / Create Account, `SHOW`/`HIDE`, `FORGOT PASSWORD?`, `[ CTRL + ↵ ]` / `[ ⌘ + ↵ ]`) |
| `auth.js` | Firebase RTDB REST helpers (`readSession`, `saveSession`, `clearSession`, `signInWithRtdb`, `signUpWithRtdb`) |
| `crypto.js` | Web Crypto **PBKDF2-HMAC-SHA256** (`100,000` iterations, `16`-byte salt, `32`-byte lowercase hex) + constant-time compare |
| `validation.js` | Username (`^[a-z0-9_-]{3,20}$`), password (`min 6 chars`), and Apple desktop shortcut check |
| `theme.js` | Shared Dark/Light theme manager (`spaced:theme`) |
| `demo.html` | Minimal working page to preview the login card directly |

---

## Quick Usage in Another SPACED App

1. Copy the `spaced-auth/` folder into your new project.
2. Link the stylesheet (and optionally `Inter` + `Space Mono` fonts):
   ```html
   <link rel="stylesheet" href="./spaced-auth/spaced-auth.css" />
   ```
3. Mount the view when no session is present:
   ```js
   import { readSession, clearSession } from './spaced-auth/auth.js';
   import { applyTheme, readTheme } from './spaced-auth/theme.js';
   import { createAuthView } from './spaced-auth/auth-view.js';

   applyTheme(readTheme());

   const root = document.getElementById('app');
   const session = readSession();

   if (!session) {
     root.appendChild(
       createAuthView({
         appVersion: 'v0.1.0',
         onAuthenticated: (newSession) => {
           // Proceed to your app with newSession.username
           console.log('Signed in:', newSession.username);
         },
       })
     );
   }
   ```

### Optional Overrides

```js
createAuthView({
  appVersion: 'v1.0.0',
  brandLabel: 'SPACED',
  authLabel: 'AUTH',
  rtdbBaseUrl: 'https://your-project-default-rtdb.region.firebasedatabase.app',
  sessionKey: 'spaced:session',
  initialMode: 'signin', // or 'signup'
  onAuthenticated: (session) => {},
});
```

---

## Security & Backend Contract

- **No Firebase Auth SDK, no Analytics** — plain `fetch()` calls only.
- **Database path:** `/accounts/{username}.json` (usernames exclude `.` to comply with RTDB path rules).
- **Hashing:** Client-side Web Crypto PBKDF2-HMAC-SHA256 (`100,000` iterations, random `16`-byte salt, lowercase hex digest).
- **Comparison:** Constant-time byte compare (`timingSafeEqualHex`).
- **Rule requirement:** Prevent overwriting existing records with `.write: "!data.exists()"` on `/accounts/$username`.
