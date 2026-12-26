// PWA lifecycle helpers (relative ./ service worker registration & install prompt).

export function detectStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function detectIOS() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

export function registerServiceWorker(swPath = './sw.js', scope = './') {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!window.location.protocol.startsWith('http')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(swPath, { scope }).catch(() => {});
  });
}

export function watchInstallPrompt({ onReady = () => {}, onInstalled = () => {} } = {}) {
  if (typeof window === 'undefined') return () => {};
  let deferredPrompt = null;

  const onBeforeInstall = (e) => {
    e.preventDefault();
    deferredPrompt = e;
    onReady(deferredPrompt);
  };

  const onAppInstalled = () => {
    deferredPrompt = null;
    onInstalled();
  };

  window.addEventListener('beforeinstallprompt', onBeforeInstall);
  window.addEventListener('appinstalled', onAppInstalled);

  return () => {
    window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    window.removeEventListener('appinstalled', onAppInstalled);
  };
}
