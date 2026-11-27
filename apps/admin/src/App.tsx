import { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken, whenSignedOut, type Overview } from './api.ts';
import { FormsPage } from './pages/FormsPage.tsx';
import { HardwarePage } from './pages/HardwarePage.tsx';
import { Login } from './pages/Login.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

type Route = { page: 'forms' } | { page: 'settings' } | { page: 'hardware' } | { page: 'review'; draftId: string };

function parseRoute(): Route {
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
  if (page === 'review' && id) return { page: 'review', draftId: id };
  if (page === 'settings') return { page: 'settings' };
  if (page === 'hardware') return { page: 'hardware' };
  return { page: 'forms' };
}

export function go(hash: string) {
  location.hash = hash;
}

export function App() {
  const [signedIn, setSignedIn] = useState(Boolean(getToken()));
  const [route, setRoute] = useState<Route>(parseRoute);
  const [overview, setOverview] = useState<Overview | null>(null);

  useEffect(() => {
    whenSignedOut(() => setSignedIn(false));
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setOverview(await api.overview());
    } catch {
      // signed out or offline; the login screen or the next poll handles it
    }
  }, []);

  useEffect(() => {
    if (signedIn) void refresh();
  }, [signedIn, refresh]);

  if (!signedIn) return <Login onSignedIn={() => setSignedIn(true)} />;

  const branch = overview ? [overview.config.branchName, overview.config.city].filter(Boolean).join(' · ') : '';
  const tab = route.page === 'review' ? 'forms' : route.page;

  return (
    <div className="admin">
      <header className="topbar">
        <div className="topbar__brand">
          <div className="logo" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round">
              <path d="M4 10v4" />
              <path d="M8 7v10" />
              <path d="M12 4v16" />
              <path d="M16 7v10" />
              <path d="M20 10v4" />
            </svg>
          </div>
          <span className="topbar__title">Form Help Kiosk · Admin</span>
          <span className="topbar__branch">{branch}</span>
        </div>
        <nav className="topbar__nav" aria-label="Admin sections">
          {(['forms', 'settings', 'hardware'] as const).map((p) => (
            <a key={p} href={`#${p}`} className={tab === p ? 'navlink navlink--on' : 'navlink'}>
              {p === 'forms' ? 'Forms' : p === 'settings' ? 'Kiosk settings' : 'Hardware'}
            </a>
          ))}
          <button
            type="button"
            className="navlink navlink--quiet"
            onClick={() => {
              void api.logout().catch(() => undefined);
              setToken(null);
              setSignedIn(false);
            }}
          >
            Sign out
          </button>
        </nav>
      </header>

      <div className="page" key={route.page === 'review' ? `review-${route.draftId}` : route.page}>
        {route.page === 'forms' && <FormsPage overview={overview} refresh={refresh} />}
        {route.page === 'review' && <ReviewPage draftId={route.draftId} refresh={refresh} />}
        {route.page === 'settings' && <SettingsPage overview={overview} refresh={refresh} />}
        {route.page === 'hardware' && <HardwarePage overview={overview} refresh={refresh} />}
      </div>
    </div>
  );
}
