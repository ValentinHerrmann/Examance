import { describe, it, expect, vi, beforeEach } from "vitest";
import { computeMcVerificationStats, summarizeMcCheck } from "../src/lib/grading/mcVerification";
import { submissionRepository } from "../src/lib/repositories/submissionRepository";
import { studentRepository } from "../src/lib/repositories/studentRepository";
import { scoreRepository } from "../src/lib/repositories/scoreRepository";
import * as mcExamLoad from "../src/lib/grading/mcExamLoad";

vi.mock("../src/lib/repositories/submissionRepository", () => ({
  submissionRepository: {
    getByExamId: vi.fn(),
  },
}));

vi.mock("../src/lib/repositories/studentRepository", () => ({
  studentRepository: {
    getByExamId: vi.fn(),
  },
}));

vi.mock("../src/lib/repositories/scoreRepository", () => ({
  scoreRepository: {
    getByExamId: vi.fn(),
  },
}));

vi.mock("../src/lib/grading/mcExamLoad", () => {
  const loadExamMcExercises = vi.fn();
  return { loadExamMcExercises, loadExamExerciseSets: vi.fn(async (...args: unknown[]) => { const mc = await loadExamMcExercises(...args); return { all: mc, mc }; }) };
});

describe("computeMcVerificationStats", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps items at (submission x exercise) granularity for the verification queues", async () => {
    const mockExercises = [
      { id: "ex-1", questionType: "mc", title: "Q1", maxPoints: 2, penalty: 0 },
      { id: "ex-2", questionType: "sc", title: "Q2", maxPoints: 1, penalty: 0 },
      { id: "ex-3", questionType: "tf", title: "Q3", maxPoints: 1, penalty: 0 },
    ] as any[];

    const mockSubmissions = [
      { id: "sub-1", examId: "exam-100", pseudonymHash: "hash-1" },
      { id: "sub-2", examId: "exam-100", pseudonymHash: "hash-2" },
    ] as any[];

    const mockStudents = [] as any[];

    vi.mocked(mcExamLoad.loadExamMcExercises).mockResolvedValue(mockExercises);
    vi.mocked(submissionRepository.getByExamId).mockResolvedValue(mockSubmissions);
    vi.mocked(studentRepository.getByExamId).mockResolvedValue(mockStudents);

    vi.mocked(scoreRepository.getByExamId).mockResolvedValue([
      // sub-1 — mc: two boxes ticked
      { id: "s1", submissionId: "sub-1", exerciseId: "ex-1", selectedOptions: [0, 2], omrMeta: { confidence: "high", source: "omr" } },
      // sub-1 — sc: one box ticked, also flagged as uncertain
      { id: "s2", submissionId: "sub-1", exerciseId: "ex-2", selectedOptions: [0], omrMeta: { confidence: "ambiguous", source: "omr", flaggedOptions: [0] } },
      // sub-1 — tf: alignment failed — no readable boxes, still 1 detection
      { id: "s3", submissionId: "sub-1", exerciseId: "ex-3", selectedOptions: [], omrMeta: { confidence: "failed", source: "omr" } },
      { id: "s4", submissionId: "sub-2", exerciseId: "ex-1", selectedOptions: [1], omrMeta: { confidence: "high", source: "omr" } },
      { id: "s5", submissionId: "sub-2", exerciseId: "ex-2", selectedOptions: [0], omrMeta: { confidence: "high", source: "omr" } },
      { id: "s6", submissionId: "sub-2", exerciseId: "ex-3", selectedOptions: [1], omrMeta: { confidence: "ambiguous", source: "omr", flaggedOptions: [1] } },
    ] as any[]);

    const stats = await computeMcVerificationStats("exam-100", null);

    // items stay one-per-(submission,exercise) — the queues review a whole question at a time.
    expect(stats.items).toHaveLength(6);
    expect(stats.perExercise).toHaveLength(3);

    // Headline counts are question-level (one per item), not scaled by how many boxes were ticked on any one question — that's the "multiplies exercises by marks" regression this test guards against.
    expect(stats.totalQuestions).toBe(6);
    expect(stats.highQuestions).toBe(3); // ex-1/sub-1, ex-1/sub-2, ex-2/sub-2
    expect(stats.ambiguousQuestions).toBe(2); // ex-2/sub-1, ex-3/sub-2
    expect(stats.failedQuestions).toBe(1); // ex-3/sub-1

    // Marked-box totals are a separate, informational axis: 2+1+1(failed)+1+1+1 = 7.
    expect(stats.totalMarkedBoxes).toBe(7);
    expect(stats.items.find((i) => i.exerciseId === "ex-1" && i.submissionId === "sub-1")?.markedCount).toBe(2);
    expect(stats.items.find((i) => i.exerciseId === "ex-3" && i.submissionId === "sub-1")?.markedCount).toBe(1);

    const ex1Breakdown = stats.perExercise.find((b) => b.exerciseId === "ex-1");
    expect(ex1Breakdown?.total).toBe(2); // 2 questions (sub-1, sub-2), not 3 marked boxes
    expect(ex1Breakdown?.markedBoxes).toBe(3); // 2 (sub-1) + 1 (sub-2)
  });

  it("keeps AI suggestions out of the MC queues and counts them as open (issue #361)", async () => {
    vi.mocked(mcExamLoad.loadExamMcExercises).mockResolvedValue([{ id: "ex-1", questionType: "sc", title: "Q1", maxPoints: 1, penalty: 0 }] as any[]);
    vi.mocked(submissionRepository.getByExamId).mockResolvedValue([{ id: "sub-1", examId: "exam-100" }] as any[]);
    vi.mocked(studentRepository.getByExamId).mockResolvedValue([]);
    vi.mocked(scoreRepository.getByExamId).mockResolvedValue([
      { id: "s1", submissionId: "sub-1", exerciseId: "ex-1", score: 1, omrMeta: { confidence: "high", source: "agent" } },
    ] as any[]);

    const stats = await computeMcVerificationStats("exam-100", null);

    expect(stats.items).toHaveLength(0);
    expect(stats.agentItems).toHaveLength(1);
    expect(summarizeMcCheck(stats.items, stats.agentItems)).toMatchObject({ open: 1, agentOpen: 1 });
  });

  it("dedupes stale duplicate score rows for the same (submission, exercise) pair", async () => {
    const mockExercises = [{ id: "ex-1", questionType: "sc", title: "Q1", maxPoints: 1, penalty: 0 }] as any[];
    const mockSubmissions = [{ id: "sub-1", examId: "exam-100", pseudonymHash: "hash-1" }] as any[];

    vi.mocked(mcExamLoad.loadExamMcExercises).mockResolvedValue(mockExercises);
    vi.mocked(submissionRepository.getByExamId).mockResolvedValue(mockSubmissions);
    vi.mocked(studentRepository.getByExamId).mockResolvedValue([] as any[]);

    vi.mocked(scoreRepository.getByExamId).mockResolvedValue([
      { id: "stale", submissionId: "sub-1", exerciseId: "ex-1", selectedOptions: [0], omrMeta: { confidence: "high", source: "omr" } },
      { id: "fresh", submissionId: "sub-1", exerciseId: "ex-1", selectedOptions: [1], omrMeta: { confidence: "ambiguous", source: "omr", flaggedOptions: [1] } },
    ] as any[]);

    const stats = await computeMcVerificationStats("exam-100", null);

    expect(stats.items).toHaveLength(1);
    expect(stats.totalQuestions).toBe(1);
  });

  it("calculates detection quality stats and calibration rates correctly", async () => {
    const mockExercises = [
      { id: "ex-1", questionType: "mc", title: "Q1", maxPoints: 2, penalty: 0 },
      { id: "ex-2", questionType: "sc", title: "Q2", maxPoints: 1, penalty: 0 },
      { id: "ex-3", questionType: "tf", title: "Q3", maxPoints: 1, penalty: 0 },
    ] as any[];

    const mockSubmissions = [
      { id: "sub-1", examId: "exam-100", pseudonymHash: "hash-1" },
      { id: "sub-2", examId: "exam-100", pseudonymHash: "hash-2" },
    ] as any[];

    vi.mocked(mcExamLoad.loadExamMcExercises).mockResolvedValue(mockExercises);
    vi.mocked(submissionRepository.getByExamId).mockResolvedValue(mockSubmissions);
    vi.mocked(studentRepository.getByExamId).mockResolvedValue([] as any[]);

    const scoresFor = (subId: string): any[] => {
      if (subId === "sub-1") {
        return [
          // Item 1: High confidence, reviewed, confirmed unchanged
          {
            id: "s1",
            submissionId: "sub-1",
            exerciseId: "ex-1",
            selectedOptions: [0],
            omrMeta: {
              confidence: "high",
              source: "manual",
              reviewedAt: "2026-09-04T10:00:00Z",
              original: { confidence: "high", selectedOptions: [0], score: 1 },
            },
          },
          // Item 2: High confidence, reviewed, corrected (was [0], changed to [1]) -> counts as false confidence!
          {
            id: "s2",
            submissionId: "sub-1",
            exerciseId: "ex-2",
            selectedOptions: [1],
            omrMeta: {
              confidence: "high",
              source: "manual",
              reviewedAt: "2026-09-04T10:05:00Z",
              original: { confidence: "high", selectedOptions: [0], score: 0 },
            },
          },
          // Item 3: Ambiguous confidence, reviewed, confirmed unchanged ([0])
          {
            id: "s3",
            submissionId: "sub-1",
            exerciseId: "ex-3",
            selectedOptions: [0],
            omrMeta: {
              confidence: "high",
              source: "manual",
              reviewedAt: "2026-09-04T10:10:00Z",
              original: { confidence: "ambiguous", selectedOptions: [0], score: 1 },
            },
          },
        ] as any[];
      }
      if (subId === "sub-2") {
        return [
          // Item 4: Ambiguous confidence, reviewed, corrected ([0] -> [0, 1])
          {
            id: "s4",
            submissionId: "sub-2",
            exerciseId: "ex-1",
            selectedOptions: [0, 1],
            omrMeta: {
              confidence: "high",
              source: "manual",
              reviewedAt: "2026-09-04T10:15:00Z",
              original: { confidence: "ambiguous", selectedOptions: [0], score: 1 },
            },
          },
          // Item 5: High confidence, unreviewed
          {
            id: "s5",
            submissionId: "sub-2",
            exerciseId: "ex-2",
            selectedOptions: [1],
            omrMeta: {
              confidence: "high",
              source: "omr",
            },
          },
          // Item 6: Failed, unreviewed
          {
            id: "s6",
            submissionId: "sub-2",
            exerciseId: "ex-3",
            selectedOptions: [],
            omrMeta: {
              confidence: "failed",
              source: "omr",
            },
          },
        ] as any[];
      }
      return [];
    };
    vi.mocked(scoreRepository.getByExamId).mockResolvedValue([...scoresFor("sub-1"), ...scoresFor("sub-2")]);

    const stats = await computeMcVerificationStats("exam-100", null);

    expect(stats.totalQuestions).toBe(6);
    expect(stats.qualityStats.totalReviewed).toBe(4);

    // Initial detection accuracy: 2 confirmed unchanged out of 4 reviewed = 50%
    expect(stats.qualityStats.overallInitialAccuracy).toBe(50);

    // High confidence: 2 reviewed (Item 1 & Item 2), 1 confirmed unchanged, 1 corrected
    expect(stats.qualityStats.highConfidence.reviewed).toBe(2);
    expect(stats.qualityStats.highConfidence.confirmedUnchanged).toBe(1);
    expect(stats.qualityStats.highConfidence.corrected).toBe(1);
    expect(stats.qualityStats.highConfidence.accuracyRate).toBe(50);

    // False confidence: 1 out of 2 high-confidence reviewed = 50%
    expect(stats.qualityStats.falseConfidenceCount).toBe(1);
    expect(stats.qualityStats.falseConfidenceRate).toBe(50);

    // Ambiguous confidence: 2 reviewed (Item 3 & Item 4), 1 confirmed unchanged, 1 corrected
    expect(stats.qualityStats.ambiguousConfidence.reviewed).toBe(2);
    expect(stats.qualityStats.ambiguousConfidence.confirmedUnchanged).toBe(1);
    expect(stats.qualityStats.ambiguousConfidence.corrected).toBe(1);
    expect(stats.qualityStats.ambiguousConfidence.accuracyRate).toBe(50);

    // Failed confidence: 0 reviewed
    expect(stats.qualityStats.failedConfidence.reviewed).toBe(0);
    expect(stats.qualityStats.failedConfidence.accuracyRate).toBe(100);
  });
});
