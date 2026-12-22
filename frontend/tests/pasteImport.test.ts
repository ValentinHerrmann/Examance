import { describe, expect, it } from "vitest";
import type { StudentRecord } from "../src/lib/db/schema";
import { detectColumns, duplicateRoles, matchPastedStudent, pastedCells, pastedValues } from "../src/lib/grading/pasteImport";

const student = (pseudonymHmac: string, studentName: string, studentNumber?: string) =>
  ({ pseudonymHmac, studentName, studentNumber }) as StudentRecord;

describe("pastedCells (issue #483)", () => {
  it("keeps a quoted multi-line spreadsheet cell in one row", () => {
    expect(pastedCells('Name\tNote\n"Muster, Max"\t"line one\nline two"\nMeier\t3')).toEqual([
      ["Name", "Note"],
      ["Muster, Max", "line one\nline two"],
      ["Meier", "3"],
    ]);
  });
});

describe("detectColumns (issue #483)", () => {
  // Regression: last match won, so "Vorname" became the name column.
  it("prefers the last-name column over the first-name one", () => {
    expect(detectColumns(["Nachname", "Vorname", "Matrikel-Nr.", "A1"])).toEqual({ name: 0, number: 2, header: true });
  });

  // Regression: substring matching read "Candidate" and "Valid" as ID columns.
  it("matches whole words only", () => {
    expect(detectColumns(["Candidate", "Valid", "A1"])).toEqual({ name: 0, number: -1, header: false });
  });

  it("recognises the gender colon and plural forms of the name header", () => {
    expect(detectColumns(["Schüler-ID", "Schüler:in"])).toEqual({ name: 1, number: 0, header: true });
    expect(detectColumns(["Schüler-ID", "Schülerinnen"])).toEqual({ name: 1, number: 0, header: true });
  });

  it("never takes the ID column as the name", () => {
    expect(detectColumns(["Schüler-ID", "Schüler"])).toEqual({ name: 1, number: 0, header: true });
  });

  it("treats a first row holding numbers as data", () => {
    expect(detectColumns(["Student, Ida", "12345", "4"]).header).toBe(false);
  });
});

describe("matchPastedStudent (issue #483)", () => {
  const students = [student("a", "Muster, Max", "1"), student("b", "Muster, Max", "2"), student("c", "Müller, Eva")];

  it("matches by ID before the name", () => {
    expect(matchPastedStudent(students, "Muster, Max", "2").student?.pseudonymHmac).toBe("b");
  });

  // Regression: the first of two equal names got the scores silently.
  it("matches no one when several students share the name", () => {
    expect(matchPastedStudent(students, "Muster, Max")).toEqual({ ambiguous: true });
  });

  it("falls back to the normalised name", () => {
    expect(matchPastedStudent(students, "muller eva").student?.pseudonymHmac).toBe("c");
  });
});

describe("duplicateRoles (issue #483)", () => {
  // Regression: every row was imported, so blank cells of the last row kept an earlier row's scores.
  it("lets the last row naming a student win and supersedes the earlier ones", () => {
    const a = student("a", "A");
    expect([...duplicateRoles([a, undefined, student("b", "B"), a, a])]).toEqual([
      [0, "superseded"],
      [3, "superseded"],
      [4, "wins"],
    ]);
  });
});

describe("pastedValues (#461)", () => {
  const exercises = [{ id: "mc", maxPoints: 2 }, { id: "open", maxPoints: 4 }, { id: "other", maxPoints: 4 }];

  // Regression: a pasted value overwrote an MC score the MC check owns.
  it("never writes an MC score the MC check owns", () => {
    expect([...pastedValues(exercises, [1, 3, 2], new Set(["mc", "open"]), new Set(["mc"]))]).toEqual([["open", 3]]);
  });

  it("skips blank, invalid and out-of-range cells", () => {
    expect([...pastedValues(exercises, [null, Number.NaN, 5], new Set(["mc", "open", "other"]), new Set())]).toEqual([]);
  });
});
