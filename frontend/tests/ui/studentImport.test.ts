// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { get, readable } from 'svelte/store';
import type { EnrolmentRecord, RosterStudentRecord } from '../../src/lib/db/schema';
import { translate } from '../../src/lib/i18n';

const store = vi.hoisted(() => ({ students: new Map<string, unknown>(), enrolments: new Map<string, unknown>(), failOnce: '' }));
vi.mock('../../src/lib/repositories/rosterRepository', () => ({
  courseRepository: {},
  rosterStudentRepository: {
    save: async (s: RosterStudentRecord) => {
      if (s.studentName === store.failOnce) {
        store.failOnce = '';
        throw new Error('offline');
      }
      store.students.set(s.id, s);
    },
  },
  enrolmentRepository: { save: async (e: EnrolmentRecord) => { store.enrolments.set(e.id, e); } },
}));
vi.mock('../../src/lib/repositories/studentRepository', () => ({ studentRepository: {} }));
vi.mock('../../src/lib/gdpr/rosterSubject', () => ({ eraseRosterStudent: vi.fn() }));

type Nav = { type: string; delta?: number; from: { url: URL }; to: { url: URL } | null; cancel: () => void };
const navigation = vi.hoisted(() => ({ guards: [] as ((nav: unknown) => void)[], goto: vi.fn(), unlocked: true }));
vi.mock('$app/navigation', () => ({ goto: navigation.goto, beforeNavigate: (guard: (nav: unknown) => void) => navigation.guards.push(guard) }));
vi.mock('../../src/lib/stores/session', () => ({ sessionStore: readable({}), isUnlocked: { subscribe: (run: (v: boolean) => void) => (run(navigation.unlocked), () => {}) } }));

const { dialogQueue } = await import('../../src/lib/stores/appDialogs');
const { default: StudentImport } = await import('../../src/lib/components/students/StudentImport.svelte');
const { applyCourseImport, membersOf } = await import('../../src/lib/courses/courseRoster');
type Apply = (plan: Parameters<typeof applyCourseImport>[1], progress: Parameters<typeof applyCourseImport>[4]) => Promise<void>;

const members = () => membersOf('c1', { students: [...store.students.values()] as RosterStudentRecord[], enrolments: [...store.enrolments.values()] as EnrolmentRecord[] });
const button = (key: Parameters<typeof translate>[0]) => screen.getByRole('button', { name: translate(key) });

