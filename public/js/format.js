// Shared formatting & validation helpers (India date/time defaults per SPACED.md).

// Firebase Realtime Database paths forbid '.', so usernames allow a-z, 0-9, '_', and '-'.
const USERNAME_RE = /^[a-z0-9_-]{3,20}$/;

export function normalizeUsername(raw) {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidUsername(username) {
  return USERNAME_RE.test(username);
}

export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 6;
}

/**
 * Format Date or ISO timestamp as "DD/MM/YYYY" in Space Mono contexts.
 */
export function formatIndianDate(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '--/--/----';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Format Date or ISO timestamp as 12-hour "h:mm AM/PM".
 */
export function formatTime12Hour(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '--:--';
  let hours = d.getHours();
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${mins} ${period}`;
}

/**
 * Format history timestamp strictly as "DD/MM/YYYY · h:mm AM/PM".
 */
export function formatHistoryTimestamp(input) {
  return `${formatIndianDate(input)} · ${formatTime12Hour(input)}`;
}

/**
 * Detect macOS / Apple desktop platform for adaptive keyboard hint.
 */
export function isAppleDesktop() {
  if (typeof navigator === 'undefined') return false;
  const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  return platform.includes('mac');
}
