// Three pages: /w plays a Wrapped, /connect connects one tool (Claude's links), everything else is the setup page. Each loads its own code and CSS.
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo';
import './app/globals.css';
import { track, watchTrutoLinks } from './lib/analytics';

const Page = /^\/w\/?$/.test(location.pathname) ? lazy(() => import('./app/Player')) : /^\/connect\/?$/.test(location.pathname) ? lazy(() => import('./app/Connect')) : lazy(() => import('./app/Setup'));
track('piece_open');
watchTrutoLinks();
createRoot(document.getElementById('root')!).render(<StrictMode><Suspense><Page /></Suspense></StrictMode>);
