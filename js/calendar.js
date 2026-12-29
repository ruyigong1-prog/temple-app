/* 農曆、生肖、犯太歲。內建對照表，不需要網路與外部套件。 */
(function (root) {
  'use strict';
  var STEMS = '甲乙丙丁戊己庚辛壬癸', BRANCHES = '子丑寅卯辰巳午未申酉戌亥', ANIMALS = '鼠牛虎兔龍蛇馬羊猴雞狗豬';
  var DAY = 86400000;

  function mod(n, m) { return ((n % m) + m) % m; }

  // 農曆對照表 1900–2100：每年 5 位十六進位（大小月、閏月）。瀏覽器內建農曆在接近午夜的朔日會差一天，所以不用。
  var TABLE = ('04bd804ae00a570054d50d2600d95016554056a009ad0055d204ae00a5b60a4d00d2501d2550b5400d6a00ada2095b014977049700a4b00b4b506a5006d401ab5402b6009570052f204970065660d4a00ea5016a9505ad002b60186e3092e01c8d70c9500d4a01d8a60b550056a01a5b4025d0092d00d2b20a9500b55706ca00b5501535504da00a5b014573052b00a9a80e95006aa00aea60ab5004b600aae40a570052600f2630d95005b57056a0096d004dd504ad00a4d00d4d40d2500d5580b5400b6a0195a6095b0049b00a9740a4b00b27a06a5006d400af460ab600957004af504970064b0074a30ea5006b5805ac00ab60096d5092e00c9600d9540d4a00da5007552056a00abb7025d0092d00cab50a9500b4a00baa40ad50055d904ba00a5b015176052b00a9300795406aa00ad5005b5204b600a6e60a4e00d2600ea650d53005aa0076a3096d004afb04ad00a4d01d0b60d2500d5200dd450b5a0056d0055b2049b00a5770a4b00aa501b25506d200ada014b6309370049f804970064b0168a60ea5006aa01a6c40aae0092e00d2e30c9600d5570d4a00da5005d55056a00a6d0055d4052d00a9b80a9500b4a00b6a60ad50055a00aba40a5b0052b00b273069300733706aa00ad5014b5504b600a570054e40d1600e9680d5200daa016aa6056d004ae00a9d40a2d00d1500f2520d520').match(/.{5}/g).map(function (h) { return parseInt(h, 16); });
  var BASE = Date.UTC(1900, 0, 31); // 1900 年正月初一
  var YEARS = [];
  function monthsOf(y) {
    var v = TABLE[y - 1900], leap = v & 0xf, out = [];
    for (var m = 1; m <= 12; m++) {
      out.push({ m: m, leap: false, days: v & (0x10000 >> m) ? 30 : 29 });
      if (m === leap) out.push({ m: m, leap: true, days: v & 0x10000 ? 30 : 29 });
    }
    return out;
  }
  (function () {
    var t = BASE;
    TABLE.forEach(function (_, i) {
      var months = monthsOf(1900 + i);
      YEARS.push({ start: t, months: months });
      months.forEach(function (x) { t += x.days * DAY; });
    });
  })();

  function fromUTC(t) {
    for (var i = YEARS.length - 1; i >= 0; i--) {
      if (t < YEARS[i].start) continue;
      var rest = Math.round((t - YEARS[i].start) / DAY);
      for (var k = 0; k < YEARS[i].months.length; k++) {
        var x = YEARS[i].months[k];
        if (rest < x.days) return { y: 1900 + i, m: x.m, d: rest + 1, leap: x.leap };
        rest -= x.days;
      }
      return null;
    }
    return null;
  }
  function validSolar(y, m, d) {
    var x = new Date(Date.UTC(y, m - 1, d));
    return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
  }
  function solarToLunar(y, m, d) {
    return validSolar(y, m, d) ? fromUTC(Date.UTC(y, m - 1, d)) : null;
  }
  function lunarToSolar(y, m, d, leap) {
    var year = YEARS[y - 1900];
    if (!year) return null;
    var t = year.start;
    for (var i = 0; i < year.months.length; i++) {
      var x = year.months[i];
      if (x.m === m && x.leap === !!leap) {
        if (d < 1 || d > x.days) return null;
        var s = new Date(t + (d - 1) * DAY);
        return { y: s.getUTCFullYear(), m: s.getUTCMonth() + 1, d: s.getUTCDate() };
      }
      t += x.days * DAY;
    }
    return null;
  }
  function todayLunar() {
    var n = new Date();
    return solarToLunar(n.getFullYear(), n.getMonth() + 1, n.getDate());
  }
  function ganzhi(y) { return STEMS[mod(y - 4, 10)] + BRANCHES[mod(y - 4, 12)]; }
  function animal(y) { return ANIMALS[mod(y - 4, 12)]; }

  // 地支索引：子0 丑1 寅2 卯3 辰4 巳5 午6 未7 申8 酉9 戌10 亥11
  var XING = { 0: [3], 3: [0], 1: [10, 7], 10: [1, 7], 7: [1, 10], 2: [5, 8], 5: [2, 8], 8: [2, 5], 4: [4], 6: [6], 9: [9], 11: [11] };
  var HAI = { 0: 7, 7: 0, 1: 6, 6: 1, 2: 5, 5: 2, 3: 4, 4: 3, 8: 11, 11: 8, 9: 10, 10: 9 };
  var PO = { 0: 9, 9: 0, 6: 3, 3: 6, 4: 1, 1: 4, 10: 7, 7: 10, 2: 11, 11: 2, 5: 8, 8: 5 };

  // 出生年（農曆）在某個流年的犯太歲類型，沒有犯回傳空陣列
  function taisui(birthLunarYear, flowYear) {
    var b = mod(birthLunarYear - 4, 12), f = mod(flowYear - 4, 12), out = [];
    if (b === f) out.push('值');
    if (mod(b - f, 12) === 6) out.push('沖');
    if ((XING[f] || []).indexOf(b) >= 0) out.push('刑');
    if (HAI[f] === b) out.push('害');
    if (PO[f] === b) out.push('破');
    return out;
  }

  // 某流年犯太歲的生肖：值、沖為正沖，刑、害、破為偏沖（沿用本宮公告的說法）
  function taisuiText(flowYear) {
    var main = [], side = [];
    for (var y = flowYear; y > flowYear - 12; y--) {
      var t = taisui(y, flowYear);
      if (!t.length) continue;
      (t[0] === '值' || t[0] === '沖' ? main : side).push(animal(y));
    }
    return '正沖：' + main.join('、') + '　偏沖：' + side.join('、');
  }

  var HOURS = ['', '子時', '丑時', '寅時', '卯時', '辰時', '巳時', '午時', '未時', '申時', '酉時', '戌時', '亥時', '吉時'];

  // 把各種寫法的日期讀成 {y,m,d}（西元）。支援 74/3/5、民國74年3月5日、1985-03-05、0740305、Excel 日期序號
  function parseDate(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return null;
    var y, m, d, r;
    if ((r = s.match(/^(?:民國|西元)?\s*(\d{1,4})\s*[\/\-.年]\s*(?:閏)?(\d{1,2})\s*[\/\-.月]\s*(\d{1,2})\s*日?/))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if ((r = s.match(/^(\d{2,4})(\d{2})(\d{2})$/))) { y = +r[1]; m = +r[2]; d = +r[3]; }
    else if (/^\d{4,5}(\.\d+)?$/.test(s) && +s > 1000 && +s < 80000) {
      var x = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * DAY);
      y = x.getUTCFullYear(); m = x.getUTCMonth() + 1; d = x.getUTCDate();
    } else return null;
    if (y < 1000) y += 1911;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return { y: y, m: m, d: d };
  }

  var api = { solarToLunar: solarToLunar, lunarToSolar: lunarToSolar, todayLunar: todayLunar, ganzhi: ganzhi, animal: animal, taisui: taisui, taisuiText: taisuiText, parseDate: parseDate, validSolar: validSolar, HOURS: HOURS };
  root.Cal = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
