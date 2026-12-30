/* 請款單／入帳單線上填寫：不需登入，只能送出，讀不到任何資料。網址格式 slip.html#t=out&k=金鑰 */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var cfg = window.TEMPLE_CONFIG || {};
  var q = new URLSearchParams(location.hash.slice(1));
  var income = q.get('t') === 'in', key = q.get('k') || '';
  var label = income ? '入帳單' : '請款單';
  var CATS = income ? ['緣金', '管委費', '活動費', '公關費'] : ['管委費', '水電費', '設置費', '租賃費', '文具費', '金香費', '活動費', '公關費', '花果費', '餐費', '茶水費', '場佈費', '雜支'];

  function post(body) {
    return fetch(cfg.cloudUrl, { method: 'POST', redirect: 'follow', cache: 'no-store', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.message || '系統忙碌，請稍後再試'); return j; });
  }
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
      if (f.size > 4 * 1024 * 1024) throw new Error('PDF 請小於 4MB');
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

  async function submit(e) {
    e.preventDefault();
    var f = e.target;
    $('#err').textContent = '';
    $('#send').disabled = true;
    $('#send').textContent = '送出中…';
    try {
      var picked = Array.from($('#files').files), files = [];
      if (picked.length > 3) throw new Error('附件最多 3 個');
      for (var i = 0; i < picked.length; i++) files.push(await prepareFile(picked[i]));
      var j = await post({ action: 'slip', key: key, type: income ? 'in' : 'out', applicant: f.applicant.value.trim(), title: f.title.value.trim(), amount: Number(f.amount.value), payee: f.payee.value.trim(), category: f.category.value, method: f.method.value, item: f.item.value.trim(), website: f.website.value, files: files });
      f.hidden = true;
      $('#done').hidden = false;
      $('#done').innerHTML = '<div class="consult"><h2>' + label + '已送出</h2><p class="n"></p><p class="muted">本宮確認後才算完成，建議截圖保存本畫面。</p><p><button type="button" id="again">再填一張</button></p></div>';
      $('#done .n').textContent = '單號 ' + j.no + '　金額 $' + Number(f.amount.value).toLocaleString('zh-TW');
      if (j.codes && j.codes.length) {
        var note = document.createElement('p');
        note.className = 'banner';
        note.textContent = '請在紙本收據上寫附件編號：' + (j.codes || []).join('、');
        $('#done .n').after(note);
      }
      $('#again').onclick = function () { location.reload(); };
      window.scrollTo(0, 0);
    } catch (err) {
      $('#err').textContent = '送出失敗：' + err.message;
      $('#send').disabled = false;
      $('#send').textContent = '送出';
    }
  }

  window.addEventListener('hashchange', function () { location.reload(); });
  if (!cfg.cloudUrl) { $('#state').textContent = '線上填寫尚未啟用'; return; }
  if (!key) { $('#state').textContent = '連結不完整，請向本宮索取完整連結'; return; }
  document.title = label;
  $('#titleLabel').textContent = (income ? '名稱' : '項目') + ' *';
  $('#whoLabel').textContent = (income ? '繳款人名稱' : '請款人名稱') + ' *';
  $('#methodLabel').textContent = income ? '收款方式' : '付款方式';
  $('#payeeBox').hidden = income;
  $('[name=payee]').required = !income;
  post({ action: 'publicInfo' }).then(function (j) {
    $('#temple').textContent = (j.name ? j.name + '　' : '') + label;
    $('#state').textContent = '';
    ((j.cats && j.cats[income ? 'in' : 'out']) || CATS).forEach(function (c) { $('#category').add(new Option(c)); });
    window.Subjects.bind($('#form'), ['title', 'item'], Array.from($('#category').options, function (o) { return o.value; }), j.cats && j.cats.keys);
    $('#form').hidden = false;
    $('#form').addEventListener('submit', submit);
  }).catch(function (e) { $('#state').textContent = '無法連線，請稍後再試（' + e.message + '）'; });
})();
