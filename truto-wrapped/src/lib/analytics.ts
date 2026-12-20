// The four events every Truto piece sends to truto.one's Google Analytics (growth/README.md in truto-studios).
// Each carries only the piece's name. Never a name, an email or anything from a connected account: the page address goes
// without its query (?s= and ?t= are private keys), the title is the piece's, and UTM tags travel as their own fields.
type Ev = 'piece_open' | 'piece_finish' | 'piece_share' | 'piece_to_truto';
const ID = 'G-5M3MTSW736', PIECE = 'truto_wrapped';
const w = window as any;
let on = false;

function start() {
  if (on) return;
  on = true;
  w.dataLayer = w.dataLayer || [];
  w.gtag = function () { w.dataLayer.push(arguments); }; // eslint-disable-line prefer-rest-params -- gtag reads the arguments object
  const q = new URLSearchParams(location.search), tag = (k: string) => q.get('utm_' + k) || undefined;
  w.gtag('js', new Date());
  w.gtag('config', ID, { send_page_view: false, page_location: location.origin + location.pathname, page_title: 'Truto Wrapped', page_referrer: '',
    campaign_source: tag('source'), campaign_medium: tag('medium'), campaign_name: tag('campaign'), campaign_content: tag('content') });
  // Only the real site reports; on this computer the events stay in dataLayer, where a test can read them.
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
  const s = document.createElement('script');
  s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
  document.head.appendChild(s);
}

export function track(ev: Ev) { start(); w.gtag('event', ev, { piece: PIECE }); }

// Any click on a link to truto.one, wherever it is on the page.
export function watchTrutoLinks() {
  document.addEventListener('click', e => { const a = (e.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null; if (a && /^https:\/\/([\w-]+\.)?truto\.one(\/|$)/.test(a.href)) track('piece_to_truto'); }, true);
}
