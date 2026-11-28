/*  تطبيق الخدام — بيشتغل من غير نت
 *  ──────────────────────────────────
 *  • أول مرة: الخادم يدخل بموبايله ورقمه السري (لازم نت) — الكشف بتاع فصله بيتحفظ على الموبايل متشفّر برقمه السري.
 *  • بعد كده: يفتح بالرقم السري حتى من غير نت. أي تعديل بيتحفظ ويتبعت للشيت أول ما يلقط نت.
 *  • 5 محاولات غلط ← البيانات بتتمسح. الأدمن يوقّف الخادم من الشيت ← بتتمسح أول ما يتصل.
 */
(function () {
  'use strict';

  var VERSION = '1.4.0';
  var ITER = 200000;                 // PBKDF2 — كل ما يزيد كل ما التخمين يبقى أصعب (وفتح التطبيق أبطأ شوية)
  var MAX_FAILS = 5;
  var LOCK_IDLE = 10 * 60e3, LOCK_HIDDEN = 5 * 60e3, SYNC_EVERY = 2 * 60e3;
  var XLSX_URL = 'xlsx.full.min.js';      // SheetJS 0.18.5 (Apache-2.0) — نسخة جوه التطبيق مش من موقع برّه

  /* ═════════ أدوات ═════════ */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toLatin(s) {
    return String(s == null ? '' : s).replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); });
  }
  function uid() {
    var a = crypto.getRandomValues(new Uint8Array(8));
    return 'm' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 13);
  }
  function apiUrl() {
    var c = window.APP_CONFIG && String(window.APP_CONFIG.api || '').trim();
    if (/^https?:\/\//.test(c)) return c;
    try { return localStorage.getItem('khedma_api') || ''; } catch (e) { return ''; }
  }
  function skin() { return document.documentElement.getAttribute('data-skin') || 'gold'; }
  function crossSvg(cls) { return '<svg class="' + (cls || 'crs') + '" viewBox="0 0 100 100" aria-hidden="true"><use href="#cr" width="100" height="100"/></svg>'; }
  function logo() {
    return skin() === 'gold' ? '<div class="emblem">' + crossSvg('') + '</div>' : '<img class="logo" src="icon-192.png" alt="">';
  }
  function toast(msg, ms) {
    var old = $('.toast');
    if (old) old.remove();
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, ms || 2600);
  }
  function hue(s) {
    var h = 0;
    s = String(s || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return 'hsl(' + h + ',48%,44%)';
  }

  /* ── مطابقة الأسماء (نفس اللي في الشيت) ── */
  function norm(s) {
    s = String(s == null ? '' : s).toLowerCase();
    s = s.replace(/[ً-ٰٟـۖ-ۭ]/g, '');
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/[ىی]/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/ء/g, '').replace(/[کگ]/g, 'ك').replace(/ڤ/g, 'ف').replace(/پ/g, 'ب').replace(/چ/g, 'ج').replace(/ژ/g, 'ز');
    s = toLatin(s).replace(/[^a-z0-9ء-ي\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return s.replace(/(^|\s)(عبد|ابو)\s+(?=\S)/g, '$1$2');
  }
  function editDistance(a, b) {
    var m = a.length, n = b.length, i, j;
    if (!m) return n;
    if (!n) return m;
    var d = [];
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 0; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var c = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[m][n];
  }
  function sim(a, b) { return a === b ? 1 : (!a || !b) ? 0 : 1 - editDistance(a, b) / Math.max(a.length, b.length); }
  function tokenScore(sh, lo) {
    var n = sh.length, m = lo.length, i, j;
    if (n === 1) return sim(sh[0], lo[0]);
    var dp = [];
    for (i = 0; i <= n; i++) { dp.push([]); for (j = 0; j <= m; j++) dp[i].push(i === n ? 0 : -1e9); }
    for (i = n - 1; i >= 1; i--) for (j = m - 1; j >= 1; j--) dp[i][j] = Math.max(dp[i][j + 1], sim(sh[i], lo[j]) + dp[i + 1][j + 1]);
    return (sim(sh[0], lo[0]) + dp[1][1]) / n;
  }
  function joinedScore(a, b) {
    var aj = a.join(''), best = 0;
    for (var k = 1; k <= b.length; k++) best = Math.max(best, sim(aj, b.slice(0, k).join('')) - 0.03 * (b.length - k));
    return best;
  }
  function nameScore(t, c) {
    if (!t || !c) return 0;
    if (t === c) return 1;
    var a = t.split(' '), b = c.split(' ');
    var tok = (a.length <= b.length ? tokenScore(a, b) : tokenScore(b, a)) - 0.03 * Math.abs(a.length - b.length);
    return Math.max(tok, joinedScore(a, b), joinedScore(b, a));
  }

  /* ── التليفونات والتواريخ ── */
  function normPhone(v) {
    var s = toLatin(v).replace(/[^\d+]/g, '').replace(/^\+/, '');
    if (/^0020\d{10}$/.test(s)) s = s.slice(4);
    else if (/^20\d{10}$/.test(s)) s = s.slice(2);
    if (/^1\d{9}$/.test(s)) s = '0' + s;
    return s;
  }
  function phoneOk(s) { return /^01[0125]\d{8}$/.test(s) || /^0[2-9]\d{7,8}$/.test(s); }
  function waLink(p) { return /^01\d{9}$/.test(p) ? 'https://wa.me/2' + p : ''; }
  function parseBirth(v) {
    if (v instanceof Date && !isNaN(v)) {
      // SheetJS بيرجع منتصف الليل UTC تقريباً — ناخد أقرب يوم
      var d0 = new Date(v.getTime() + 12 * 36e5);
      return iso(d0.getUTCFullYear(), d0.getUTCMonth() + 1, d0.getUTCDate());
    }
    if (typeof v === 'number' && v > 3000 && v < 80000) {          // رقم تاريخ Excel
      var d1 = new Date(Math.round((v - 25569) * 864e5));
      return iso(d1.getUTCFullYear(), d1.getUTCMonth() + 1, d1.getUTCDate());
    }
    var s = toLatin(v).trim(), x, y, m, d;
    if ((x = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/))) {
      d = +x[1]; m = +x[2]; y = +x[3];
      if (y < 100) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000;
    } else return '';
    return iso(y, m, d);
  }
  function iso(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1930 && y <= new Date().getFullYear())) return '';
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function showDate(isoS) {
    var p = String(isoS || '').split('-');
    return p.length === 3 ? Number(p[2]) + '/' + Number(p[1]) + '/' + p[0] : '';
  }
  function age(isoS) {
    var p = String(isoS || '').split('-').map(Number);
    if (p.length !== 3) return '';
    var n = new Date(), a = n.getFullYear() - p[0];
    if (n.getMonth() + 1 < p[1] || (n.getMonth() + 1 === p[1] && n.getDate() < p[2])) a--;
    return a >= 0 && a < 100 ? a : '';
  }
  function daysToBirthday(isoS) {
    var p = String(isoS || '').split('-').map(Number);
    if (p.length !== 3) return 999;
    var n = new Date(), t = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    var b = new Date(n.getFullYear(), p[1] - 1, p[2]);
    if (b < t) b = new Date(n.getFullYear() + 1, p[1] - 1, p[2]);
    return Math.round((b - t) / 864e5);
  }
  function timeLabel(ms) {
    if (!ms) return '';
    var d = new Date(ms), h = d.getHours();
    var t = ((h % 12) || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + (h < 12 ? ' ص' : ' م');
    var today = new Date();
    return d.toDateString() === today.toDateString() ? t : d.getDate() + '/' + (d.getMonth() + 1) + ' ' + t;
  }

  /* ═════════ التخزين على الموبايل (IndexedDB) ═════════ */
  var KV = (function () {
    var dbp = null;
    function db() {
      return dbp || (dbp = new Promise(function (res, rej) {
        var r = indexedDB.open('khedma', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      }));
    }
    function tx(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (res, rej) {
          var t = d.transaction('kv', mode), req = fn(t.objectStore('kv'));
          t.oncomplete = function () { res(req && req.result); };
          t.onerror = t.onabort = function () { rej(t.error); };
        });
      });
    }
    return {
      get: function (k) { return tx('readonly', function (s) { return s.get(k); }); },
      set: function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }); },
      clear: function () { return tx('readwrite', function (s) { return s.clear(); }); }
    };
  })();

  /* ═════════ التشفير برقم الخادم السري ═════════ */
  var enc = new TextEncoder(), dec = new TextDecoder();
  function deriveKey(pin, salt) {
    return crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' }, base,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function seal(key, obj) {
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(JSON.stringify(obj)))
      .then(function (ct) { return { iv: iv, ct: new Uint8Array(ct) }; });
  }
  function unseal(key, box) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, key, box.ct)
      .then(function (pt) { return JSON.parse(dec.decode(pt)); });
  }

  /* ═════════ الحالة ═════════ */
  var META = null;     // مش سري: اسم الخادم، طول الرقم، الـ salt، عدد المحاولات الغلط، عدد التعديلات المستنية
  var S = null;        // سري (متشفّر على الموبايل): التوكن + الكشف + التعديلات المستنية
  var KEY = null;
  var UI = { view: 'boot', tab: 'search', q: '', cls: '', missing: false, status: 'ok', statusMsg: '', busy: false };
  var syncing = false, saving = Promise.resolve();

  function saveMeta() { return KV.set('meta', META); }
  function save() {
    if (!S || !KEY) return Promise.resolve();
    var snap = S, key = KEY;
    saving = saving.then(function () {
      return seal(key, snap).then(function (box) {
        if (!META || S !== snap) return;
        META.pending = snap.queue.length;
        META.lastSync = snap.lastSync || 0;
        return KV.set('vault', box).then(saveMeta);
      });
    }).catch(function (e) { console.error(e); });
    return saving;
  }

  /** بيجهّز الكشف للبحث (الأسماء المتوحدة) ويطبّق التعديلات اللي لسه متبعتتش */
  function localDay(t) {
    var d = t ? new Date(t) : new Date();
    return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5);
  }
  function prep() {
    if (!S || !S.data) return;
    var byId = {}, today = localDay(), fresh = S.data.today === today;
    // المخدومين الجداد اللي لسه متبعتوش: بيظهروا في الكشف بكود مؤقت لحد ما الشيت يدّيهم كود
    S.data.deacons = S.data.deacons.filter(function (d) { return !d._tmp; });
    S.queue.forEach(function (q) {
      if (q.type !== 'add') return;
      S.data.deacons.push({ id: q.tmp, _tmp: true, name: q.d.name, cls: q.d.cls, aliases: [], notes: q.d.notes || '',
        phone: q.d.phone || '', fatherPhone: q.d.fatherPhone || '', motherPhone: q.d.motherPhone || '', birth: q.d.birth || '',
        sibOut: '', family: '', address: q.d.address || '', location: q.d.location || '',
        pts: 0, att: 0, sv: 0, miss: 0, last: '', td: [], tl: [], tp: 0, sib: [], sib2: [] });
    });
    S.data.deacons.forEach(function (d) {
      byId[d.id] = d;
      d._pend = false;
      if (!d._srv) d._srv = { td: (d.td || []).slice(), tl: (d.tl || []).slice(), tp: d.tp || 0, pts: d.pts || 0 };   // اللي جاي من الشيت
      d.td = fresh ? d._srv.td.slice() : [];
      d.tl = fresh ? (d._srv.tl || []).map(function (e) { return e.slice(); }) : [];
      d.tp = fresh ? d._srv.tp : 0;
      d.pts = d._srv.pts;
      d._pa = {};
    });
    S.queue.forEach(function (q) {
      var x = byId[q.id];
      if ((q.type === 'att' || q.type === 'unatt') && x && q.day === today) {
        var i = x.td.indexOf(q.st);
        if (q.type === 'att' && i < 0) { x.td.push(q.st); x.tl.push([q.st, q.t]); }
        if (q.type === 'unatt' && i >= 0) { x.td.splice(i, 1); x.tl = x.tl.filter(function (e) { return e[0] !== q.st; }); }
        x._pa[q.st] = true;
      }
      if (q.type === 'pts') {
        (q.ids || []).forEach(function (id) {
          var y = byId[id];
          if (!y) return;
          y.pts += q.pts;
          if (q.day === today) y.tp += q.pts;
          y._pend = true;
        });
      }
      if (q.type === 'edit' && byId[q.id]) {
        byId[q.id][q.field] = q.field === 'aliases' ? splitList(q.value) : q.value;
        byId[q.id]._pend = true;
      }
      if (q.type === 'link') {
        [[q.a, q.b], [q.b, q.a]].forEach(function (p) {
          var d = byId[p[0]];
          if (!d) return;
          if (d.sib.indexOf(p[1]) < 0) d.sib.push(p[1]);
          d.sib2 = d.sib2.filter(function (x) { return x !== p[1]; });
          d._pend = true;
        });
      }
    });
    S.data.deacons.forEach(function (d) {
      if (d._tmp) d._pend = true;
      d.tl.sort(function (a, b) { return a[1] - b[1]; });
      if (!Array.isArray(d.aliases)) d.aliases = splitList(d.aliases);
      d.sib = d.sib || [];
      d.sib2 = d.sib2 || [];
      d._keys = [d.name].concat(d.aliases).map(norm).filter(Boolean);
      d._miss = missing(d);
    });
    S._byId = byId;
    S._others = {};
    (S.data.others || []).forEach(function (o) { S._others[o.id] = o; });
  }
  function splitList(v) {
    return String(v == null ? '' : v).split(/[،,;؛\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function missing(d) {
    var m = [];
    if (!d.phone && !d.fatherPhone && !d.motherPhone) m.push('📵');
    else if (!d.fatherPhone && !d.motherPhone) m.push('👪');
    if (!d.birth) m.push('🎂');
    if (!d.address && !d.location) m.push('🏠');
    return m;
  }

  /* ═════════ الاتصال بالشيت ═════════ */
  var ERR = {
    net: 'مفيش نت دلوقتي',
    html: 'الرابط مش راجع بيانات — اتأكد إن الـ Deploy «Anyone» وإنك عملت New version بعد Code.gs الجديد',
    badlogin: 'الموبايل/الكود أو الرقم السري غلط',
    locked: 'محاولات غلط كتير — استنى ربع ساعة وجرّب تاني',
    shortpin: 'الرقم السري لازم 6 أرقام على الأقل — كلّم الأدمن يغيّره من شيت «الخدام»',
    revoked: 'دخولك اتوقف من الأدمن',
    notadmin: 'الاستيراد للأدمن بس',
    busy: 'الشيت مشغول — جرّب تاني بعد دقيقة',
    badaction: 'الشيت محتاج يتحدّث: الصق Code.gs الجديد واعمل New version',
    nourl: 'رابط الشيت مش متظبط'
  };
  function errText(e) { var k = e && e.error; return ERR[k] || (k ? String(k) : 'حصلت مشكلة'); }

  function call(action, body) {
    var url = apiUrl();
    if (!url) return Promise.resolve({ ok: false, error: 'nourl' });
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var tm = setTimeout(function () { if (ctl) ctl.abort(); }, 45000);
    var payload = Object.assign({ app: action, v: 1 }, body || {});
    return fetch(url, { method: 'POST', body: JSON.stringify(payload), redirect: 'follow', cache: 'no-store',
      signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.text(); })
      .then(function (txt) { try { return JSON.parse(txt); } catch (e) { return { ok: false, error: 'html' }; } })
      .catch(function () { return { ok: false, error: 'net' }; })
      .then(function (r) { clearTimeout(tm); return r; });
  }

  function setStatus(st, msg) {
    UI.status = st;
    UI.statusMsg = msg || '';
    var b = $('#sync');
    if (b) { b.className = 'sync ' + st; b.innerHTML = '<i></i><span>' + esc(statusText()) + '</span>'; }
  }
  function statusText() {
    var n = S ? S.queue.length : 0;
    if (UI.status === 'run') return 'بيزامن…';
    if (UI.status === 'off') return n ? 'مفيش نت — ' + n + ' مستني' : 'مفيش نت';
    if (UI.status === 'err') return n ? 'مشكلة — ' + n + ' مستني' : 'مشكلة في المزامنة';
    if (n) return 'هيتبعت دلوقتي — ' + n + ' مستني';
    return S && S.lastSync ? 'متزامن ' + timeLabel(S.lastSync) : 'متزامن';
  }

  function sync(manual) {
    if (!S || syncing) return Promise.resolve();
    if (!navigator.onLine) { setStatus('off'); if (manual) toast('مفيش نت — هيتبعت أول ما يرجع'); return Promise.resolve(); }
    syncing = true;
    setStatus('run');
    var me = S;
    var step = Promise.resolve({ ok: true });
    if (S.queue.length) {
      // اللي مربوط بمخدوم جديد لسه من غير كود بيستنى لحد ما الشيت يدّيله كود (عشان ميضيعش لو الشيت قديم)
      var isTmp = function (x) { return /^N-/.test(String(x || '')); };
      var batch = S.queue.filter(function (q) {
        return !(isTmp(q.id) || isTmp(q.a) || isTmp(q.b) || (q.ids || []).some(isTmp));
      }).slice(0, 300);
      var sentAdds = batch.some(function (q) { return q.type === 'add'; });
      step = call('push', {
        token: S.token,
        edits: batch.filter(function (q) { return q.type === 'edit'; })
          .map(function (q) { return { uid: q.uid, t: q.t, id: q.id, field: q.field, value: q.value }; }),
        links: batch.filter(function (q) { return q.type === 'link'; })
          .map(function (q) { return { uid: q.uid, t: q.t, a: q.a, b: q.b }; }),
        atts: batch.filter(function (q) { return q.type === 'att'; })
          .map(function (q) { return { uid: q.uid, t: q.t, id: q.id, st: q.st }; }),
        unatts: batch.filter(function (q) { return q.type === 'unatt'; })
          .map(function (q) { return { uid: q.uid, t: q.t, id: q.id, st: q.st, day: q.day }; }),
        points: batch.filter(function (q) { return q.type === 'pts'; })
          .map(function (q) { return { uid: q.uid, t: q.t, ids: q.ids, pts: q.pts, reason: q.reason, note: q.note }; }),
        adds: batch.filter(function (q) { return q.type === 'add'; })
          .map(function (q) { return Object.assign({ uid: q.uid, t: q.t, tmp: q.tmp }, q.d); })
      }).then(function (r) {
        if (!r.ok) throw r;
        var done = {};
        (r.done || []).forEach(function (u) { done[u] = true; });
        if (S !== me) return r;
        S.queue = S.queue.filter(function (q) { return !done[q.uid]; });
        var map = {};
        (r.added || []).forEach(function (a) { if (a.tmp && a.id) map[a.tmp] = a.id; });
        if (Object.keys(map).length) {                  // الكود المؤقت ← الكود الحقيقي في اللي لسه مستني
          var m = function (x) { return map[x] || x; };
          S.queue.forEach(function (q) {
            if (q.id) q.id = m(q.id);
            if (q.a) { q.a = m(q.a); q.b = m(q.b); }
            if (q.ids) q.ids = q.ids.map(m);
          });
          setTimeout(soon, 0);                          // ابعت اللي كان مستنيه
          var dupN = (r.added || []).filter(function (a) { return a.dup; }).length;
          if (dupN) toast(dupN === 1 ? 'المخدوم ده كان موجود في الكشف بنفس الاسم — اتربط بيه ✓' : dupN + ' كانوا موجودين بنفس الاسم — اتربطوا بيهم ✓', 4500);
        }
        if (sentAdds && !r.added) toast(ERR.badaction, 5000);   // الشيت لسه على Code.gs القديم
        var sk = r.skipped || [], dup = sk.filter(function (x) { return x.why === 'dup'; });
        if (dup.length) toast((dup.length === 1 && dup[0].name ? dup[0].name + ' كان' : dup.length + ' كانوا') + ' متسجلين في المحطة دي قبل كده ✓', 4000);
        else if (sk.length) toast('فيه ' + sk.length + ' تعديل مش من صلاحيتك ومتسجلش', 4000);
        return save().then(function () { return r; });
      });
    }
    return step.then(function () {
      return call('pull', { token: S.token, fp: S.fp });
    }).then(function (r) {
      if (!r.ok) throw r;
      if (S !== me) return;
      S.me = r.me;
      if (!r.same) { S.data = r.data; S.fp = r.fp; }
      S.lastSync = Date.now();
      prep();
      return save().then(function () { setStatus('ok'); refresh(); });
    }).catch(function (e) {
      if (e && e.error === 'revoked') return wipe('revoked');
      if (e && e.error === 'net') setStatus('off');
      else setStatus('err', errText(e));
      if (manual) toast(errText(e), 4000);
    }).then(function () { syncing = false; });
  }

  /* ═════════ الدخول / الفتح / القفل / المسح ═════════ */
  function boot() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
    KV.get('meta').then(function (m) {
      META = m || null;
      if (!apiUrl()) return show('setup');
      return KV.get('vault').then(function (v) { show(META && v ? 'unlock' : 'login'); });
    }).catch(function () { show('login'); });
  }

  function login(user, pin) {
    UI.busy = true;
    draw();
    return call('login', { user: user, pin: pin }).then(function (r) {
      if (!r.ok) throw r;
      var salt = crypto.getRandomValues(new Uint8Array(16));
      return deriveKey(pin, salt).then(function (key) {
        KEY = key;
        S = { token: r.token, me: r.me, data: null, fp: '', queue: [], dismissed: {}, lastSync: 0 };
        META = { v: 1, name: r.me.name, pinLen: String(pin).length, salt: salt, fails: 0, pending: 0, lastSync: 0 };
        return call('pull', { token: r.token, fp: '' });
      });
    }).then(function (p) {
      if (!p.ok) throw p;
      S.me = p.me;
      S.data = p.data;
      S.fp = p.fp;
      S.lastSync = Date.now();
      prep();
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
      return save();
    }).then(function () {
      UI.busy = false;
      UI.tab = 'search';
      show('main');
      toast('أهلاً يا ' + S.me.name + ' — الكشف اتحفظ على موبايلك 👌', 3200);
    }).catch(function (e) {
      UI.busy = false;
      S = null; KEY = null;
      show('login', errText(e));
    });
  }

  function unlock(pin) {
    UI.busy = true;
    draw();
    return Promise.all([KV.get('vault'), deriveKey(pin, META.salt)]).then(function (x) {
      return unseal(x[1], x[0]).then(function (s) { KEY = x[1]; return s; });
    }).then(function (s) {
      S = s;
      S.dismissed = S.dismissed || {};
      META.fails = 0;
      prep();
      return saveMeta();
    }).then(function () {
      UI.busy = false;
      lastAct = Date.now();
      show('main');
      sync();
    }).catch(function () {
      UI.busy = false;
      META.fails = (META.fails || 0) + 1;
      if (META.fails >= MAX_FAILS) return wipe('fails');
      return saveMeta().then(function () {
        var left = MAX_FAILS - META.fails;
        show('unlock', 'الرقم غلط — فاضل ' + left + (left === 1 ? ' محاولة' : ' محاولات') + ' وبعدها البيانات هتتمسح من الموبايل');
      });
    });
  }

  function lock() {
    if (!S) return;
    var go = function () { S = null; KEY = null; UI.tab = 'search'; UI.q = ''; closeSheet(); show('unlock'); };
    saving.then(go, go);
  }

  function wipe(reason) {
    S = null; KEY = null; META = null;
    closeSheet();
    return KV.clear().catch(function () {}).then(function () {
      var msg = reason === 'revoked' ? '🔒 ' + ERR.revoked + ' — البيانات اتمسحت من الموبايل ده.'
        : reason === 'fails' ? '🔒 الرقم السري اتكتب غلط 5 مرات — البيانات اتمسحت من الموبايل. ادخل تاني والنت شغال.'
          : reason === 'logout' ? 'اتمسحت البيانات من الموبايل ده ✓' : '';
      show('login', msg);
    });
  }

  /* ═════════ الرسم ═════════ */
  function show(view, msg) {
    UI.view = view;
    UI.msg = msg || '';
    UI.pin = '';
    draw();
  }
  function draw() {
    var app = $('#app');
    document.body.style.paddingBottom = UI.view === 'main' ? '' : '0';
    if (UI.view === 'boot') { app.innerHTML = ''; return; }
    if (UI.view === 'setup') return drawSetup(app);
    if (UI.view === 'login') return drawLogin(app);
    if (UI.view === 'unlock') return drawUnlock(app);
    drawMain(app);
  }
  function refresh() { if (UI.view === 'main') { drawMain($('#app'), true); } }
  function msgBox(m, kind) { return m ? '<div class="msg ' + (kind || 'err') + '">' + esc(m) + '</div>' : ''; }

  function drawSetup(app) {
    app.innerHTML = '<div class="gate">' + logo() + '' +
      '<h1>تجهيز التطبيق</h1><p class="sub">الصق رابط الشيت (Web app اللي بيخلص بـ /exec)</p>' +
      '<div class="card"><label class="f">الرابط</label><input class="t ltr" id="api" style="display:block;width:100%" dir="ltr" placeholder="https://script.google.com/macros/s/…/exec">' +
      '<button class="btn" id="saveApi">حفظ</button>' + msgBox(UI.msg) +
      '<div class="tip">الأحسن الأدمن يكتب الرابط مرة واحدة في ملف config.js على GitHub، وساعتها الخدام مش هيشوفوا الخطوة دي.</div></div></div>';
    $('#saveApi').onclick = function () {
      var v = $('#api').value.trim();
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(v) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(v)) {
        return show('setup', 'الرابط لازم يبدأ بـ https://script.google.com وينتهي بـ /exec');
      }
      try { localStorage.setItem('khedma_api', v); } catch (e) {}
      show(META ? 'unlock' : 'login');
    };
  }

  function drawLogin(app) {
    app.innerHTML = '<div class="gate">' + logo() + '' +
      '<h1>تطبيق الخدام</h1><p class="sub">أول مرة بس محتاج نت</p>' +
      '<div class="card">' +
      '<label class="f" for="user">موبايلك أو كودك</label>' +
      '<input class="t ltr" id="user" style="display:block;width:100%" dir="ltr" inputmode="tel" autocomplete="username" placeholder="01xxxxxxxxx">' +
      '<label class="f" for="pin">الرقم السري</label>' +
      '<input class="t pin" id="pin" style="display:block;width:100%" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12">' +
      '<button class="btn" id="go"' + (UI.busy ? ' disabled' : '') + '>' + (UI.busy ? '<span class="spinner"></span> بيدخل…' : 'دخول') + '</button>' +
      msgBox(UI.msg, /اتمسحت البيانات من الموبايل ده ✓/.test(UI.msg) ? 'ok' : 'err') +
      (navigator.onLine ? '' : msgBox('الموبايل مش متصل بالنت — أول دخول محتاج نت.', 'info')) +
      '</div><p class="sub" style="margin-top:14px">بيانات فصلك بتتحفظ على موبايلك متشفّرة برقمك السري.</p></div>';
    var go = function () {
      var u = $('#user').value.trim(), p = toLatin($('#pin').value.trim());
      if (!u || !p) return;
      login(u, p);
    };
    $('#go').onclick = go;
    $('#pin').onkeydown = function (e) { if (e.key === 'Enter') go(); };
  }

  function drawUnlock(app) {
    var n = META.pinLen || 6, pend = META.pending || 0;
    var dots = '';
    for (var i = 0; i < n; i++) dots += '<i' + (i < UI.pin.length ? ' class="on"' : '') + '></i>';
    var keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(function (k) {
      return k === '' ? '<span></span>' : '<button data-k="' + k + '"' + (UI.busy ? ' disabled' : '') + '>' + k + '</button>';
    }).join('');
    app.innerHTML = '<div class="gate">' + logo() + '' +
      '<h1>أهلاً يا ' + esc(META.name || '') + '</h1>' +
      '<p class="sub">' + (UI.busy ? '<span class="ghost"><span class="spinner"></span></span> بيفتح…' : 'اكتب رقمك السري') + '</p>' +
      '<div class="dots">' + dots + '</div>' + msgBox(UI.msg) +
      (pend ? msgBox('فيه ' + pend + ' تعديل مستني يتبعت — افتح والنت شغال.', 'info') : '') +
      '<div class="pad">' + keys + '</div>' +
      '</div>';
    var press = function (k) {
      if (UI.busy) return;
      if (k === '⌫') UI.pin = UI.pin.slice(0, -1);
      else if (UI.pin.length < 12) UI.pin += String(k);
      UI.msg = '';
      if (UI.pin.length >= n) { var p = UI.pin; UI.pin = ''; draw(); unlock(p); return; }
      draw();
    };
    $$('.pad button').forEach(function (b) { b.onclick = function () { press(b.getAttribute('data-k')); }; });
    document.onkeydown = function (e) {
      if (UI.view !== 'unlock') return;
      var k = toLatin(e.key);
      if (/^\d$/.test(k)) press(k);
      else if (e.key === 'Backspace') press('⌫');
    };
  }

  /* ── الشاشة الأساسية ── */
  function drawMain(app, keepTab) {
    if (!S || !S.data) return;
    var me = S.me;
    var scope = me.all ? 'كل الفصول' : (me.classes || []).join('، ');
    var head = '<div class="top"><div class="who"><b>' + (skin() === 'gold' ? crossSvg() : '') + '<span>' + esc(me.name) + '</span></b><small>' + esc(me.role + ' — ' + scope) + '</small></div>' +
      '<button class="sync ' + UI.status + '" id="sync"><i></i><span>' + esc(statusText()) + '</span></button></div>';
    var tabs = '<nav class="tabs">' + [['search', '🔍', 'بحث'], ['att', '✅', 'الحضور'], ['dash', '📊', 'المتابعة'], ['list', '👥', 'الكشف'],
      ['more', '⚙️', 'المزيد']].map(function (t) {
      return '<button data-tab="' + t[0] + '" class="' + (UI.tab === t[0] ? 'on' : '') + '"><i>' + t[1] + '</i>' + t[2] + '</button>';
    }).join('') + '</nav>';
    var body = UI.tab === 'list' ? listView() : UI.tab === 'more' ? moreView() : UI.tab === 'att' ? attView()
      : UI.tab === 'dash' ? dashView() : searchView();
    var ae = document.activeElement, focus = keepTab && ae && ae.id ? ae.id : '';
    var y = keepTab ? window.scrollY : 0;
    app.innerHTML = head + '<main>' + body + '</main>' + tabs;
    if (keepTab) window.scrollTo(0, y);
    $('#sync').onclick = function () { sync(true); };
    $$('.tabs button').forEach(function (b) {
      b.onclick = function () { UI.tab = b.getAttribute('data-tab'); drawMain(app); window.scrollTo(0, 0); };
    });
    if (UI.tab === 'search') {
      var q = $('#q');
      q.value = UI.q;
      q.oninput = function () { UI.q = q.value; drawResults(); };
      drawResults();
    }
    if (focus && $('#' + focus)) {
      var el = $('#' + focus);
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {}
    }
    if (UI.tab === 'att') bindAtt();
    if (UI.tab === 'dash') $$('[data-rep]').forEach(function (b) { b.onclick = function () { dayReport(b.getAttribute('data-rep')); }; });
    if (UI.tab === 'list') bindList();
    if (UI.tab === 'more') bindMore();
    app.onclick = function (e) {
      var r = e.target.closest('[data-open]');
      if (r) openCard(r.getAttribute('data-open'));
    };
  }

  function rowHtml(d, extra) {
    var miss = (d._miss || []).join('');
    return '<button class="row" data-open="' + esc(d.id) + '"><span class="av" style="background:' + hue(d.cls) + '">' + esc(d.name.slice(0, 1)) + '</span>' +
      '<span class="tx"><b>' + esc(d.name) + '</b><small>' + esc((d._tmp ? 'جديد' : d.id) + ' · ' + (d.cls || 'من غير فصل')) + (extra ? ' · ' + extra : '') + '</small></span>' +
      '<span class="flags">' + (d._pend ? '<em class="pend">مستني</em>' : '') + (miss ? '<span title="بيانات ناقصة">' + miss + '</span>' : '') + '</span></button>';
  }

  function searchView() {
    return '<div class="search"><input class="t" id="q" type="search" autocomplete="off" placeholder="اسم، أو كود، أو رقم تليفون"></div><div id="res" class="res"></div>';
  }

  function search(raw) {
    var q = String(raw || '').trim();
    if (!q) return [];
    var lat = toLatin(q), digits = lat.replace(/\D/g, '');
    var codeQ = /^[dD]?\s*\d{1,4}$/.test(lat) ? Number(digits) : -1;
    var nq = norm(q), out = [];
    S.data.deacons.forEach(function (d) {
      var sc = 0;
      if (codeQ >= 0 && Number(String(d.id).replace(/\D/g, '')) === codeQ) sc = 3;
      if (digits.length >= 4 && [d.phone, d.fatherPhone, d.motherPhone].some(function (p) { return p && p.indexOf(digits) >= 0; })) sc = Math.max(sc, 2);
      if (nq.replace(/\s/g, '').length >= 2) {
        d._keys.forEach(function (k) {
          if (k.indexOf(nq) === 0) sc = Math.max(sc, 1.3);
          else if ((' ' + k).indexOf(' ' + nq) >= 0) sc = Math.max(sc, 1.15);
          else if (k.indexOf(nq) >= 0) sc = Math.max(sc, 1.05);
          else { var s2 = nameScore(nq, k); if (s2 >= 0.62) sc = Math.max(sc, s2); }
        });
      }
      if (sc > 0) out.push({ d: d, sc: sc });
    });
    out.sort(function (a, b) { return b.sc - a.sc || a.d.name.localeCompare(b.d.name, 'ar'); });
    return out.slice(0, 60).map(function (x) { return x.d; });
  }

  function drawResults() {
    var box = $('#res');
    if (!box) return;
    if (!UI.q.trim()) {
      var soon = S.data.deacons.filter(function (d) { return d.birth && daysToBirthday(d.birth) <= 7; })
        .sort(function (a, b) { return daysToBirthday(a.birth) - daysToBirthday(b.birth); });
      box.innerHTML = '<div class="empty"><span class="big">🔍</span>دوّر بالاسم (حتى لو فيه حرف غلط)، أو بالكود، أو بجزء من رقم التليفون' +
        '<br><span class="muted">' + S.data.deacons.length + ' شماس في ' + (S.me.all ? 'كل الفصول' : 'فصولك') + '</span></div>' +
        (soon.length ? '<div class="card"><h2>🎂 أعياد ميلاد الأسبوع ده</h2>' + soon.map(function (d) {
          var n = daysToBirthday(d.birth);
          return '<div class="bday">' + rowHtml(d, n === 0 ? '🎉 النهارده' : n === 1 ? 'بكره' : 'بعد ' + n + ' أيام') + '</div>';
        }).join('') + '</div>' : '');
      return;
    }
    var res = search(UI.q);
    box.innerHTML = res.length ? res.map(function (d) { return rowHtml(d); }).join('')
      : '<div class="empty"><span class="big">🤷</span>مفيش حد بالاسم ده في ' + (S.me.all ? 'الكشف' : 'فصولك') + '</div>';
    if (/[\u0600-\u06FFa-zA-Z]{2}/.test(UI.q)) {
      box.insertAdjacentHTML('beforeend', '<button class="btn ghost" id="addQ" style="margin-top:10px">➕ ضيف «' + esc(UI.q.trim().slice(0, 40)) + '» مخدوم جديد</button>');
      $('#addQ').onclick = function () { openNew(UI.q.trim()); };
    }
  }

  /* ── الكشف ── */
  function listView() {
    var classes = S.data.classes || [];
    if (UI.cls && classes.indexOf(UI.cls) < 0) UI.cls = '';
    var list = S.data.deacons.filter(function (d) {
      return (!UI.cls || d.cls === UI.cls) && (!UI.missing || d._miss.length);
    }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    var inCls = S.data.deacons.filter(function (d) { return !UI.cls || d.cls === UI.cls; });
    var missN = inCls.filter(function (d) { return d._miss.length; }).length;
    var chips = '<div class="chips">' + (classes.length > 1 ? '<button class="chip' + (!UI.cls ? ' on' : '') + '" data-cls="">الكل</button>' : '') +
      classes.map(function (c) { return '<button class="chip' + (UI.cls === c ? ' on' : '') + '" data-cls="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>';
    return chips +
      '<div class="list-head"><b>' + inCls.length + ' شماس</b>' +
      '<button class="chip' + (UI.missing ? ' on' : '') + '" id="miss">ناقصهم بيانات (' + missN + ')</button></div>' +
      '<button class="btn gold" id="addNew" style="margin:0 0 10px">➕ مخدوم جديد</button>' +
      '<div class="res">' + (list.length ? list.map(function (d) { return rowHtml(d); }).join('') : '<div class="empty">مفيش حد هنا</div>') + '</div>' +
      '<p class="muted" style="margin:12px 4px">📵 مفيش ولا رقم · 👪 مفيش رقم أب أو أم · 🎂 مفيش تاريخ ميلاد</p>';
  }
  function bindList() {
    $$('[data-cls]').forEach(function (b) { b.onclick = function () { UI.cls = b.getAttribute('data-cls'); drawMain($('#app')); }; });
    $('#miss').onclick = function () { UI.missing = !UI.missing; drawMain($('#app')); };
    $('#addNew').onclick = function () { openNew(); };
  }

  /* ── المزيد ── */
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEvt = e; });
  function moreView() {
    var me = S.me, n = S.queue.length;
    var standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    return '<div class="card"><h2>👤 ' + esc(me.name) + '</h2>' +
      '<p class="muted">' + esc(me.role) + ' — ' + esc(me.all ? 'كل الفصول' : (me.classes || []).join('، ') || 'مفيش فصول متحددة') + '</p>' +
      '<p class="muted">آخر مزامنة: ' + esc(S.lastSync ? timeLabel(S.lastSync) : '—') + (n ? ' · ' + n + ' تعديل مستني' : '') + '</p>' +
      '<button class="btn" id="syncNow">🔄 زامن دلوقتي</button>' +
      '<button class="btn ghost" id="lockNow">🔒 اقفل دلوقتي</button></div>' +
      (me.admin ? '<div class="card"><h2>👥 الخدام</h2><p class="muted">ضيف خادم، حدد فصوله وصلاحيته، وغيّر رقمه السري أو وقّفه.</p>' +
        '<button class="btn" id="srv">إدارة الخدام</button></div>' : '') +
      (me.admin ? '<div class="card"><h2>📥 استيراد كشف</h2><p class="muted">ملف Excel أو CSV لأي فصل — البرنامج بيفهم الأعمدة من اسمها.</p>' +
        '<button class="btn gold" id="imp">اختار ملف</button></div>' : '') +
      '<div class="card"><h2>🎨 الشكل</h2><div class="skin"><button data-skin="gold" class="' + (skin() === 'gold' ? 'on' : '') + '">✝️ دهبي بالصلبان</button>' +
      '<button data-skin="plain" class="' + (skin() === 'plain' ? 'on' : '') + '">عادي</button></div></div>' +
      (standalone ? '' : '<div class="card"><h2>📲 حطه على الشاشة الرئيسية</h2>' +
        (installEvt ? '<button class="btn" id="inst">تسطيب على الموبايل</button>' : '') +
        '<div class="tip"><b>أندرويد (Chrome):</b> ⋮ ← «إضافة إلى الشاشة الرئيسية».<br><b>آيفون (Safari):</b> زرار المشاركة ⬆️ ← «إضافة إلى الشاشة الرئيسية».<br>' +
        'على الآيفون مهم: من غيرها سفاري ممكن يمسح البيانات لو التطبيق متفتحش أسبوع.</div></div>') +
      '<div class="card"><h2>🚪 خروج</h2><p class="muted">بيمسح كل البيانات من الموبايل ده. ' +
      (n ? '<b style="color:var(--bad)">فيه ' + n + ' تعديل لسه متبعتش وهيضيع.</b>' : '') + '</p>' +
      '<button class="btn red" id="logout">خروج ومسح البيانات من الموبايل</button></div>' +
      '<p class="muted" style="text-align:center;margin:14px 0">نسخة ' + VERSION + '</p>';
  }
  function bindMore() {
    $('#syncNow').onclick = function () { sync(true); };
    $('#lockNow').onclick = lock;
    if ($('#imp')) $('#imp').onclick = openImport;
    if ($('#srv')) $('#srv').onclick = openServants;
    $$('.skin [data-skin]').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-skin');
        document.documentElement.setAttribute('data-skin', v);
        try { localStorage.setItem('khedma_skin', v); } catch (e) {}
        drawMain($('#app'));
      };
    });
    if ($('#inst')) $('#inst').onclick = function () { installEvt.prompt(); installEvt = null; };
    $('#logout').onclick = function () {
      var n = S.queue.length;
      if (!confirm(n ? 'فيه ' + n + ' تعديل لسه متبعتش وهيضيع. متأكد؟' : 'هتخرج وتتمسح البيانات من الموبايل ده. متأكد؟')) return;
      wipe('logout');
    };
  }

  /* ═════════ الحضور والنقط أثناء الخدمة (شغال من غير نت) ═════════ */
  var syncTimer = null;
  function soon() { clearTimeout(syncTimer); syncTimer = setTimeout(function () { sync(); }, 2500); }
  function redraw() { drawMain($('#app'), true); }
  function chip() { setStatus(UI.status === 'run' ? 'run' : navigator.onLine ? (UI.status === 'err' ? 'err' : 'ok') : 'off', UI.statusMsg); }
  function stationOf(code) { return (S.data.stations || []).filter(function (s) { return s.code === code; })[0] || null; }
  function todayLabel() { var d = new Date(); return 'النهارده ' + d.getDate() + '/' + (d.getMonth() + 1); }
  function fmtPts(v) { return v > 0 ? '+' + v : '−' + Math.abs(v); }

  function attView() {
    var sts = S.data.stations || [];
    if (!sts.length) return '<div class="empty"><span class="big">🚉</span>مفيش محطات — زوّدها في شيت «المحطات»</div>';
    if (!UI.st || !stationOf(UI.st)) UI.st = (sts.filter(function (s) { return s.open; })[0] || sts[0]).code;
    var classes = S.data.classes || [];
    if (!UI.acls || classes.indexOf(UI.acls) < 0) UI.acls = classes[0] || '';
    UI.sel = UI.sel || {};
    if (UI.pv == null) UI.pv = 1;
    var pts = UI.amode === 'pts';
    var list = classList();
    var here = list.filter(function (d) { return d.td.indexOf(UI.st) >= 0; }).length;
    return '<div class="chips">' + sts.map(function (s) {
      return '<button class="chip' + (s.code === UI.st ? ' on' : '') + (s.open ? '' : ' dim') + '" data-st="' + esc(s.code) + '">' + esc(s.icon + ' ' + s.name) + '</button>';
    }).join('') + '</div>' +
      (classes.length > 1 ? '<div class="chips">' + classes.map(function (c) {
        return '<button class="chip' + (c === UI.acls ? ' on' : '') + '" data-acls="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('') + '</div>' : '') +
      '<div class="seg"><button data-mode="att" class="' + (pts ? '' : 'on') + '">✅ الحضور</button><button data-mode="pts" class="' + (pts ? 'on' : '') + '">⭐ النقط</button></div>' +
      '<div class="list-head"><b id="ahead">' + (pts ? 'اختار الشمامسة وبعدين النقط' : 'حاضر ' + here + ' من ' + list.length) + '</b><span class="muted">' + esc(todayLabel()) + '</span></div>' +
      (pts ? '' : '<div class="tools">' + (nextStation() && here ? '<button class="btn ghost" id="moveNext">➡️ نقل الحاضرين (' + here + ') لـ ' + esc(nextStation().name) + '</button>' : '') +
        '<button class="btn ghost" id="report">📸 كشف النهارده (صورة)</button></div>') +
      '<div class="search"><input class="t" id="af" type="search" autocomplete="off" placeholder="دوّر في الفصل" value="' + esc(UI.af || '') + '"></div>' +
      '<div class="res" id="alist">' + attRows(pts) + '</div>' + (pts ? ptsBar() : '');
  }
  function classList() {
    return S.data.deacons.filter(function (d) { return !UI.acls || d.cls === UI.acls; })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
  }
  function attRows(pts) {
    var f = norm(UI.af || '');
    var list = classList().filter(function (d) { return !f || d._keys.some(function (k) { return k.indexOf(f) >= 0; }); });
    if (!list.length) return '<div class="empty">مفيش حد</div>';
    return list.map(function (d) {
      var on = pts ? !!UI.sel[d.id] : d.td.indexOf(UI.st) >= 0;
      var info = [d.id];
      if (d.tp) info.push((d.tp > 0 ? '+' : '') + d.tp + ' النهارده');
      if (d.miss >= 2) info.push('⚠️ غايب ' + d.miss + ' مرات');
      return '<button class="row arow' + (on ? (pts ? ' sel' : ' on') : '') + '" data-a="' + esc(d.id) + '"><span class="ck">' + (on ? (pts ? '⭐' : '✓') : '') + '</span>' +
        '<span class="tx"><b>' + esc(d.name) + '</b><small>' + esc(info.join(' · ')) + '</small></span>' +
        (!pts && d._pa[UI.st] ? '<em class="pend">مستني</em>' : '') + '</button>';
    }).join('');
  }
  function ptsBar() {
    var n = Object.keys(UI.sel).length, sts = S.data.stations || [];
    if (!UI.preason) UI.preason = UI.st;
    return '<div class="pbar"><div class="pb1"><b>اخترت ' + n + '</b>' +
      (n ? '<button class="lnk" id="selNone">إلغاء الاختيار</button>' : '<button class="lnk" id="selAll">اختار الكل</button>') + '</div>' +
      '<div class="pb2">' + [1, 2, 3, 5, 10, -1, -2].map(function (v) {
        return '<button class="pv' + (UI.pv === v ? ' on' : '') + (v < 0 ? ' neg' : '') + '" data-pv="' + v + '">' + fmtPts(v) + '</button>';
      }).join('') + '</div>' +
      '<div class="pb3"><select class="t" id="preason">' + sts.map(function (s) {
        return '<option value="' + esc(s.code) + '"' + (UI.preason === s.code ? ' selected' : '') + '>' + esc(s.icon + ' ' + s.name) + '</option>';
      }).join('') + '<option value="manual"' + (UI.preason === 'manual' ? ' selected' : '') + '>⭐ نقط إضافية</option></select>' +
      '<input class="t" id="pnote" placeholder="السبب (مثلاً: حفظ اللحن)" value="' + esc(UI.pnote || '') + '"></div>' +
      '<button class="btn gold" id="padd"' + (n ? '' : ' disabled') + '>' + (n ? 'إضافة ' + fmtPts(UI.pv) + ' لـ ' + n + (n === 1 ? ' شماس' : ' شمامسة') : 'اختار شمامسة الأول') + '</button></div>';
  }
  function bindAtt() {
    $$('[data-st]').forEach(function (b) { b.onclick = function () { UI.st = b.getAttribute('data-st'); UI.preason = UI.st; drawMain($('#app')); }; });
    $$('[data-acls]').forEach(function (b) { b.onclick = function () { UI.acls = b.getAttribute('data-acls'); UI.sel = {}; drawMain($('#app')); }; });
    $$('[data-mode]').forEach(function (b) { b.onclick = function () { UI.amode = b.getAttribute('data-mode'); drawMain($('#app')); }; });
    var af = $('#af');
    if (af) af.oninput = function () { UI.af = af.value; $('#alist').innerHTML = attRows(UI.amode === 'pts'); };
    $('#alist').onclick = function (e) {
      var r = e.target.closest('[data-a]');
      if (!r) return;
      var id = r.getAttribute('data-a');
      if (UI.amode === 'pts') { if (UI.sel[id]) delete UI.sel[id]; else UI.sel[id] = 1; redraw(); return; }
      toggleAtt(id);
    };
    $$('[data-pv]').forEach(function (b) { b.onclick = function () { UI.pv = Number(b.getAttribute('data-pv')); redraw(); }; });
    if ($('#preason')) $('#preason').onchange = function () { UI.preason = this.value; };
    if ($('#pnote')) $('#pnote').oninput = function () { UI.pnote = this.value; };
    if ($('#selAll')) $('#selAll').onclick = function () { classList().forEach(function (d) { UI.sel[d.id] = 1; }); redraw(); };
    if ($('#selNone')) $('#selNone').onclick = function () { UI.sel = {}; redraw(); };
    if ($('#padd')) $('#padd').onclick = addPoints;
    if ($('#moveNext')) $('#moveNext').onclick = moveToNext;
    if ($('#report')) $('#report').onclick = function () { dayReport(UI.acls); };
  }
  function nextStation() {
    var sts = S.data.stations || [], i = sts.findIndex(function (s) { return s.code === UI.st; });
    return i >= 0 && i < sts.length - 1 ? sts[i + 1] : null;
  }
  /** كل اللي حاضر في المحطة دي يتسجل في المحطة اللي بعدها (اللي متسجلش فيها لسه) */
  function moveToNext() {
    var nx = nextStation(), cur = stationOf(UI.st), day = localDay(), t = Date.now();
    if (!nx || !cur) return;
    var list = classList().filter(function (d) { return d.td.indexOf(cur.code) >= 0 && d.td.indexOf(nx.code) < 0; });
    if (!list.length) { UI.st = nx.code; UI.preason = nx.code; redraw(); toast('كلهم متسجلين في ' + nx.name + ' خلاص'); return; }
    if (!confirm('هسجّل ' + list.length + ' حاضرين في «' + nx.name + '». تمام؟')) return;
    list.forEach(function (d) {
      var pu = S.queue.findIndex(function (q) { return q.type === 'unatt' && q.id === d.id && q.st === nx.code && q.day === day; });
      if (pu >= 0) S.queue.splice(pu, 1);
      else S.queue.push({ type: 'att', uid: uid(), t: t, id: d.id, st: nx.code, day: day });
    });
    UI.st = nx.code;
    UI.preason = nx.code;
    prep();
    redraw();
    chip();
    toast('✓ ' + list.length + ' اتنقلوا لـ ' + nx.name + ' — لو حد مش موجود دوس على اسمه يتشال');
    save().then(soon);
  }

  /* ═════════ كشف النهارده كصورة (بتشتغل من غير نت) ═════════ */
  function clockOf(t) { var d = new Date(t), h = d.getHours(); return ((h % 12) || 12) + ':' + ('0' + d.getMinutes()).slice(-2) + (h < 12 ? ' ص' : ' م'); }
  function fitText(ctx, txt, w) {
    txt = String(txt);
    if (ctx.measureText(txt).width <= w) return txt;
    while (txt.length > 1 && ctx.measureText(txt + '…').width > w) txt = txt.slice(0, -1);
    return txt + '…';
  }
  function dayReport(cls) {
    var sts = S.data.stations || [], stBy = {};
    sts.forEach(function (s, i) { stBy[s.code] = s; s._i = i; });
    var mem = S.data.deacons.filter(function (d) { return !cls || d.cls === cls; });
    var came = mem.filter(function (d) { return d.tl.length; })
      .sort(function (a, b) { return a.tl[0][1] - b.tl[0][1] || a.name.localeCompare(b.name, 'ar'); });
    var away = mem.filter(function (d) { return !d.tl.length; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    if (!came.length) return toast('لسه محدش متسجل حضوره النهارده' + (cls ? ' في ' + cls : ''));
    var fam = getComputedStyle(document.body).fontFamily;
    var go = function () {
      var W = 1080, P = 40, RH = 66, HEAD = 270, now = new Date();
      var date = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'][now.getDay()] + ' ' + now.getDate() + '/' + (now.getMonth() + 1) + '/' + now.getFullYear();
      var totalPts = came.reduce(function (a, d) { return a + (d.tp || 0); }, 0);
      var c = document.createElement('canvas'), ctx = c.getContext('2d');
      ctx.font = '700 28px ' + fam;
      var awayLines = [], line = '';
      away.forEach(function (d) {
        var piece = (line ? '، ' : '') + d.name;
        if (ctx.measureText(line + piece).width > W - 2 * P - 20) { awayLines.push(line); line = d.name; } else line += piece;
      });
      if (line) awayLines.push(line);
      var H = HEAD + 70 + came.length * RH + (away.length ? 90 + awayLines.length * 44 : 0) + 90;
      c.width = W; c.height = H;
      ctx.direction = 'rtl';
      ctx.fillStyle = '#F3F5F9'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#1F2A44'; ctx.fillRect(0, 0, W, 200);
      if (skin() === 'gold') {
        ctx.save();
        ctx.globalAlpha = 0.16;
        for (var py = 18; py < 200; py += 36) for (var px = (py / 36) % 2 ? 54 : 18; px < W; px += 72) drawCross(ctx, px, py, 11, '#D9A93F', false);
        ctx.restore();
        var gl = ctx.createLinearGradient(0, 0, W, 0);
        gl.addColorStop(0, '#9E7218'); gl.addColorStop(0.3, '#FCEBB0'); gl.addColorStop(0.6, '#E2B44A'); gl.addColorStop(1, '#9E7218');
        ctx.fillStyle = gl; ctx.fillRect(0, 196, W, 8);
        drawCross(ctx, P + 60, 100, 62, 'gold', true);
      } else { ctx.fillStyle = '#F5B82E'; ctx.fillRect(0, 196, W, 8); }
      ctx.textAlign = 'right'; ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 54px ' + fam; ctx.fillText('كشف الحضور' + (cls ? ' — ' + cls : ''), W - P, 92);
      ctx.font = '700 30px ' + fam; ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.fillText(date + (S.data.place ? '  ·  ' + S.data.place : ''), W - P, 150);
      // ملخص
      var chips = ['حضر ' + came.length + ' من ' + mem.length, 'غاب ' + away.length, 'مجموع النقط ' + totalPts];
      ctx.font = '800 28px ' + fam;
      var x = W - P;
      chips.forEach(function (t, i) {
        var w = ctx.measureText(t).width + 40;
        ctx.fillStyle = i === 0 ? '#E8F6EC' : i === 1 ? '#FDECEC' : '#FFF4D6';
        roundRect(ctx, x - w, 222, w, 50, 25); ctx.fill();
        ctx.fillStyle = i === 0 ? '#1E7A3B' : i === 1 ? '#B42318' : '#8A5A00';
        ctx.fillText(t, x - 20, 257);
        x -= w + 14;
      });
      // عناوين الجدول
      var cols = { n: W - P, name: W - P - 60, first: 560, sts: 285, pts: P + 10 };
      var y = HEAD + 30;
      ctx.font = '800 24px ' + fam; ctx.fillStyle = '#6B7385';
      ctx.fillText('#', cols.n, y + 20); ctx.fillText('الاسم', cols.name, y + 20); ctx.fillText('أول محطة', cols.first, y + 20);
      ctx.fillText('المحطات', cols.sts, y + 20); ctx.textAlign = 'left'; ctx.fillText('النقط', cols.pts, y + 20); ctx.textAlign = 'right';
      y += 40;
      came.forEach(function (d, i) {
        var top = y + i * RH;
        ctx.fillStyle = i % 2 ? '#FFFFFF' : '#EEF2F8';
        roundRect(ctx, P - 10, top, W - 2 * P + 20, RH - 6, 14); ctx.fill();
        var mid = top + RH / 2 + 7;
        ctx.fillStyle = '#9AA3B5'; ctx.font = '700 24px ' + fam; ctx.fillText(String(i + 1), cols.n, mid);
        ctx.fillStyle = '#18202F'; ctx.font = '800 29px ' + fam; ctx.fillText(fitText(ctx, d.name, cols.name - cols.first - 24), cols.name, mid);
        var f = stBy[d.tl[0][0]];
        ctx.font = '700 23px ' + fam; ctx.fillStyle = '#2C3B5E';
        ctx.fillText(fitText(ctx, (f ? f.icon + ' ' + f.name.replace(/^محطة\s+/, '') : d.tl[0][0]), 255), cols.first, mid - 8);
        ctx.fillStyle = '#6B7385'; ctx.font = '700 19px ' + fam; ctx.fillText(clockOf(d.tl[0][1]), cols.first, mid + 18);
        ctx.font = '23px ' + fam;
        var icons = d.tl.map(function (e) { return (stBy[e[0]] || {}).icon || '•'; }).join(' ');
        ctx.fillStyle = '#18202F'; ctx.fillText(fitText(ctx, icons, 170), cols.sts, mid);
        ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.font = '900 30px ' + fam;
        ctx.fillStyle = d.tp > 0 ? '#1E7A3B' : d.tp < 0 ? '#B42318' : '#9AA3B5';
        ctx.fillText((d.tp > 0 ? '+' : '') + (d.tp || 0), cols.pts, mid);
        ctx.direction = 'rtl'; ctx.textAlign = 'right';
      });
      y += came.length * RH + 30;
      if (away.length) {
        ctx.fillStyle = '#B42318'; ctx.font = '900 30px ' + fam; ctx.fillText('غايبين النهارده (' + away.length + ')', W - P, y + 30);
        ctx.fillStyle = '#18202F'; ctx.font = '700 28px ' + fam;
        awayLines.forEach(function (l, i) { ctx.fillText(l, W - P, y + 80 + i * 44); });
        y += 90 + awayLines.length * 44;
      }
      ctx.fillStyle = '#9AA3B5'; ctx.font = '700 22px ' + fam;
      ctx.fillText('اتعمل من تطبيق الخدام ' + clockOf(now.getTime()) + ' — اللي مستني يتبعت محسوب', W - P, H - 36);
      c.toBlob(function (blob) { showReport(blob, 'كشف-' + (cls || 'الكل') + '-' + now.getDate() + '-' + (now.getMonth() + 1) + '.png'); }, 'image/png');
    };
    (document.fonts && document.fonts.load ? Promise.all(['700 28px Cairo', '800 28px Cairo', '900 28px Cairo'].map(function (f) { return document.fonts.load(f); })) : Promise.resolve())
      .then(go, go);
  }
  var ARM = null;
  /** صليب قبطي (نفس اللي في الشكل الدهبي) — s = نص العرض */
  function drawCross(ctx, cx, cy, s, fill, ring) {
    if (!ARM && window.Path2D) ARM = new Path2D('M-5.5 -4 L-12 -31 Q0 -34.5 12 -31 L5.5 -4 Z');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s / 42, s / 42);
    if (fill === 'gold') {                              // التدرّج الدهبي بإحداثيات الصليب نفسه
      fill = ctx.createLinearGradient(-42, -42, 42, 42);
      fill.addColorStop(0, '#FCEBB0'); fill.addColorStop(0.45, '#E2B44A'); fill.addColorStop(1, '#9E7218');
    }
    ctx.fillStyle = fill;
    for (var r = 0; r < 4; r++) {
      if (ARM) ctx.fill(ARM);
      [[0, -37.5, 4.6], [-11.5, -34, 4.1], [11.5, -34, 4.1]].forEach(function (k) { ctx.beginPath(); ctx.arc(k[0], k[1], k[2], 0, 7); ctx.fill(); });
      ctx.rotate(Math.PI / 2);
    }
    ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, 7); ctx.fill();
    if (ring) {
      ctx.fillStyle = '#1F2A44'; ctx.beginPath(); ctx.arc(0, 0, 5.6, 0, 7); ctx.fill();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function showReport(blob, name) {
    var url = URL.createObjectURL(blob);
    var file = null;
    try { file = new File([blob], name, { type: 'image/png' }); } catch (e) {}
    var canShare = file && navigator.canShare && navigator.canShare({ files: [file] });
    var s = openSheet('<div class="phead"><button class="x" aria-label="قفل">✕</button><h3>📸 كشف النهارده</h3></div><div class="pbody">' +
      '<img src="' + url + '" alt="" style="width:100%;border-radius:14px;display:block;box-shadow:0 4px 16px rgba(0,0,0,.12)">' +
      (canShare ? '<button class="btn gold" id="rShare">مشاركة (واتساب وغيره)</button>' : '') +
      '<a class="btn' + (canShare ? ' ghost' : '') + '" id="rSave" style="text-decoration:none" href="' + url + '" download="' + esc(name) + '">⬇️ حفظ الصورة</a></div>');
    if ($('#rShare', s)) $('#rShare', s).onclick = function () {
      navigator.share({ files: [file], title: name }).catch(function () {});
    };
  }
  function toggleAtt(id) {
    var d = S._byId[id], st = stationOf(UI.st), day = localDay();
    if (!d || !st) return;
    var same = function (type) {
      return S.queue.findIndex(function (q) { return q.type === type && q.id === id && q.st === st.code && q.day === day; });
    };
    var pa = same('att'), pu = same('unatt');
    if (pa >= 0) S.queue.splice(pa, 1);                                 // لسه متبعتش — يتشال من غير ما يروح الشيت
    else if (pu >= 0) S.queue.splice(pu, 1);                            // رجّعناه تاني
    else if (d.td.indexOf(st.code) >= 0) {
      if (!confirm('إلغاء حضور ' + d.name + ' في ' + st.name + '؟')) return;
      S.queue.push({ type: 'unatt', uid: uid(), t: Date.now(), id: id, st: st.code, day: day });
    } else {
      S.queue.push({ type: 'att', uid: uid(), t: Date.now(), id: id, st: st.code, day: day });
    }
    prep();
    redraw();
    chip();
    save().then(soon);
  }
  function addPoints() {
    var ids = Object.keys(UI.sel), pv = UI.pv || 1;
    if (!ids.length) return;
    if (pv < 0 && !confirm('خصم ' + Math.abs(pv) + ' من ' + ids.length + (ids.length === 1 ? ' شماس' : ' شمامسة') + '؟')) return;
    var reason = ($('#preason') || {}).value || 'manual', note = String(($('#pnote') || {}).value || '').trim();
    S.queue.push({ type: 'pts', uid: uid(), t: Date.now(), day: localDay(), ids: ids, pts: pv, reason: reason, note: note });
    UI.sel = {};
    UI.pnote = '';
    prep();
    redraw();
    toast(fmtPts(pv) + ' لـ ' + ids.length + (ids.length === 1 ? ' شماس' : ' شمامسة') + (navigator.onLine ? ' ✓' : ' — هيتبعت أول ما يبقى فيه نت'));
    chip();
    save().then(soon);
  }

  /* ═════════ المتابعة: الحضور والغياب لكل فصل ═════════ */
  function tone(p) { return p == null ? '' : p >= 75 ? 'good' : p >= 50 ? 'mid' : 'low'; }
  function dashView() {
    var stats = S.data.stats || [];
    if (!stats.length) return '<div class="empty"><span class="big">📊</span>لسه مفيش فصول</div>';
    var byCls = {};
    S.data.deacons.forEach(function (d) { (byCls[d.cls] || (byCls[d.cls] = [])).push(d); });
    var total = 0, wsum = 0, wn = 0, liveAll = 0, absAll = 0;
    var cards = stats.map(function (c) {
      var mem = byCls[c.cls] || [];
      var live = mem.filter(function (d) { return d.td.length; }).length;
      var abs = mem.filter(function (d) { return d.sv && d.miss >= 1; }).sort(function (a, b) { return b.miss - a.miss || a.name.localeCompare(b.name, 'ar'); });
      var rep = abs.filter(function (d) { return d.miss >= 2; });
      var last = c.days[c.days.length - 1], max = Math.max(1, c.size);
      total += c.size; liveAll += live; absAll += rep.length;
      if (c.pct != null) { wsum += c.pct * c.size; wn += c.size; }
      return '<div class="card dcls"><div class="dh"><b>' + esc(c.cls) + '</b><span class="pct ' + tone(c.pct) + '">' + (c.pct == null ? '—' : c.pct + '%') + '</span></div>' +
        '<div class="bar"><i style="width:' + (c.pct || 0) + '%"></i></div>' +
        '<p class="muted">' + c.size + ' شماس · ' + (c.pct == null ? 'لسه مفيش خدمات متسجلة' : 'متوسط الحضور في ' + c.days.length + (c.days.length === 1 ? ' خدمة' : ' خدمات') + (c.days.length >= 10 ? ' (آخر 10)' : '')) + '</p>' +
        (c.days.length ? '<div class="spark">' + c.days.map(function (x) {
          return '<span title="' + esc(showDate(x.d) + ': ' + x.n) + '"><em>' + x.n + '</em><i style="height:' + Math.max(4, Math.round(100 * x.n / max)) + '%"></i><small>' +
            esc(x.d.slice(8, 10).replace(/^0/, '') + '/' + x.d.slice(5, 7).replace(/^0/, '')) + '</small></span>';
        }).join('') + '</div>' : '') +
        (last ? '<p>آخر خدمة ' + esc(showDate(last.d)) + ': حضر <b>' + last.n + '</b> من ' + c.size + ' (' + Math.round(100 * last.n / max) + '%)</p>' : '') +
        (live ? '<p>🟢 النهارده لحد دلوقتي: <b>' + live + '</b> <button class="lnk" data-rep="' + esc(c.cls) + '">📸 كشف النهارده</button></p>' : '') +
        (rep.length ? '<details open><summary>⚠️ غايبين مرتين أو أكتر ورا بعض (' + rep.length + ')</summary>' +
          rep.map(function (d) { return rowHtml(d, 'غايب ' + d.miss + ' مرات'); }).join('') + '</details>' : '') +
        (abs.length ? '<details><summary>غايبين آخر خدمة (' + abs.length + ')</summary>' + abs.map(function (d) { return rowHtml(d); }).join('') + '</details>'
          : last ? '<p class="muted">✓ كله حضر آخر خدمة</p>' : '') +
        '</div>';
    });
    var head = stats.length > 1 ? '<div class="card"><h2>📊 كل الفصول</h2><div class="stats">' +
      '<div><b>' + total + '</b><small>شماس</small></div>' +
      '<div><b class="' + tone(wn ? Math.round(wsum / wn) : null) + '">' + (wn ? Math.round(wsum / wn) + '%' : '—') + '</b><small>متوسط الحضور</small></div>' +
      '<div><b>' + (liveAll || absAll) + '</b><small>' + (liveAll ? 'حاضرين النهارده' : 'محتاجين افتقاد') + '</small></div></div></div>' : '';
    return head + cards.join('') + '<p class="muted" style="margin:10px 4px">الحضور بيتحسب من أيام خدمة كل فصل (يوم حضر فيه 2 على الأقل من الفصل). اضغط على أي اسم عشان تكلّمه.</p>';
  }

  /* ═════════ إدارة الخدام (الأدمن — محتاجة نت) ═════════ */
  var SV = [];
  function randPin() { var a = crypto.getRandomValues(new Uint32Array(1))[0]; return String(100000 + (a % 900000)); }
  function clsText(c) { return !c || !c.length ? '—' : c.indexOf('*') >= 0 ? 'كل الفصول' : c.join('، '); }
  function openServants() {
    if (!navigator.onLine) return toast('إدارة الخدام محتاجة نت');
    var s = openSheet('<div class="phead"><button class="x" aria-label="قفل">✕</button><h3>👥 الخدام</h3></div>' +
      '<div class="pbody" id="svBody"><div class="empty"><span class="ghost"><span class="spinner"></span></span> بيحمّل…</div></div>');
    call('srv.list', { token: S.token }).then(function (r) {
      if (!r.ok) { if (r.error === 'revoked') return wipe('revoked'); $('#svBody', s).innerHTML = msgBox(errText(r)); return; }
      SV = r.servants || [];
      drawServants(s);
    });
  }
  function drawServants(s) {
    var box = $('#svBody', s);
    if (!box) return;
    box.innerHTML = '<button class="btn gold" id="svNew" style="margin-top:0">➕ خادم جديد</button>' +
      '<div class="res" style="margin-top:12px">' + SV.map(function (v) {
        return '<button class="row" data-sv="' + esc(v.id) + '"><span class="av" style="background:' + (v.suspended ? '#9AA3B5' : hue(v.role + v.id)) + '">' + esc(v.name.slice(0, 1)) + '</span>' +
          '<span class="tx"><b>' + esc(v.name) + (v.me ? ' (إنت)' : '') + '</b><small>' + esc(v.role + ' · ' + clsText(v.classes)) + ' · <span class="ltr">' + esc(v.phone) + '</span>' +
          (v.last ? ' · آخر دخول ' + esc(v.last) : '') + '</small></span>' +
          (v.suspended ? '<span class="flags"><em class="pend" style="background:#FDECEC;color:#B42318">موقوف</em></span>' : '') + '</button>';
      }).join('') + '</div>';
    $('#svNew', s).onclick = function () { svForm(s, null); };
    $$('[data-sv]', s).forEach(function (b) {
      b.onclick = function () { svForm(s, SV.filter(function (v) { return v.id === b.getAttribute('data-sv'); })[0]); };
    });
  }
  function svForm(s, v) {
    var isNew = !v;
    v = v || { name: '', phone: '', role: 'خادم', classes: [], pin: randPin(), suspended: false };
    var sel = {};
    (v.classes || []).forEach(function (c) { sel[c] = 1; });
    var classes = (S.data.classes || []).slice();
    (v.classes || []).forEach(function (c) { if (c !== '*' && classes.indexOf(c) < 0) classes.push(c); });
    var box = $('#svBody', s);
    box.innerHTML = '<button class="lnk" id="svBack">→ رجوع لقايمة الخدام</button><div class="card" style="margin-top:8px">' +
      '<h2>' + (isNew ? '➕ خادم جديد' : '✏️ ' + esc(v.name)) + '</h2>' +
      '<label class="f">الاسم</label><input class="t" id="svName" style="display:block;width:100%" value="' + esc(v.name) + '">' +
      '<label class="f">موبايله (بيدخل بيه)</label><input class="t ltr" id="svPhone" dir="ltr" inputmode="tel" style="display:block;width:100%" value="' + esc(v.phone) + '" placeholder="01xxxxxxxxx">' +
      '<label class="f">الصلاحية</label><select class="t" id="svRole">' + ['خادم', 'مشرف', 'أدمن'].map(function (r) {
        return '<option' + (v.role === r ? ' selected' : '') + '>' + r + '</option>';
      }).join('') + '</select>' +
      '<p class="muted" style="margin-top:4px">خادم = فصوله بس · مشرف = فصوله (أو كل الفصول) ويعدّل الأسماء · أدمن = كل حاجة + الخدام والاستيراد</p>' +
      '<label class="f">الفصول</label><div class="chips wrap" id="svCls">' +
      '<button class="chip' + (sel['*'] ? ' on' : '') + '" data-c="*">كل الفصول</button>' +
      classes.map(function (c) { return '<button class="chip' + (sel[c] ? ' on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>' +
      '<label class="f">الرقم السري (6 أرقام)</label><div style="display:flex;gap:8px"><input class="t pin" id="svPin" inputmode="numeric" maxlength="12" style="flex:1;letter-spacing:6px" value="' + esc(v.pin) + '">' +
      '<button class="btn ghost" type="button" id="svDice" style="width:auto;margin:0;padding:0 16px" title="رقم جديد">🎲</button></div>' +
      (isNew ? '' : '<label class="opt2"><input type="checkbox" id="svStop"' + (v.suspended ? ' checked' : '') + '> موقوف (بيخرج من التطبيق وبياناته تتمسح من موبايله)</label>') +
      (isNew ? '' : '<div class="tip">لو غيّرت رقمه السري أو وقّفته، هيخرج من التطبيق على موبايله أول ما يلقط نت، وأي حاجة كانت مستنية عنده مش هتتبعت.</div>') +
      '<button class="btn" id="svSave">' + (isNew ? 'إضافة الخادم' : 'حفظ') + '</button><div id="svMsg"></div></div>';
    $('#svBack', s).onclick = function () { drawServants(s); };
    $('#svDice', s).onclick = function () { $('#svPin', s).value = randPin(); };
    $$('#svCls [data-c]', s).forEach(function (b) {
      b.onclick = function () {
        var c = b.getAttribute('data-c');
        if (c === '*') { sel = sel['*'] ? {} : { '*': 1 }; }
        else { delete sel['*']; if (sel[c]) delete sel[c]; else sel[c] = 1; }
        $$('#svCls [data-c]', s).forEach(function (x) { x.classList.toggle('on', !!sel[x.getAttribute('data-c')]); });
      };
    });
    $('#svSave', s).onclick = function () {
      var btn = this;
      var body = {
        id: v.id || '', name: $('#svName', s).value.trim(), phone: normPhone($('#svPhone', s).value), role: $('#svRole', s).value,
        classes: Object.keys(sel), pin: toLatin($('#svPin', s).value.trim()), suspended: !!($('#svStop', s) && $('#svStop', s).checked)
      };
      if (!/^\d{6,12}$/.test(body.pin)) { $('#svMsg', s).innerHTML = msgBox('الرقم السري لازم 6 أرقام أو أكتر'); return; }
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> بيحفظ…';
      call('srv.save', { token: S.token, servant: body }).then(function (r) {
        btn.disabled = false;
        btn.textContent = isNew ? 'إضافة الخادم' : 'حفظ';
        if (!r.ok) { if (r.error === 'revoked') return wipe('revoked'); $('#svMsg', s).innerHTML = msgBox(errText(r)); return; }
        var x = r.servant, i = SV.findIndex(function (y) { return y.id === x.id; });
        x.me = x.id === S.me.id;
        x.last = i >= 0 ? SV[i].last : '';
        if (i >= 0) SV[i] = x; else SV.push(x);
        svDone(s, x, isNew || x.pin !== v.pin);
        if (x.me) sync();
      });
    };
  }
  function svDone(s, x, showPin) {
    var link = location.origin + location.pathname;
    var msg = 'أهلاً يا ' + x.name + ' 👋\nده تطبيق الخدام: ' + link + '\nادخل بموبايلك ' + x.phone + ' والرقم السري: ' + x.pin +
      '\nوبعد ما تدخل حطه على الشاشة الرئيسية عشان يشتغل من غير نت.';
    $('#svBody', s).innerHTML = '<div class="card"><h2>اتحفظ ✓</h2><p><b>' + esc(x.name) + '</b> — ' + esc(x.role + ' · ' + clsText(x.classes)) + (x.suspended ? ' — موقوف' : '') + '</p>' +
      (showPin && !x.suspended ? '<div class="tip">الرقم السري: <b class="ltr" style="font-size:20px;letter-spacing:4px">' + esc(x.pin) + '</b><br>ابعتهوله في رسالة خاصة.</div>' +
        (waLink(x.phone) ? '<a class="btn" style="text-decoration:none;background:#1FA855" target="_blank" rel="noopener" href="' + esc(waLink(x.phone) + '?text=' + encodeURIComponent(msg)) + '">💬 ابعتله اللينك والرقم على واتساب</a>' : '') +
        '<button class="btn ghost" id="svCopy">📋 نسخ الرسالة</button>' : '') +
      '<button class="btn ghost" id="svList">رجوع لقايمة الخدام</button></div>';
    if ($('#svCopy', s)) $('#svCopy', s).onclick = function () {
      try { navigator.clipboard.writeText(msg).then(function () { toast('اتنسخت ✓'); }); } catch (e) { toast('مقدرتش أنسخ'); }
    };
    $('#svList', s).onclick = function () { drawServants(s); };
  }
  function mapsUrl(d) {
    var loc = toLatin(d.location || '').trim();
    if (/^https:\/\//.test(loc)) return loc;
    if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(loc)) return 'https://www.google.com/maps/search/?api=1&query=' + loc.replace(/\s/g, '');
    if (d.address) return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address);
    return '';
  }

  /* ═════════ كارت الشماس ═════════ */
  function closeSheet() { $$('.sheet').forEach(function (s) { s.remove(); }); }
  function openSheet(html) {
    closeSheet();
    var s = document.createElement('div');
    s.className = 'sheet';
    s.innerHTML = '<div class="pane">' + html + '</div>';
    s.addEventListener('click', function (e) { if (e.target === s || e.target.closest('.x')) closeSheet(); });
    document.body.appendChild(s);
    return s;
  }

  function phoneRow(icon, label, p) {
    if (!p) return '<div class="kv"><span class="ic">' + icon + '</span><span class="v"><small>' + label + '</small><b class="miss">ناقص</b></span></div>';
    var wa = waLink(p);
    return '<div class="kv"><span class="ic">' + icon + '</span><span class="v"><small>' + label + (phoneOk(p) ? '' : ' — ⚠️ شكله غلط') + '</small>' +
      '<b class="ltr">' + esc(p) + '</b></span><span class="act"><a href="tel:' + esc(p) + '" aria-label="اتصال">📞</a>' +
      (wa ? '<a class="wa" href="' + esc(wa) + '" target="_blank" rel="noopener" aria-label="واتساب">💬</a>' : '') + '</span></div>';
  }

  function sibName(id) {
    var d = S._byId[id];
    if (d) return { id: id, name: d.name, cls: d.cls, mine: true };
    var o = S._others[id];
    return o ? { id: id, name: o.name, cls: o.cls, mine: false } : null;
  }

  function openCard(id) {
    var d = S._byId[id];
    if (!d) return;
    var a = age(d.birth);
    var sure = (d.sib || []).map(sibName).filter(Boolean);
    var maybe = (d.sib2 || []).filter(function (x) { return !S.dismissed[d.id + '|' + x]; }).map(sibName).filter(Boolean);
    var sibLine = sure.length + ' في الخدمة' + (d.sibOut !== '' && d.sibOut != null ? ' + ' + d.sibOut + ' بره' : '');
    var html = '<div class="phead"><button class="x" aria-label="قفل">✕</button><h3>' + esc(d.name) + '</h3>' +
      '<div class="tags"><span class="ltr">' + esc(d._tmp ? 'جديد — لسه من غير كود' : d.id) + '</span><span>' + esc(d.cls || 'من غير فصل') + '</span>' +
      (a !== '' ? '<span>' + a + ' سنة</span>' : '') + (d._pend ? '<span>⏳ فيه تعديل مستني يتبعت</span>' : '') + '</div></div>' +
      '<div class="pbody">' +
      '<div class="card stats"><div><b>' + esc(d.pts || 0) + '</b><small>نقط السنة</small></div>' +
      '<div><b>' + esc(d.att || 0) + (d.sv ? '<small style="display:inline;font-size:13px"> من ' + d.sv + '</small>' : '') + '</b><small>مرات الحضور</small></div>' +
      '<div><b style="font-size:16px;padding:4px 0">' + esc(d.last ? showDate(d.last) : '—') + '</b><small>آخر حضور</small></div></div>' +
      (d.miss >= 2 ? '<div class="msg err" style="margin:0 0 12px">⚠️ غايب آخر ' + d.miss + ' خدمات — محتاج افتقاد</div>' : '') +
      '<div class="card">' +
      phoneRow('📱', 'التليفون', d.phone) + phoneRow('👨', 'تليفون الأب', d.fatherPhone) + phoneRow('👩', 'تليفون الأم', d.motherPhone) +
      '<div class="kv"><span class="ic">🎂</span><span class="v"><small>تاريخ الميلاد</small>' +
      (d.birth ? '<b>' + esc(showDate(d.birth)) + (a !== '' ? ' — ' + a + ' سنة' : '') + '</b>' : '<b class="miss">ناقص</b>') + '</span></div>' +
      '<div class="kv"><span class="ic">🏠</span><span class="v"><small>العنوان</small>' +
      (d.address ? '<b>' + esc(d.address) + '</b>' : d.location ? '<b>📍 متحدد على الخريطة</b>' : '<b class="miss">ناقص</b>') + '</span>' +
      (mapsUrl(d) ? '<span class="act"><a class="gmap" href="' + esc(mapsUrl(d)) + '" target="_blank" rel="noopener" aria-label="افتح في خرائط جوجل">🗺️</a></span>' : '') + '</div>' +
      '<div class="kv"><span class="ic">👨‍👩‍👦</span><span class="v"><small>الإخوات</small><b>' + esc(sibLine) + '</b>' +
      (sure.length ? '<div class="sib">' + sure.map(function (s) {
        return s.mine ? '<button data-go="' + esc(s.id) + '">' + esc(s.name) + ' — ' + esc(s.cls) + '</button>'
          : '<span>' + esc(s.name) + ' — ' + esc(s.cls) + '</span>';
      }).join('') + '</div>' : '') +
      maybe.map(function (s) {
        return '<div class="maybe">ممكن يكون أخوه: <b>' + esc(s.name) + '</b> (' + esc(s.cls) + ')' +
          '<button class="y" data-yes="' + esc(s.id) + '">أيوه</button><button class="n" data-no="' + esc(s.id) + '">لأ</button></div>';
      }).join('') + '</span></div>' +
      (d.notes ? '<div class="kv"><span class="ic">📝</span><span class="v"><small>ملاحظات</small><b>' + esc(d.notes) + '</b></span></div>' : '') +
      ((d.aliases || []).length ? '<div class="kv"><span class="ic">🏷️</span><span class="v"><small>أسماء تانية</small><b>' + esc(d.aliases.join('، ')) + '</b></span></div>' : '') +
      '</div>' +
      '<button class="btn" id="edit">✏️ تعديل البيانات</button>' +
      (d.updated ? '<p class="muted" style="text-align:center;margin-top:8px">آخر تعديل: ' + esc(d.updated) + '</p>' : '') +
      '</div>';
    var s = openSheet(html);
    $('#edit', s).onclick = function () { openEdit(d.id); };
    $$('[data-go]', s).forEach(function (b) { b.onclick = function () { openCard(b.getAttribute('data-go')); }; });
    $$('[data-yes]', s).forEach(function (b) {
      b.onclick = function () {
        var other = b.getAttribute('data-yes');
        S.queue.push({ type: 'link', uid: uid(), t: Date.now(), a: d.id, b: other });
        prep();
        save().then(function () { openCard(d.id); refresh(); sync(); });
        toast('اتسجلوا إخوات ✓');
      };
    });
    $$('[data-no]', s).forEach(function (b) {
      b.onclick = function () {
        S.dismissed[d.id + '|' + b.getAttribute('data-no')] = 1;
        save().then(function () { openCard(d.id); });
      };
    });
  }

  /* ── التعديل ── */
  var FIELDS = [
    ['name', 'الاسم', 'text'], ['cls', 'الفصل', 'cls'], ['phone', 'التليفون', 'tel'], ['fatherPhone', 'تليفون الأب', 'tel'],
    ['motherPhone', 'تليفون الأم', 'tel'], ['birth', 'تاريخ الميلاد', 'date'], ['sibOut', 'عدد الإخوات بره الخدمة', 'num'],
    ['address', 'العنوان', 'area'], ['location', 'اللوكيشن على الخريطة (لينك من جوجل مابس)', 'loc'],
    ['aliases', 'أسماء تانية بيتعرف بيها (افصل بـ ، )', 'text'], ['notes', 'ملاحظات', 'area']
  ];
  var NEW_FIELDS = ['name', 'cls', 'phone', 'fatherPhone', 'motherPhone', 'birth', 'address', 'location', 'notes'];
  function myClasses() {
    var all = S.data.classes || [];
    if (S.me.all) return all.slice();
    var out = (S.me.classes || []).slice();
    all.forEach(function (c) { if (out.indexOf(c) < 0 && (S.me.classes || []).some(function (x) { return norm(x) === norm(c); })) out.push(c); });
    return out;
  }
  /** مخدوم جديد: أي خادم يقدر يضيف لفصوله، حتى من غير نت */
  function openNew(name) {
    var cls = myClasses();
    if (!cls.length && !S.me.all) return toast('مفيش فصل متحدد ليك — كلّم الأدمن', 3500);
    openEdit(null, { name: name || '', cls: UI.cls && cls.indexOf(UI.cls) >= 0 ? UI.cls : cls[0] || '' });
  }
  function openEdit(id, blank) {
    var isNew = !!blank, d = isNew ? blank : S._byId[id];
    if (!d) return;
    var addQ = d._tmp ? S.queue.filter(function (q) { return q.type === 'add' && q.tmp === d.id; })[0] : null;
    var can = isNew || addQ ? NEW_FIELDS : S.me.edit || [];
    var html = '<div class="phead"><button class="x" aria-label="قفل">✕</button><h3>' + (isNew ? '➕ مخدوم جديد' : '✏️ ' + esc(d.name)) + '</h3></div><div class="pbody"><div class="card">' +
      FIELDS.filter(function (f) { return can.indexOf(f[0]) >= 0; }).map(function (f) {
        var v = f[0] === 'aliases' ? (d.aliases || []).join('، ') : (d[f[0]] == null ? '' : d[f[0]]);
        var inp;
        if (f[2] === 'area') inp = '<textarea class="t" data-f="' + f[0] + '"' + (f[0] === 'address' ? ' rows="2" style="min-height:58px"' : '') + '>' + esc(v) + '</textarea>';
        else if (f[2] === 'loc') {
          inp = '<input class="t ltr" style="display:block;width:100%" dir="ltr" data-f="location" value="' + esc(v) + '" placeholder="https://maps.app.goo.gl/…">' +
            '<button class="btn ghost" type="button" id="here" style="margin-top:8px">📍 استخدم مكاني دلوقتي (لو إنت عند البيت)</button>';
        }
        else if (f[2] === 'cls' && (isNew || addQ) && !myClasses().length) {
          inp = '<input class="t" style="display:block;width:100%" data-f="cls" placeholder="اسم الفصل" value="' + esc(v) + '">';
        }
        else if (f[2] === 'cls') {
          var opts = isNew || addQ ? myClasses() : (S.data.classes || []);
          inp = '<select class="t" data-f="cls">' + opts.concat(d.cls && opts.indexOf(d.cls) < 0 ? [d.cls] : [])
            .map(function (c) { return '<option' + (c === d.cls ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>';
        } else {
          var type = f[2] === 'tel' ? 'tel' : f[2] === 'date' ? 'date' : f[2] === 'num' ? 'number' : 'text';
          inp = '<input class="t' + (f[2] === 'tel' ? ' ltr' : '') + '" style="display:block;width:100%" data-f="' + f[0] + '" type="' + type + '"' +
            (f[2] === 'num' ? ' min="0" max="30" inputmode="numeric"' : '') + (f[2] === 'tel' ? ' dir="ltr" inputmode="tel" placeholder="01xxxxxxxxx"' : '') +
            ' value="' + esc(v) + '">';
        }
        return '<label class="f">' + esc(f[1]) + '</label>' + inp + (f[2] === 'tel' ? '<div class="muted" data-w="' + f[0] + '"></div>' : '');
      }).join('') +
      '<button class="btn' + (isNew ? ' gold' : '') + '" id="saveEdit">' + (isNew ? '➕ ضيف للفصل' : 'حفظ') + '</button><div id="emsg"></div>' +
      '<p class="muted" style="margin-top:10px">بيتحفظ على موبايلك على طول، ويتبعت للشيت أول ما يبقى فيه نت.</p></div></div>';
    var s = openSheet(html);
    $$('input[type=tel]', s).forEach(function (inp) {
      var w = $('[data-w="' + inp.getAttribute('data-f') + '"]', s);
      var chk = function () { var p = normPhone(inp.value); w.textContent = p && !phoneOk(p) ? '⚠️ الرقم ده شكله ناقص أو غلط (' + p.length + ' رقم)' : ''; };
      inp.oninput = chk;
      chk();
    });
    if ($('#here', s)) {
      $('#here', s).onclick = function () {
        var b = this;
        if (!navigator.geolocation) return toast('الموبايل ده مش بيدّي المكان');
        b.disabled = true;
        b.innerHTML = '<span class="ghost"><span class="spinner"></span></span> بيحدد المكان…';
        navigator.geolocation.getCurrentPosition(function (p) {
          $('[data-f="location"]', s).value = p.coords.latitude.toFixed(6) + ',' + p.coords.longitude.toFixed(6);
          b.disabled = false;
          b.textContent = '✓ اتحدد (دقته حوالي ' + Math.round(p.coords.accuracy) + ' متر)';
        }, function () {
          b.disabled = false;
          b.textContent = '📍 استخدم مكاني دلوقتي (لو إنت عند البيت)';
          toast('مقدرتش أحدد المكان — اسمح للموقع بالـ Location وجرّب تاني', 3500);
        }, { enableHighAccuracy: true, timeout: 20000 });
      };
    }
    if (isNew) { var nm = $('[data-f="name"]', s); setTimeout(function () { var a = document.activeElement; if (!a || !a.closest || !a.closest('.sheet [data-f]')) nm.focus(); }, 60); }
    $('#saveEdit', s).onclick = function () {
      if (isNew || addQ) return saveNew();
      var changes = [];
      $$('[data-f]', s).forEach(function (inp) {
        var f = inp.getAttribute('data-f'), v = inp.value.trim(), old;
        if (f === 'aliases') {
          old = (d.aliases || []).join('، ');
          if (v.replace(/\s+/g, ' ') === old) return;
          changes.push({ f: f, v: v.split(/[،,;؛]/).map(function (x) { return x.trim(); }).filter(Boolean) });
          return;
        }
        if (/Phone$|^phone$/.test(f)) v = normPhone(v);
        if (f === 'sibOut') v = v === '' ? '' : Math.max(0, Math.min(30, Math.round(Number(toLatin(v)) || 0)));
        if (f === 'name') { v = v.replace(/\s+/g, ' '); if (v.replace(/\s/g, '').length < 2) return; }
        if (f === 'location' && v && !/^https:\/\//.test(v) && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(toLatin(v))) {
          toast('اللوكيشن لازم يكون لينك من جوجل مابس أو «مكاني دلوقتي»', 3500);
          return;
        }
        old = d[f] == null ? '' : d[f];
        if (String(v) !== String(old)) changes.push({ f: f, v: v });
      });
      if (!changes.length) { closeSheet(); openCard(d.id); return; }
      var t = Date.now();
      changes.forEach(function (c) {
        S.queue.push({ type: 'edit', uid: uid(), t: t, id: d.id, field: c.f, value: c.f === 'aliases' ? c.v.join('، ') : c.v });
      });
      prep();
      save().then(function () {
        openCard(d.id);
        refresh();
        toast(navigator.onLine ? 'اتحفظ ✓' : 'اتحفظ على الموبايل — هيتبعت أول ما يبقى فيه نت');
        sync();
      });
    };
    function saveNew() {
      var v = {};
      $$('[data-f]', s).forEach(function (inp) { v[inp.getAttribute('data-f')] = inp.value.trim(); });
      v.name = (v.name || '').replace(/\s+/g, ' ');
      if (v.name.replace(/\s/g, '').length < 2) { toast('اكتب اسم المخدوم'); return $('[data-f="name"]', s).focus(); }
      if (!v.cls) return toast('اختار الفصل');
      ['phone', 'fatherPhone', 'motherPhone'].forEach(function (f) { v[f] = normPhone(v[f] || ''); });
      if (v.location && !/^https:\/\//.test(v.location) && !/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(toLatin(v.location))) {
        return toast('اللوكيشن لازم يكون لينك من جوجل مابس أو «مكاني دلوقتي»', 3500);
      }
      var key = norm(v.cls) + '|' + norm(v.name);
      var same = S.data.deacons.filter(function (x) { return x.id !== d.id && norm(x.cls) + '|' + norm(x.name) === key; })[0];
      if (same) {
        toast('«' + same.name + '» موجود في ' + same.cls + ' خلاص', 3500);
        closeSheet(); openCard(same.id); return;
      }
      var tmp;
      if (addQ) { addQ.d = v; tmp = addQ.tmp; }
      else {
        var u = uid();
        tmp = 'N-' + u;
        S.queue.push({ type: 'add', uid: u, t: Date.now(), tmp: tmp, d: v });
      }
      prep();
      save().then(function () {
        closeSheet();
        openCard(tmp);
        refresh();
        toast(navigator.onLine ? 'اتضاف ✓ — هياخد كود أول ما يتبعت' : 'اتضاف على الموبايل — هيتبعت وياخد كود أول ما يبقى فيه نت', 3500);
        sync();
      });
    }
  }

  /* ═════════ استيراد كشف (الأدمن) ═════════ */
  var COLS = [
    ['fatherPhone', 'تليفون الأب', ['تليفون الاب', 'موبايل الاب', 'رقم الاب', 'ت الاب', 'تلفون الاب', 'واتس الاب', 'الاب', 'ولي الامر',
      'تليفون ولي الامر', 'رقم ولي الامر', 'father', 'father phone', 'father mobile', 'dad']],
    ['motherPhone', 'تليفون الأم', ['تليفون الام', 'موبايل الام', 'رقم الام', 'ت الام', 'تلفون الام', 'واتس الام', 'الام', 'mother',
      'mother phone', 'mother mobile', 'mom']],
    ['birth', 'تاريخ الميلاد', ['تاريخ الميلاد', 'الميلاد', 'تاريخ ميلاد', 'يوم الميلاد', 'birthday', 'birth date', 'date of birth', 'dob', 'birthdate']],
    ['sibOut', 'إخوات بره الخدمة', ['عدد الاخوات', 'الاخوات', 'عدد الاخوه', 'اخوات', 'الاخوه', 'siblings']],
    ['cls', 'الفصل', ['الفصل', 'فصل', 'السنه', 'السنه الدراسيه', 'المرحله', 'الصف', 'class', 'grade']],
    ['notes', 'ملاحظات', ['ملاحظات', 'ملاحظه', 'notes', 'note']],
    ['location', 'اللوكيشن', ['اللوكيشن', 'لوكيشن', 'الموقع', 'لينك الموقع', 'location', 'maps', 'google maps', 'map']],
    ['address', 'العنوان', ['العنوان', 'عنوان', 'السكن', 'محل السكن', 'عنوان السكن', 'address', 'home address', 'street']],
    ['aliases', 'أسماء تانية', ['اسم الدلع', 'الشهره', 'اسم الشهره', 'الدلع', 'nickname', 'nick name']],
    ['nameMore', 'باقي الاسم', ['middle name', 'last name', 'family name', 'surname', 'اسم الاب', 'اسم الجد', 'اسم العيله', 'اللقب']],
    ['name', 'الاسم', ['الاسم', 'اسم', 'اسم المخدوم', 'اسم الشماس', 'الاسم رباعي', 'الاسم ثلاثي', 'الاسم الثلاثي', 'الاسم الرباعي',
      'الاسم بالكامل', 'الاسم كامل', 'name', 'full name', 'first name', 'given name', 'display name']],
    ['phone', 'التليفون', ['التليفون', 'تليفون', 'رقم التليفون', 'الموبايل', 'موبايل', 'رقم الموبايل', 'تلفون', 'رقمه', 'تليفونه', 'واتساب',
      'واتس', 'رقم الواتس', 'mobile', 'mobile phone', 'phone', 'primary phone', 'cell', 'cell phone', 'whatsapp', 'home phone', 'other phone']]
  ];
  var COL_LABEL = {};
  COLS.forEach(function (c) { COL_LABEL[c[0]] = c[1]; });
  var PHONE_F = { phone: 1, fatherPhone: 1, motherPhone: 1 };

  function guessCol(header, vals) {
    var h = norm(header), f = '', i, j;
    if (!h) return '';
    for (i = 0; i < COLS.length && !f; i++) if (COLS[i][2].indexOf(h) >= 0) f = COLS[i][0];
    for (i = 0; i < COLS.length && !f; i++) {
      for (j = 0; j < COLS[i][2].length; j++) {
        var s = COLS[i][2][j];
        if (s.length >= 3 && (' ' + h + ' ').indexOf(' ' + s + ' ') >= 0) { f = COLS[i][0]; break; }
      }
    }
    var filled = vals.filter(function (v) { return String(v).trim() !== ''; });
    var phoneLike = filled.filter(function (v) { return toLatin(v).replace(/\D/g, '').length >= 8; }).length;
    if (PHONE_F[f] && filled.length && phoneLike / filled.length < 0.5) f = /اسم/.test(h) ? 'nameMore' : '';
    return f;
  }
  function looksLikeName(vals) {
    var filled = vals.map(function (v) { return String(v).trim(); }).filter(Boolean);
    if (!filled.length) return false;
    var digit = filled.filter(function (v) { return /\d/.test(toLatin(v)); }).length;
    var distinct = {};
    filled.forEach(function (v) { distinct[v] = 1; });
    return digit / filled.length < 0.2 && (filled.length < 4 || Object.keys(distinct).length / filled.length > 0.3);
  }

  var IMP = null;
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    return new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = XLSX_URL;
      sc.onload = res;
      sc.onerror = function () { rej(new Error('net')); };
      document.head.appendChild(sc);
    });
  }

  function openImport() {
    if (!navigator.onLine) return toast('الاستيراد محتاج نت');
    IMP = { step: 'file' };
    var s = openSheet('<div class="phead"><button class="x" aria-label="قفل">✕</button><h3>📥 استيراد كشف</h3></div><div class="pbody" id="impBody"></div>');
    drawImport(s);
  }

  function drawImport(s) {
    s = s || $('.sheet');
    var box = $('#impBody', s);
    if (!box) return;
    if (IMP.step === 'file') {
      box.innerHTML = '<div class="card"><p>اختار ملف Excel (xlsx / xls) أو CSV. مش لازم الأعمدة تبقى بترتيب معيّن — البرنامج بيعرفها من اسمها.</p>' +
        '<input type="file" id="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" class="t" style="margin-top:10px">' +
        '<div id="fmsg"></div></div>';
      $('#file', s).onchange = function () {
        var file = this.files[0];
        if (!file) return;
        $('#fmsg', s).innerHTML = msgBox('بيقرا الملف…', 'info');
        loadXLSX().then(function () { return file.arrayBuffer(); }).then(function (buf) {
          var wb = XLSX.read(buf, { type: 'array', cellDates: true });
          IMP.wb = wb;
          IMP.file = file.name;
          IMP.sheet = wb.SheetNames.filter(function (n) { return (wb.Sheets[n]['!ref'] || '') !== ''; })[0] || wb.SheetNames[0];
          readSheet();
          drawImport(s);
        }).catch(function (e) {
          $('#fmsg', s).innerHTML = msgBox(e && e.message === 'net' ? 'محتاج نت عشان يقرا ملفات Excel' : 'مقدرتش أقرا الملف ده');
        });
      };
      return;
    }
    if (IMP.step === 'done') {
      box.innerHTML = '<div class="card"><h2>تمام ✓</h2><p>' + esc(IMP.result) + '</p><button class="btn" id="impClose">قفل</button></div>';
      $('#impClose', s).onclick = closeSheet;
      return;
    }
    // mapping + preview
    var classes = S.data.classes || [];
    var cols = IMP.cols;
    var opts = [['', '— تجاهل —']].concat(COLS.map(function (c) { return [c[0], c[1]]; }));
    var hasCls = cols.some(function (c) { return c.f === 'cls'; });
    buildPreview();
    var P = IMP.preview, cnt = { 'new': 0, upd: 0, skip: 0 }, bad = 0;
    P.forEach(function (p) { cnt[p.act === 'new' ? 'new' : p.act === 'skip' ? 'skip' : 'upd']++; if (p.badPhone) bad++; });
    box.innerHTML = '<div class="card"><h2>' + esc(IMP.file) + '</h2>' +
      (IMP.wb.SheetNames.length > 1 ? '<label class="f">الشيت</label><select class="t" id="sheetSel">' + IMP.wb.SheetNames.map(function (n) {
        return '<option' + (n === IMP.sheet ? ' selected' : '') + '>' + esc(n) + '</option>';
      }).join('') + '</select>' : '<p class="muted">الشيت: ' + esc(IMP.sheet) + '</p>') +
      '<label class="f">الأعمدة اللي لقيتها</label><table class="map">' + cols.map(function (c, i) {
        return '<tr><td>' + esc(c.h || 'عمود ' + (c.i + 1)) + '<small>' + esc(c.sample) + '</small>' + (c.note ? '<small class="note">' + esc(c.note) + '</small>' : '') + '</td>' +
          '<td><select data-col="' + i + '">' + opts.map(function (o) {
            return '<option value="' + o[0] + '"' + (o[0] === c.f ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
          }).join('') + '</select></td></tr>';
      }).join('') + '</table>' +
      (hasCls ? '<p class="muted" style="margin-top:8px">الفصل هيتاخد من عمود الفصل في الملف.</p>' :
        '<label class="f">الكشف ده لأنهي فصل؟</label><select class="t" id="clsSel"><option value="">— اختار —</option>' +
        classes.map(function (c) { return '<option' + (c === IMP.cls ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
        '<option value="__new"' + (IMP.cls && classes.indexOf(IMP.cls) < 0 ? ' selected' : '') + '>➕ فصل جديد…</option></select>' +
        '<input class="t' + (IMP.cls && classes.indexOf(IMP.cls) < 0 ? '' : ' hidden') + '" id="clsNew" style="display:block;width:100%;margin-top:8px" placeholder="اسم الفصل" value="' + esc(IMP.cls && classes.indexOf(IMP.cls) < 0 ? IMP.cls : '') + '">') +
      '</div>' +
      '<div class="card"><h2>المراجعة</h2><div class="sum"><span>✅ جديد ' + cnt['new'] + '</span><span>🔁 هيتكمّل الناقص ' + cnt.upd + '</span>' +
      '<span>⏭️ متخطّي ' + cnt.skip + '</span>' + (bad ? '<span style="color:var(--bad)">⚠️ أرقام محتاجة مراجعة ' + bad + '</span>' : '') + '</div>' +
      '<div class="prev">' + P.map(function (p, i) {
        var o = '<option value="new"' + (p.act === 'new' ? ' selected' : '') + '>جديد</option>' +
          (p.cand ? '<option value="' + esc(p.cand.id) + '"' + (p.act === p.cand.id ? ' selected' : '') + '>كمّل بيانات ' + esc(p.cand.name.split(' ').slice(0, 2).join(' ')) + '</option>' : '') +
          '<option value="skip"' + (p.act === 'skip' ? ' selected' : '') + '>متضافش</option>';
        var bits = [];
        if (p.row.phone) bits.push('<span class="ltr">' + esc(p.row.phone) + '</span>');
        if (p.row.fatherPhone) bits.push('أب <span class="ltr">' + esc(p.row.fatherPhone) + '</span>');
        if (p.row.motherPhone) bits.push('أم <span class="ltr">' + esc(p.row.motherPhone) + '</span>');
        if (p.row.birth) bits.push('🎂 ' + esc(showDate(p.row.birth)));
        if (p.row.address) bits.push('🏠 ' + esc(p.row.address.slice(0, 40)));
        return '<div class="prow"><div class="l1"><b>' + esc(p.row.name) + '</b><select data-row="' + i + '">' + o + '</select></div>' +
          '<div class="l2">' + (bits.join(' · ') || 'مفيش بيانات تانية') + '</div>' +
          (p.badPhone ? '<div class="l2 warn">⚠️ ' + esc(p.badPhone) + '</div>' : '') +
          (p.info ? '<div class="l2 info">' + esc(p.info) + '</div>' : '') + '</div>';
      }).join('') + '</div>' +
      '<button class="btn gold" id="doImp"' + (IMP.busy ? ' disabled' : '') + '>' +
      (IMP.busy ? '<span class="spinner"></span> بيستورد…' : 'استورد (' + (cnt['new'] + cnt.upd) + ')') + '</button><div id="imsg"></div></div>';

    if ($('#sheetSel', s)) $('#sheetSel', s).onchange = function () { IMP.sheet = this.value; readSheet(); drawImport(s); };
    $$('[data-col]', s).forEach(function (sel) {
      sel.onchange = function () { IMP.cols[Number(sel.getAttribute('data-col'))].f = sel.value; IMP.acts = {}; drawImport(s); };
    });
    if ($('#clsSel', s)) {
      $('#clsSel', s).onchange = function () {
        if (this.value === '__new') { IMP.cls = ''; $('#clsNew', s).classList.remove('hidden'); $('#clsNew', s).focus(); return; }
        IMP.cls = this.value; IMP.acts = {}; drawImport(s);
      };
      $('#clsNew', s).onchange = function () { IMP.cls = this.value.trim(); IMP.acts = {}; drawImport(s); };
    }
    $$('[data-row]', s).forEach(function (sel) {
      sel.onchange = function () { IMP.acts[IMP.preview[Number(sel.getAttribute('data-row'))].key] = sel.value; drawImport(s); };
    });
    $('#doImp', s).onclick = function () { doImport(s); };
  }

  function readSheet() {
    var ws = IMP.wb.Sheets[IMP.sheet];
    var rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    // صف العناوين = أكتر صف فيه عناوين معروفة (في أول 10 صفوف)
    var best = -1, bestN = 0;
    for (var i = 0; i < Math.min(10, rows.length); i++) {
      var n = rows[i].filter(function (h) { return guessCol(h, []) !== ''; }).length;
      if (n > bestN) { bestN = n; best = i; }
    }
    if (best < 0) best = rows.findIndex(function (r) { return r.filter(function (v) { return String(v).trim(); }).length >= 2; });
    if (best < 0) best = 0;
    var head = rows[best] || [], body = rows.slice(best + 1).filter(function (r) { return r.some(function (v) { return String(v).trim() !== ''; }); });
    var width = Math.max(head.length, body.reduce(function (m, r) { return Math.max(m, r.length); }, 0));
    var cols = [];
    var nameSeen = false;
    for (var c = 0; c < width; c++) {
      var vals = body.map(function (r) { return r[c] == null ? '' : r[c]; });
      if (!vals.some(function (v) { return String(v).trim() !== ''; })) continue;
      var f = guessCol(head[c], vals), note = '';
      if (f === 'name') { if (nameSeen) f = 'nameMore'; nameSeen = true; }
      if (f === 'nameMore' && !looksLikeName(vals)) { f = ''; note = 'شكله مش جزء من الاسم (فيه أرقام أو متكرر)'; }
      var sample = vals.filter(function (v) { return String(v).trim() !== ''; }).slice(0, 2)
        .map(function (v) { return v instanceof Date ? showDate(parseBirth(v)) : String(v); }).join(' · ');
      cols.push({ i: c, h: String(head[c] == null ? '' : head[c]).trim(), f: f, sample: sample, note: note });
    }
    IMP.rows = body;
    IMP.cols = cols;
    IMP.acts = {};
    IMP.step = 'map';
    if (!cols.some(function (x) { return x.f === 'name'; })) {
      var firstText = cols.find(function (x) { return looksLikeName(body.map(function (r) { return r[x.i]; })); });
      if (firstText) firstText.f = 'name';
    }
  }

  function buildPreview() {
    var byCol = {};
    IMP.cols.forEach(function (c) { if (c.f) (byCol[c.f] || (byCol[c.f] = [])).push(c.i); });
    var first = function (r, f) {
      var list = byCol[f] || [];
      for (var k = 0; k < list.length; k++) { var v = r[list[k]]; if (v !== '' && v != null && String(v).trim() !== '') return v; }
      return '';
    };
    var existing = S.data.deacons;
    var seen = {}, out = [];
    IMP.rows.forEach(function (r, idx) {
      var parts = (byCol.name || []).concat(byCol.nameMore || []).sort(function (a, b) { return a - b; })
        .map(function (c) { return String(r[c] == null ? '' : r[c]).trim(); }).filter(Boolean);
      var name = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (name.replace(/\s/g, '').length < 2) return;
      var row = {
        name: name,
        cls: String(first(r, 'cls') || IMP.cls || '').trim(),
        phone: normPhone(first(r, 'phone')),
        fatherPhone: normPhone(first(r, 'fatherPhone')),
        motherPhone: normPhone(first(r, 'motherPhone')),
        birth: parseBirth(first(r, 'birth')),
        sibOut: (function (v) { v = toLatin(v).replace(/\D/g, ''); return v === '' ? '' : Math.min(30, Number(v)); })(first(r, 'sibOut')),
        notes: String(first(r, 'notes') || '').trim(),
        address: String(first(r, 'address') || '').replace(/\s+/g, ' ').trim(),
        location: String(first(r, 'location') || '').trim(),
        aliases: String(first(r, 'aliases') || '').trim()
      };
      var badList = ['phone', 'fatherPhone', 'motherPhone'].filter(function (f) { return row[f] && !phoneOk(row[f]); })
        .map(function (f) { return COL_LABEL[f] + ' ' + row[f] + ' (' + row[f].length + ' رقم)'; });
      var nn = norm(name), key = idx + '|' + nn;
      var p = { key: key, row: row, act: 'new', cand: null, info: '', badPhone: badList.length ? 'شكله غلط: ' + badList.join('، ') : '' };
      if (seen[nn]) { p.act = 'skip'; p.info = 'مكرر في الملف'; }
      else {
        seen[nn] = true;
        var best = null, bestSc = 0, same = null;
        existing.forEach(function (d) {
          var sc = 0;
          (d._keys || []).forEach(function (k) { sc = Math.max(sc, nameScore(nn, k)); });
          var ph = row.phone && phoneOk(row.phone) && [d.phone, d.fatherPhone, d.motherPhone].indexOf(row.phone) >= 0;
          if (ph && sc >= 0.75) sc = Math.max(sc, 0.97);
          if (sc > bestSc) { bestSc = sc; best = d; }
          if (norm(d.name) === nn && norm(d.cls) === norm(row.cls)) same = d;
        });
        if (same) { p.cand = same; p.act = same.id; p.info = 'موجود في الكشف — هيتكمّل الناقص بس'; }
        else if (best && bestSc >= 0.9) {
          p.cand = best;
          if (norm(best.cls) === norm(row.cls)) { p.act = best.id; p.info = 'شكله نفس «' + best.name + '» — هيتكمّل الناقص بس'; }
          else p.info = 'فيه «' + best.name + '» في ' + (best.cls || 'من غير فصل') + ' — لو هو نفسه اختار «كمّل بيانات»';
        }
      }
      if (IMP.acts[key]) p.act = IMP.acts[key];
      out.push(p);
    });
    IMP.preview = out;
  }

  function doImport(s) {
    var needCls = !IMP.cols.some(function (c) { return c.f === 'cls'; });
    if (needCls && !IMP.cls) { $('#imsg', s).innerHTML = msgBox('اختار الفصل الأول'); return; }
    if (!IMP.cols.some(function (c) { return c.f === 'name'; })) { $('#imsg', s).innerHTML = msgBox('لازم عمود يبقى «الاسم»'); return; }
    var rows = IMP.preview.filter(function (p) { return p.act !== 'skip'; }).map(function (p) {
      var r = Object.assign({}, p.row);
      if (p.act !== 'new') r.update = p.act;
      return r;
    });
    if (!rows.length) { $('#imsg', s).innerHTML = msgBox('مفيش حاجة تتستورد'); return; }
    IMP.busy = true;
    IMP.batch = IMP.batch || uid();
    drawImport(s);
    call('import', { token: S.token, batch: IMP.batch, rows: rows }).then(function (r) {
      IMP.busy = false;
      if (!r.ok) {
        if (r.error === 'revoked') return wipe('revoked');
        drawImport(s);
        $('#imsg', s).innerHTML = msgBox(errText(r));
        return;
      }
      IMP.step = 'done';
      IMP.result = 'اتضاف ' + r.added + ' شماس جديد' + (r.updated ? '، واتكمّلت بيانات ' + r.updated : '') +
        (r.dup ? '، و' + r.dup + ' كانوا موجودين بنفس الاسم في نفس الفصل' : '') + '.';
      drawImport(s);
      sync(true);
    });
  }

  /* ═════════ القفل التلقائي + المزامنة الدورية ═════════ */
  var lastAct = Date.now(), hiddenAt = 0;
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { lastAct = Date.now(); }, { passive: true });
  });
  setInterval(function () {
    if (S && Date.now() - lastAct > LOCK_IDLE) lock();
  }, 15000);
  setInterval(function () { if (S && !document.hidden) sync(); }, SYNC_EVERY);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (S && hiddenAt && Date.now() - hiddenAt > LOCK_HIDDEN) lock();
    else if (S) sync();
  });
  window.addEventListener('online', function () { if (S) sync(); });
  window.addEventListener('offline', function () { if (S) setStatus('off'); });

  // للاختبار بس (مفيش فيه أي بيانات)
  window.__khedma = { state: function () { return { view: UI.view, locked: !S, pending: S ? S.queue.length : (META ? META.pending : 0) }; } };

  boot();
})();