beforeEach(() => {
  store.students.clear();
  store.enrolments.clear();
  store.failOnce = '';
  navigation.guards = [];
  navigation.goto.mockReset();
  navigation.unlocked = true;
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

async function paste(text: string) {
  await fireEvent.click(screen.getByRole('tab', { name: translate('lms.students.import.sourcePaste') }));
  await fireEvent.input(screen.getByRole('textbox'), { target: { value: text } });
  await fireEvent.click(button('lms.paste.apply'));
}

function open(extra: { onClose?: () => void; apply?: Apply; refresh?: () => Promise<boolean> } = {}) {
  const onImported = vi.fn();
  const apply: Apply = (plan, progress) => applyCourseImport('c1', plan, members(), null, progress);
  const refresh = async (): Promise<boolean> => {
    await view.rerender({ members: members() });
    return true;
  };
  const view: { rerender: (props: object) => Promise<void> } = render(StudentImport, { props: { members: members(), apply, refresh, onImported, ...extra } });
  return { view, onImported };
}

describe('StudentImport after a partial failure', () => {
  it('says how many were saved, plans only the rest, and creates nobody twice', async () => {
    const { onImported } = open();
    await paste('Berg, Anna\nMuster, Max\nZett, Zoe');
    store.failOnce = 'Muster, Max';
    await fireEvent.click(button('lms.students.import.apply'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(translate('lms.students.import.savedSoFar', { count: 1 }));
    expect(screen.getByText(translate('lms.students.import.counts', { add: 2, update: 0, unchanged: 1 }))).toBeTruthy();
    expect(onImported).not.toHaveBeenCalled();

    await fireEvent.click(button('lms.students.import.apply'));
    await vi.waitFor(() => expect(onImported).toHaveBeenCalledWith({ add: 3, update: 0 }));
    expect(members().map((m) => m.student.studentName ?? '').sort((a, b) => a.localeCompare(b))).toEqual(['Berg, Anna', 'Muster, Max', 'Zett, Zoe']);
    expect(store.students.size).toBe(3);
  });
});

describe('StudentImport when the course cannot be reloaded after a failure', () => {
  it.each(['Berg, Anna\nMuster, Max', 'Muster, Max\nBerg, Anna\nZett, Zoe'])('creates nobody twice when a list is read again', async (again) => {
    // The page keeps its old, empty roster.
    const { onImported } = open({ refresh: async () => false, apply: (plan, progress) => applyCourseImport('c1', plan, [], null, progress) });
    await paste('Berg, Anna\nMuster, Max');
    store.failOnce = 'Muster, Max';
    await fireEvent.click(button('lms.students.import.apply'));
    await screen.findByRole('alert');
    await paste(again);
    await fireEvent.click(button('lms.students.import.apply'));
    await vi.waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(store.students.size).toBe(again.split('\n').length);
  });
});

describe('StudentImport as a dialog', () => {
  const escape = () => fireEvent.keyDown(window, { key: 'Escape' });
  const dialogTitle = () => screen.queryByRole('alertdialog', { name: translate('lms.students.import.discardTitle') });

  it('closes at once while nothing was entered, with the focus on the dialog', async () => {
    const onClose = vi.fn();
    open({ onClose });
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
    await escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks before a pasted list is lost', async () => {
    const onClose = vi.fn();
    open({ onClose });
    await paste('Berg, Anna');
    await escape();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogTitle()).toBeTruthy();
    await fireEvent.click(button('lms.students.import.keepEditing'));
    expect(dialogTitle()).toBeNull();
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Berg, Anna');
    await escape();
    await fireEvent.click(button('lms.students.import.discard'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open while it saves', async () => {
    const onClose = vi.fn();
    let finish = () => {};
    const { onImported } = open({ onClose, apply: () => new Promise((resolve) => (finish = resolve)) });
    await paste('Berg, Anna');
    await fireEvent.click(button('lms.students.import.apply'));
    await escape();
    expect(onClose).not.toHaveBeenCalled();
    expect(dialogTitle()).toBeNull();
    finish();
    await vi.waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it('keeps the pasted text while another source is shown', async () => {
    open({ onClose: vi.fn() });
    await paste('Berg, Anna');
    await fireEvent.click(screen.getByRole('tab', { name: translate('lms.students.import.sourceFile') }));
    expect(screen.queryByRole('textbox')).toBeNull();
    await fireEvent.click(screen.getByRole('tab', { name: translate('lms.students.import.sourcePaste') }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Berg, Anna');
  });

  it('names who is missing from the list and who is on it although they left', async () => {
    for (const [id, name, leftOn] of [['a', 'Berg, Anna'], ['m', 'Muster, Max'], ['z', 'Zett, Zoe', '2020-01-01']]) {
      store.students.set(id, { id, studentName: name, stickerRaw: `${name}_${id}` });
      store.enrolments.set(id, { id, courseId: 'c1', studentId: id, leftOn });
    }
    open({ onClose: vi.fn() });
    await paste('Berg, Anna\nZett, Zoe');
    expect(screen.getByText(translate('lms.students.import.missing', { count: 1, names: 'Muster, Max' }))).toBeTruthy();
    expect(screen.getByText(translate('lms.students.import.left', { names: 'Zett, Zoe' }))).toBeTruthy();
  });
});

describe('StudentImport: leaving the page', () => {
  /** Runs the guard as SvelteKit does; true when the move was held back. */
  function leave(path: string): boolean {
    const cancel = vi.fn();
    const nav: Nav = { type: 'link', from: { url: new URL('/courses/c1', location.origin) }, to: { url: new URL(path, location.origin) }, cancel };
    navigation.guards.forEach((guard) => guard(nav));
    return cancel.mock.calls.length > 0;
  }

  it('asks before a pasted list is lost and goes on when it is discarded (regression)', async () => {
    open();
    expect(leave('/courses')).toBe(false);
    await paste('Berg, Anna');
    expect(leave('/courses')).toBe(true);
    const [question] = get(dialogQueue);
    expect(question).toMatchObject({ kind: 'confirm', message: translate('lms.students.import.discardMessage') });
    expect(navigation.goto).not.toHaveBeenCalled();
    (question as { settle: (ok: boolean) => void }).settle(true);
    await vi.waitFor(() => expect(navigation.goto).toHaveBeenCalledWith(new URL('/courses', location.origin)));
  });

  it('lets a move within the page and the lock through', async () => {
    open();
    await paste('Berg, Anna');
    expect(leave('/courses/c1?tab=x')).toBe(false);
    expect(leave('/unlock')).toBe(false);
    navigation.unlocked = false;
    expect(leave('/courses')).toBe(false);
  });
});
