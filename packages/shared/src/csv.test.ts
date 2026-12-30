import { describe, expect, test } from "vitest";
import { toCsv, type CsvCell } from "./csv.js";

/** One cell as it lies in the file, without the mark and the line ends around it. */
const written = (cell: CsvCell) =>
  toCsv({ headers: ["H"], rows: [[cell]] }).slice("\uFEFFH\r\n".length, -"\r\n".length);

describe("words", () => {
  test.each([
    ["", ""],
    ["WP CAB-1234", "WP CAB-1234"],
    ["plain", "plain"],
    ["Repairs, tyres", '"Repairs, tyres"'],
    ["නිමල් පෙරේරා", "නිමල් පෙරේරා"],
    [" Kamal", " Kamal"],
    ["2026-03-15", "2026-03-15"],
    ["Kamal = driver", "Kamal = driver"],
    ["a+b-c@d", "a+b-c@d"],
    ["Bus ＝ 1", "Bus ＝ 1"],
    ["ශ්‍රී 1234", "ශ්‍රී 1234"],
    ["சுனில், பெர்னாண்டோ", '"சுனில், பெர்னாண்டோ"'],
    ['the "big" bus', '"the ""big"" bus"'],
    ["two\nlines", '"two\nlines"'],
    ["two\r\nlines", '"two\r\nlines"'],
  ])("%j is quoted only where it must be", (words, field) => {
    expect(written(words)).toBe(field);
  });

  test.each([
    ["=1+1", "'=1+1"],
    ["+94771234567", "'+94771234567"],
    ["-2+3", "'-2+3"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["\tx", "'\tx"],
    ["\t=1+1", "'\t=1+1"],
    ["\r=1+1", '"\'\r=1+1"'],
    ["\n=1+1", '"\'\n=1+1"'],
    ["\u00A0\t @SUM(A1)", "'\u00A0\t @SUM(A1)"],
    [" ＠SUM(A1)", "' ＠SUM(A1)"],
    ["\rx", '"\'\rx"'],
    ["\nx", '"\'\nx"'],
    ["＝1+1", "'＝1+1"],
    ["＋1", "'＋1"],
    ["－1", "'－1"],
    ["＠SUM(A1)", "'＠SUM(A1)"],
    [" =1+1", "' =1+1"],
    ["  \t＝1+1", "'  \t＝1+1"],
    ["\u00A0@SUM(A1)", "'\u00A0@SUM(A1)"],
    ['=HYPERLINK("http://x","y")', '"\'=HYPERLINK(""http://x"",""y"")"'],
    // Typed by a person, so words: only a figure this app wrote is a number.
    ["-500.00", "'-500.00"],
  ])("%j never runs as a formula", (words, field) => {
    expect(written(words)).toBe(field);
  });
});

describe("figures this app wrote", () => {
  test.each(["0.00", "25.50", "-500.00", "-3000.00", "90071992547409.93"])(
    "%s stays a number",
    (number) => {
      expect(written({ number })).toBe(number);
    },
  );

  test("only digits pass as a number, whatever a column calls itself", () => {
    expect(written({ number: "-1+cmd|' /C calc'!A0" })).toBe("'-1+cmd|' /C calc'!A0");
  });
});

test("the file is marked as UTF-8 once, and every row ends with CRLF", () => {
  const file = toCsv({ headers: ["=A", "B, C"], rows: [["x", { number: "1" }]] });
  expect(file).toBe('\uFEFF\'=A,"B, C"\r\nx,1\r\n');
});
