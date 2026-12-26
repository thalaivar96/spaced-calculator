// Shared formatting helpers (India date/time defaults per SPACED specification).

export function formatIndianDate(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '--/--/----';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatTime12Hour(input) {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '--:--';
  let hours = d.getHours();
  const period = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${mins} ${period}`;
}

export function formatSpacedTimestamp(input) {
  return `${formatIndianDate(input)} · ${formatTime12Hour(input)}`;
}

export function isAppleDesktop() {
  if (typeof navigator === 'undefined') return false;
  const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  return platform.includes('mac');
}
