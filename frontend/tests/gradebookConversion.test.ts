import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GradeEntryRecord,
  GradeItemRecord,
  GradingScheme,
} from "../src/lib/db/schema";

const saved = vi.hoisted(() => ({
  items: [] as GradeItemRecord[],
  entries: [] as GradeEntryRecord[],
  storedItems: [] as GradeItemRecord[],
  itemReads: 0,
}));
vi.mock("#lib/repositories/gradebookRepository", () => ({
  gradeItemRepository: {
    save: async (item: GradeItemRecord) => {
      saved.items.push(item);
    },
    getByCourse: async () => {
      saved.itemReads++;
      return saved.storedItems;
    },
  },
  gradeEntryRepository: {
    save: async (entry: GradeEntryRecord) => {
      saved.entries.push(entry);
    },
    getByCourse: async () => [],
  },
}));
vi.mock("#lib/repositories/rosterRepository", () => ({ courseRepository: {} }));
vi.mock("#lib/repositories/participationRepository", () => ({
  participationNoteRepository: {},
}));
vi.mock("#lib/repositories/examRepository", () => ({
  examRepository: { getAll: async () => [] },
}));
vi.mock("#lib/export/examExport", () => ({ loadResults: vi.fn() }));
vi.mock("#lib/grading/omrTemplatePrep", () => ({
  loadExamCompileContext: vi.fn(),
}));
vi.mock("#lib/courses/courseRoster", () => ({
  loadRoster: async () => ({
    courses: [{ id: "c1", title: "C", gradingScheme: { templateId: "custom", scale: "points15", tendencies: false, symbols: [], categories: [], terms: [], yearAverage: false } }],
    students: [],
    enrolments: [],
  }),
  membersOf: () => [],
}));

const { convertEntry, loadGradebook, moveOntoStored, saveGradeItem, scaleChangeAllowed } =
  await import("../src/lib/gradebook/gradebookData");
const { withoutTeamMember } = await import("../src/lib/gradebook/teams");

const scheme: GradingScheme = {
  templateId: "custom",
  scale: "grades",
  tendencies: true,
  symbols: [],
  categories: [],
  terms: [],
  yearAverage: false,
};
const item: GradeItemRecord = {
  id: "i1",
  courseId: "c1",
  type: "oral",
  title: "Oral",
  scale: "course",
};
const entry = (
  id: string,
  value: number,
  extra: Partial<GradeEntryRecord> = {},
): GradeEntryRecord => ({ id, itemId: "i1", studentId: id, value, ...extra });

beforeEach(() => {
  saved.items = [];
  saved.entries = [];
  saved.storedItems = [];
  saved.itemReads = 0;
});

describe("item scale change", () => {
  it("converts the item’s grades from grades to 0–15 points", async () => {
    const result = await saveGradeItem(
      { ...item, scale: "points15" },
      item,
      scheme,
      [entry("a", 2)],
      null,
    );
    expect(result.map((e) => e.value)).toEqual([11]);
    expect(saved.items.at(-1)?.convertFrom).toBeUndefined();
  });

  it("never converts a grade twice when a stopped run resumes", async () => {
    // Regression: a stop between two grades converted the first one again on resume (a 2 became 0 points).
    const done = entry("a", 11, { convertedTo: "points15" });
    const result = await saveGradeItem(
      { ...item, scale: "points15" },
      item,
      scheme,
      [done, entry("b", 2)],
      null,
    );
    expect(result.map((e) => e.value)).toEqual([11, 11]);
  });

  it("refuses a change to raw points or symbols once the item has grades", () => {
    expect(
      scaleChangeAllowed(item, { scale: "raw" }, scheme, [entry("a", 2)]),
    ).toBe(false);
    expect(scaleChangeAllowed(item, { scale: "symbols" }, scheme, [])).toBe(
      true,
    );
    expect(
      scaleChangeAllowed(item, { scale: "points15" }, scheme, [entry("a", 2)]),
    ).toBe(true);
  });
});

describe("withoutTeamMember", () => {
  it("drops an erased student from every team", () => {
    const teamed = {
      ...item,
      teams: [{ id: "t", name: "A", memberIds: ["a", "b"] }],
    };
    expect(withoutTeamMember(teamed, "a")?.teams?.[0].memberIds).toEqual(["b"]);
    expect(withoutTeamMember(teamed, "z")).toBeNull();
  });

  it("drops an erased student's exam-paper pick too (#467)", () => {
    const exam = { ...item, type: "exam" as const, examId: "e", examRowPicks: { a: "p1", b: "p2" } };
    expect(withoutTeamMember(exam, "a")?.examRowPicks).toEqual({ b: "p2" });
    expect(withoutTeamMember({ ...exam, examRowPicks: { a: "p1" } }, "a")?.examRowPicks).toBeUndefined();
    expect(withoutTeamMember(exam, "z")).toBeNull();
  });
});

