/* 畫面：首頁、信徒、問事、點燈、續燈提醒、收費統計、匯入、設定 */
(function () {
  'use strict';
  var S = window.Store, C = window.Cal;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.from((el || document).querySelectorAll(s)); };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Number(n || 0).toLocaleString('zh-TW'); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function roc(iso) { if (!iso) return ''; var p = iso.split('-'); return (+p[0] - 1911) + '/' + p[1] + '/' + p[2]; }
  function byZh(f) { return function (a, b) { return String(f(a) || '').localeCompare(String(f(b) || ''), 'zh-Hant'); }; }

  var DEFAULT_LAMPS = [['guangming', '光明燈', 600], ['taisui', '太歲燈', 600], ['caili', '財利燈', 600], ['yaoshi', '藥師燈', 600], ['yinyuan', '姻緣燈', 600]];
  var CATEGORIES = ['運途', '事業', '財運', '健康', '感情婚姻', '家宅', '學業考試', '收驚祭改', '其他'];
  var view = { q: '', year: null, type: '', paid: '', cq: '', from: today(), to: today(), bfrom: today().slice(0, 8) + '01', bto: today() };

  function settings() { return S.get('settings', 'temple') || { name: '' }; }
  function lampTypes() {
    var list = S.all('lampTypes');
    return list.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }
  function typeName(id) { var t = S.get('lampTypes', id); return t ? t.name : '（已刪除燈種）'; }
  function canConsult() { return !S.cloud || !!(S.auth.me() && S.auth.me().consult); }
  // 這個帳號能不能進某一頁（問事、會計另外由雲端後端擋資料）
  function canSee(page) {
    if (!S.cloud) return page !== 'users';
    var me = S.auth.me();
    if (page === 'home') return true;
    if (!me) return false;
    if (me.role === 'admin') return true;
    if (page === 'users') return false;
    if (me.pages) return me.pages.indexOf(page) >= 0;
    return page === 'consults' ? !!me.consult : page === 'money' ? !!me.books : true;
  }
  function pageOf(name) { return name === 'believer' ? 'believers' : name === 'online' || name === 'renew' ? 'lamps' : name; }
  function isAdmin() { return !S.cloud || !!(S.auth.me() && S.auth.me().role === 'admin'); }
  function defaultYear() {
    var l = C.todayLunar();
    return l.m >= 11 ? l.y + 1 : l.y; // 農曆 11 月起通常開始登記隔年的燈
  }
  function yearLabel(y) { return (y - 1911) + ' ' + C.ganzhi(y) + '年'; }
  function yearOptions(sel) {
    var base = C.todayLunar().y, set = new Set([base - 1, base, base + 1, sel]);
    S.all('lamps').forEach(function (l) { set.add(l.year); });
    return Array.from(set).sort().map(function (y) { return '<option value="' + y + '"' + (y === sel ? ' selected' : '') + '>' + yearLabel(y) + '</option>'; }).join('');
  }

  // ---------- 信徒資料 ----------
  function birth(b) {
    if (!b || !b.bY || !b.bM || !b.bD) return null;
    var solar, lunar;
    if (b.bCal === 'lunar') { lunar = { y: b.bY, m: b.bM, d: b.bD, leap: !!b.bLeap }; solar = C.lunarToSolar(b.bY, b.bM, b.bD, b.bLeap); }
    else { solar = { y: b.bY, m: b.bM, d: b.bD }; lunar = C.solarToLunar(b.bY, b.bM, b.bD); }
    return lunar ? { solar: solar, lunar: lunar } : null;
  }
  var cache = new Map();
  function birthOf(b) {
    var k = [b.bCal, b.bY, b.bM, b.bD, b.bLeap].join();
    if (!cache.has(k)) cache.set(k, birth(b));
    return cache.get(k);
  }
  function lunarText(b) {
    var x = birthOf(b);
    if (!x) return '';
    return '農曆 ' + (x.lunar.y - 1911) + '年' + (x.lunar.leap ? '閏' : '') + x.lunar.m + '月' + x.lunar.d + '日' + (b.hour ? ' ' + b.hour : '');
  }
  function solarText(b) { var x = birthOf(b); return x && x.solar ? '國曆 ' + (x.solar.y - 1911) + '/' + x.solar.m + '/' + x.solar.d : ''; }
  function ageTags(b, year) {
    var x = birthOf(b);
    if (!x) return '';
    var t = C.taisui(x.lunar.y, year);
    return '<span class="tag">屬' + C.animal(x.lunar.y) + '</span><span class="tag">虛歲 ' + (year - x.lunar.y + 1) + '</span>' +
      (t.length ? '<span class="tag warn">' + t.join('') + '太歲</span>' : '');
  }
  // 備註裡的「關係人：王小明(女兒)」＝這位是王小明的女兒
  function sameName(n) { return String(n || '').replace(/\s/g, '').replace(/烱/g, '炯').replace(/穂/g, '穗').replace(/栢/g, '柏'); }
  function relatives(b) {
    var all = S.all('believers'), out = [];
    var parse = function (x) {
      var re = /關係人：([^；(（]+)[(（]([^)）]+)[)）]/g, m, list = [];
      while ((m = re.exec(x.note || ''))) list.push({ name: m[1].trim(), rel: m[2].trim() });
      return list;
    };
    parse(b).forEach(function (r) {
      if (sameName(r.name) === sameName(b.name)) return;
      var hit = all.filter(function (x) { return sameName(x.name) === sameName(r.name); });
      out.push({ p: hit.length === 1 ? hit[0] : null, name: r.name, text: '本人是其' + r.rel, friend: /友$/.test(r.rel) });
    });
    all.forEach(function (x) {
      if (x.id === b.id) return;
      parse(x).forEach(function (r) {
        if (sameName(r.name) === sameName(b.name)) out.push({ p: x, name: x.name, text: r.rel, friend: /友$/.test(r.rel) });
      });
    });
    return out;
  }
  // 同戶家人＋有親屬關係的人（友人不算），點燈時可一起勾選
  function family(b) {
    var list = !b.familyId ? [b] : S.all('believers').filter(function (x) { return x.familyId === b.familyId; });
    relatives(b).forEach(function (r) { if (r.p && !r.friend && !list.some(function (x) { return x.id === r.p.id; })) list.push(r.p); });
    return list
      .sort(function (a, c) { return (a.id === a.familyId ? 0 : 1) - (c.id === c.familyId ? 0 : 1) || String(a.createdAt).localeCompare(String(c.createdAt)); });
  }
  function matches(b, q) {
    if (!q) return true;
    var hay = [b.name, b.mobile, b.phone, b.address, b.note].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0 || hay.replace(/[-\s]/g, '').indexOf(w.replace(/-/g, '')) >= 0; });
  }
  function believerName(id) { var b = S.get('believers', id); return b ? b.name : '（已刪除）'; }
  function link(id) { return S.get('believers', id) ? '<a href="#/believer/' + esc(id) + '">' + esc(believerName(id)) + '</a>' : esc(believerName(id)); }

  // ---------- 共用元件 ----------
  function modal(title, body, onSubmit, submitText) {
    var d = document.createElement('dialog');
    d.innerHTML = '<form method="dialog"><h2>' + esc(title) + '</h2><div class="body">' + body + '</div><p class="err" role="alert"></p><div class="actions"><button type="button" class="ghost" data-close>取消</button>' + (onSubmit ? '<button class="primary">' + esc(submitText || '儲存') + '</button>' : '') + '</div></form>';
    document.body.appendChild(d);
    var close = function () { d.close(); d.remove(); };
    $('[data-close]', d).onclick = close;
    d.addEventListener('cancel', function () { setTimeout(function () { d.remove(); }); });
    $('form', d).onsubmit = function (e) {
      e.preventDefault();
      var err = onSubmit && onSubmit(Object.fromEntries(new FormData(e.target)), d);
      if (err) $('.err', d).textContent = err; else close();
    };
    d.showModal();
    return d;
  }
  function field(label, name, value, attrs) { return '<label>' + label + '<input name="' + name + '" value="' + esc(value) + '" ' + (attrs || '') + '></label>'; }
  function select(label, name, options, value) {
    return '<label>' + label + '<select name="' + name + '">' + options.map(function (o) {
      var v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o;
      return '<option value="' + esc(v) + '"' + (String(v) === String(value == null ? '' : value) ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('') + '</select></label>';
  }
  function area(label, name, value, rows) { return '<label class="wide">' + label + '<textarea name="' + name + '" rows="' + (rows || 3) + '">' + esc(value) + '</textarea></label>'; }
  function table(head, rows, empty) {
    if (!rows.length) return '<p class="empty">' + (empty || '目前沒有資料') + '</p>';
    return '<div class="scroll"><table><thead><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function csv(name, rows) {
    download(name, '﻿' + rows.map(function (r) {
      return r.map(function (c) {
        var s = String(c == null ? '' : c);
        if (/^[=+\-@]/.test(s)) s = "'" + s; // 避免 Excel 把內容當公式
        return '"' + s.replace(/"/g, '""') + '"';
      }).join(',');
    }).join('\r\n'), 'text/csv;charset=utf-8');
  }
  function printHtml(html) { $('#print').innerHTML = html; window.print(); }

  // ---------- 信徒表單 ----------
  // 委員職稱：信徒資料裡的欄位；沒填過的沿用匯入時寫在備註的「委員會：職稱」
  function committeeTitle(b) {
    if (b.committee != null) return b.committee;
    var m = /委員會：([^；]+)/.exec(b.note || '');
    return m ? m[1] : '';
  }
  function committee() {
    var order = ['主委', '副主委', '總幹事', '副總幹事', '會計', '總務', '顧問'];
    var rank = function (b) { var t = committeeTitle(b), i = order.findIndex(function (o) { return t.indexOf(o) === 0; }); return i < 0 ? order.length : i; };
    return S.all('believers').filter(committeeTitle).sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name, 'zh-Hant'); });
  }
  function believerForm(b, opts) {
    b = b || {}; opts = opts || {};
    var familyOf = opts.familyOf;
    if (familyOf) b = { address: familyOf.address, phone: familyOf.phone };
    var hourOpts = C.HOURS.map(function (h) { return [h, h || '不詳']; });
    var d = modal(b.id ? '修改信徒資料' : familyOf ? '新增 ' + familyOf.name + ' 的家人' : '新增信徒',
      '<div class="grid">' + field('姓名 *', 'name', b.name, 'required') + select('性別', 'gender', [['', '未填'], ['男', '男'], ['女', '女']], b.gender) +
      field('手機', 'mobile', b.mobile, 'inputmode="tel"') + field('市話', 'phone', b.phone, 'inputmode="tel"') +
      field('地址', 'address', b.address, 'class="addr"') +
      (familyOf ? field('稱謂（與戶長關係）', 'relation', '') : field('稱謂（戶長、配偶、子…）', 'relation', b.relation)) + '</div>' +
      '<fieldset><legend>生日</legend><div class="grid four">' +
      select('曆法', 'bCal', [['lunar', '農曆'], ['solar', '國曆']], b.bCal || 'lunar') +
      field('年（民國或西元）', 'bY', b.bY ? b.bY - 1911 : '', 'inputmode="numeric"') +
      field('月', 'bM', b.bM, 'inputmode="numeric"') + field('日', 'bD', b.bD, 'inputmode="numeric"') +
      select('時辰', 'hour', hourOpts, b.hour) +
      '<label class="check"><input type="checkbox" name="bLeap"' + (b.bLeap ? ' checked' : '') + '>閏月</label></div><p class="hint" data-preview></p></fieldset>' +
      '<div class="grid">' + field('委員職稱（不是委員就留空）', 'committee', b.id ? committeeTitle(b) : '', 'maxlength="20"') + field('委員月費', 'fee', b.fee || '', 'type="number" min="0"') + '</div>' +
      area('備註', 'note', b.note, 2),
      function (v) {
        var p = readBirth(v);
        if (p.error) return p.error;
        var rec = Object.assign({ id: b.id }, { name: v.name.trim(), gender: v.gender, mobile: v.mobile.trim(), phone: v.phone.trim(), address: v.address.trim(), relation: v.relation.trim(), note: v.note.trim(), hour: v.hour, committee: v.committee.trim(), fee: Number(v.fee) || 0 }, p.value);
        if (!rec.name) return '請填姓名';
        if (!rec.id) rec.id = S.uid();
        if (familyOf) {
          rec.familyId = familyOf.familyId || familyOf.id;
          var list = [['believers', rec]];
          if (!familyOf.familyId) list.push(['believers', { id: familyOf.id, familyId: familyOf.id }]);
          S.putMany(list);
        } else S.put('believers', rec);
        if (!b.id && !familyOf) location.hash = '#/believer/' + rec.id;
      });
    var preview = function () {
      var p = readBirth(Object.fromEntries(new FormData($('form', d))));
      var x = p.value && birth(p.value);
      $('[data-preview]', d).textContent = p.error ? p.error : x ? '農曆 ' + (x.lunar.y - 1911) + '年' + (x.lunar.leap ? '閏' : '') + x.lunar.m + '月' + x.lunar.d + '日（屬' + C.animal(x.lunar.y) + '）' + (x.solar ? '＝國曆 ' + (x.solar.y - 1911) + '年' + x.solar.m + '月' + x.solar.d + '日' : '') : '';
    };
    $('form', d).addEventListener('input', preview);
    preview();
  }
  function readBirth(v) {
    var none = { value: { bCal: v.bCal, bY: null, bM: null, bD: null, bLeap: false } };
    var y = String(v.bY).trim(), m = String(v.bM).trim(), d = String(v.bD).trim();
    if (!y && !m && !d) return none;
    if (!(+y > 0 && +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31)) return { error: '生日的年、月、日要一起填（或全部留空）' };
    var val = { bCal: v.bCal, bY: +y < 1000 ? +y + 1911 : +y, bM: +m, bD: +d, bLeap: v.bCal === 'lunar' && !!v.bLeap };
    var x = birth(val);
    if (!x || !x.solar || (val.bCal === 'solar' && !C.validSolar(val.bY, val.bM, val.bD))) return { error: '這個日期不存在（請確認大小月或閏月）' };
    return { value: val };
  }

  // ---------- 問事表單 ----------
  var DEITIES = '天上聖母、保安廣澤尊王';
  // 下拉選項：固定名單＋以前記過的＋目前這筆的值
  function choices(list, field, current) {
    var all = [''].concat(list, S.all('consults').map(function (c) { return c[field]; }), current);
    return all.filter(function (x, i) { return x != null && all.indexOf(x) === i; }).map(function (x) { return [x, x || '請選擇']; });
  }
  function deityList() { return (settings().deities || DEITIES).split(/[、,，\s]+/).filter(Boolean); }
  function consultForm(c, believerId) {
    c = c || { date: today(), believerId: believerId };
    var people = S.all('believers').sort(byZh(function (b) { return b.name; }));
    var label = function (b) { return b.name + (b.mobile ? '（' + b.mobile + '）' : b.address ? '（' + b.address + '）' : ''); };
    var chosen = c.believerId && S.get('believers', c.believerId);
    var me = S.cloud && S.auth.me(), members = committee().map(function (b) { return b.name; });
    var recorder = c.id ? c.recorder || '' : me && members.indexOf(me.name) >= 0 ? me.name : '';
    var d = modal(c.id ? '修改問事記錄' : '新增問事記錄',
      '<label class="wide">信徒 *<input type="search" name="who" autocomplete="off" placeholder="打姓名、電話或地址搜尋" value="' + esc(chosen ? label(chosen) : '') + '"></label><input type="hidden" name="believerId" value="' + esc(c.believerId || '') + '"><p class="who"></p>' +
      '<div class="grid">' + field('日期', 'date', c.date, 'type="date" required') + select('類別', 'category', CATEGORIES, c.category) +
      select('主神', 'staff', choices(deityList(), 'staff', c.staff || ''), c.staff || '') + select('記錄人員', 'recorder', choices(members, 'recorder', recorder), recorder) + '</div>' +
      area('請示事項', 'question', c.question) + area('神明指示／處理方式', 'answer', c.answer, 4) +
      '<div class="grid">' + field('追蹤日期（回訪、還願、祭改）', 'followDate', c.followDate, 'type="date"') +
      '<label class="check"><input type="checkbox" name="done"' + (c.done ? ' checked' : '') + '>追蹤已完成</label></div>',
      function (v) {
        if (!v.believerId) return '請從搜尋結果點選信徒（新信徒請先到「信徒資料」新增）';
        delete v.who;
        v.done = !!v.done;
        S.put('consults', Object.assign({ id: c.id }, v));
      });
    bindPicker(d, people, label);
  }
  // 打姓名、電話或地址找信徒，點選後把 id 放進隱藏欄位
  function bindPicker(d, people, label) {
    var box = $('[name=who]', d), idBox = $('[name=believerId]', d), list = $('.who', d), found = [];
    var pick = function (b) { idBox.value = b.id; box.value = label(b); list.innerHTML = ''; };
    box.oninput = function () {
      var q = box.value.trim();
      idBox.value = '';
      // 姓名符合的排前面
      found = q ? people.filter(function (b) { return matches(b, q); }).sort(function (a, b) { return (b.name.indexOf(q) >= 0) - (a.name.indexOf(q) >= 0); }) : [];
      list.innerHTML = found.slice(0, 8).map(function (b, i) { return '<button type="button" class="ghost small" data-i="' + i + '">' + esc(label(b)) + '</button> '; }).join('') +
        (q && !found.length ? '<span class="muted">找不到，請先到「信徒資料」新增</span>' : found.length > 8 ? '<span class="muted">還有 ' + (found.length - 8) + ' 位，請多打幾個字</span>' : '');
    };
    box.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!idBox.value && found[0]) pick(found[0]); } };
    list.onclick = function (e) { var t = e.target.closest('[data-i]'); if (t) pick(found[+t.dataset.i]); };
  }
  function consultCard(c, showName) {
    return '<article class="consult"><header><b>' + roc(c.date) + '</b>' + (showName ? ' ' + link(c.believerId) : '') + ' <span class="tag">' + esc(c.category) + '</span>' +
      (c.staff ? ' <span class="muted">' + esc(c.staff) + '</span>' : '') +
      (c.recorder ? ' <span class="muted">記錄：' + esc(c.recorder) + '</span>' : '') +
      (c.followDate ? ' <span class="tag ' + (c.done ? '' : 'warn') + '">追蹤 ' + roc(c.followDate) + (c.done ? ' ✓' : '') + '</span>' : '') +
      '<button class="ghost small" data-consult="' + esc(c.id) + '">修改</button></header>' +
      (c.question ? '<p><span class="muted">請示</span> ' + esc(c.question) + '</p>' : '') +
      (c.answer ? '<p><span class="muted">指示</span> ' + esc(c.answer) + '</p>' : '') + '</article>';
  }

  // ---------- 點燈 ----------
  function lampsOf(year) { return S.all('lamps').filter(function (l) { return l.year === year; }); }
  function hasLamp(bid, typeId, year) { return S.all('lamps').some(function (l) { return l.believerId === bid && l.typeId === typeId && l.year === year; }); }

  function lampForm(person, preset) {
    var members = family(person), types = lampTypes().filter(function (t) { return !t.off; });
    var year = view.year;
    var d = modal('點燈登記',
      '<label>點燈年度<select name="year">' + yearOptions(year) + '</select></label>' +
      '<div class="scroll"><table class="matrix"><thead><tr><th>姓名</th>' + types.map(function (t) { return '<th>' + esc(t.name) + '<br><small>' + money(t.price) + '</small></th>'; }).join('') + '</tr></thead><tbody></tbody></table></div><p class="total" data-total></p>',
      function (v, dlg) {
        var y = +v.year;
        var list = $$('input[data-b]:checked:not(:disabled)', dlg).map(function (i) {
          var t = S.get('lampTypes', i.dataset.t);
          return ['lamps', { believerId: i.dataset.b, typeId: t.id, year: y, amount: Number(t.price) || 0, date: today() }];
        });
        if (!list.length) return '請至少勾選一盞燈';
        var made = S.putMany(list);
        view.year = y;
        setTimeout(function () { payForm(made.map(function (l) { return l.id; })); });
      }, '登記');
    function fill() {
      var y = +$('[name=year]', d).value;
      $('tbody', d).innerHTML = members.map(function (m) {
        var x = birthOf(m), ts = x ? C.taisui(x.lunar.y, y) : [];
        return '<tr><th>' + esc(m.name) + ' ' + (ts.length ? '<span class="tag warn">' + ts.join('') + '太歲</span>' : '') + '<br><small class="muted">' + esc(lunarText(m) || '生日未填') + '</small></th>' + types.map(function (t) {
          var done = hasLamp(m.id, t.id, y);
          var on = !done && preset && preset.some(function (p) { return p[0] === m.id && p[1] === t.id; });
          return '<td><input type="checkbox" aria-label="' + esc(m.name + ' ' + t.name) + '" data-b="' + esc(m.id) + '" data-t="' + esc(t.id) + '"' + (done ? ' checked disabled title="已登記"' : on ? ' checked' : '') + '></td>';
        }).join('') + '</tr>';
      }).join('');
      total();
    }
    function total() {
      var on = $$('input[data-b]:checked:not(:disabled)', d);
      var sum = on.reduce(function (n, i) { return n + (Number(S.get('lampTypes', i.dataset.t).price) || 0); }, 0);
      $('[data-total]', d).textContent = '本次 ' + on.length + ' 盞，合計 ' + money(sum);
    }
    $('[name=year]', d).onchange = fill;
    $('tbody', d).addEventListener('change', total);
    fill();
  }

  // ---------- 收款與收據 ----------
  function nextReceiptNo(year) {
    var prefix = String(year - 1911);
    var max = S.all('receipts').concat().reduce(function (n, r) {
      return r.no && r.no.indexOf(prefix + '-') === 0 ? Math.max(n, +r.no.split('-')[1] || 0) : n;
    }, 0);
    return prefix + '-' + String(max + 1).padStart(4, '0');
  }
  function payForm(ids) {
    var lamps = ids.map(function (i) { return S.get('lamps', i); }).filter(function (l) { return l && !l.receiptId; });
    if (!lamps.length) return;
    var sum = lamps.reduce(function (n, l) { return n + l.amount; }, 0);
    var payer = S.get('believers', lamps[0].believerId);
    modal('收款開收據',
      '<ul class="lines">' + lamps.map(function (l) { return '<li>' + esc(believerName(l.believerId)) + '　' + esc(typeName(l.typeId)) + '<span>' + money(l.amount) + '</span></li>'; }).join('') + '</ul><p class="total">應收 ' + money(sum) + '</p>' +
      '<div class="grid">' + field('繳款人', 'payer', payer && payer.name, 'required') + select('付款方式', 'method', ['現金', '匯款', '其他'], lamps[0].pay || '現金') +
      field('實收金額', 'total', sum, 'type="number" min="0" required') + field('收款日期', 'date', today(), 'type="date" required') + '</div>' +
      '<label class="check"><input type="checkbox" name="print" checked>儲存後列印收據</label><p class="hint">還沒收到錢就按「取消」，燈已登記為「未收款」。</p>',
      function (v) {
        var rid = S.uid(), y = lamps[0].year;
        var rec = { id: rid, no: nextReceiptNo(y), year: y, date: v.date, payer: v.payer.trim(), method: v.method, total: Number(v.total) || 0,
          items: lamps.map(function (l) { return { name: believerName(l.believerId), type: typeName(l.typeId), amount: l.amount, lampId: l.id }; }) };
        S.putMany([['receipts', rec]].concat(lamps.map(function (l) { return ['lamps', { id: l.id, receiptId: rid }]; })));
        if (v.print) setTimeout(function () { printReceipt(rid); }, 100);
      }, '確認收款');
  }
  function printReceipt(id) {
    var r = S.get('receipts', id), t = settings();
    if (!r) return;
    printHtml('<div class="receipt"><img class="logo" src="logo-full.png" alt="湄洲如意宮" width="110"><h1>' + esc(t.name || '（請到設定填寫宮廟名稱）') + '</h1><p class="center">' + esc([t.address, t.phone].filter(Boolean).join('　')) + '</p>' +
      '<h2>點燈收據' + (r.void ? '（已作廢）' : '') + '</h2><p class="row"><span>編號 ' + esc(r.no) + '</span><span>日期 ' + roc(r.date) + '</span></p>' +
      '<p class="row"><span>繳款人 ' + esc(r.payer) + '</span><span>' + yearLabel(r.year) + '</span></p>' +
      '<table><thead><tr><th>姓名</th><th>燈別</th><th>金額</th></tr></thead><tbody>' + r.items.map(function (i) { return '<tr><td>' + esc(i.name) + '</td><td>' + esc(i.type) + '</td><td>' + money(i.amount) + '</td></tr>'; }).join('') +
      '</tbody></table><p class="total">實收 ' + money(r.total) + '（' + esc(r.method) + '）</p><p class="sign">經手人：＿＿＿＿＿＿　　宮廟章：</p></div>');
  }
  function printRoster(year, typeId) {
    var t = settings();
    var types = typeId ? lampTypes().filter(function (x) { return x.id === typeId; }) : lampTypes();
    var html = types.map(function (type) {
      var list = lampsOf(year).filter(function (l) { return l.typeId === type.id; })
        .map(function (l) { return { l: l, b: S.get('believers', l.believerId) || { name: '（已刪除）' } }; })
        .sort(function (a, b) { return String(a.l.createdAt).localeCompare(String(b.l.createdAt)); });
      if (!list.length) return '';
      return '<section class="roster"><h1>' + esc(t.name) + '　' + yearLabel(year) + '　' + esc(type.name) + '名冊</h1><table><thead><tr><th>序</th><th>姓名</th><th>農曆生日</th><th>生肖／虛歲</th><th>地址</th><th>收款</th></tr></thead><tbody>' +
        list.map(function (x, i) {
          var bx = birthOf(x.b);
          return '<tr><td>' + (i + 1) + '</td><td>' + esc(x.b.name) + '</td><td>' + esc(lunarText(x.b).replace('農曆 ', '')) + '</td><td>' + (bx ? C.animal(bx.lunar.y) + '／' + (year - bx.lunar.y + 1) : '') + '</td><td>' + esc(x.b.address) + '</td><td>' + (x.l.receiptId ? '✓' : '') + '</td></tr>';
        }).join('') + '</tbody></table></section>';
    }).join('');
    if (!html) return alert('這個年度還沒有點燈資料');
    printHtml(html);
  }

  // 去年有點、今年還沒點
  function renewals(year) {
    var now = new Set(lampsOf(year).map(function (l) { return l.believerId + '|' + l.typeId; }));
    var map = new Map();
    lampsOf(year - 1).forEach(function (l) {
      var b = S.get('believers', l.believerId), t = S.get('lampTypes', l.typeId);
      if (!b || !t || t.off || now.has(l.believerId + '|' + l.typeId)) return;
      var key = b.familyId || b.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push([b.id, l.typeId]);
    });
    return Array.from(map.values()).map(function (items) { return { head: family(S.get('believers', items[0][0]))[0], items: items }; });
  }

  // ---------- 頁面 ----------
  var pages = {};
  pages.home = function () {
    var y = view.year, lamps = lampsOf(y), unpaid = lamps.filter(function (l) { return !l.receiptId; });
    var follow = canConsult() ? S.all('consults').filter(function (c) { return c.followDate && !c.done && c.followDate <= today(); }) : [];
    var card = function (n, label, href) { return '<a class="stat" href="' + href + '"><b>' + n + '</b><span>' + label + '</span></a>'; };
    return '<h1>' + esc(settings().name || '宮廟服務管理') + '</h1><p class="muted">今天 ' + roc(today()) + '　農曆 ' + (C.todayLunar().leap ? '閏' : '') + C.todayLunar().m + '月' + C.todayLunar().d + '日</p>' +
      (settings().name ? '' : '<p class="banner">第一次使用：請到 <a href="#/settings">設定</a> 填寫宮廟名稱、各燈種金額；舊資料可從 <a href="#/import">匯入 Excel</a> 帶進來。</p>') +
      '<div class="stats">' + card(S.all('believers').length, '信徒人數', '#/believers') + card(lamps.length, yearLabel(y) + '點燈盞數', '#/lamps') +
      card(unpaid.length, '未收款盞數', '#/lamps/unpaid') + card(renewals(y).length, '待續燈戶數', '#/renew') + '</div>' +
      (canConsult() ? '<h2>到期的追蹤事項</h2>' + (follow.length ? follow.sort(byZh(function (c) { return c.followDate; })).map(function (c) { return consultCard(c, true); }).join('') : '<p class="empty">沒有到期的追蹤事項</p>') : '');
  };

  function believerRows() {
    var list = S.all('believers').filter(function (b) { return matches(b, view.q); }).sort(byZh(function (b) { return b.name; }));
    return table(['姓名', '手機／市話', '地址', '生日（農曆／國曆）', ''], list.slice(0, 200).map(function (b) {
      return '<tr><td>' + link(b.id) + (b.relation ? ' <span class="muted">' + esc(b.relation) + '</span>' : '') + '</td><td>' + esc(b.mobile || b.phone) + '</td><td>' + esc(b.address) + '</td><td>' + esc(lunarText(b)) + '<br>' + esc(solarText(b)) + '</td><td>' + ageTags(b, view.year) + '</td></tr>';
    }), view.q ? '找不到符合的信徒' : '還沒有信徒資料') + (list.length > 200 ? '<p class="hint">共 ' + list.length + ' 筆，只列出前 200 筆，請用搜尋縮小範圍。</p>' : '');
  }
  pages.believers = function () {
    return '<div class="head"><h1>信徒資料</h1><button class="primary" data-act="newBeliever">＋ 新增信徒</button></div><input type="search" id="q" placeholder="搜尋姓名、電話、地址" value="' + esc(view.q) + '"><div id="list">' + believerRows() + '</div>';
  };

  pages.believer = function (id) {
    var b = S.get('believers', id);
    if (!b) return '<p class="empty">找不到這位信徒</p>';
    var fam = family(b), lamps = S.all('lamps').filter(function (l) { return l.believerId === id; }).sort(function (a, c) { return c.year - a.year; });
    var cons = S.all('consults').filter(function (c) { return c.believerId === id; }).sort(function (a, c) { return c.date.localeCompare(a.date); });
    return '<div class="head"><h1>' + esc(b.name) + '</h1><div><button class="primary" data-act="lamp" data-id="' + esc(id) + '">點燈</button>' +
      (canConsult() ? '<button data-act="consultFor" data-id="' + esc(id) + '">問事記錄</button>' : '') +
      '<button data-act="editBeliever" data-id="' + esc(id) + '">修改資料</button></div></div>' +
      '<p>' + ageTags(b, view.year) + ' <span class="muted">（' + yearLabel(view.year) + '）</span></p>' +
      '<dl>' + [['性別', b.gender], ['手機', b.mobile], ['市話', b.phone], ['委員職稱', committeeTitle(b)], ['地址', b.address], ['生日', [lunarText(b), solarText(b)].filter(Boolean).join('　／　')], ['備註', b.note]]
        .map(function (x) { return x[1] ? '<dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd>' : ''; }).join('') + '</dl>' +
      '<div class="head"><h2>關係人</h2><button data-act="linkKin" data-id="' + esc(id) + '">＋ 連結現有信徒</button></div>' +
      table(['姓名（點選查看）', '關係'], relatives(b).map(function (r) { return '<tr><td>' + (r.p ? link(r.p.id) : esc(r.name) + ' <span class="muted">（名單裡沒有）</span>') + '</td><td>' + esc(r.text) + '</td></tr>'; }), '尚未記錄關係人') +
      '<div class="head"><h2>同戶家人</h2><button data-act="addFamily" data-id="' + esc(id) + '">＋ 新增家人</button></div>' +
      table(['姓名', '稱謂', '生日（農曆／國曆）', ''], fam.filter(function (m) { return m.id !== id; }).map(function (m) { return '<tr><td>' + link(m.id) + '</td><td>' + esc(m.relation) + '</td><td>' + esc(lunarText(m)) + '<br>' + esc(solarText(m)) + '</td><td>' + ageTags(m, view.year) + '</td></tr>'; }), '尚未建立同戶家人') +
      '<h2>點燈紀錄</h2>' + table(['年度', '燈別', '金額', '收款'], lamps.map(function (l) { return lampRow(l, false); })) +
      (canConsult() ? '<h2>問事紀錄</h2>' + (cons.length ? cons.map(function (c) { return consultCard(c, false); }).join('') : '<p class="empty">尚無問事紀錄</p>') : '') +
      '<p><button class="danger" data-act="delBeliever" data-id="' + esc(id) + '">刪除這位信徒</button></p>';
  };

  function lampRow(l, full) {
    var r = l.receiptId && S.get('receipts', l.receiptId);
    return '<tr><td>' + (full ? link(l.believerId) : yearLabel(l.year)) + '</td><td>' + esc(typeName(l.typeId)) + '</td><td>' + money(l.amount) + '</td><td>' +
      (r ? '<span class="tag ok">已收</span> <button class="ghost small" data-act="reprint" data-id="' + esc(r.id) + '">收據 ' + esc(r.no) + '</button>'
        : '<span class="tag warn">未收' + (l.pay ? '（' + esc(l.pay) + '）' : '') + '</span> <button class="small" data-act="pay" data-id="' + esc(l.id) + '">收款</button> <button class="ghost small" data-act="delLamp" data-id="' + esc(l.id) + '">取消登記</button>') + '</td></tr>';
  }

  function lampList() {
    var list = lampsOf(view.year).filter(function (l) {
      return (!view.type || l.typeId === view.type) && (!view.paid || (view.paid === 'y') === !!l.receiptId) && matches(S.get('believers', l.believerId) || {}, view.q);
    }).sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
    return '<p class="muted">共 ' + list.length + ' 盞，金額 ' + money(list.reduce(function (n, l) { return n + l.amount; }, 0)) + '</p>' +
      table(['姓名', '燈別', '金額', '收款'], list.slice(0, 500).map(function (l) { return lampRow(l, true); }), '沒有符合的點燈資料');
  }
  // 「點燈」大標下的小選項
  function lampTabs(cur) {
    var lamps = lampsOf(view.year), unpaid = lamps.filter(function (l) { return !l.receiptId; }).length;
    var tabs = [['lamps', '本年登記', lamps.length], ['lamps/unpaid', '未付款', unpaid], ['lamps/paid', '已付款', lamps.length - unpaid], ['online', '線上登記', pendingApps().length], ['renew', '續燈提醒', renewals(view.year).length]];
    return '<h1>點燈</h1><p class="banner">' + yearLabel(view.year) + '（' + C.animal(view.year) + '年）犯太歲　' + C.taisuiText(view.year) + '<br>建議上述生肖安奉太歲燈</p><div class="tabs">' +tabs.map(function (t) {
      return '<a href="#/' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '>' + t[1] + '（' + t[2] + '）</a>';
    }).join('') + '</div>';
  }
  pages.lamps = function (sub) {
    view.paid = sub === 'unpaid' ? 'n' : sub === 'paid' ? 'y' : '';
    return lampTabs(view.paid ? 'lamps/' + sub : 'lamps') + '<div class="head"><span></span><button class="primary" data-act="pickForLamp">＋ 登記點燈</button></div><div class="filters">' +
      '<select id="year" aria-label="年度">' + yearOptions(view.year) + '</select>' +
      '<select id="type" aria-label="燈種"><option value="">全部燈種</option>' + lampTypes().map(function (t) { return '<option value="' + esc(t.id) + '"' + (view.type === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select>' +
      '<input type="search" id="q" placeholder="搜尋姓名、電話、地址" value="' + esc(view.q) + '">' +
      '<button data-act="roster">列印燈牌名冊</button><button data-act="rosterCsv">匯出 Excel(CSV)</button></div><div id="list">' + lampList() + '</div>';
  };

  pages.consults = function () {
    if (!canConsult()) return '<p class="empty">你的帳號沒有查看問事紀錄的權限</p>';
    return '<div class="head"><h1>問事記錄</h1><button class="primary" data-act="newConsult">＋ 新增記錄</button></div><input type="search" id="cq" placeholder="搜尋姓名、類別、內容" value="' + esc(view.cq) + '"><div id="list">' + consultList() + '</div>';
  };
  function consultList() {
    var q = view.cq.toLowerCase();
    var list = S.all('consults').filter(function (c) { return !q || [believerName(c.believerId), c.category, c.question, c.answer, c.staff, c.recorder].join(' ').toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return b.date.localeCompare(a.date) || String(b.createdAt).localeCompare(String(a.createdAt)); });
    return list.length ? list.slice(0, 200).map(function (c) { return consultCard(c, true); }).join('') : '<p class="empty">沒有問事紀錄</p>';
  }

  pages.renew = function () {
    var list = renewals(view.year);
    return lampTabs('renew') + '<div class="head"><h2>續燈提醒</h2><select id="year" aria-label="年度">' + yearOptions(view.year) + '</select></div>' +
      '<p class="muted">' + yearLabel(view.year - 1) + '有點燈、' + yearLabel(view.year) + '還沒登記的家戶，共 ' + list.length + ' 戶。</p>' +
      (list.length ? '<p><button data-act="renewCsv">匯出聯絡名單(CSV)</button></p>' : '') +
      table(['戶代表', '聯絡電話', '去年點的燈', ''], list.map(function (r) {
        return '<tr><td>' + link(r.head.id) + '</td><td>' + esc(r.head.mobile || r.head.phone) + '</td><td>' + r.items.map(function (i) { return esc(believerName(i[0]) + ' ' + typeName(i[1])); }).join('、') + '</td><td><button class="primary small" data-act="renew" data-id="' + esc(r.head.id) + '">照去年續燈</button></td></tr>';
      }), '沒有待續燈的家戶');
  };

  function moneyData() {
    var receipts = S.all('receipts').filter(function (r) { return !r.void && r.date >= view.from && r.date <= view.to; })
      .sort(function (a, b) { return a.date.localeCompare(b.date) || a.no.localeCompare(b.no); });
    return receipts;
  }
  // ---------- 會計：收支帳與請款 ----------
  var INCOME_CATS = ['緣金', '管委費', '活動費', '公關費', '期初結餘'];
  var EXPENSE_CATS = ['管委費', '水電費', '設置費', '租賃費', '文具費', '金香費', '活動費', '公關費', '花果費', '餐費', '茶水費', '場佈費', '雜支'];
  var OPENING = '期初結餘'; // 固定類別：公開填寫與入帳單不會出現
  // 類別清單：設定裡沒改過就用預設
  function catList(k) {
    var saved = (S.get('settings', 'cats') || {})[k];
    return (saved || (k === 'in' ? INCOME_CATS : EXPENSE_CATS).map(function (n) { return { name: n }; })).map(function (c) { return { name: c.name, off: !!c.off, keys: c.keys != null ? c.keys : window.Subjects.KEYS[c.name] || '' }; });
  }
  // 下拉選單只列使用中的；舊紀錄原本的類別即使已停用或刪除也保留
  function catOptions(k, current) {
    var names = catList(k).filter(function (c) { return !c.off; }).map(function (c) { return c.name; });
    if (current && names.indexOf(current) < 0) names.push(current);
    return names;
  }
  function catKeys(k) { var m = {}; catList(k).forEach(function (c) { m[c.name] = c.keys; }); return m; }
  // 同樣的品名以前記過哪個科目，就沿用（作廢、退回的單不算）
  function pastCat(k) {
    var kind = k === 'in' ? '收入' : '支出';
    var rows = S.all('ledger').filter(function (e) { return e.kind === kind; })
      .concat(S.all('claims').filter(function (c) { return isIn(c) === (k === 'in') && c.status !== 'void' && c.status !== 'rejected'; }))
      .sort(function (a, b) { return String(b.updatedAt).localeCompare(String(a.updatedAt)); });
    return function (text) {
      var hit = text && rows.filter(function (r) { return r.item === text || r.title === text; })[0];
      return hit ? hit.category : '';
    };
  }
  function saveCats(k, list) { var v = { id: 'cats' }; v.in = catList('in'); v.out = catList('out'); v[k] = list; S.put('settings', v); }
  function catTable(k) {
    var btn = function (act, i, text, cls) { return '<button class="' + cls + ' small" data-act="' + act + '" data-id="' + k + ':' + i + '">' + text + '</button> '; };
    var title = k === 'in' ? '收入類別' : '支出類別';
    return '<div class="head"><h2>' + title + '</h2><button data-act="newCat" data-id="' + k + '">＋ 新增' + title + '</button></div>' +
      table(['類別', '細項（品名對照）', '狀態', ''], catList(k).map(function (c, i) {
        return '<tr><td>' + esc(c.name) + '</td><td class="muted">' + esc(c.keys) + '</td><td>' + (c.off ? '停用' : '使用中') + '</td><td>' + (c.name === OPENING ? '<span class="muted">固定類別</span>' : btn('renameCat', i, '修改', 'ghost') + btn('toggleCat', i, c.off ? '啟用' : '停用', 'ghost') + btn('delCat', i, '刪除', 'danger')) + '</td></tr>';
      }));
  }
  // 至少留一個可選的類別
  function keepsOne(list) { return list.some(function (c) { return !c.off && c.name !== OPENING; }); }
  function catForm(k, i) {
    var list = catList(k), old = i == null ? '' : list[i].name, keys = i == null ? '' : list[i].keys;
    modal((old ? '修改類別' : '新增' + (k === 'in' ? '收入' : '支出') + '類別'), field('名稱', 'name', old, 'required maxlength="12"') + field('細項（品名有這些字就自動帶入，用、分開）', 'keys', keys, 'maxlength="200"') + (old ? '<p class="hint">改名時，已經記在這個類別的帳目和單據會一起改名。</p>' : ''),
      function (v) {
        var name = v.name.trim();
        if (!name) return '請填名稱';
        if (name !== old && list.some(function (c) { return c.name === name; })) return '已經有同名的類別';
        if (!old) list.push({ name: name, keys: v.keys.trim() }); else { list[i].name = name; list[i].keys = v.keys.trim(); }
        saveCats(k, list);
        if (old && name !== old) {
          var kind = k === 'in' ? '收入' : '支出';
          S.all('ledger').forEach(function (e) { if (e.kind === kind && e.category === old) S.put('ledger', { id: e.id, category: name }); });
          S.all('claims').forEach(function (c) { if (isIn(c) === (k === 'in') && c.category === old) S.put('claims', { id: c.id, category: name }); });
        }
      });
  }
  // 請款單（付錢）與入帳單（收錢）同存一張表，入帳單多一個 type: 'in'。approved 是舊版狀態，視同待處理
  function isIn(c) { return c.type === 'in'; }
  function slipStatus(c) {
    if (c.status === 'paid') return isIn(c) ? '已收款' : '付款完成';
    if (c.status === 'rejected') return '已退回';
    if (c.status === 'void') return '已作廢';
    return isIn(c) ? '待收款' : '待付款';
  }
  function slipOpen(c) { return c.status === 'pending' || c.status === 'approved'; }
  function slips(income) { return S.all('claims').filter(function (c) { return isIn(c) === income; }); }
  // 後端更新前沒有這兩張資料表，先不顯示，避免記了卻傳不上去
  function canBooks() { return !S.cloud || !!(S.auth.me() && S.auth.me().books); }
  function sumOf(a) { return a.reduce(function (n, x) { return n + x.amount; }, 0); }
  // 點燈收據自動算收入，加上手動記的帳
  function bookRows() {
    return S.all('receipts').filter(function (r) { return !r.void; }).map(function (r) {
      return { date: r.date, kind: '收入', category: '點燈', item: '收據 ' + r.no + '　' + r.payer, amount: r.total, method: r.method, auto: '點燈收據' };
    }).concat(S.all('ledger').map(function (e) { return Object.assign({ codes: e.claimId ? fileCodes(S.get('claims', e.claimId)) : '', auto: e.claimId ? (e.kind === '收入' ? '入帳單' : '請款單') : '' }, e); }))
      .sort(function (a, b) { return b.date.localeCompare(a.date) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
  }
  function periodRows() { return bookRows().filter(function (r) { return r.date >= view.bfrom && r.date <= view.bto; }); }
  function moneyTabs(cur) {
    var open = function (income) { return slips(income).filter(slipOpen).length; };
    return '<h1>會計</h1><div class="tabs">' + [['money', '收支帳'], ['money/claims', '請款單（' + open(false) + '）'], ['money/income', '入帳單（' + open(true) + '）'], ['money/lamps', '點燈收費']].map(function (t) {
      return '<a href="#/' + t[0] + '"' + (t[0] === cur ? ' class="on"' : '') + '>' + t[1] + '</a>';
    }).join('') + '</div>';
  }
  // ---------- 委員會費 ----------
  function duesRecords() { return S.all('ledger').filter(function (e) { return e.memberId && e.months; }); }
  function paidMonths(memberId, year) {
    var set = new Set();
    duesRecords().forEach(function (e) { if (e.memberId === memberId) e.months.forEach(function (m) { if (+m.slice(0, 4) === year) set.add(+m.slice(5)); }); });
    return Array.from(set).sort(function (a, b) { return a - b; });
  }
  // [1,2,3,5] → 1-3、5月
  function monthsText(list) {
    var out = [];
    list.forEach(function (m) { var last = out[out.length - 1]; if (last && last[1] === m - 1) last[1] = m; else out.push([m, m]); });
    return out.map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '-' + r[1]; }).join('、') + (out.length ? '月' : '');
  }
  function duesYear() { return view.duesYear || +today().slice(0, 4); }
  pages.committee = function () {
    var year = duesYear(), members = committee(), books = canBooks(), total = 0, now = today();
    // 到目前為止應該繳到幾月
    var due = year < +now.slice(0, 4) ? 12 : year > +now.slice(0, 4) ? 0 : +now.slice(5, 7);
    var records = !books ? [] : duesRecords().filter(function (e) { return e.months.some(function (m) { return +m.slice(0, 4) === year; }); })
      .sort(function (a, b) { return b.date.localeCompare(a.date); });
    var late = 0;
    var rows = members.map(function (b) {
      var who = '<td>' + link(b.id) + '<br><span class="muted">' + esc(committeeTitle(b)) + '</span></td>';
      var edit = '<button class="ghost small" data-act="editMember" data-id="' + esc(b.id) + '">修改</button>';
      if (!books) return '<tr>' + who + '<td>' + esc(b.mobile || b.phone || '') + '</td><td>' + edit + '</td></tr>';
      var paid = paidMonths(b.id, year);
      var sum = records.filter(function (e) { return e.memberId === b.id; }).reduce(function (n, e) {
        return n + e.amount * e.months.filter(function (m) { return +m.slice(0, 4) === year; }).length / e.months.length;
      }, 0);
      total += sum;
      var owe = 0;
      for (var m = 1; m <= due; m++) if (paid.indexOf(m) < 0) owe++;
      if (owe) late++;
      var dots = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) {
        var ok = paid.indexOf(m) >= 0;
        return '<span class="month' + (ok ? ' paid' : m <= due ? ' owe' : '') + '" title="' + m + '月' + (ok ? '已繳' : '未繳') + '">' + m + '</span>';
      }).join('');
      return '<tr>' + who + '<td>' + (b.fee ? money(b.fee) : '<span class="muted">未設定</span>') + '</td><td><div class="months">' + dots + '</div>' +
        (paid.length === 12 ? '<span class="tag ok">全年繳清</span>' : owe ? '<span class="tag warn">欠 ' + owe + ' 個月' + (b.fee ? '　' + money(owe * b.fee) : '') + '</span>' : '') + '</td><td>' + money(Math.round(sum)) + '</td><td>' +
        (paid.length < 12 ? '<button class="primary small" data-act="payDues" data-id="' + esc(b.id) + '">收款</button> ' : '') + edit + '</td></tr>';
    });
    var html = '<h1>委員</h1><p><button class="primary" data-act="addMember">＋ 新增委員</button></p>';
    var empty = '還沒有委員名單，按「新增委員」從信徒資料挑選。';
    if (!books) return html + table(['委員', '電話', ''], rows, empty);
    return html + '<p><button class="ghost small" data-act="duesYear" data-id="' + (year - 1) + '">◀ 前一年</button> <b>' + (year - 1911) + ' 年</b> <button class="ghost small" data-act="duesYear" data-id="' + (year + 1) + '">下一年 ▶</button></p>' +
      '<p class="total">委員 ' + members.length + ' 位　本年度會費已收 <b>' + money(Math.round(total)) + '</b>　有欠費 ' + late + ' 位</p>' +
      table(['委員', '月費', '繳費進度', '已繳金額', ''], rows, empty) +
      '<h2>繳款紀錄</h2>' + table(['收款日期', '委員', '月份', '金額', '方式', ''], records.map(function (e) {
        var months = e.months.filter(function (m) { return +m.slice(0, 4) === year; }).map(function (m) { return +m.slice(5); });
        return '<tr><td>' + roc(e.date) + '</td><td>' + esc(believerName(e.memberId)) + '</td><td>' + monthsText(months) + '</td><td>' + money(e.amount) + '</td><td>' + esc(e.method) + '</td><td><button class="danger small" data-act="delEntry" data-id="' + esc(e.id) + '">刪除</button></td></tr>';
      }), '這一年還沒有繳款紀錄');
  };
  function kinForm(id) {
    var b = S.get('believers', id);
    var label = function (x) { return x.name + (x.mobile ? '（' + x.mobile + '）' : x.address ? '（' + x.address + '）' : ''); };
    var d = modal('連結 ' + b.name + ' 的關係人',
      '<label class="wide">信徒 *<input type="search" name="who" autocomplete="off" placeholder="打姓名、電話或地址搜尋"></label><input type="hidden" name="believerId"><p class="who"></p>' +
      select('這位是 ' + esc(b.name) + ' 的', 'rel', ['配偶', '兒子', '女兒', '父親', '母親', '哥哥', '弟弟', '姊姊', '妹妹', '爺爺', '奶奶', '外公', '外婆', '孫子', '孫女', '親戚', '友'], '配偶'),
      function (v) {
        if (!v.believerId) return '請從搜尋結果點選信徒（新信徒請先到「信徒資料」新增）';
        var x = S.get('believers', v.believerId);
        S.put('believers', { id: x.id, note: [x.note, '關係人：' + b.name + '(' + v.rel + ')'].filter(Boolean).join('；') });
      });
    bindPicker(d, S.all('believers').filter(function (x) { return x.id !== id; }).sort(byZh(function (x) { return x.name; })), label);
  }
  function memberForm(id) {
    var b = id && S.get('believers', id);
    var label = function (x) { return x.name + (x.mobile ? '（' + x.mobile + '）' : x.address ? '（' + x.address + '）' : ''); };
    var d = modal(b ? '修改委員：' + b.name : '新增委員',
      (b ? '<input type="hidden" name="believerId" value="' + esc(id) + '">' : '<label class="wide">信徒 *<input type="search" name="who" autocomplete="off" placeholder="打姓名、電話或地址搜尋"></label><input type="hidden" name="believerId"><p class="who"></p>') +
      '<div class="grid">' + field(b ? '委員職稱（清空就從名單移除）' : '委員職稱 *', 'committee', b ? committeeTitle(b) : '委員', 'maxlength="20"') + field('每月會費', 'fee', b && b.fee || '', 'type="number" min="0"') + '</div>',
      function (v) {
        if (!v.believerId) return '請從搜尋結果點選信徒（新信徒請先到「信徒資料」新增）';
        if (!b && !v.committee.trim()) return '請填委員職稱';
        S.put('believers', { id: v.believerId, committee: v.committee.trim(), fee: Number(v.fee) || 0 });
      });
    if (!b) bindPicker(d, S.all('believers').filter(function (x) { return !committeeTitle(x); }).sort(byZh(function (x) { return x.name; })), label);
  }
  function duesForm(id) {
    var b = S.get('believers', id), year = duesYear(), paid = paidMonths(id, year);
    var all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], first = all.filter(function (m) { return paid.indexOf(m) < 0; })[0] || 1;
    var opts = all.map(function (m) { return [m, m + '月']; });
    var d = modal('收會費：' + b.name + '（' + (year - 1911) + ' 年）',
      (paid.length ? '<p class="hint">已繳：' + monthsText(paid) + '</p>' : '') +
      '<div class="grid">' + select('從', 'from', opts, first) + select('到', 'to', opts, first) + field('每月會費', 'fee', b.fee || '', 'type="number" min="1" required') +
      field('實收金額', 'amount', b.fee || '', 'type="number" min="1" required') + field('收款日期', 'date', today(), 'type="date" required') + select('收款方式', 'method', ['現金', '匯款', '其他'], '現金') + '</div>',
      function (v) {
        var from = +v.from, to = +v.to;
        if (to < from) return '「到」的月份要在「從」之後';
        var months = all.filter(function (m) { return m >= from && m <= to; });
        var dup = months.filter(function (m) { return paid.indexOf(m) >= 0; });
        if (dup.length) return monthsText(dup) + '已經繳過了';
        if (!(Number(v.amount) > 0)) return '請填金額';
        S.put('ledger', { kind: '收入', category: '管委費', date: v.date, amount: Number(v.amount), method: v.method, memberId: id,
          item: b.name + ' ' + (year - 1911) + '年' + monthsText(months) + '委員會費', months: months.map(function (m) { return year + '-' + String(m).padStart(2, '0'); }) });
        if (Number(v.fee) > 0 && Number(v.fee) !== b.fee) S.put('believers', { id: id, fee: Number(v.fee) });
      }, '收款');
    var form = $('form', d);
    var recount = function (e) {
      var f = form.elements;
      if (e.target === f.from && +f.to.value < +f.from.value) f.to.value = f.from.value;
      var n = +f.to.value - +f.from.value + 1;
      if (e.target !== f.amount && +f.fee.value > 0 && n > 0) f.amount.value = +f.fee.value * n;
    };
    form.addEventListener('input', recount);
    form.addEventListener('change', function (e) { if (e.target.tagName === 'SELECT') recount(e); });
  }
  function ledgerPage() {
    var all = bookRows(), rows = periodRows();
    var of = function (a, kind) { return sumOf(a.filter(function (r) { return r.kind === kind; })); };
    return moneyTabs('money') + '<p><button class="primary" data-act="newIncome">＋ 記收入</button> <button data-act="newExpense">＋ 記支出</button></p>' +
      '<div class="filters"><label>從<input type="date" id="bfrom" value="' + view.bfrom + '"></label><label>到<input type="date" id="bto" value="' + view.bto + '"></label><button data-act="ledgerCsv">匯出 CSV</button></div>' +
      '<p class="total">期間收入 ' + money(of(rows, '收入')) + '　支出 ' + money(of(rows, '支出')) + '　收支 ' + money(of(rows, '收入') - of(rows, '支出')) + '</p>' +
      '<p class="muted">累計結餘（全部紀錄）' + money(of(all, '收入') - of(all, '支出')) + '</p>' +
      table(['日期', '類別', '摘要', '收入', '支出', ''], rows.map(function (r) {
        return '<tr><td>' + roc(r.date) + '</td><td>' + esc(r.category) + '</td><td>' + esc(r.item) + ' <span class="muted">' + esc(r.method) + '</span>' + (r.codes ? '<br><span class="muted">附件 ' + esc(r.codes) + '</span>' : '') + '</td><td>' + (r.kind === '收入' ? money(r.amount) : '') + '</td><td>' + (r.kind === '支出' ? money(r.amount) : '') + '</td><td>' +
          (r.auto ? '<span class="muted">' + r.auto + '</span>' : '<button class="ghost small" data-act="editEntry" data-id="' + esc(r.id) + '">修改</button> <button class="danger small" data-act="delEntry" data-id="' + esc(r.id) + '">刪除</button>') + '</td></tr>';
      }), '這段期間沒有紀錄');
  }
  function entryForm(e, kind) {
    var cats = catOptions((e.kind || kind) === '收入' ? 'in' : 'out', e.category);
    var d = modal((e.id ? '修改' : '記') + (e.kind || kind),
      '<div class="grid">' + field('日期', 'date', e.date || today(), 'type="date" required') + select('類別', 'category', cats, e.category) +
      field('金額', 'amount', e.amount, 'type="number" min="1" required') + select('方式', 'method', ['現金', '匯款', '其他'], e.method || '現金') + '</div>' + field('摘要', 'item', e.item, 'required maxlength="100"'),
      function (v) {
        if (!(Number(v.amount) > 0)) return '請填金額';
        if (!v.item.trim()) return '請填摘要';
        S.put('ledger', { id: e.id, kind: e.kind || kind, date: v.date, category: v.category, amount: Number(v.amount), method: v.method, item: v.item.trim() });
      });
    var k = (e.kind || kind) === '收入' ? 'in' : 'out';
    if (!e.id) window.Subjects.bind($('form', d), ['item'], cats, catKeys(k), pastCat(k));
  }
  function claimsPage(income) {
    var rank = function (c) { return slipOpen(c) ? 0 : c.status === 'paid' ? 1 : 2; };
    var list = slips(income).sort(function (a, b) { return rank(a) - rank(b) || String(b.createdAt).localeCompare(String(a.createdAt)); });
    var btn = function (act, id, text, cls) { return '<button class="' + cls + ' small" data-act="' + act + '" data-id="' + esc(id) + '">' + text + '</button> '; };
    return moneyTabs(income ? 'money/income' : 'money/claims') + '<p><button class="primary" data-act="' + (income ? 'newSlip' : 'newClaim') + '">＋ 新增' + (income ? '入帳單' : '請款單') + '</button> <button data-act="slipLink" data-id="' + (income ? 'in' : 'out') + '">填寫連結</button></p>' +
      table(['單號／日期', income ? '繳款人' : '請款人', income ? '名稱' : '項目／廠商', '用途／附件', '金額', '狀態／操作'], list.map(function (c) {
        var ops = '';
        if (slipOpen(c)) ops = (isAdmin() ? btn('payClaim', c.id, income ? '已收款' : '付款完成', 'primary') : '') + btn('editClaim', c.id, '修改', 'ghost') + (isAdmin() && !income ? btn('rejectClaim', c.id, '退回', 'danger') : '') + btn('delClaim', c.id, '刪除', 'danger');
        if (c.status === 'paid' && isAdmin()) ops += btn('voidClaim', c.id, '作廢', 'danger');
        ops += btn('printClaim', c.id, '列印', 'ghost');
        return '<tr><td>' + esc(c.no) + '<br><span class="muted">' + roc(c.date) + '</span>' + (c.source === 'link' ? '<br><span class="tag warn">連結填寫</span>' : '') + '</td><td>' + esc(c.applicant) + '</td><td>' + esc(c.title || c.item) + (c.payee ? '<br><span class="muted">' + esc(c.payee) + '</span>' : '') + '</td><td>' + esc(c.item) + (c.files && c.files.length ? '<br>' + fileButtons(c.files, 'open', c.id) : '') + '</td><td>' + money(c.amount) + '</td><td><span class="tag' + (c.status === 'paid' ? ' ok' : slipOpen(c) ? ' warn' : '') + '">' + slipStatus(c) + '</span><br>' + (c.status === 'void' ? '<span class="muted">' + esc(c.voidReason || '') + '</span><br>' : '') + ops + '</td></tr>';
      }), income ? '還沒有入帳單' : '還沒有請款單');
  }

  // 免登入填寫連結：網址帶金鑰，更換金鑰後舊連結失效
  function slipLink(type) {
    var key = settings().slipKey;
    var fresh = function () { return Array.from(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); };
    if (!key) {
      if (!isAdmin()) return alert('請管理員先按一次「填寫連結」啟用');
      key = fresh();
      S.put('settings', { id: 'temple', slipKey: key });
    }
    var url = new URL('slip.html', location.href.split(/[?#]/)[0]).href + '#t=' + type + '&k=' + key;
    var d = modal((type === 'in' ? '入帳單' : '請款單') + '填寫連結',
      '<label class="wide">把這個連結傳給要填寫的人，不需登入<textarea readonly rows="4">' + esc(url) + '</textarea></label>' +
      '<p><button type="button" class="primary" data-copy>複製連結</button> ' + (isAdmin() ? '<button type="button" class="danger small" data-reset>更換連結（舊的失效）</button>' : '') + '</p>' +
      '<p class="muted">拿到連結的人只能送單，看不到任何資料。剛產生的連結請等右上角顯示「已同步」再傳。</p>');
    $('[data-copy]', d).onclick = function (e) {
      var box = $('textarea', d), done = function () { e.target.textContent = '已複製'; };
      var manual = function () { box.select(); e.target.textContent = '請長按或按 Ctrl+C 複製'; };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, manual); else manual();
    };
    var reset = $('[data-reset]', d);
    if (reset) reset.onclick = function () {
      if (!confirm('更換後，之前傳出去的請款單與入帳單連結都會失效。確定？')) return;
      S.put('settings', { id: 'temple', slipKey: fresh() });
      d.close(); d.remove();
      slipLink(type);
    };
  }

  // 附件：雲端模式存到宮廟雲端硬碟，本機模式直接存在紀錄裡
  var MAX_FILES = 5;
  function readDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('讀取檔案失敗')); };
      r.readAsDataURL(blob);
    });
  }
  async function prepareFile(f) {
    if (f.type === 'application/pdf') {
      if (f.size > 5 * 1024 * 1024) throw new Error('PDF 請小於 5MB');
      return { name: f.name, data: await readDataUrl(f) };
    }
    if (!/^image\//.test(f.type)) throw new Error('附件只能是照片或 PDF');
    var img = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(img.width, img.height));
    var cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    var g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    return { name: f.name.replace(/\.\w+$/, '') + '.jpg', data: cv.toDataURL('image/jpeg', 0.8) };
  }
  async function storeFile(f) {
    var p = await prepareFile(f);
    if (!S.cloud) return p;
    var j = await S.api('upload', { name: p.name, data: p.data });
    return { name: p.name, id: j.id };
  }
  // 附件編號＝民國年月-流水號。雲端模式由後端統一發號（避免重號），本機模式在這裡發
  function assignCodes(files) {
    if (S.cloud) return files;
    var d = today(), ym = (+d.slice(0, 4) - 1911) + d.slice(5, 7), max = 0;
    var seen = function (f) { if (f.code && f.code.indexOf(ym + '-') === 0) max = Math.max(max, Number(f.code.split('-')[1]) || 0); };
    S.all('claims').forEach(function (c) { (c.files || []).forEach(seen); });
    files.forEach(seen);
    return files.map(function (f) { return f.code ? f : Object.assign({}, f, { code: ym + '-' + String(++max).padStart(3, '0') }); });
  }
  function fileCodes(c) { return ((c && c.files) || []).map(function (f) { return f.code; }).filter(Boolean).join('、'); }
  function fileButtons(files, act, claimId) {
    files = files || [];
    return files.map(function (f, i) {
      return '<button type="button" class="ghost small" data-' + (act === 'rm' ? 'rm="' + i + '"' : 'act="openFile" data-id="' + esc(claimId) + ':' + i + '"') + '>' + (act === 'rm' ? '✕ ' : '📎 ') + esc(f.code || f.name) + '</button> ';
    }).join('');
  }
  async function openFile(key) {
    var p = key.split(':'), c = S.get('claims', p[0]), f = c && (c.files || [])[+p[1]];
    if (!f) return;
    try {
      var data = f.data || (await S.api('file', { id: f.id })).data;
      var pdf = data.indexOf('data:application/pdf') === 0;
      modal('附件 ' + (f.code || '（編號產生中）'), '<p class="muted">' + esc(f.name) + '</p>' + (pdf ? '' : '<img src="' + esc(data) + '" alt="附件" style="max-width:100%">') + '<p><a href="' + esc(data) + '" download="' + esc((f.code ? f.code + '_' : '') + f.name) + '">下載附件</a></p>');
    } catch (e) { alert('附件讀取失敗：' + e.message); }
  }
  // 以前單據與帳目用過的名稱，常用的排前面（作廢、退回與委員會費不列）
  function pastTitles(income) {
    var count = new Map();
    var add = function (t) { t = (t || '').trim(); if (t) count.set(t, (count.get(t) || 0) + 1); };
    slips(income).forEach(function (c) { if (c.status !== 'void' && c.status !== 'rejected') add(c.title); });
    S.all('ledger').forEach(function (e) { if (!e.claimId && !e.memberId && e.kind === (income ? '收入' : '支出') && e.category !== OPENING) add(e.item); });
    return Array.from(count.keys()).sort(function (a, b) { return count.get(b) - count.get(a); });
  }
  function claimForm(c, income) {
    c = c || {};
    income = income || isIn(c);
    var who = income ? '繳款人名稱' : '請款人名稱', label = income ? '入帳單' : '請款單';
    var cats = catOptions(income ? 'in' : 'out', c.category).filter(function (x) { return x !== OPENING; });
    var me = S.cloud && S.auth.me(), files = (c.files || []).slice(), busy = false;
    var members = income ? [] : committee(), mine = me && members.some(function (b) { return b.name === me.name; }) ? me.name : '';
    var d = modal((c.id ? '修改' : '新增') + label,
      '<div class="grid">' + field(who + ' *', 'applicant', c.applicant || mine, 'required maxlength="30"' + (income ? '' : ' list="committeeList" placeholder="點一下選委員，或自行輸入"')) + field(income ? '名稱 *' : '項目 *', 'title', c.title, 'required maxlength="50" list="titleList" autocomplete="off"') + field('金額 *', 'amount', c.amount, 'type="number" min="1" required') +
      (income ? '' : field('廠商名稱 *', 'payee', c.payee, 'required maxlength="50"')) + field(income ? '收款日期' : '請款日期', 'date', c.date || today(), 'type="date" required') +
      select('類別', 'category', cats, c.category) +
      select(income ? '收款方式' : '付款方式', 'method', ['現金', '匯款', '其他'], c.method || '現金') + '</div>' +
      area('用途 *', 'item', c.item, 2) +
      '<datalist id="titleList">' + pastTitles(income).map(function (t) { return '<option value="' + esc(t) + '"></option>'; }).join('') + '</datalist>' +
      '<datalist id="committeeList">' + members.map(function (b) { return '<option value="' + esc(b.name) + '">' + esc(committeeTitle(b)) + '</option>'; }).join('') + '</datalist>' +
      '<label class="wide">附件（收據、發票照片或 PDF，最多 ' + MAX_FILES + ' 個）<input type="file" class="attach" accept="image/*,application/pdf" multiple></label><p class="filelist"></p>',
      function (v) {
        if (busy) return '附件還在上傳，請稍候';
        if (!(Number(v.amount) > 0)) return '請填金額';
        var payee = (v.payee || '').trim();
        if (!v.title.trim() || !v.item.trim() || !v.applicant.trim() || (!income && !payee)) return (income ? '名稱、用途、' : '項目、廠商名稱、用途、') + who + '都要填';
        var id = c.id || S.uid(), no = c.no || roc(v.date).replace(/\//g, '') + '-' + id.slice(-3).toUpperCase();
        S.put('claims', { id: id, no: no, status: 'pending', title: v.title.trim(), date: v.date, applicant: v.applicant.trim(), category: v.category, amount: Number(v.amount), payee: payee, type: income ? 'in' : 'out', method: v.method, item: v.item.trim(), files: assignCodes(files) });
      });
    var k = income ? 'in' : 'out';
    if (!c.id) window.Subjects.bind($('form', d), ['title', 'item'], cats, catKeys(k), pastCat(k));
    var show = function () { $('.filelist', d).innerHTML = fileButtons(files, 'rm'); };
    show();
    $('.filelist', d).onclick = function (e) {
      var b = e.target.closest('[data-rm]');
      if (b) { files.splice(+b.dataset.rm, 1); show(); }
    };
    $('.attach', d).onchange = async function (e) {
      var input = e.target, picked = Array.from(input.files), err = $('.err', d);
      input.disabled = busy = true;
      err.textContent = '附件上傳中…';
      try {
        for (var i = 0; i < picked.length; i++) {
          if (files.length >= MAX_FILES) throw new Error('附件最多 ' + MAX_FILES + ' 個');
          files.push(await storeFile(picked[i]));
          show();
        }
        err.textContent = '';
      } catch (ex) { err.textContent = '附件失敗：' + ex.message; }
      input.value = '';
      input.disabled = busy = false;
    };
  }
  function printClaim(c) {
    var income = isIn(c), row = function (k, v) { return '<tr><th>' + k + '</th><td>' + esc(v) + '</td></tr>'; };
    printHtml('<div class="receipt"><h1>' + esc(settings().name || '') + '　' + (income ? '入帳單' : '請款單') + '</h1><table>' + row('單號', c.no) + row(income ? '名稱' : '項目', c.title || c.item) + (income ? '' : row('廠商名稱', c.payee)) + row('用途', c.item) + row('金額', money(c.amount)) +
      row(income ? '收款日期' : '請款日期', roc(c.date)) + row(income ? '繳款人名稱' : '請款人名稱', c.applicant) + row('類別', c.category) + row(income ? '收款方式' : '付款方式', c.method) + row('附件編號', fileCodes(c) || '無') +
      row('狀態', slipStatus(c) + (c.status === 'void' ? '（' + (c.voidReason || '') + '）' : '')) + (c.paidDate && !income ? row('付款日期', roc(c.paidDate)) : '') +
      '</table><p class="sign">' + (income ? '繳款人：＿＿＿＿　　經收：＿＿＿＿' : '請款人：＿＿＿＿　　會計：＿＿＿＿') + '</p></div>');
  }

  pages.money = function (sub) {
    if (!canBooks()) return '<h1>會計</h1><p class="empty">你沒有查看會計的權限，請聯絡管理員</p>';
    if (sub === 'claims' || sub === 'income') return claimsPage(sub === 'income');
    if (sub !== 'lamps') return ledgerPage();
    var lamps = lampsOf(view.year), rows = lampTypes().map(function (t) {
      var l = lamps.filter(function (x) { return x.typeId === t.id; });
      var paid = l.filter(function (x) { return x.receiptId; });
      var sum = function (a) { return a.reduce(function (n, x) { return n + x.amount; }, 0); };
      return '<tr><td>' + esc(t.name) + '</td><td>' + l.length + '</td><td>' + money(sum(l)) + '</td><td>' + money(sum(paid)) + '</td><td>' + money(sum(l) - sum(paid)) + '</td></tr>';
    });
    var rs = moneyData(), total = rs.reduce(function (n, r) { return n + r.total; }, 0);
    var by = {};
    rs.forEach(function (r) { by[r.method] = (by[r.method] || 0) + r.total; });
    return moneyTabs('money/lamps') + '<div class="head"><h2>收費與帳款</h2><select id="year" aria-label="年度">' + yearOptions(view.year) + '</select></div>' +
      '<h2>' + yearLabel(view.year) + '各燈種</h2>' + table(['燈種', '盞數', '應收', '已收', '未收'], rows) +
      '<h2>收款明細</h2><div class="filters"><label>從<input type="date" id="from" value="' + view.from + '"></label><label>到<input type="date" id="to" value="' + view.to + '"></label><button data-act="moneyCsv">匯出 CSV</button></div>' +
      '<p class="total">期間實收 ' + money(total) + '　' + Object.keys(by).map(function (k) { return esc(k) + ' ' + money(by[k]); }).join('、') + '</p>' +
      table(['收據', '日期', '繳款人', '方式', '金額', ''], rs.map(function (r) {
        return '<tr><td>' + esc(r.no) + '</td><td>' + roc(r.date) + '</td><td>' + esc(r.payer) + '</td><td>' + esc(r.method) + '</td><td>' + money(r.total) + '</td><td><button class="ghost small" data-act="reprint" data-id="' + esc(r.id) + '">列印</button><button class="ghost small" data-act="voidReceipt" data-id="' + esc(r.id) + '">作廢</button></td></tr>';
      }), '這段期間沒有收款');
  };

  // ---------- 信徒線上登記 ----------
  function pendingApps() {
    return S.all('applications').filter(function (a) { return a.status === 'pending'; }).sort(function (a, b) { return a.createdAt.localeCompare(b.createdAt); });
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  // 同名且（電話相同或生日相同）視為同一位
  function findBeliever(p, app) {
    var addr = function (s) { return String(s || '').replace(/\s/g, '').replace(/臺/g, '台'); };
    var same = S.all('believers').filter(function (b) { return b.name === p.name; });
    var strong = same.find(function (b) {
      return (digits(b.mobile) === digits(app.phone) || digits(b.phone) === digits(app.phone) || (addr(b.address) && addr(b.address) === addr(p.address || app.address)) ||(p.bY && b.bCal === p.bCal && b.bY === p.bY && b.bM === p.bM && b.bD === p.bD));
    });
    if (strong) return strong;
    // 全名單只有一位同名、生日也不衝突，就視為同一位（確認畫面會標示，由人員核對）
    var day = function (x) { return lunarText(x).split(' ').slice(0, 2).join(' '); };
    if (same.length === 1 && (!p.bY || !same[0].bY || day(p) === day(same[0]))) return same[0];
  }
  function regUrl() { return new URL('register.html', location.href.split('#')[0]).href; }
  pages.online = function () {
    var list = pendingApps();
    var head = lampTabs('online');
    if (!S.cloud) return head + '<p class="empty">雲端版才有線上登記</p>';
    head += settings().regOpen
      ? '<p class="banner">已開放。把這個連結傳給信徒：<br><a href="' + esc(regUrl()) + '" target="_blank" rel="noopener">' + esc(regUrl()) + '</a><br><button data-act="copyReg">複製連結</button></p>'
      : '<p class="banner">目前未開放。請到 <a href="#/settings">設定</a> 勾選「開放信徒線上登記」。</p>';
    return head + (list.length ? list.map(function (a) {
      return '<article class="consult"><p><b>' + esc(a.contact) + '</b>　' + esc(a.phone) + '　<span class="tag">' + yearLabel(a.year) + '</span><span class="tag">編號 ' + esc(a.code) + '</span></p><p class="muted">' + esc(a.address) + '　' + roc(a.createdAt.slice(0, 10)) + ' 送出' + (a.pay ? '　繳費方式：<b>' + esc(a.pay) + '</b>' : '') + '</p>' +
        table(['點燈人', '生日', '燈別', ''], a.people.map(function (p) {
          return '<tr><td>' + esc(p.name) + (p.address && p.address !== a.address ? '<br><span class="muted">' + esc(p.address) + '</span>' : '') + '</td><td>' + esc(lunarText(findBeliever(p, a) || {}) || lunarText(p) || '未填') + '</td><td>' + p.lamps.map(function (t) { return esc(typeName(t)); }).join('、') + '</td><td>' + (findBeliever(p, a) ? '<span class="tag ok">已有資料</span><br><span class="muted">' + esc(findBeliever(p, a).address || '無地址') + '</span>' : '<span class="tag">新信徒</span>') + '</td></tr>';
        })) + (a.note ? '<p>備註：' + esc(a.note) + '</p>' : '') +
        '<p><button class="primary" data-act="approve" data-id="' + esc(a.id) + '">確認，建立點燈</button><button class="danger" data-act="reject" data-id="' + esc(a.id) + '">不受理</button></p></article>';
    }).join('') : '<p class="empty">沒有待確認的登記</p>');
  };
  function approve(id) {
    var a = S.get('applications', id);
    if (!a || a.status !== 'pending') return;
    var found = a.people.map(function (p) { return findBeliever(p, a); });
    var known = found.find(Boolean);
    var familyId = (known && (known.familyId || known.id)) || null;
    var ops = [], lampIds = [], skipped = 0, seen = new Set();
    a.people.forEach(function (p, i) {
      var b = found[i], bid = b ? b.id : S.uid() + i;
      if (!familyId) familyId = bid;
      if (!b) ops.push(['believers', { id: bid, name: p.name, gender: p.gender, mobile: a.phone, phone: '', address: p.address || a.address, relation: '', note: '', hour: p.hour, bCal: p.bCal, bY: p.bY, bM: p.bM, bD: p.bD, bLeap: p.bLeap, familyId: a.people.length > 1 || known ? familyId : null }]);
      // 舊信徒沿用原有生日；原本沒有的才補上這次填的
      if (b && !b.bY && p.bY) ops.push(['believers', { id: b.id, bCal: p.bCal, bY: p.bY, bM: p.bM, bD: p.bD, bLeap: p.bLeap }]);
      p.lamps.forEach(function (t) {
        var type = S.get('lampTypes', t), key = bid + '|' + t;
        if (!type) return;
        if (seen.has(key) || hasLamp(bid, t, a.year)) { skipped++; return; }
        seen.add(key);
        var lid = S.uid() + lampIds.length;
        lampIds.push(lid);
        ops.push(['lamps', { id: lid, believerId: bid, typeId: t, year: a.year, amount: Number(type.price) || 0, date: today(), pay: a.pay || '' }]);
      });
    });
    if (known && !known.familyId && a.people.length > 1) ops.push(['believers', { id: known.id, familyId: familyId }]);
    ops.push(['applications', { id: id, status: 'done' }]);
    S.putMany(ops);
    if (skipped) alert(skipped + ' 盞已經登記過，略過');
    if (lampIds.length) payForm(lampIds);
  }

  // ---------- 匯入 ----------
  var IMPORT_FIELDS = [['name', '姓名', /姓名|名字|信徒|大德/], ['gender', '性別', /性別/], ['mobile', '手機', /手機|行動/], ['phone', '市話', /電話|市話/], ['address', '地址', /地址|住址/],
    ['lunar', '農曆生日', /農曆|生辰/], ['solar', '國曆生日', /國曆|陽曆|出生|生日/], ['hour', '時辰', /時辰|出生時/], ['family', '戶號／戶名（同值視為一家）', /戶/], ['relation', '稱謂', /稱謂|關係/], ['note', '備註', /備註|附註/]];
  var sheets = null;
  pages['import'] = function () {
    return '<h1>匯入 Excel</h1><p>支援 .xlsx 與 .csv。第一列要是欄位名稱（姓名、電話、地址、生日…）。匯入前會先讓你確認欄位對應與預覽。</p><p><input type="file" id="file" accept=".xlsx,.csv,.tsv,.txt"></p><div id="map"></div>';
  };
  function renderMap(index) {
    var sh = sheets[index], head = sh.rows[0] || [], used = new Set();
    var guess = {};
    IMPORT_FIELDS.forEach(function (f) {
      var i = head.findIndex(function (h, k) { return !used.has(k) && f[2].test(h); });
      if (i >= 0) { used.add(i); guess[f[0]] = i; }
    });
    var opts = [['', '（不匯入）']].concat(head.map(function (h, i) { return [i, h || '第 ' + (i + 1) + ' 欄']; }));
    $('#map').innerHTML = '<form id="mapForm">' + (sheets.length > 1 ? select('工作表', 'sheet', sheets.map(function (s, i) { return [i, s.name]; }), index) : '') +
      '<div class="grid">' + IMPORT_FIELDS.map(function (f) { return select(f[1], f[0], opts, guess[f[0]]); }).join('') + '</div>' +
      '<label class="check"><input type="checkbox" name="byAddress">沒有戶號時，地址相同的視為一家人</label>' +
      '<p class="hint">共 ' + Math.max(0, sh.rows.length - 1) + ' 列。前 5 列預覽：</p>' +
      table(head.map(esc), sh.rows.slice(1, 6).map(function (r) { return '<tr>' + head.map(function (h, i) { return '<td>' + esc(r[i]) + '</td>'; }).join('') + '</tr>'; })) +
      '<p><button class="primary">開始匯入</button></p></form>';
    var sel = $('#mapForm [name=sheet]');
    if (sel) sel.onchange = function () { renderMap(+sel.value); };
    $('#mapForm').onsubmit = function (e) { e.preventDefault(); runImport(sh, Object.fromEntries(new FormData(e.target))); };
  }
  function runImport(sh, map) {
    if (map.name === '') return alert('請指定哪一欄是姓名');
    var norm = function (s) { return String(s || '').replace(/[\s\-()]/g, ''); };
    var key = function (b) { return [norm(b.name), norm(b.mobile), norm(b.address), b.bY, b.bM, b.bD].join('|'); };
    var seen = new Set(S.all('believers').map(key)), heads = {}, list = [], dup = 0, badDate = [], noName = 0;
    sh.rows.slice(1).forEach(function (row, n) {
      var v = function (f) { return map[f] === '' || map[f] === undefined ? '' : String(row[+map[f]] || '').trim(); };
      if (!v('name')) { noName++; return; }
      var b = { id: S.uid() + n, name: v('name'), gender: /男/.test(v('gender')) ? '男' : /女/.test(v('gender')) ? '女' : '', mobile: v('mobile'), phone: v('phone'), address: v('address'), relation: v('relation'), note: v('note'), hour: '' };
      // Excel 常把手機開頭的 0 吃掉
      if (/^9\d{8}$/.test(b.mobile)) b.mobile = '0' + b.mobile;
      var h = v('hour').replace(/時$/, '');
      if (h && C.HOURS.indexOf(h + '時') >= 0) b.hour = h + '時';
      var raw = v('lunar') || v('solar'), cal = v('lunar') ? 'lunar' : 'solar';
      if (raw) {
        var p = C.parseDate(raw), val = p && { bCal: cal, bY: p.y, bM: p.m, bD: p.d, bLeap: /閏/.test(raw) };
        var x = val && birth(val);
        if (x && x.solar && (cal === 'lunar' || C.validSolar(p.y, p.m, p.d))) Object.assign(b, val);
        else { badDate.push(n + 2); b.note = [b.note, '原始生日：' + raw].filter(Boolean).join('；'); }
      }
      if (seen.has(key(b))) { dup++; return; }
      seen.add(key(b));
      var fk = v('family') || (map.byAddress ? norm(b.address) : '');
      if (fk) {
        if (heads[fk]) { b.familyId = heads[fk].id; heads[fk].familyId = heads[fk].id; }
        else heads[fk] = b;
      }
      list.push(['believers', b]);
    });
    if (!confirm('將新增 ' + list.length + ' 位信徒' + (dup ? '，略過重複 ' + dup + ' 筆' : '') + (noName ? '，略過沒有姓名 ' + noName + ' 列' : '') + (badDate.length ? '。\n有 ' + badDate.length + ' 筆生日看不懂（第 ' + badDate.slice(0, 10).join('、') + ' 列…），原文會放到備註' : '') + '。\n確定匯入？')) return;
    S.putMany(list);
    sheets = null;
    alert('匯入完成');
    location.hash = '#/believers';
  }

  // ---------- 設定 ----------
  pages.settings = function () {
    var t = settings(), conflicts = S.conflicts();
    var html = '<h1>設定</h1><h2>宮廟資料（印在收據上）</h2><form id="temple" class="grid">' + field('宮廟名稱', 'name', t.name) + field('電話', 'phone', t.phone) + field('地址', 'address', t.address, 'class="addr"') + field('問事的主神名單（用、分開）', 'deities', t.deities || DEITIES, 'class="addr" maxlength="200"') +
      (S.cloud ? '<label class="check"><input type="checkbox" name="regOpen"' + (t.regOpen ? ' checked' : '') + '>開放信徒線上登記</label>' + field('線上登記的繳費說明（例：請於 7 日內至宮內繳費）', 'regNote', t.regNote, 'class="addr" maxlength="200"') + field('匯款帳號（銀行、帳號、戶名；信徒選匯款時顯示）', 'bank', t.bank, 'class="addr" maxlength="200"') : '') + '<div><button class="primary">儲存</button></div></form>' +
      '<div class="head"><h2>燈種與金額</h2><button data-act="newType">＋ 新增燈種</button></div>' +
      table(['燈種', '金額', '狀態', ''], lampTypes().map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + money(x.price) + '</td><td>' + (x.off ? '停用' : '使用中') + '</td><td><button class="ghost small" data-act="editType" data-id="' + esc(x.id) + '">修改</button> <button class="danger small" data-act="delType" data-id="' + esc(x.id) + '">刪除</button></td></tr>'; })) +
      (isAdmin() ? catTable('in') + catTable('out') : '') +
      '<h2>備份</h2><p class="muted">' + (S.cloud ? '資料存在雲端硬碟，每天自動備份；這裡可另外下載一份。' : '目前資料只存在這台電腦的瀏覽器裡。清除瀏覽資料或電腦故障會遺失，請定期下載備份。') + '</p>' +
      '<p><button data-act="backup">下載備份檔</button> <label class="filebtn">從備份檔還原<input type="file" id="restore" accept=".json"></label></p>';
    if (conflicts.length) html += '<h2>同步衝突</h2><p class="muted">以下是你改過、但別人先一步修改而沒有套用的內容，請對照後手動補上。</p><pre>' + esc(conflicts.map(function (c) { return c.col + '：' + JSON.stringify(c.mine); }).join('\n')) + '</pre><button data-act="clearConflicts">我已處理完畢</button>';
    if (S.cloud) {
      var me = S.auth.me();
      html += '<h2>帳號</h2><p>' + esc(me.name) + '（' + esc(me.email) + '）<button data-act="logout">登出</button></p>';
    }
    return html;
  };
  function typeForm(t) {
    t = t || {};
    modal(t.id ? '修改燈種' : '新增燈種', '<div class="grid">' + field('名稱', 'name', t.name, 'required') + field('金額', 'price', t.price, 'type="number" min="0" required') + '</div><label class="check"><input type="checkbox" name="off"' + (t.off ? ' checked' : '') + '>停用（不再開放登記，舊紀錄保留）</label>',
      function (v) {
        if (!v.name.trim()) return '請填名稱';
        S.put('lampTypes', { id: t.id, name: v.name.trim(), price: Number(v.price) || 0, off: !!v.off, order: t.order || Date.now() });
      });
  }
  // ---------- 人員與權限（做法同檔期包材管理系統）----------
  var PAGE_LIST = [['believers', '信徒資料'], ['consults', '問事記錄'], ['lamps', '點燈'], ['committee', '委員'], ['money', '會計（含委員會費）'], ['import', '匯入'], ['settings', '設定']];
  var people = null, peopleLoading = false;
  function pageTitle(id) { var p = PAGE_LIST.find(function (x) { return x[0] === id; }); return p ? p[1] : id; }
  function lastLogin(t) {
    if (!t) return '還沒登入過';
    var d = Math.floor((Date.now() - t) / 86400000);
    return d <= 0 ? '今天' : d + ' 天前';
  }
  function loadPeople() {
    if (peopleLoading) return;
    peopleLoading = true;
    S.api('users').then(function (j) {
      peopleLoading = false;
      // 雲端後端還是舊版時沒有 admins 欄位
      people = j.admins ? j : { error: '雲端後端尚未更新' };
      render();
    }, function (e) { peopleLoading = false; people = { error: e.message }; render(); });
  }
  pages.users = function () {
    var head = '<div class="head"><h1>人員與權限</h1><button class="primary" data-act="newUser">＋ 新增人員</button></div>';
    if (!people) { loadPeople(); return head + '<p class="empty">讀取人員名單中…</p>'; }
    if (people.error) return head + '<p class="empty">讀不到人員名單：' + esc(people.error) + '</p><p><button data-act="reloadUsers">重新讀取</button></p>';
    var rows = people.users.map(function (u) {
      var btn = function (act, text, cls) { return '<button class="' + cls + ' small" data-act="' + act + '" data-id="' + esc(u.email) + '">' + text + '</button> '; };
      return '<tr><td><b>' + esc(u.name) + '</b><br><span class="muted">' + esc(u.email) + '</span></td><td><span class="tag' + (u.enabled ? ' ok' : '') + '">' + (u.enabled ? '啟用中' : '已停用') + '</span></td><td>' +
        (u.pages.length ? u.pages.map(function (p) { return '<span class="tag">' + esc(pageTitle(p)) + '</span>'; }).join(' ') : '<span class="muted">只能看首頁</span>') + '</td><td><span class="muted">' + lastLogin(u.lastLogin) + '</span></td><td>' +
        btn('editUser', '修改權限', 'primary') + btn('toggleUser', u.enabled ? '停用' : '啟用', 'ghost') + btn('delUser', '刪除', 'danger') + '</td></tr>';
    });
    return head + '<p class="banner">把同事的 Gmail 加進名單、勾選能用的頁面，同事打開網站用 Google 登入就能進來，不用另外設密碼。不在名單的人看不到任何資料。</p>' +
      table(['姓名／Gmail', '狀態', '可以使用的頁面', '最後登入', ''], rows, '還沒有人員，按「新增人員」輸入同事的 Gmail。') +
      '<h2>管理員</h2><p>' + people.admins.map(function (m) { return '<span class="tag warn">' + esc(m) + '</span>'; }).join(' ') + '</p><p class="muted">管理員可用全部頁面，在雲端後端指定，這裡不能修改。</p>' +
      '<p class="muted">「問事記錄」和「會計」沒勾選的人，資料也不會傳到他的裝置；其他頁面的勾選只控制畫面上看不看得到。</p>';
  };
  function findUser(email) { return people.users.find(function (u) { return u.email === email; }); }
  function saveUser(action, data) {
    S.api(action, data).then(function (j) { people = j; render(); }, function (e) { alert('儲存失敗：' + e.message); });
  }
  function userForm(u) {
    var have = u ? u.pages : ['believers', 'lamps'];
    modal(u ? '修改人員：' + u.name : '新增人員',
      '<label class="wide">Gmail 地址 *<input name="email" type="email" maxlength="120" autocomplete="off" value="' + esc(u ? u.email : '') + '"' + (u ? ' readonly' : '') + '></label>' +
      '<label class="wide">姓名（顯示用）<input name="name" maxlength="30" value="' + esc(u ? u.name : '') + '"></label>' +
      '<p><b>可以使用的頁面</b>（首頁登入後都看得到）</p><div class="grid">' + PAGE_LIST.map(function (p) {
        return '<label class="check"><input type="checkbox" name="p_' + p[0] + '"' + (have.indexOf(p[0]) >= 0 ? ' checked' : '') + '>' + p[1] + '</label>';
      }).join('') + '</div>',
      function (v) {
        var email = v.email.trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'Gmail 地址格式不對';
        if (!u && (findUser(email) || people.admins.some(function (m) { return m.toLowerCase() === email; }))) return '這個 Gmail 已經在名單裡了';
        saveUser('userSave', { email: email, name: v.name.trim(), enabled: u ? u.enabled : true, pages: PAGE_LIST.map(function (p) { return p[0]; }).filter(function (p) { return v['p_' + p]; }) });
      });
  }

  // 先選信徒再點燈
  function pickForLamp() {
    var d = modal('要幫哪一位（哪一戶）點燈？', '<input type="search" name="pq" placeholder="輸入姓名、電話或地址"><div class="pick"></div><p><button type="button" data-new>找不到，新增信徒</button></p>');
    var draw = function () {
      var q = $('[name=pq]', d).value.trim();
      $('.pick', d).innerHTML = S.all('believers').filter(function (b) { return matches(b, q); }).sort(byZh(function (b) { return b.name; })).slice(0, 20)
        .map(function (b) { return '<button type="button" class="ghost" data-pick="' + esc(b.id) + '">' + esc(b.name) + ' <span class="muted">' + esc(b.mobile || b.address) + '</span></button>'; }).join('');
    };
    $('[name=pq]', d).oninput = draw;
    d.addEventListener('click', function (e) {
      var p = e.target.closest('[data-pick]');
      if (p) { d.close(); d.remove(); lampForm(S.get('believers', p.dataset.pick)); }
      if (e.target.closest('[data-new]')) { d.close(); d.remove(); believerForm(); }
    });
    draw();
  }

  var actions = {
    approve: approve,
    reject: function (id) { if (confirm('不受理這筆登記？（不會建立任何資料，請自行通知對方）')) S.put('applications', { id: id, status: 'rejected' }); },
    copyReg: function () { navigator.clipboard.writeText(regUrl()).then(function () { alert('已複製'); }); },
    newBeliever: function () { believerForm(); },
    editBeliever: function (id) { believerForm(S.get('believers', id)); },
    addFamily: function (id) { believerForm(null, { familyOf: S.get('believers', id) }); },
    delBeliever: function (id) {
      if (S.all('lamps').some(function (l) { return l.believerId === id && !l.receiptId; })) return alert('這位信徒還有未收款的點燈，請先收款或取消登記。');
      if (!confirm('確定刪除「' + believerName(id) + '」？點燈與收據紀錄會保留，但姓名會顯示為「已刪除」。')) return;
      S.del('believers', id);
      location.hash = '#/believers';
    },
    lamp: function (id) { lampForm(S.get('believers', id)); },
    renew: function (id) {
      var r = renewals(view.year).find(function (x) { return x.head.id === id; });
      if (r) lampForm(r.head, r.items);
    },
    pickForLamp: pickForLamp,
    consultFor: function (id) { consultForm(null, id); },
    newConsult: function () { consultForm(); },
    pay: function (id) {
      // 同一戶、同年度的未收款一起結
      var l = S.get('lamps', id), b = S.get('believers', l.believerId);
      var ids = b ? family(b).map(function (m) { return m.id; }) : [l.believerId];
      payForm(lampsOf(l.year).filter(function (x) { return !x.receiptId && ids.indexOf(x.believerId) >= 0; }).map(function (x) { return x.id; }));
    },
    delLamp: function (id) { if (confirm('取消這盞燈的登記？')) S.del('lamps', id); },
    reprint: printReceipt,
    voidReceipt: function (id) {
      var r = S.get('receipts', id);
      if (!confirm('作廢收據 ' + r.no + '（' + money(r.total) + '）？相關的燈會變回未收款。')) return;
      S.putMany([['receipts', { id: id, void: true }]].concat(S.all('lamps').filter(function (l) { return l.receiptId === id; }).map(function (l) { return ['lamps', { id: l.id, receiptId: null }]; })));
    },
    roster: function () { printRoster(view.year, view.type); },
    rosterCsv: function () {
      csv(yearLabel(view.year) + '點燈名冊.csv', [['燈種', '姓名', '農曆生日', '地址', '電話', '金額', '收款']].concat(lampsOf(view.year).filter(function (l) { return !view.type || l.typeId === view.type; }).map(function (l) {
        var b = S.get('believers', l.believerId) || {};
        return [typeName(l.typeId), b.name, lunarText(b), b.address, b.mobile || b.phone, l.amount, l.receiptId ? '已收' : '未收'];
      })));
    },
    renewCsv: function () {
      csv(yearLabel(view.year) + '待續燈名單.csv', [['戶代表', '手機', '市話', '地址', '去年點的燈']].concat(renewals(view.year).map(function (r) {
        return [r.head.name, r.head.mobile, r.head.phone, r.head.address, r.items.map(function (i) { return believerName(i[0]) + ' ' + typeName(i[1]); }).join('、')];
      })));
    },
    moneyCsv: function () {
      csv('收款明細_' + view.from + '_' + view.to + '.csv', [['收據編號', '日期', '繳款人', '方式', '金額', '內容']].concat(moneyData().map(function (r) {
        return [r.no, r.date, r.payer, r.method, r.total, r.items.map(function (i) { return i.name + ' ' + i.type; }).join('、')];
      })));
    },
    newIncome: function () { entryForm({}, '收入'); },
    newExpense: function () { entryForm({}, '支出'); },
    editEntry: function (id) { entryForm(S.get('ledger', id)); },
    payDues: function (id) { duesForm(id); },
    addMember: function () { memberForm(); },
    linkKin: function (id) { kinForm(id); },
    editMember: function (id) { memberForm(id); },
    duesYear: function (id) { view.duesYear = +id; render(); },
    delEntry: function (id) { if (confirm('刪除這筆帳？')) S.del('ledger', id); },
    ledgerCsv: function () {
      csv('收支帳_' + view.bfrom + '_' + view.bto + '.csv', [['日期', '收支', '類別', '摘要', '方式', '金額', '附件編號']].concat(periodRows().map(function (r) { return [r.date, r.kind, r.category, r.item, r.method, r.amount, r.codes || '']; })));
    },
    newClaim: function () { claimForm(); },
    newSlip: function () { claimForm(null, true); },
    editClaim: function (id) { claimForm(S.get('claims', id)); },
    delClaim: function (id) { if (confirm('刪除這張單？')) S.del('claims', id); },
    rejectClaim: function (id) { if (confirm('退回這張請款單？')) S.put('claims', { id: id, status: 'rejected' }); },
    payClaim: function (id) {
      var c = S.get('claims', id), income = isIn(c), word = income ? '收款' : '付款';
      if (!confirm('確認已' + word + ' ' + money(c.amount) + '（' + c.method + '）？會自動記一筆' + (income ? '收入。' : '支出。'))) return;
      // 帳目編號固定，重複按也只會記一筆
      S.putMany([['claims', { id: id, status: 'paid', paidDate: today() }], ['ledger', { id: 'c_' + id, claimId: id, kind: income ? '收入' : '支出', date: today(), category: c.category, amount: c.amount, method: c.method, item: (income ? '入帳 ' : '請款 ') + c.no + '　' + (c.title || c.item) + '（' + (income ? c.applicant : c.payee || c.applicant) + '）' }]]);
    },
    voidClaim: function (id) {
      var c = S.get('claims', id);
      modal('作廢' + (isIn(c) ? '入帳單 ' : '請款單 ') + c.no,
        '<p>金額 ' + money(c.amount) + '。作廢後收支帳不再計入這筆，單據保留並標示已作廢，不能復原。</p>' + field('作廢原因 *', 'reason', '', 'required maxlength="50"'),
        function (v) {
          if (!v.reason.trim()) return '請填作廢原因';
          S.put('claims', { id: id, status: 'void', voidReason: v.reason.trim(), voidDate: today(), voidBy: (S.cloud && S.auth.me().name) || '管理員' });
          S.del('ledger', 'c_' + id);
        }, '確定作廢');
    },
    slipLink: function (type) { slipLink(type); },
    openFile: function (key) { openFile(key); },
    printClaim: function (id) { printClaim(S.get('claims', id)); },
    newCat: function (k) { catForm(k); },
    renameCat: function (id) { var p = id.split(':'); catForm(p[0], Number(p[1])); },
    toggleCat: function (id) {
      var p = id.split(':'), list = catList(p[0]);
      list[p[1]].off = !list[p[1]].off;
      if (!keepsOne(list)) return alert('至少要保留一個使用中的類別。');
      saveCats(p[0], list);
    },
    delCat: function (id) {
      var p = id.split(':'), list = catList(p[0]), name = list[p[1]].name;
      list.splice(Number(p[1]), 1);
      if (!keepsOne(list)) return alert('至少要保留一個使用中的類別。');
      if (confirm('確定刪除類別「' + name + '」？已經記的帳目仍保留這個名稱。')) saveCats(p[0], list);
    },
    newType: function () { typeForm(); },
    editType: function (id) { typeForm(S.get('lampTypes', id)); },
    delType: function (id) {
      var name = typeName(id);
      var used = S.all('lamps').some(function (l) { return l.typeId === id; }) ||
        S.all('applications').some(function (a) { return a.status === 'pending' && a.people.some(function (p) { return p.lamps.indexOf(id) >= 0; }); });
      if (used) return alert('「' + name + '」已經有點燈紀錄或待確認的登記，不能刪除。\n不再開放的話，請按「修改」勾選「停用」。');
      if (lampTypes().length < 2) return alert('至少要保留一種燈。');
      if (confirm('確定刪除燈種「' + name + '」？')) S.del('lampTypes', id);
    },
    backup: function () { download('宮廟資料備份_' + today() + '.json', JSON.stringify(S.exportAll()), 'application/json'); },
    clearConflicts: function () { S.clearConflicts(); },
    logout: function () { S.auth.logout(); },
    newUser: function () { if (people && !people.error) userForm(); },
    reloadUsers: function () { people = null; render(); },
    editUser: function (id) { userForm(findUser(id)); },
    toggleUser: function (id) {
      var u = findUser(id);
      if (u.enabled && !confirm('停用「' + u.name + '」後，這個人馬上不能讀取資料、不能登入。確定嗎？')) return;
      saveUser('userSave', { email: u.email, name: u.name, pages: u.pages, enabled: !u.enabled });
    },
    delUser: function (id) { var u = findUser(id); if (confirm('確定刪除「' + u.name + '」嗎？刪除後要再用就得重新新增。')) saveUser('userDelete', { email: u.email }); }
  };

  // ---------- 路由與事件 ----------
  function render() {
    var parts = location.hash.replace(/^#\//, '').split('/'), name = pages[parts[0]] ? parts[0] : 'home';
    // 離開人員頁就丟掉名單，下次重新讀
    if (name !== 'users') people = null;
    $('#main').innerHTML = canSee(pageOf(name)) ? pages[name](parts[1]) : '<p class="empty">你沒有這一頁的權限，需要的話請找管理員</p>';
    $$('nav a').forEach(function (a) {
      var on = a.getAttribute('href') === '#/' + (name === 'believer' ? 'believers' : name === 'online' || name === 'renew' ? 'lamps' : name);
      a.classList.toggle('on', on);
    });
    $$('nav a').forEach(function (a) {
      var page = a.getAttribute('href').slice(2);
      a.hidden = !canSee(page) || (page === 'consults' && !canConsult()) || (page === 'money' && !canBooks());
    });
    var n = pendingApps().length;
    $('#pendingCount').hidden = !n;
    $('#pendingCount').textContent = n;
  }
  function refreshList() {
    var name = location.hash.split('/')[1], el = $('#list');
    if (!el) return;
    el.innerHTML = name === 'believers' ? believerRows() : name === 'lamps' ? lampList() : consultList();
  }

  document.addEventListener('click', function (e) {
    var c = e.target.closest('[data-consult]');
    if (c) return consultForm(S.get('consults', c.dataset.consult));
    var b = e.target.closest('[data-act]');
    if (b && actions[b.dataset.act]) actions[b.dataset.act](b.dataset.id);
  });
  document.addEventListener('input', function (e) {
    if (e.target.id === 'q' || e.target.id === 'cq') { view[e.target.id] = e.target.value; refreshList(); }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'year') { view.year = +t.value; render(); }
    else if (t.id === 'type' || t.id === 'paid') { view[t.id] = t.value; refreshList(); }
    else if (t.id === 'from' || t.id === 'to' || t.id === 'bfrom' || t.id === 'bto') { view[t.id] = t.value; render(); }
    else if (t.id === 'file' && t.files[0]) {
      window.Sheets.readFile(t.files[0]).then(function (s) { sheets = s; renderMap(0); }).catch(function (err) { alert('讀取失敗：' + err.message); });
    } else if (t.id === 'restore' && t.files[0]) {
      t.files[0].text().then(function (text) {
        var json = JSON.parse(text);
        if (!confirm('要用 ' + String(json.exportedAt).slice(0, 10) + ' 的備份覆蓋相同的資料嗎？（備份之後新增的資料會保留）')) return;
        alert('已還原 ' + S.importBackup(json) + ' 筆');
      }).catch(function (err) { alert('還原失敗：' + err.message); });
    }
  });
  document.addEventListener('submit', function (e) {
    if (e.target.id !== 'temple') return;
    e.preventDefault();
    var v = Object.fromEntries(new FormData(e.target));
    v.regOpen = !!v.regOpen;
    S.put('settings', Object.assign({ id: 'temple' }, v));
    alert('已儲存');
  });

  function showStatus(s) {
    var map = { local: '資料存在本機', ok: '已同步', syncing: '同步中…', pending: '等待上傳', offline: '離線中', error: '同步失敗', idle: '' };
    $('#sync').textContent = map[s.state] || '';
    $('#sync').title = s.detail;
    $('#sync').className = 'sync ' + s.state;
  }

  function loginScreen() {
    document.body.classList.add('locked');
    var box = $('#login');
    box.hidden = false;
    var s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = function () {
      google.accounts.id.initialize({
        client_id: window.TEMPLE_CONFIG.clientId,
        callback: function (r) {
          $('#loginMsg').textContent = '登入中…';
          S.auth.login(r.credential).then(function () { location.reload(); }, function (e) { $('#loginMsg').textContent = e.message; });
        }
      });
      google.accounts.id.renderButton($('#gbtn'), { theme: 'outline', size: 'large', locale: 'zh_TW', width: 280 });
    };
    s.onerror = function () { $('#loginMsg').textContent = '無法載入 Google 登入，請確認網路後重新整理。'; };
    document.head.appendChild(s);
  }

  // 預設燈種用固定代號，多台裝置不會重複建立
  function seedTypes() {
    if (S.all('lampTypes').length) return;
    S.putMany(DEFAULT_LAMPS.map(function (l, i) { return ['lampTypes', { id: l[0], name: l[1], price: l[2], order: i + 1 }]; }));
  }

  S.load().then(function () {
    view.year = defaultYear();
    S.onStatus(showStatus);
    showStatus(S.status());
    if (S.cloud && !S.auth.load()) return loginScreen();
    window.addEventListener('hashchange', function () { view.q = ''; render(); window.scrollTo(0, 0); });
    // 背景同步進來的資料不要洗掉正在填寫的匯入對應或宮廟資料表單
    S.on(function () {
      var a = document.activeElement;
      if (sheets && location.hash === '#/import') return;
      if (a && a.form && a.form.id === 'temple') return;
      render();
    });
    if (S.cloud) S.sync().then(seedTypes, function () {}).then(render);
    else seedTypes();
    render();
    S.startPolling();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('service-worker.js');
  }).catch(function (e) {
    $('#main').textContent = '系統啟動失敗：' + e.message;
  });
})();
