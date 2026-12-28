/* 讀 Excel（.xlsx）與 CSV，不用外部套件。只取儲存格的值，回傳 [{name, rows:[[文字]]}]。 */
(function (root) {
  'use strict';

  async function unzip(buf) {
    var v = new DataView(buf), u = new Uint8Array(buf), end = -1;
    for (var i = u.length - 22; i >= 0 && i > u.length - 70000; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('這不是 .xlsx 檔（舊版 .xls 請先用 Excel 另存成 .xlsx）');
    var count = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true), files = {}, dec = new TextDecoder();
    for (var n = 0; n < count; n++) {
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
      var nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      var name = dec.decode(u.subarray(p + 46, p + 46 + nl));
      var start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      files[name] = { method: method, data: u.subarray(start, start + size) };
      p += 46 + nl + el + cl;
    }
    return async function (name) {
      var f = files[name];
      if (!f) return '';
      if (f.method === 0) return dec.decode(f.data);
      var stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    };
  }

  function xml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
  function tags(node, name) { return Array.prototype.slice.call(node.getElementsByTagNameNS('*', name)); }
  // 儲存格文字（略過注音標示 rPh）
  function textOf(node) {
    return tags(node, 't').filter(function (t) { return t.parentNode.localName !== 'rPh'; }).map(function (t) { return t.textContent; }).join('');
  }
  function colIndex(ref) {
    var n = 0;
    for (var i = 0; i < ref.length; i++) {
      var c = ref.charCodeAt(i) - 64;
      if (c < 1 || c > 26) break;
      n = n * 26 + c;
    }
    return n - 1;
  }

  async function readXlsx(buf) {
    var get = await unzip(buf);
    var shared = tags(xml(await get('xl/sharedStrings.xml') || '<x/>'), 'si').map(textOf);
    var rels = {};
    tags(xml(await get('xl/_rels/workbook.xml.rels') || '<x/>'), 'Relationship').forEach(function (r) {
      var t = r.getAttribute('Target').replace(/^\//, '');
      rels[r.getAttribute('Id')] = t.indexOf('xl/') === 0 ? t : 'xl/' + t;
    });
    var sheets = tags(xml(await get('xl/workbook.xml')), 'sheet'), out = [];
    for (var i = 0; i < sheets.length; i++) {
      var rid = sheets[i].getAttribute('r:id') || sheets[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      var rows = [];
      tags(xml(await get(rels[rid]) || '<x/>'), 'row').forEach(function (row) {
        var cells = [];
        tags(row, 'c').forEach(function (c, k) {
          var ref = c.getAttribute('r'), idx = ref ? colIndex(ref) : k, type = c.getAttribute('t');
          var val = tags(c, 'v')[0], s = val ? val.textContent : '';
          if (type === 's') s = shared[+s] || '';
          else if (type === 'inlineStr') s = textOf(c);
          cells[idx] = String(s).trim();
        });
        for (var j = 0; j < cells.length; j++) if (cells[j] === undefined) cells[j] = '';
        if (cells.some(Boolean)) rows.push(cells);
      });
      out.push({ name: sheets[i].getAttribute('name'), rows: rows });
    }
    return out;
  }

  function parseCsv(text) {
    text = text.replace(/^﻿/, '');
    var delim = text.split('\n')[0].indexOf('\t') >= 0 ? '\t' : ',';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"' && cur === '') q = true;
      else if (c === delim) { row.push(cur.trim()); cur = ''; }
      else if (c === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    row.push(cur.trim()); rows.push(row);
    return rows.filter(function (r) { return r.some(Boolean); });
  }

  async function readFile(file) {
    var buf = await file.arrayBuffer();
    if (/\.(csv|txt|tsv)$/i.test(file.name)) {
      var text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('big5').decode(buf); }
      return [{ name: file.name, rows: parseCsv(text) }];
    }
    return readXlsx(buf);
  }

  root.Sheets = { readFile: readFile, parseCsv: parseCsv };
})(window);
