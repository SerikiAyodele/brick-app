// offline copy of the app: it opens from the saved copy straight away and
// fetches the new one in the background; a changed app reloads once. your data is
// not here, it stays in the phone's localStorage.
const CACHE = 'brick-v587';
const FILES = ['./', 'index.html', 'manifest.json', 'icon-180.png', 'icon-512.png'];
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
  // the saved copy opens at once; the new one downloads in the background for next time
  e.respondWith((async () => {
    const old = await saved(r), net = fromNetwork(r, page);
    if (!old) { try { return await net; } catch { return new Response(OFFLINE, { headers: { 'Content-Type': 'text/html' } }); } }
    const tag = x => x.headers.get('etag') || x.headers.get('last-modified') || x.headers.get('content-length') || '';
    e.waitUntil(net.then(async res => { if (page && res && res.ok && tag(res) && tag(res) !== tag(old)) { const cs = await self.clients.matchAll({ type: 'window' }); cs.forEach(c => c.postMessage('brick-fresh')); } }).catch(() => {}));
    return old;
  })());
});
