// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import { tick } from "svelte";
import { writable } from "svelte/store";

vi.mock("$app/state", async () => import("./stubs/pageState.svelte"));
vi.mock("$app/env", () => ({ browser: false }));
vi.mock("$app/navigation", () => ({ afterNavigate: vi.fn(), beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock("../../src/lib/stores/session", () => ({ sessionStore: writable({ sessionKey: null }) }));
vi.mock("../../src/lib/stores/capabilities", async (importOriginal) => ({ ...(await importOriginal<object>()), featuresStore: writable({}) }));
vi.mock("../../src/lib/stores/navigationStore", () => ({ isGradeActivePath: () => false }));
vi.mock("../../src/lib/exam/examHeader", () => ({ loadExamHeader: vi.fn() }));
vi.mock("../../src/lib/stores/examChanges", () => ({ watchExamChanges: vi.fn() }));

const { page } = await import("./stubs/pageState.svelte");
const { default: LayoutHost } = await import("./stubs/LayoutHost.svelte");
const { default: ExamLayout } = await import("../../src/routes/exam/[id]/+layout.svelte");
const { default: CourseLayout } = await import("../../src/routes/courses/[id]/+layout.svelte");

const mounts = () => (globalThis as { __mounts?: number }).__mounts ?? 0;

beforeEach(() => {
  (globalThis as { __mounts?: number }).__mounts = 0;
});
afterEach(cleanup);

describe.each([
  ["exam", ExamLayout, "/exam"],
  ["course", CourseLayout, "/courses"],
])("%s [id] layout (issue #464)", (_name, layout, base) => {
  it("remounts the page when only the id changes, not on other navigation", async () => {
    page.params = { id: "A" };
    page.url = new URL(`http://localhost${base}/A`);
    render(LayoutHost, { layout });
    await tick();
    expect(mounts()).toBe(1);

    page.url = new URL(`http://localhost${base}/A?tab=x`);
    await tick();
    expect(mounts()).toBe(1);

    page.params = { id: "B" };
    page.url = new URL(`http://localhost${base}/B`);
    await tick();
    expect(mounts()).toBe(2);
  });
});
