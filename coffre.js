// Déchiffre le jeu et le range sur l'appareil. Partagé par la page d'accueil et le service worker.
const GAME = 'gilou-range-tout';
const ITERATIONS = 600000;

// Petit stockage local : la clé (non extractible) et la version installée
function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(GAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('coffre');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function useStore(mode, action) {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = action(db.transaction('coffre', mode).objectStore('coffre'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
const recall = (name) => useStore('readonly', (store) => store.get(name));
const remember = (name, value) => useStore('readwrite', (store) => store.put(value, name));

const cacheName = (version) => `${GAME}-jeu-${version}`;
const makeKey = (password) => crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);

/** Format d'« openssl enc » : « Salted__ », 8 octets de sel, puis le contenu en AES-256-CBC. */
async function decrypt(data, key) {
  const salt = data.slice(8, 16);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 384);
  const aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-CBC', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-CBC', iv: bits.slice(32) }, aes, data.slice(16));
}

/** Lit une archive tar : renvoie des couples [chemin, contenu]. */
function* readArchive(buffer) {
  const text = (start, length) => new TextDecoder().decode(new Uint8Array(buffer, start, length)).split('\0')[0];
  for (let at = 0; at + 512 <= buffer.byteLength && text(at, 100);) {
    const size = parseInt(text(at + 124, 12), 8);
    if (/^0?$/.test(text(at + 156, 1))) yield [text(at, 100).replace(/^\.\//, ''), buffer.slice(at + 512, at + 512 + size)];
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' };

async function latestVersion() {
  const response = await fetch('version.txt', { cache: 'no-store' });
  if (!response.ok) throw new Error('réseau');
  return (await response.text()).trim();
}

/** Télécharge, déchiffre et installe une version. L'ancienne n'est retirée qu'une fois la nouvelle complète. */
async function install(version, key) {
  const response = await fetch(`jeu.bin?${version}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('réseau');
  const data = await response.arrayBuffer();
  let archive;
  try {
    const stream = new Blob([await decrypt(data, key)]).stream().pipeThrough(new DecompressionStream('gzip'));
    archive = await new Response(stream).arrayBuffer();
  } catch {
    throw new Error('mot de passe');
  }
  const cache = await caches.open(cacheName(version));
  for (const [path, content] of readArchive(archive)) {
    const type = TYPES[path.split('.').pop()] ?? 'application/octet-stream';
    await cache.put(new URL(`jeu/${path}`, location.href), new Response(content, { headers: { 'Content-Type': type } }));
  }
  await remember('key', key);
  await remember('version', version);
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(cacheName('')) && name !== cacheName(version)).map((name) => caches.delete(name)));
}
