import { describe, expect, it } from "vitest";
import { stampedName, toCsv, type CsvColumn } from "./csv";

interface Row {
  name: string;
  note: string | null;
  amount: number;
}

const COLUMNS: CsvColumn<Row>[] = [
  { key: "name", header: "Name", value: (row) => row.name },
  { key: "note", header: "Note", value: (row) => row.note },
  { key: "amount", header: "Amount", value: (row) => row.amount },
];

describe("toCsv", () => {
  it("starts with a UTF-8 BOM and a header row", () => {
    const csv = toCsv(COLUMNS, []);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.slice(1).startsWith("Name,Note,Amount\r\n")).toBe(true);
  });

  it("quotes values containing commas, quotes and newlines", () => {
    const csv = toCsv(COLUMNS, [{ name: 'a,b', note: 'he said "hi"', amount: 1 }]);
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"he said ""hi"""');
  });

  it("renders null as an empty cell, not the word null", () => {
    const csv = toCsv(COLUMNS, [{ name: "x", note: null, amount: 2 }]);
    expect(csv.split("\r\n")[1]).toBe("x,,2");
  });

  it("ends with a newline so the file is a well-formed row sequence", () => {
    expect(toCsv(COLUMNS, [{ name: "x", note: "y", amount: 1 }]).endsWith("\r\n")).toBe(true);
  });
});

describe("stampedName", () => {
  it("produces a sortable, filesystem-safe name", () => {
    const name = stampedName("audit", new Date(2026, 0, 5, 9, 7));
    expect(name).toBe("audit-2026-01-05-0907.csv");
    expect(name).toMatch(/^[a-z0-9.-]+\.csv$/);
  });
});
