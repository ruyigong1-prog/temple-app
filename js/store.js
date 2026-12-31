/*
 * 資料層：本機存 IndexedDB；config.js 有填雲端網址時，逐筆與 Apps Script 後端同步，並要求 Google 登入。
 * 每筆紀錄：{ id, rev(雲端版本), dirty(尚未上傳), v(本機修改序號), deleted, ...內容 }
 */
(function (root) {
  'use strict';
  var COLS = ['believers', 'consults', 'lampTypes', 'lamps', 'receipts', 'settings', 'applications', 'ledger', 'claims'];
  var cfg = root.TEMPLE_CONFIG || {};
  var cloud = !!(cfg.cloudUrl && cfg.clientId);
  var data = {}, meta = { seq: 0, conflicts: [] }, db = null;
  var listeners = [], statusListeners = [];
  var status = { state: cloud ? 'idle' : 'local', detail: '' };
  var syncing = null, timer = null;
  COLS.forEach(function (c) { data[c] = new Map(); });

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function emit() { listeners.forEach(function (f) { f(); }); }
  function setStatus(s, d) { status = { state: s, detail: d || '' }; statusListeners.forEach(function (f) { f(status); }); }

  // ---------- IndexedDB ----------
  function openDb() {
    return new Promise(function (resolve, reject) {
      var r = indexedDB.open(cfg.dbName || 'temple-app', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('rec'); r.result.createObjectStore('meta'); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function write(entries, metaToo) {
    var tx = db.transaction(['rec', 'meta'], 'readwrite');
    entries.forEach(function (e) { tx.objectStore('rec').put(e[1], e[0] + '/' + e[1].id); });
    if (metaToo) tx.objectStore('meta').put(meta, 'meta');
    return new Promise(function (resolve, reject) {
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = function () {
        setStatus('error', '這台裝置寫入失敗，請立即備份');
        reject(tx.error);
      };
    });
  }
  async function load() {
    db = await openDb();
    await new Promise(function (resolve) {
      var tx = db.transaction(['rec', 'meta'], 'readonly');
      var cur = tx.objectStore('rec').openCursor();
      cur.onsuccess = function () {
        var c = cur.result;
        if (!c) return;
        var col = String(c.key).split('/')[0];
        if (data[col]) data[col].set(c.value.id, c.value);
        c.continue();
      };
      var m = tx.objectStore('meta').get('meta');
      m.onsuccess = function () { if (m.result) meta = m.result; };
      tx.oncomplete = resolve;
    });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }

  // ---------- 讀寫 ----------
  function all(col) { return Array.from(data[col].values()).filter(function (r) { return !r.deleted; }); }
  function get(col, id) { var r = data[col].get(id); return r && !r.deleted ? r : null; }
  // 一次寫入多筆：[[col, obj], ...]，只觸發一次畫面更新與同步
  function putMany(list) {
    var entries = list.map(function (p) {
      var col = p[0], obj = p[1];
      var old = obj.id ? data[col].get(obj.id) : null;
      var rec = Object.assign({}, old, obj);
      if (!rec.id) rec.id = uid();
      if (!rec.createdAt) rec.createdAt = new Date().toISOString();
      rec.updatedAt = new Date().toISOString();
      if (cloud && auth.me()) rec.updatedBy = auth.me().name;
      rec.dirty = true;
      rec.v = ((old && old.v) || 0) + 1;
      rec.rev = (old && old.rev) || 0;
      data[col].set(rec.id, rec);
      return [col, rec];
    });
    write(entries);
    emit();
    schedule();
    return entries.map(function (e) { return e[1]; });
  }
  function put(col, obj) { return putMany([[col, obj]])[0]; }
  function del(col, id) { if (data[col].has(id)) put(col, { id: id, deleted: true }); }
  function pendingCount() {
    return COLS.reduce(function (n, c) { return n + Array.from(data[c].values()).filter(function (r) { return r.dirty; }).length; }, 0);
  }

  // ---------- 備份 ----------
  function exportAll() {
    var out = { app: 'temple', version: 1, exportedAt: new Date().toISOString(), data: {} };
    COLS.forEach(function (c) { out.data[c] = all(c).map(strip); });
    return out;
  }
  function strip(r) { var o = Object.assign({}, r); delete o.dirty; delete o.v; delete o.rev; return o; }
  function importBackup(json) {
    if (!json || json.app !== 'temple' || !json.data) throw new Error('這不是本系統的備份檔');
    var list = [];
    COLS.forEach(function (c) { (json.data[c] || []).forEach(function (r) { if (r && r.id) list.push([c, Object.assign({}, r, { deleted: false })]); }); });
    putMany(list);
    return list.length;
  }

  // ---------- 登入 ----------
  var AUTH_KEY = 'temple_auth';
  var auth = {
    state: null,
    load: function () {
      try {
        var s = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
        this.state = s && s.token && s.exp > Date.now() ? s : null;
      } catch (e) { this.state = null; }
      return this.state;
    },
    save: function () { localStorage.setItem(AUTH_KEY, JSON.stringify(this.state)); },
    me: function () { return this.state && this.state.me; },
    login: async function (idToken) {
      var j = await post({ action: 'login', idToken: idToken });
      // 換人登入時先清掉前一位留在這台裝置的資料（尚未上傳的除外會擋下）
      if (meta.owner && meta.owner !== j.me.email && !pendingCount()) await wipe();
      this.state = { token: j.token, exp: j.exp, me: j.me };
      this.save();
      meta.owner = j.me.email;
      write([], true);
    },
    logout: async function () {
      await sync().catch(function () {});
      var left = pendingCount();
      if (!confirm(left ? '還有 ' + left + ' 筆修改沒上傳，登出會遺失。確定登出？' : '登出後這台裝置上的資料會清除（雲端仍保留）。確定登出？')) return;
      await wipe();
      localStorage.removeItem(AUTH_KEY);
      location.reload();
    }
  };
  async function wipe() {
    COLS.forEach(function (c) { data[c] = new Map(); });
    meta = { seq: 0, conflicts: [] };
    var tx = db.transaction(['rec', 'meta'], 'readwrite');
    tx.objectStore('rec').clear();
    tx.objectStore('meta').clear();
    await new Promise(function (r) { tx.oncomplete = r; });
  }

  // ---------- 同步 ----------
  async function post(body) {
    var r = await fetch(cfg.cloudUrl, { method: 'POST', redirect: 'follow', cache: 'no-store', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    var j = await r.json();
    if (!j.ok) { var e = new Error(j.message || '雲端回應錯誤'); e.code = j.error; throw e; }
    return j;
  }
  function api(action, extra) { return post(Object.assign({ action: action, token: auth.state && auth.state.token }, extra)); }

  function sync() {
    if (!cloud || !auth.state) return Promise.resolve();
    if (syncing) return syncing;
    syncing = doSync().finally(function () { syncing = null; });
    return syncing;
  }
  async function doSync() {
    setStatus('syncing');
    var pushed = {}, changes = [];
    COLS.forEach(function (c) {
      data[c].forEach(function (r) {
        if (!r.dirty) return;
        pushed[c + '/' + r.id] = r.v;
        changes.push({ col: c, baseRev: r.rev || 0, rec: strip(r) });
      });
    });
    var j;
    try { j = await api('sync', { since: meta.seq, changes: changes }); }
    catch (e) {
      if (e.code === 'unauthorized' || e.code === 'forbidden') {
        localStorage.removeItem(AUTH_KEY);
        auth.state = null;
        setStatus('error', '登入已失效');
        location.reload();
      } else setStatus(navigator.onLine === false ? 'offline' : 'error', e.message);
      throw e;
    }
    var touched = new Map(), refetch = false;
    function apply(col, rec) { data[col].set(rec.id, rec); touched.set(col + '/' + rec.id, [col, rec]); }
    (j.accepted || []).forEach(function (a) {
      var r = data[a.col].get(a.id);
      if (!r) return;
      var next = Object.assign({}, r, { rev: a.rev, dirty: r.v !== pushed[a.col + '/' + a.id] });
      if (a.no) next.no = a.no;
      apply(a.col, next);
    });
    (j.conflicts || []).forEach(function (c) {
      var mine = data[c.col].get(c.rec.id);
      if (mine) meta.conflicts.push({ col: c.col, mine: strip(mine), at: new Date().toISOString() });
      apply(c.col, Object.assign({}, c.rec, { dirty: false, v: (mine && mine.v) || 0 }));
    });
    (j.records || []).forEach(function (x) {
      var mine = data[x.col].get(x.rec.id);
      if (mine && mine.dirty) return; // 下次上傳時由雲端判斷是否衝突
      apply(x.col, Object.assign({}, x.rec, { dirty: false, v: (mine && mine.v) || 0 }));
    });
    meta.seq = j.seq;
    // 權限改變：拿掉問事權限要清掉本機資料；重新開放要整份重抓
    // 存下來的登入資料若少了身分（會讓同步一直失敗），當成沒有權限處理，之後整份重抓
    var prev = auth.state.me || { consult: false, books: false };
    var had = prev.consult, hadBooks = !!prev.books, hadPages = String(prev.pages);
    auth.state.me = j.me; auth.save();
    if (!j.me.consult && data.consults.size) {
      data.consults = new Map();
      var tx = db.transaction('rec', 'readwrite');
      tx.objectStore('rec').delete(IDBKeyRange.bound('consults/', 'consults/￿'));
      touched.forEach(function (v, k) { if (v[0] === 'consults') touched.delete(k); });
    } else if (j.me.consult && had === false) { meta.seq = 0; refetch = true; }
    // 會計權限同樣處理：拿掉就清本機帳目，開放就整份重抓
    if (!j.me.books && (data.ledger.size || data.claims.size)) {
      var tb = db.transaction('rec', 'readwrite');
      ['ledger', 'claims'].forEach(function (c) {
        data[c] = new Map();
        tb.objectStore('rec').delete(IDBKeyRange.bound(c + '/', c + '/￿'));
        touched.forEach(function (v, k) { if (v[0] === c) touched.delete(k); });
      });
    } else if (j.me.books && !hadBooks) { meta.seq = 0; refetch = true; }
    await write(Array.from(touched.values()), true);
    setStatus(pendingCount() ? 'pending' : 'ok');
    if (touched.size || had !== j.me.consult || hadBooks !== !!j.me.books || hadPages !== String(j.me.pages)) emit();
    if (pendingCount() || refetch) schedule();
  }
  function schedule() {
    if (!cloud || !auth.state) return;
    setStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(function () { sync().catch(function () {}); }, 1200);
  }
  function startPolling() {
    if (!cloud) return;
    var go = function () { if (!document.hidden) sync().catch(function () {}); };
    setInterval(go, 30000);
    window.addEventListener('online', go);
    document.addEventListener('visibilitychange', go);
    go();
  }

  root.Store = {
    cloud: cloud, load: load, all: all, get: get, put: put, putMany: putMany, del: del, uid: uid,
    exportAll: exportAll, importBackup: importBackup, sync: sync, startPolling: startPolling, api: api, auth: auth,
    pending: pendingCount, status: function () { return status; },
    conflicts: function () { return meta.conflicts; },
    clearConflicts: function () { meta.conflicts = []; write([], true); emit(); },
    on: function (f) { listeners.push(f); }, onStatus: function (f) { statusListeners.push(f); }
  };
})(window);
