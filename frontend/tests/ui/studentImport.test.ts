// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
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
  enrolmentRepository: { save: async (e: EnrolmentRecord) => void store.enrolments.set(e.id, e) },
}));
vi.mock('../../src/lib/repositories/studentRepository', () => ({ studentRepository: {} }));
vi.mock('../../src/lib/gdpr/rosterSubject', () => ({ eraseRosterStudent: vi.fn() }));

const { default: StudentImport } = await import('../../src/lib/components/students/StudentImport.svelte');
const { applyCourseImport, asListRow, membersOf } = await import('../../src/lib/courses/courseRoster');
type Apply = (plan: Parameters<typeof applyCourseImport>[1], progress: Parameters<typeof applyCourseImport>[4]) => Promise<void>;

const members = () => membersOf('c1', { students: [...store.students.values()] as RosterStudentRecord[], enrolments: [...store.enrolments.values()] as EnrolmentRecord[] });
const button = (key: Parameters<typeof translate>[0]) => screen.getByRole('button', { name: translate(key) });

beforeEach(() => {
  store.students.clear();
  store.enrolments.clear();
  store.failOnce = '';
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

async function paste(text: string) {
  await fireEvent.click(screen.getByRole('tab', { name: translate('lms.students.import.sourcePaste') }));
  await fireEvent.input(screen.getByRole('textbox'), { target: { value: text } });
  await fireEvent.click(button('lms.paste.apply'));
}

function open() {
  const onImported = vi.fn();
  const apply: Apply = (plan, progress) => applyCourseImport('c1', plan, members(), null, progress);
  const refresh = async (): Promise<void> => view.rerender({ students: members().map(asListRow) });
  const view: { rerender: (props: object) => Promise<void> } = render(StudentImport, { props: { students: members().map(asListRow), apply, refresh, intro: '', storedNote: '', onImported } });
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
    await vi.waitFor(() => expect(onImported).toHaveBeenCalled());
    expect(members().map((m) => m.student.studentName).sort()).toEqual(['Berg, Anna', 'Muster, Max', 'Zett, Zoe']);
    expect(store.students.size).toBe(3);
  });
});
