import { describe, expect, it } from "vitest";
import type { ExamVersion } from "#lib/db/schema";
import { bookletVersionId, codeVersionLabel, versionMismatch, versionsDiffer } from "#lib/scan/scanVersions";

const v = (id: string, label: string, orderIndex: number): ExamVersion => ({ id, kind: "group", label, orderIndex });
const single = { id: "e1", versions: [v("va", "A", 0)] };
const groups = { id: "e1", versions: [v("va", "A", 0), v("vb", "B", 1)] };

describe("scan versions", () => {
  it("reads a code without a label as version A", () => {
    expect(codeVersionLabel(undefined)).toBe("A");
    expect(codeVersionLabel("B")).toBe("B");
  });

  it("leaves the version unset for a single version or no code", () => {
    expect(bookletVersionId(single, "A")).toBeUndefined();
    expect(bookletVersionId(groups, undefined)).toBeUndefined();
    expect(bookletVersionId(undefined, "B")).toBeUndefined();
    expect(bookletVersionId(groups, "B")).toBe("vb");
  });

  it("sees mixed versions only with several versions", () => {
    expect(versionsDiffer(groups, "A", "B")).toBe(true);
    expect(versionsDiffer(groups, "B", "B")).toBe(false);
    expect(versionsDiffer(single, "A", "B")).toBe(false);
    expect(versionsDiffer(undefined, "A", "B")).toBe(false);
  });

  it("warns when the scan differs from a planned version", () => {
    expect(versionMismatch(groups, "va", "vb", "Kim")).toEqual({ kind: "versionMismatch", student: "Kim", scanned: "B", planned: "A" });
    expect(versionMismatch(groups, "vb", "vb", "Kim")).toBeNull();
    expect(versionMismatch(groups, undefined, "vb", "Kim")).toBeNull();
    expect(versionMismatch(groups, "gone", "vb", "Kim")).toBeNull();
    expect(versionMismatch(groups, "va", undefined, "Kim")).toBeNull();
  });
});
