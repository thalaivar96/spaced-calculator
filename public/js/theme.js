// Shared monochrome theme manager (global key spaced:theme, default dark).

export const THEME_STORAGE_KEY = 'spaced:theme';
export const THEME_DARK = 'dark';
export const THEME_LIGHT = 'light';

const THEME_COLORS = {
  dark: '#0E0E0E',
  light: '#F4F4F4',
};

export function readTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === THEME_LIGHT ? THEME_LIGHT : THEME_DARK;
  } catch {
    return THEME_DARK;
  }
}

export function applyTheme(theme) {
  const next = theme === THEME_LIGHT ? THEME_LIGHT : THEME_DARK;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_COLORS[next]);
    }
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage errors cleanly.
  }
  return next;
}

export function toggleTheme(current) {
  return applyTheme(current === THEME_DARK ? THEME_LIGHT : THEME_DARK);
}
