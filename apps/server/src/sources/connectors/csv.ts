/**
 * RFC 4180 CSV: quoted fields, doubled quotes, and newlines inside quotes.
 * LinkedIn's export sometimes puts notes above the header, so the header is
 * the first row that has every column the caller needs.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/** Rows as objects keyed by header, starting at the row that names `required`. */
export function csvRecords(
  text: string,
  required: string[],
): Array<Record<string, string>> {
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex((cells) => {
    const names = cells.map((cell) => cell.trim());
    return required.every((name) => names.includes(name));
  });
  if (headerIndex < 0) return [];
  const header = rows[headerIndex].map((cell) => cell.trim());
  return rows.slice(headerIndex + 1).map((cells) => {
    const record: Record<string, string> = {};
    header.forEach((name, column) => {
      record[name] = (cells[column] ?? "").trim();
    });
    return record;
  });
}
