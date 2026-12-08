// offline copy of the app: try the network first (so updates show up), but
// never wait long. if the network is slow or down, open the saved copy and
// keep fetching the new one in the background for next time. your data is
// not here, it stays in the phone's localStorage.
const CACHE = 'brick-v210';
const FILES = ['./', 'index.html', 'manifest.json', 'icon-180.png', 'icon-512.png'];
const WAIT = 8000;   // how long the page waits for the network before using the saved copy
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => fetch(f + (f.endsWith('/') ? '?' : '?') + 'fresh=' + Date.now(), { cache: 'no-store' })
    .then(r => r.ok ? c.put(f, r) : null).catch(() => {})))).catch(() => {}).then(() => self.skipWaiting()));
});
// older copies are only dropped once the new one holds the page, so there is always something to open
self.addEventListener('activate', e => e.waitUntil(
  caches.open(CACHE).then(c => c.match('index.html')).then(ok => ok ? caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
                                                            : null).catch(() => {}).then(() => self.clients.claim())
));

const OFFLINE = '<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#000;color:#aaa;font:16px -apple-system,sans-serif;padding:80px 24px;text-align:center">brick can’t reach the internet right now.<br><br>Check your connection and open it again.</body>';
const saved = async r => {
  const c = await caches.open(CACHE), o = { ignoreSearch: true };
  const mine = (await c.match(r, o)) || (r.mode === 'navigate' ? (await c.match('index.html', o)) || (await c.match('./', o)) : null);
  if (mine) return mine;
  return (await caches.match(r, o)) || (r.mode === 'navigate' ? (await caches.match('index.html', o)) || (await caches.match('./', o)) : null);
};

async function fromNetwork(r, page) {
  let res = null;
  if (page) {
    // a throwaway query so GitHub's servers cannot hand back an old copy
    const u = new URL(r.url); u.searchParams.set('fresh', Date.now());
    try { res = await fetch(u.href, { cache: 'no-store' }); } catch { res = null; }
    if (!res || !res.ok) res = await fetch(r);
    // Safari will not show a page the service worker got through a redirect: hand it a clean copy
    if (res.redirected) res = new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
  } else {
    res = await fetch(r, { cache: 'no-store' });
  }
  // saved before this finishes, so the phone cannot stop it halfway and keep the old copy
  if (res.ok) { const copy = res.clone(); try { const c = await caches.open(CACHE); await c.put(page ? 'index.html' : r, copy); } catch {} }
  return res;
}

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  const page = r.mode === 'navigate';
  const net = fromNetwork(r, page);
  let served = 'net';   // 'old' when the saved copy answered first
  e.waitUntil(net.then(async res => { if (page && res && res.ok && served === 'old') { const cs = await self.clients.matchAll({ type: 'window' }); cs.forEach(c => c.postMessage('brick-fresh')); } }).catch(() => {}));
  e.respondWith((async () => {
    const old = await saved(r);
    if (!old) {   // nothing saved yet: wait for the network, however long
      try { return await net; } catch { return new Response(OFFLINE, { headers: { 'Content-Type': 'text/html' } }); }
    }
    // a race: the network if it answers within WAIT, else the saved copy
    const late = new Promise(ok => setTimeout(() => ok(null), WAIT));
    try { const res = await Promise.race([net, late]); if (res && res.ok) return res; } catch {}
    served = 'old'; return old;
  })());
});
