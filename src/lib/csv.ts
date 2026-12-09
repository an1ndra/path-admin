export interface CsvColumn<T> {
  key: string;
  header: string;
  value: (row: T) => unknown;
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  // Quote when the value would otherwise break the row, and double embedded quotes.
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV with a header row. A UTF-8 BOM keeps Excel from mangling non-ASCII. */
export function toCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  const head = columns.map((column) => cell(column.header)).join(",");
  const body = rows.map((row) => columns.map((column) => cell(column.value(row))).join(","));
  return `\uFEFF${[head, ...body].join("\r\n")}\r\n`;
}

/** yyyy-mm-dd-hhmm in local time, so two exports from the same day do not collide. */
export function stampedName(prefix: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${prefix}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}.csv`
  );
}

/** Hands a generated CSV to the browser as a download. */
export function downloadCsv(filename: string, text: string): void {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
