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

export function rowsToCards(rows, { header = false, swap = false } = {}) {
  const cards = [];
  for (const r of header ? rows.slice(1) : rows) {
    const cols = r.map((c) => c.trim());
    let front = cols[0] || '';
    // Extra columns (notes, examples) go on the back under the answer.
    let back = cols.slice(1).filter(Boolean).join('\n');
    if (swap) {
      back = cols[0] || '';
      front = cols.slice(1).filter(Boolean).join('\n');
    }
    if (front && back) cards.push({ front, back });
  }
  return cards;
}
