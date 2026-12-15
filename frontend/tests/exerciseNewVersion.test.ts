import { describe, expect, it, vi } from "vitest";
import { readable } from "svelte/store";
import type { ExerciseRecord } from "../src/lib/db/schema";
import type { ExerciseDraft } from "../src/lib/exercise-library/exerciseDraft";

const post = vi.fn(async (_url: string, body: Record<string, unknown>) => ({ id: "v2", ...body }));
vi.mock("../src/lib/api/client", () => ({ api: { post: (url: string, body: Record<string, unknown>) => post(url, body) } }));
const saveExerciseEncrypted = vi.fn(async () => {});
const update = vi.fn(async (_id: string, _patch: Record<string, unknown>) => {});
vi.mock("../src/lib/db/dbEncryption", () => ({ saveExerciseEncrypted: () => saveExerciseEncrypted(), loadExercisesEncrypted: vi.fn(async () => []) }));
vi.mock("../src/lib/repositories/exerciseRepository", () => ({ exerciseRepository: { update: (id: string, patch: Record<string, unknown>) => update(id, patch) } }));
vi.mock("../src/lib/stores/session", () => ({ sessionStore: readable({ email: "t@example.org" }), isAuthenticated: readable(true) }));

const { writeNewVersion, writeExercise } = await import("../src/lib/exercise-library/exerciseEditorSave");

const base = { id: "v1", name: "MC", latexBody: "", version: 1, questionType: "mc", penalty: 0.5, variantKey: "A" } as ExerciseRecord;
const draft = (patch: Partial<ExerciseDraft>): ExerciseDraft => ({
  name: "MC",
  topicTag: "",
  grade: "",
  subject: "",
  variantKey: "A",
  latexBody: "Frage\n\\LoesungMulti{\\multi{a}\\Lmulti{b}\\multi{c}}",
  questionType: "mc",
  penalty: 0.5,
  ...patch,
});

describe("writeNewVersion (issue #463)", () => {
  it("sends the changed penalty and variant key instead of silently keeping the old ones", async () => {
    post.mockClear();
    const saved = await writeNewVersion(base, draft({ penalty: 1, variantKey: "B" }));
    expect(post).toHaveBeenCalledWith("/exercises/v1/new-version", expect.objectContaining({ penalty: 1, variant_key: "B" }));
    expect(saved.penalty).toBe(1);
    expect(saved.correctAnswers).toEqual([1]);
  });

  it("stores no deduction for an emptied or invalid penalty field", async () => {
    post.mockClear();
    await writeNewVersion(base, draft({ penalty: null as unknown as number }));
    expect(post.mock.calls[0][1]).toMatchObject({ penalty: 0 });
    const record = await writeExercise(null, draft({ penalty: Number.NaN }), { key: null });
    expect(record.penalty).toBe(0);
  });
});

describe("editor saves write once (issue #469)", () => {
  it("autosaves an existing exercise with exactly one PATCH that clears emptied fields with an empty string", async () => {
    update.mockClear();
    saveExerciseEncrypted.mockClear();
    await writeExercise({ ...base, grade: "9", subject: "Physik" }, draft({ variantKey: "" }), { key: null });
    expect(saveExerciseEncrypted).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toBe("v1");
    // The server keeps a field on null, so only "" clears it; a field empty before and after stays null.
    expect(update.mock.calls[0][1]).toMatchObject({ grade: "", subject: "", variant_key: "", topic_tag: null });
  });

  it("sends trimmed values for filled fields", async () => {
    update.mockClear();
    await writeExercise(base, draft({ grade: " 8 ", subject: "Mathe", topicTag: "Brüche" }), { key: null });
    expect(update.mock.calls[0][1]).toMatchObject({ grade: "8", subject: "Mathe", topic_tag: "Brüche", variant_key: "A" });
  });

  it("stores a new version only through the server's new-version call", async () => {
    post.mockClear();
    saveExerciseEncrypted.mockClear();
    await writeNewVersion(base, draft({}));
    expect(post).toHaveBeenCalledTimes(1);
    expect(saveExerciseEncrypted).not.toHaveBeenCalled();
  });
});
