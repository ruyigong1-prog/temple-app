/* 會計科目與品名對照：依本宮「會計科目項目明細表」，另加帳冊常見寫法。後台與公開填寫頁共用 */
(function () {
  'use strict';
  var KEYS = {
    '管委費': '委員、年費、月費、背心',
    '水電費': '水電、水費、電費',
    '設置費': '神尊、雕刻、周邊配給、硬體、設備',
    '租賃費': '租賃、租金、房租、屋舍、設備租賃',
    '文具費': '文具、簿本',
    '金香費': '金紙、線香、淨香、香環、蠟燭、壽金、金香',
    '緣金': '緣金、香油錢、香油',
    '活動費': '科儀、慶典',
    '公關費': '交陪、友宮、添油香',
    '花果費': '鮮花、素果、花果、水果',
    '餐費': '餐費、便當、點心',
    '茶水費': '茶水、茶葉、飲料',
    '場佈費': '公告、招牌、看板',
    '雜支': '衛生紙、電池、垃圾袋、加油'
  };
  function split(s) { return String(s || '').split(/[、,，\s]+/).filter(Boolean); }
  // 在可選的科目裡找品名符合的：比中字數最多的詞優先，品名直接寫科目名稱也算；找不到回傳空字串
  function guess(text, names, keys) {
    var best = '', len = 0;
    names.forEach(function (n) {
      split(keys && keys[n] != null ? keys[n] : KEYS[n]).concat(n).forEach(function (k) {
        if (k.length > len && String(text).indexOf(k) >= 0) { best = n; len = k.length; }
      });
    });
    return best;
  }
  // 品名欄一有輸入就帶入科目；使用者自己選過就不再改
  function bind(form, fields, names, keys, past) {
    var select = form.querySelector('[name=category]');
    var fallback = ['雜支', '緣金'].filter(function (n) { return names.indexOf(n) >= 0; })[0] || select.value;
    var manual = false;
    select.value = fallback;
    select.addEventListener('change', function () { manual = true; });
    fields.forEach(function (f) {
      form.querySelector('[name=' + f + ']').addEventListener('input', function () {
        if (manual) return;
        var values = fields.map(function (x) { return form.querySelector('[name=' + x + ']').value.trim(); });
        var used = past && values.map(past).filter(function (n) { return names.indexOf(n) >= 0; })[0];
        select.value = used || guess(values.join(' '), names, keys) || fallback;
      });
    });
  }
  var api = { KEYS: KEYS, guess: guess, bind: bind };
  if (typeof window !== 'undefined') window.Subjects = api; else module.exports = api;
})();
