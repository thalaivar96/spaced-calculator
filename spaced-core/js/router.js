// GitHub Pages safe hash router (#/, #/about, etc.) with Escape-back support.

export function parseHashRoute(hash = '', routes = ['home'], defaultRoute = 'home') {
  const cleaned = String(hash || '').replace(/^#\/?/, '').split('?')[0].trim();
  if (!cleaned) return defaultRoute;
  const matched = routes.find((r) => cleaned === r || cleaned.startsWith(`${r}/`));
  return matched || defaultRoute;
}

export function formatHashForRoute(route, defaultRoute = 'home') {
  return route === defaultRoute ? '#/' : `#/${route}`;
}

export function createHashRouter({
  routes = ['home', 'about'],
  defaultRoute = 'home',
  onChange = () => {},
  enableEscapeBack = true,
} = {}) {
  let current = parseHashRoute(
    typeof window !== 'undefined' ? window.location.hash : '#/',
    routes,
    defaultRoute
  );

  function navigate(route, { force = false } = {}) {
    const next = routes.includes(route) ? route : defaultRoute;
    const targetHash = formatHashForRoute(next, defaultRoute);
    if (!force && next === current) return current;
    current = next;
    if (typeof window !== 'undefined' && window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    onChange(current);
    return current;
  }

  function handleHashChange() {
    const next = parseHashRoute(window.location.hash, routes, defaultRoute);
    if (next === current) return;
    current = next;
    onChange(current);
  }

  function handleKeyDown(e) {
    if (!enableEscapeBack || current === defaultRoute || e.key !== 'Escape') return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    navigate(defaultRoute);
  }

  function start() {
    if (typeof window === 'undefined') return () => {};
    window.addEventListener('hashchange', handleHashChange);
    if (enableEscapeBack) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      if (enableEscapeBack) {
        window.removeEventListener('keydown', handleKeyDown);
      }
    };
  }

  return {
    getRoute: () => current,
    navigate,
    start,
  };
}
