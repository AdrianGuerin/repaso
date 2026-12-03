// Turns pasted text / CSV / TSV into { front, back } pairs.
// Quizlet's "Export" gives tab-separated term/definition lines, which is the
// default here; comma- and semicolon-separated files (with "quoted, fields")
// also work.

export function detectDelimiter(text) {
  const lines = text.split('\n').filter((l) => l.trim()).slice(0, 50);
  if (lines.some((l) => l.includes('\t'))) return '\t';
  const commas = lines.filter((l) => l.includes(',')).length;
  const semis = lines.filter((l) => l.includes(';')).length;
  return semis > commas ? ';' : ',';
}

export function parseRows(text) {
  text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const delim = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === delim) {
      row.push(field);
      field = '';
      atFieldStart = true;
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      atFieldStart = true;
    } else {
      field += ch;
      atFieldStart = false;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// Anki and Quizlet exports often carry HTML ("Hartford<br>", "&amp;").
// Cards are shown as plain text, so turn breaks into newlines, drop all other
// tags and decode entities. Nothing here ever becomes live HTML.
let decoder = null;
export function htmlToText(s) {
  if (!/[<&]/.test(s)) return s.trim();
  let t = s
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[a-z\/!][^>]*>/gi, '');
  // A textarea's content is parsed as text only (entities decoded, no elements).
  decoder = decoder || document.createElement('textarea');
  decoder.innerHTML = t;
  t = decoder.value;
  return t.replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const HEADER_WORDS = /^(front|back|term|terms|definition|definitions|question|answer|word|meaning|translation|name|description|prompt|response|english|spanish|french|italian|german|card|side ?[ab12])$/i;

// Guess whether the first row is column titles rather than a card.
export function looksLikeHeader(row) {
  return !!row && row.slice(0, 2).some((c) => HEADER_WORDS.test(c.trim()));
}

export function columnCount(rows) {
  return rows.reduce((n, r) => Math.max(n, r.length), 0);
}

// Labels for the column pickers: the header's titles, or a sample value.
export function columnLabels(rows, header) {
  const n = columnCount(rows);
  const first = header ? rows[0] : rows[0] || [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const raw = htmlToText(first[i] || '');
    const sample = raw.length > 24 ? raw.slice(0, 23) + '…' : raw;
    labels.push(header ? sample || `Column ${i + 1}` : `Column ${i + 1}${sample ? ` (${sample})` : ''}`);
  }
  return labels;
}

// frontCol is a column index; backCols is a list of column indexes, shown on
// the back one per line in column order.
export function rowsToCards(rows, { header = false, frontCol = 0, backCols = [1] } = {}) {
  const order = [...backCols].filter((i) => i !== frontCol).sort((a, b) => a - b);
  const cards = [];
  for (const r of header ? rows.slice(1) : rows) {
    const cols = r.map((c) => htmlToText(c));
    const front = cols[frontCol] || '';
    const back = order.map((i) => cols[i]).filter(Boolean).join('\n');
    if (front && back) cards.push({ front, back });
  }
  return cards;
}
