// Sert le jeu installé sur l'appareil, même sans réseau, et cherche une nouvelle version au lancement.
importScripts('coffre.js');

const HOME = `${GAME}-accueil`;
const HOME_FILES = ['./', 'index.html', 'accueil.css', 'accueil.js', 'coffre.js', 'manifest.webmanifest', 'bricolage.woff2', 'icone-180.png', 'icone-192.png', 'icone-512.png'];
const scope = new URL(registration.scope);

addEventListener('install', (event) => {
  event.waitUntil(caches.open(HOME).then((cache) => cache.addAll(HOME_FILES.map((file) => new Request(file, { cache: 'reload' })))));
  skipWaiting();
});
addEventListener('activate', (event) => event.waitUntil(clients.claim()));

addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path === 'jeu.bin' || path === 'version.txt') return;
  event.respondWith(path.startsWith('jeu/') ? serveGame(event.request) : serveHome(event.request));
});

async function serveGame(request) {
  const cache = await caches.open(cacheName(await recall('version')));
  return await cache.match(request, { ignoreSearch: true }) ?? (request.mode === 'navigate' ? Response.redirect(scope) : Response.error());
}

/** Page d'accueil : copie locale tout de suite, mise à jour en arrière-plan pour la fois suivante. */
async function serveHome(request) {
  const cache = await caches.open(HOME);
  const saved = await cache.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  if (!saved) return fresh;
  fresh.catch(() => {});
  return saved;
}

addEventListener('message', (event) => {
  if (event.data === 'update') event.waitUntil(update());
});

async function update() {
  try {
    const version = await latestVersion();
    if (version !== await recall('version')) await install(version, await recall('key'));
  } catch (error) {
    // Mot de passe changé : il sera redemandé au prochain lancement
    if (error.message === 'mot de passe') await remember('version', null);
  }
}
