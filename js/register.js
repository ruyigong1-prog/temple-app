/* 信徒線上點燈登記：不需登入，只能送出，讀不到任何信徒資料 */
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.from((el || document).querySelectorAll(s)); };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Number(n || 0).toLocaleString('zh-TW'); }
  var cfg = window.TEMPLE_CONFIG || {}, info = null, year, count = 0;

  function post(body) {
    return fetch(cfg.cloudUrl, { method: 'POST', redirect: 'follow', cache: 'no-store', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.message || '系統忙碌，請稍後再試'); return j; });
  }

  function bankText() { return info.bank ? '匯款帳號：' + info.bank : '匯款帳號將另行通知'; }

  function addPerson() {
    if ($$('.person').length >= 10) return;
    var n = ++count, d = document.createElement('fieldset');
    d.className = 'person';
    d.innerHTML = '<legend>點燈人</legend><div class="grid four">' +
      '<label>姓名 *<input data-f="name" required maxlength="30"></label>' +
      '<label>曆法<select data-f="bCal"><option value="lunar">農曆生日</option><option value="solar">國曆生日</option></select></label>' +
      '<label>年（民國）<input data-f="bY" inputmode="numeric" maxlength="4"></label>' +
      '<label>月<input data-f="bM" inputmode="numeric" maxlength="2"></label>' +
      '<label>日<input data-f="bD" inputmode="numeric" maxlength="2"></label>' +
      '<label class="check"><input type="checkbox" data-f="bLeap">閏月</label></div>' +
      '<label>地址 *<input data-f="address" required maxlength="100"></label>' +
      '<label class="check"><input type="checkbox" data-f="same">與聯絡人相同</label>' +
      '<div class="lamps">' + info.lamps.map(function (l) { return '<label class="check"><input type="checkbox" data-lamp="' + esc(l.id) + '" data-price="' + Number(l.price) + '">' + esc(l.name) + ' ' + money(l.price) + '</label>'; }).join('') + '</div>' +
      (n > 1 ? '<button type="button" class="ghost small" data-remove>移除這位</button>' : '');
    $('#people').appendChild(d);
    // 勾「與聯絡人相同」就不用再打一次
    var same = $('[data-f="same"]', d), box = $('[data-f="address"]', d);
    same.addEventListener('change', function () {
      box.disabled = same.checked;
      box.value = same.checked ? $('#form').elements.address.value : '';
    });
  }
  function total() {
    var on = $$('[data-lamp]:checked');
    $('#total').textContent = '共 ' + on.length + ' 盞，合計 ' + money(on.reduce(function (s, i) { return s + Number(i.dataset.price); }, 0));
  }

  function readPerson(d) {
    var v = function (f) { var el = $('[data-f="' + f + '"]', d); return el.type === 'checkbox' ? el.checked : el.value.trim(); };
    var p = { name: v('name'), bCal: v('bCal'), bY: null, bM: null, bD: null, bLeap: false, lamps: $$('[data-lamp]:checked', d).map(function (i) { return i.dataset.lamp; }) };
    var y = v('bY'), m = v('bM'), dd = v('bD');
    if (y || m || dd) {
      y = +y < 1000 ? +y + 1911 : +y;
      var lunar = p.bCal === 'lunar', leap = lunar && v('bLeap');
      var ok = +v('bY') > 0 && (lunar ? window.Cal.lunarToSolar(y, +m, +dd, leap) : window.Cal.validSolar(y, +m, +dd));
      if (!ok) throw new Error((p.name || '點燈人') + ' 的生日不正確，請確認年月日（或全部留空）');
      p.bY = y; p.bM = +m; p.bD = +dd; p.bLeap = leap;
    }
    p.address = v('same') ? $('#form').elements.address.value.trim() : v('address');
    if (!p.address) throw new Error('請填寫 ' + (p.name || '點燈人') + ' 的地址，或勾選「與聯絡人相同」');
    if (!p.lamps.length) throw new Error('請幫 ' + (p.name || '每位點燈人') + ' 至少勾選一盞燈');
    return p;
  }

  function submit(e) {
    e.preventDefault();
    var f = e.target, body;
    $('#err').textContent = '';
    try {
      body = { action: 'register', year: year, contact: f.contact.value.trim(), phone: f.phone.value.trim(), address: f.address.value.trim(), note: f.note.value.trim(), website: f.website.value, pay: f.pay.value,consent: f.consent.checked, people: $$('.person').map(readPerson) };
    } catch (err) { $('#err').textContent = err.message; return; }
    $('#send').disabled = true;
    $('#send').textContent = '送出中…';
    post(body).then(function (j) {
      var sum = $('#total').textContent;
      f.hidden = true;
      $('#done').hidden = false;
      $('#done').innerHTML = '<div class="consult"><h2>已收到您的登記</h2><p>登記編號 <b>' + esc(j.code) + '</b></p><p>' + esc(sum) + '</p>' +
        (info.bank !== undefined ? '<p>繳費方式：' + esc(f.pay.value) + '</p>' + (f.pay.value === '匯款' ? '<p>' + esc(bankText()) + '</p>' : '') : '') +
        (info.payNote ? '<p>' + esc(info.payNote) + '</p>' : '') +'<p class="muted">本宮確認後才算完成登記，建議截圖保存本畫面。' + (info.phone ? '如有問題請電 ' + esc(info.phone) : '') + '</p></div>';
      window.scrollTo(0, 0);
    }).catch(function (err) {
      $('#err').textContent = '送出失敗：' + err.message;
      $('#send').disabled = false;
      $('#send').textContent = '送出登記';
    });
  }

  if (!cfg.cloudUrl) { $('#state').textContent = '線上登記尚未啟用'; return; }
  post({ action: 'publicInfo' }).then(function (j) {
    info = j;
    $('#temple').textContent = (j.name ? j.name + '　' : '') + '線上點燈登記';
    if (!j.open || !j.lamps.length) { $('#state').textContent = '目前未開放線上登記' + (j.phone ? '，請電洽 ' + j.phone : ''); return; }
    var l = window.Cal.todayLunar();
    year = l.m >= 11 ? l.y + 1 : l.y;
    $('#yearText').textContent = '本次登記：' + (year - 1911) + ' ' + window.Cal.ganzhi(year) + '年（' + window.Cal.animal(year) + '年）';
    $('#taisui').textContent = '犯太歲　' + window.Cal.taisuiText(year) + '，建議上述生肖安奉太歲燈';
    $('#state').textContent = '';
    $('#form').hidden = false;
    addPerson();
    total();
    // 舊版後端沒有 bank 欄位、也不會存繳費方式，就先不顯示
    if (j.bank !== undefined) {
      $('#payBox').hidden = false;
      $('#bankInfo').textContent = bankText();
      $('#payBox').addEventListener('change', function (e) { $('#bankInfo').hidden = e.target.value !== '匯款'; });
    }
    $('#add').onclick = addPerson;
    $('#form').elements.address.addEventListener('input', function (e) {
      $$('.person').forEach(function (d) { if ($('[data-f="same"]', d).checked) $('[data-f="address"]', d).value = e.target.value; });
    });
    $('#people').addEventListener('click', function (e) { if (e.target.closest('[data-remove]')) { e.target.closest('.person').remove(); total(); } });
    $('#form').addEventListener('change', total);
    $('#form').addEventListener('submit', submit);
  }).catch(function (e) { $('#state').textContent = '無法連線，請稍後再試（' + e.message + '）'; });
})();