describe("remapTeams", () => {
  it("points an imported item’s teams at the student ids written", async () => {
    // Regression: imported teams kept the archive's ids although the students got fresh ones.
    const { remapTeams } = await import("../src/lib/archive/rosterImport");
    const teams = [
      { id: "t1", name: "A", memberIds: ["old-a", "gone"] },
      { id: "t2", name: "B", memberIds: ["gone"] },
    ];
    expect(remapTeams(teams, new Map([["old-a", "new-a"]]))).toEqual([
      { id: "t1", name: "A", memberIds: ["new-a"] },
    ]);
  });
});

describe("remapRowPicks", () => {
  it("points an imported exam item's row picks at the students and rows written", async () => {
    // Regression: picks kept the archive's student ids and pseudonyms, so every re-sit showed "?" again after a cross-account import.
    const { remapRowPicks } = await import("../src/lib/archive/rosterImport");
    const rekeyed = new Map([["p-old", "p-new"]]);
    const picks = { "old-a": "p-old", gone: "p-old", "old-b": "p-unknown" };
    const students = new Map([["old-a", "new-a"], ["old-b", "new-b"]]);
    const keys = remapRowPicks(picks, students, (p) => p);
    expect(keys).toEqual({ "new-a": "p-old", "new-b": "p-unknown" });
    expect(remapRowPicks(keys, null, (p) => rekeyed.get(p))).toEqual({ "new-a": "p-new" });
    expect(remapRowPicks({ a: "x" }, new Map([["a", "a"]]), (p) => p)).toEqual({ a: "x" });
    expect(remapRowPicks({ gone: "x" }, students, (p) => p)).toBeUndefined();
    expect(remapRowPicks(undefined, students, (p) => p)).toBeUndefined();
  });
});

describe("moveOntoStored", () => {
  const stored: GradeEntryRecord = { id: "stored", itemId: "i", studentId: "s", value: 3, note: "late", criteria: { r: { value: 2 } } };
  const typed: GradeEntryRecord = { id: "fresh", itemId: "i", studentId: "s", value: 2 };

  it("keeps the stored note and criterion rows a stale view never saw", () => {
    expect(moveOntoStored(typed, stored, {})).toMatchObject({ id: "stored", value: 2, note: "late", criteria: { r: { value: 2 } } });
  });

  it("takes a note or rows this mark sets", () => {
    expect(moveOntoStored(typed, stored, { note: "new", criteria: { r: { value: 0 } } })).toMatchObject({ note: "new", criteria: { r: { value: 0 } } });
  });
});

describe("criterion sheets on a scale change (A1)", () => {
  const sheetItem: GradeItemRecord = {
    ...item,
    rubric: {
      sheetId: "s",
      sheetName: "Talk",
      gradeId: "g",
      content: { mode: "grades", grades: [{ id: "g", title: "Talk", sections: [{ id: "sec", title: "", rows: [{ id: "r1", kind: "criterion", title: "A" }, { id: "r2", kind: "criterion", title: "B" }] }] }] },
    },
  };

  it("converts the rows and computes the result from them", () => {
    // Regression: only the result was converted, so the next row edit mixed grades and points.
    const graded = entry("a", 1.5, { criteria: { r1: { value: 1 }, r2: { value: 2, text: "ok" } } });
    // 12.5 points is a whole 13: a half goes to the better grade (#467).
    expect(convertEntry(graded, sheetItem, "grades", "points15", false)).toEqual({
      value: 13,
      tendency: undefined,
      criteria: { r1: { value: 14 }, r2: { value: 11, text: "ok" } },
    });
  });

  it("keeps a typed result typed and converts it like any grade", () => {
    const typed = entry("a", 2, { override: true, criteria: { r1: { value: 1 } } });
    expect(convertEntry(typed, sheetItem, "grades", "points15", false)).toMatchObject({ value: 11, criteria: { r1: { value: 14 } } });
  });
});

describe("loadGradebook resume (A11)", () => {
  it("reads again only once when the conversion mark stays (a queued offline write)", async () => {
    // Regression: the mark still read back after the resume, so loadGradebook called itself forever.
    saved.storedItems = [{ ...item, convertFrom: "grades" }];
    const data = await loadGradebook("c1", null);
    expect(data?.course.id).toBe("c1");
    expect(saved.itemReads).toBe(2);
  });
});
