/* MOM-KIDS service worker */
var V = 'mk-v1';
var SHELL = ['./','index.html','app.css','app.js','data.js','config.js','manifest.webmanifest','icon-192.png','icon-512.png','amiri-quran.woff2'];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(V).then(function(c){ return c.addAll(SHELL).catch(function(){}); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k !== V; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.pathname.indexOf('/auth/v1/') >= 0 || url.pathname.indexOf('/rest/v1/') >= 0) return; /* never cache the database */
  var isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;
  if (isHTML) {
    e.respondWith(fetch(req).then(function(res){
      var copy = res.clone();
      caches.open(V).then(function(c){ c.put('index.html', copy); });
      return res;
    }).catch(function(){ return caches.match('index.html'); }));
    return;
  }
  e.respondWith(caches.match(req).then(function(hit){
    if (hit) return hit;
    return fetch(req).then(function(res){
      if (res && (res.ok || res.type === 'opaque')) {
        var copy = res.clone();
        caches.open(V).then(function(c){ c.put(req, copy); });
      }
      return res;
    });
  }));
});
