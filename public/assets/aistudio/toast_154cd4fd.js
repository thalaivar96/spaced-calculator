// Flat monochrome toast notification helper with optional inline action (e.g. UNDO).

let toastTimer = null;

function getRegion(regionEl) {
  if (regionEl) return regionEl;
  let existing = document.querySelector('.toast-region');
  if (!existing) {
    existing = document.createElement('div');
    existing.className = 'toast-region';
    existing.setAttribute('aria-live', 'polite');
    existing.setAttribute('aria-atomic', 'true');
    document.body.appendChild(existing);
  }
  return existing;
}

export function dismissToast(regionEl) {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  const region = regionEl || document.querySelector('.toast-region');
  if (!region) return;
  while (region.firstChild) region.removeChild(region.firstChild);
}

export function showToast(
  message,
  { actionLabel = '', onAction = null, duration = 2200, regionEl = null } = {}
) {
  const region = getRegion(regionEl);
  dismissToast(region);

  const toast = document.createElement('div');
  toast.className = 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(text);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      dismissToast(region);
    });
    toast.appendChild(btn);
  }

  region.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });

  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => {
      if (toast.parentNode === region) {
        region.removeChild(toast);
      }
    }, 120);
  }, duration);
}
