import type { Translations } from '../types';

export const home: Translations['home'] = {
    title: 'Home',
    subtitle: 'Your courses, the newest exams and what is still open.',
    courses: {
        title: 'My courses',
        all: 'All courses',
        empty: 'No courses yet. Create a course with your class list, then enter grades here in one tap.',
        create: 'Create course',
        loading: 'Loading courses…',
        lastGrade: 'Last graded on {date}',
    },
    exams: {
        title: 'Newest exams',
        all: 'All exams',
        create: 'New exam',
        empty: 'No exams yet.',
        loading: 'Loading exams…',
    },
    tasks: {
        title: 'Open tasks',
        none: 'Nothing open. All done.',
        loading: 'Loading tasks…',
        ungraded: '{count} {count|scan|scans} not graded yet',
        objections: '{count} {count|objection|objections} not answered yet',
        retention: '{count} {count|exam|exams} {count|is past its|are past their} retention date',
        today: 'Today: {count} {count|talk|talks}',
        week: 'This week: {count} {count|talk|talks}',
        partlyGraded: '{count} not fully graded yet',
        former: '{count} former {count|student|students} can be deleted',
    },
    loadingData: 'Loading data…',
    loadFailed: 'Part of the home page could not be loaded.',
};
