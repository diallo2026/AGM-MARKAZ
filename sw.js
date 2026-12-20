/* =====================================================================
   AGM — Service worker « réseau d'abord »
   ---------------------------------------------------------------------
   • Les fichiers de l'appli (index.html, manifest, icônes) sont TOUJOURS
     demandés au serveur en premier : chaque nouvelle version déployée
     arrive tout de suite sur le téléphone. Le cache ne sert qu'en cas
     d'absence de réseau (fonctionnement hors ligne).
   • Les bibliothèques Firebase (gstatic, versions figées) et les polices
     sont gardées en cache pour que l'appli démarre aussi hors ligne.
   • Les échanges avec la base Firebase (données, connexion) ne passent
     JAMAIS par ce cache : Firebase gère lui-même le hors-ligne.

   À CHAQUE LIVRAISON : incrémenter CACHE_VERSION ci-dessous, comme
   AGM_VERSION dans index.html (même numéro conseillé).
   ===================================================================== */
const CACHE_VERSION = '2026.12.20-2';
const CACHE_APP = 'agm-app-' + CACHE_VERSION;   // fichiers de l'appli (réseau d'abord)
const CACHE_LIB = 'agm-lib-v1';                 // bibliothèques versionnées et polices (cache d'abord)

const FICHIERS_APP = ['./', './index.html', './manifest.json', './favicon.ico', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

/* ---------- Installation : mise en cache des fichiers de base ---------- */
self.addEventListener('install', function(event){
  event.waitUntil((async function(){
    const cache = await caches.open(CACHE_APP);
    // Fichier par fichier : un fichier absent (ex. une icône) ne bloque pas l'installation.
    await Promise.all(FICHIERS_APP.map(function(url){
      return fetch(new Request(url, { cache: 'reload' }))
        .then(function(r){ if (r && r.ok) return cache.put(url, r); })
        .catch(function(){});
    }));
    await self.skipWaiting();
  })());
});

/* ---------- Activation : suppression des anciens caches de l'appli ---------- */
self.addEventListener('activate', function(event){
  event.waitUntil((async function(){
    const noms = await caches.keys();
    const anciens = noms.filter(function(n){ return n.indexOf('agm-app-') === 0 && n !== CACHE_APP; });
    await Promise.all(anciens.map(function(n){ return caches.delete(n); }));
    // Mise à jour d'une version déjà installée : la nouvelle prend la main tout de suite
    // (index.html recharge alors la page une fois). Première installation : rien à recharger.
    if (anciens.length) await self.clients.claim();
  })());
});

/* ---------- Message envoyé par index.html pour activer la nouvelle version ---------- */
self.addEventListener('message', function(event){
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/* ---------- Requêtes ---------- */
function estBibliotheque(url){
  return (url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0)
      || url.hostname === 'fonts.googleapis.com'
      || url.hostname === 'fonts.gstatic.com';
}

self.addEventListener('fetch', function(event){
  const req = event.request;
  if (req.method !== 'GET') return;                       // écritures : jamais interceptées
  const url = new URL(req.url);

  // 1) Fichiers de l'appli (même origine) : réseau d'abord, cache si hors ligne.
  if (url.origin === self.location.origin){
    if (url.pathname.endsWith('/sw.js')) return;          // le service worker lui-même : géré par le navigateur
    event.respondWith(reseauDabord(req));
    return;
  }

  // 2) Bibliothèques Firebase versionnées et polices : cache d'abord.
  if (estBibliotheque(url)){
    event.respondWith(cacheDabord(req));
    return;
  }

  // 3) Tout le reste (base Firebase, connexion, WhatsApp…) : passage direct, sans cache.
});

async function reseauDabord(req){
  const cache = await caches.open(CACHE_APP);
  const page = req.mode === 'navigate';
  try {
    // « no-cache » : le navigateur revérifie auprès du serveur au lieu de resservir
    // une ancienne copie de son propre cache HTTP.
    const r = await fetch(page ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : req, page ? undefined : { cache: 'no-cache' });
    if (r && r.ok && r.type === 'basic'){
      const cle = page ? './index.html' : req;            // la page est rangée sous index.html (sans ?maj=…)
      cache.put(cle, r.clone()).catch(function(){});
    }
    return r;
  } catch (e) {
    // Hors ligne : dernière copie connue.
    const enCache = page
      ? (await cache.match('./index.html')) || (await cache.match('./'))
      : await cache.match(req, { ignoreSearch: true });
    if (enCache) return enCache;
    if (page){
      return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<body style="font-family:Arial,sans-serif;padding:30px;text-align:center;color:#0f2417">'
        + '<h2>AGM — hors ligne</h2><p>Connectez-vous une première fois à Internet pour installer l’application sur cet appareil.</p></body>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return Response.error();
  }
}

async function cacheDabord(req){
  const cache = await caches.open(CACHE_LIB);
  const enCache = await cache.match(req);
  if (enCache) return enCache;
  try {
    const r = await fetch(req);
    if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone()).catch(function(){});
    return r;
  } catch (e) {
    return Response.error();
  }
}
