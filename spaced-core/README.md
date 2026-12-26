# @spaced/core

Standardized pure monochrome design system, vanilla DOM framework (app shell, hash router, PWA helpers, toasts, icons, status badges), Cloud Firestore REST API v1 PBKDF2 authentication, and composable Firestore security rules shared across **SPACED** apps.

Zero runtime dependencies. Built for Vite, Node, and GitHub Pages apps.

---

## Package Contents

- `css/` — Monochrome tokens (`dark` default + `light` toggle + semantic tokens), reset, `100dvh` shell, full Component Sheet primitives (buttons, bottom nav, sidebar rail, segmented control, breadcrumbs, sheets, inputs/switches, status badges, toasts), and auth card styles.
- `js/` — Vanilla framework modules (`theme`, `status` `[ H ]`–`[ Ne ]`, `toast`, `icons`, `format`, `shell`, `router`, `pwa`).
- `auth/` — Calculator-compatible Cloud Firestore REST API v1 PBKDF2-HMAC-SHA256 auth client (`auth.js`), `createAuthView()`, `crypto.js`, `validation.js`, and `demo.html`.
- `rules/` — Locked `/accounts/{username}` base `firestore.rules`, extension template, `firebase-blueprint.base.json`, and zero-dep `spaced-compose-rules` CLI.
- `pwa/` — Relative `./` `manifest.template.json` and offline `sw.template.js` (bypassing `firestore.googleapis.com`).
- `docs/` — Complete `SPACED.md` specification + visual reference sheets (`splash_screen.png`, `main_theme.png`, `unified_signin.png`).

---

## Migration Workflow (Moving to Your New Repo)

### Step 1: Split `spaced-core/` into a new GitHub repository

From the root of `spaced-calculator`:

```bash
# Option A: Clean split preserving history of spaced-core/
git subtree split --prefix=spaced-core -b spaced-core-export
mkdir ../spaced-core && cd ../spaced-core
git init
git pull ../spaced-calculator spaced-core-export
git branch -M main
git remote add origin https://github.com/thalaivar96/spaced-core.git
git push -u origin main
```

Or copy the folder directly if you want a fresh commit history:

```bash
cp -r spaced-core ../spaced-core
cd ../spaced-core
git init && git add . && git commit -m "feat: initial @spaced/core package"
git branch -M main
git remote add origin https://github.com/thalaivar96/spaced-core.git
git push -u origin main
```

### Step 2: Verify & tag a release in `spaced-core`

```bash
npm test
git tag v1.0.0
git push origin v1.0.0
```

*(Optionally publish to GitHub Packages or npm with `npm publish`, or install directly from GitHub via tag.)*

### Step 3: Install in any Vite or Node SPACED app

Install directly from GitHub tag (no npm registry setup required):

```bash
npm install github:thalaivar96/spaced-core#v1.0.0
```

Or if published to npm / GitHub Packages:

```bash
npm install @spaced/core
```

### Step 4: Wire theme, framework, auth, and PWA in your Vite app

In `src/main.js` (or `src/main.ts`):

```js
import '@spaced/core/css';
import {
  applyTheme,
  readTheme,
  mountSplash,
  readSession,
  clearSession,
  createAuthView,
  createAppShell,
  createHashRouter,
  createAboutContent,
  iconSettings,
  registerServiceWorker,
} from '@spaced/core';

applyTheme(readTheme());
mountSplash({ appName: 'NOTES', duration: 500 });
registerServiceWorker('./sw.js', './');

const root = document.getElementById('app');
const router = createHashRouter({
  routes: ['home', 'about'],
  defaultRoute: 'home',
  onChange: () => render(),
});
router.start();

function render() {
  root.innerHTML = '';
  const session = readSession();
  if (!session) {
    root.appendChild(
      createAuthView({
        appVersion: 'v1.0.0',
        onAuthenticated: () => render(),
      })
    );
    return;
  }

  if (router.getRoute() === 'about') {
    const about = createAboutContent({
      appTitle: 'SPACED / NOTES',
      statusCode: 'He',
      version: 'v1.0.0',
      launchDate: '26/12/2026',
      username: session.username,
      onLogout: () => {
        clearSession();
        render();
      },
    });
    root.appendChild(
      createAppShell({
        appName: 'ABOUT',
        onBack: () => router.navigate('home'),
        content: about,
      }).shell
    );
    return;
  }

  const settingsBtn = document.createElement('button');
  settingsBtn.className = 'icon-btn';
  settingsBtn.setAttribute('aria-label', 'Settings');
  settingsBtn.appendChild(iconSettings());
  settingsBtn.addEventListener('click', () => router.navigate('about'));

  const mainContent = document.createElement('p');
  mainContent.textContent = `Signed in as ${session.username}`;

  root.appendChild(
    createAppShell({
      appName: 'NOTES',
      actions: [settingsBtn],
      content: mainContent,
    }).shell
  );
}

render();
```

### Step 5: Compose `firestore.rules` for each app

Keep the shared `/accounts/{username}` credential rules locked in `@spaced/core` and define only your app's subcollection rules in `firestore.extension.rules`:

```bash
# Auth-only app (no extra Firestore subcollections)
npx spaced-compose-rules --out firestore.rules

# App with subcollections under /accounts/{username}/{appId}/...
npx spaced-compose-rules --ext ./firestore.extension.rules --out firestore.rules
```

Add `"compose-rules": "spaced-compose-rules --ext ./firestore.extension.rules --out firestore.rules"` to your app's `package.json` scripts so rules stay in sync whenever you upgrade `@spaced/core`.

### Step 6: Copy PWA templates into `public/`

Copy `manifest.template.json` and `sw.template.js` from `node_modules/@spaced/core/pwa/` into your app's `public/` directory and replace `{app}`, `{version}`, and `APPNAME`.

---

## Testing

```bash
npm test
```
