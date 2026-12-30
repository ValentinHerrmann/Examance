// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { get, writable } from 'svelte/store';
import { translate } from '../../src/lib/i18n';
import type { CourseRecord, EnrolmentRecord, RosterStudentRecord } from '../../src/lib/db/schema';

const store = vi.hoisted(() => ({ course: { id: 'c1', title: '10a' } as unknown, students: [] as unknown[], enrolments: [] as unknown[], failOnce: '', hold: null as Promise<void> | null }));
const put = (rows: unknown[], row: { id: string }) => [...rows.filter((r) => (r as { id: string }).id !== row.id), row];

vi.mock('$app/state', () => ({ page: { params: { id: 'c1' }, url: new URL('https://example.test/courses/c1') } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn(), afterNavigate: vi.fn() }));
vi.mock('../../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), awaitSessionReady: async () => {}, sessionStore: writable({ sessionKey: null }) }));
vi.mock('../../src/lib/repositories/examRepository', () => ({ examRepository: { getAll: async () => [] } }));
vi.mock('../../src/lib/repositories/rosterRepository', () => ({
  courseRepository: {
    getAll: async () => [store.course as CourseRecord],
    update: async (_course: CourseRecord, change: (stored: CourseRecord) => CourseRecord) => { store.course = change(store.course as CourseRecord); },
  },
  rosterStudentRepository: {
    getAll: async () => store.students,
    save: async (s: RosterStudentRecord) => {
      await store.hold;
      if (s.studentName === store.failOnce) {
        store.failOnce = '';
        throw new Error('offline');
      }
      store.students = put(store.students, s);
    },
  },
  enrolmentRepository: { getAll: async () => store.enrolments, save: async (e: EnrolmentRecord) => { store.enrolments = put(store.enrolments, e); } },
}));

const { dialogQueue } = await import('../../src/lib/stores/appDialogs');
const { default: CoursePage } = await import('../../src/routes/courses/[id]/+page.svelte');

type Key = Parameters<typeof translate>[0];
const button = (key: Key) => screen.getByRole('button', { name: translate(key) });
const noButton = (key: Key) => expect(screen.queryByRole('button', { name: translate(key) })).toBeNull();
const pasteTab = () => screen.queryByRole('tab', { name: translate('lms.students.import.sourcePaste') });

beforeEach(() => {
  Object.assign(store, { course: { id: 'c1', title: '10a' }, students: [], enrolments: [], failOnce: '', hold: null });
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

describe('course page: the class-list import', () => {
  it('stands on the page of an empty course until a half-saved list is through', async () => {
    render(CoursePage);
    await vi.waitFor(() => expect(pasteTab()).toBeTruthy());
    noButton('courses.detail.importList');
    expect(screen.queryByText(translate('courses.roster.emptyTitle'))).toBeNull();

    await fireEvent.click(pasteTab()!);
    await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'Berg, Anna\nMuster, Max' } });
    await fireEvent.click(button('lms.paste.apply'));
    store.failOnce = 'Muster, Max';
    await fireEvent.click(button('lms.students.import.apply'));
    // The saved student shows in the table; the rest of the list and the reason stay beside it.
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alert')));
    expect(screen.getByRole('table')).toBeTruthy();

    await fireEvent.click(button('lms.students.import.apply'));
    const done = await screen.findByText(translate('lms.students.import.done', { add: 2, update: 0 }));
    expect(document.activeElement?.contains(done)).toBe(true);
    expect(pasteTab()).toBeNull();
    expect(button('courses.detail.importList')).toBeTruthy();
    expect(store.students).toHaveLength(2);
  });

  it('opens as a dialog once the course has students, and marks only those who left', async () => {
    store.students = [{ id: 'a', studentName: 'Berg, Anna', stickerRaw: 'a' }, { id: 'm', studentName: 'Muster, Max', stickerRaw: 'm' }];
    store.enrolments = [{ id: 'ea', courseId: 'c1', studentId: 'a' }, { id: 'em', courseId: 'c1', studentId: 'm' }];
    render(CoursePage);
    await vi.waitFor(() => expect(button('courses.detail.importList')).toBeTruthy());
    expect(screen.queryByText(translate('courses.roster.active'))).toBeNull();
    expect(pasteTab()).toBeNull();
    await fireEvent.click(button('courses.detail.importList'));
    expect(screen.getByRole('dialog', { name: translate('lms.students.import.title') })).toBeTruthy();
  });

  it('asks before archiving drops a pasted list (regression)', async () => {
    render(CoursePage);
    await vi.waitFor(() => expect(pasteTab()).toBeTruthy());
    await fireEvent.click(pasteTab()!);
    await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'Berg, Anna' } });
    const archive = async (answer: boolean) => {
      await fireEvent.click(button('courses.detail.more'));
      await fireEvent.click(screen.getByRole('menuitem', { name: translate('courses.detail.archive') }));
      await vi.waitFor(() => expect(get(dialogQueue)).toHaveLength(1));
      const [question] = get(dialogQueue);
      dialogQueue.set([]);
      (question as { settle: (ok: boolean) => void }).settle(answer);
    };
    await archive(false);
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Berg, Anna');
    expect((store.course as CourseRecord).archivedAt).toBeUndefined();
    await archive(true);
    await vi.waitFor(() => expect(pasteTab()).toBeNull());
    expect((store.course as CourseRecord).archivedAt).toBeTruthy();
  });

  it('locks archiving, deleting and the move while the list is saved (regression)', async () => {
    let finish = () => {};
    store.hold = new Promise((resolve) => (finish = resolve));
    render(CoursePage);
    await vi.waitFor(() => expect(pasteTab()).toBeTruthy());
    await fireEvent.click(pasteTab()!);
    await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'Berg, Anna' } });
    await fireEvent.click(button('lms.paste.apply'));
    await fireEvent.click(button('lms.students.import.apply'));
    await fireEvent.click(button('courses.detail.more'));
    const items = () => (['archive', 'delete', 'rollover'] as const).map((k) => screen.getByRole<HTMLButtonElement>('menuitem', { name: translate(`courses.detail.${k}`) }));
    expect(items().map((i) => i.disabled || i.getAttribute('aria-disabled') === 'true')).toEqual([true, true, true]);
    finish();
    await screen.findByText(translate('lms.students.import.done', { add: 1, update: 0 }));
    expect(items().map((i) => i.disabled || i.getAttribute('aria-disabled') === 'true')).toEqual([false, false, false]);
  });

  it('is not offered in an archived course', async () => {
    store.course = { id: 'c1', title: '10a', archivedAt: '2026-01-01' };
    render(CoursePage);
    await vi.waitFor(() => expect(screen.getByText(translate('courses.roster.emptyTitle'))).toBeTruthy());
    expect(pasteTab()).toBeNull();
    noButton('courses.detail.importList');
    noButton('courses.detail.addStudent');
  });
});
