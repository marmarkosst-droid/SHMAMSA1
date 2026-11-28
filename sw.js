/* بيحفظ الصفحة على الموبايل عشان تفتح من غير نت.
   لما تغيّر أي ملف في التطبيق، زوّد رقم النسخة هنا عشان الموبايلات تاخد الجديد. */
var CACHE = 'khedma-v6';
var FILES = ['./', './index.html', './app.js', './config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './icon-maskable.png', './fonts/cairo.css',
  './fonts/cairo-arabic-400-normal.woff2', './fonts/cairo-latin-400-normal.woff2',
  './fonts/cairo-arabic-700-normal.woff2', './fonts/cairo-latin-700-normal.woff2',
  './fonts/cairo-arabic-800-normal.woff2', './fonts/cairo-latin-800-normal.woff2',
  './fonts/cairo-arabic-900-normal.woff2', './fonts/cairo-latin-900-normal.woff2'];

self.addEventListener('install', function (e) {
  // cache:'reload' = هات الملفات من النت فعلاً، مش من نسخة المتصفح القديمة (GitHub بيخليها 10 دقايق)
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// ملفات التطبيق: من الموبايل على طول، وبيتحدّث من النت في الخلفية. الكلام مع الشيت مبيعدّيش من هنا.
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (/config\.js$/.test(new URL(req.url).pathname)) {         // الرابط: من النت الأول عشان لو الأدمن غيّره
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(function (r) {
      if (r && r.ok) { var c2 = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, c2); }); }
      return r;
    }).catch(function () { return caches.match(req, { ignoreSearch: true }); }));
    return;
  }
  var net = fetch(req, { cache: 'no-cache' }).then(function (r) {
    if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return r;
  }).catch(function () { return null; });
  e.waitUntil(net.then(function () {}));
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    return net.then(function (r) {
      return r || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error());
    });
  }));
});
