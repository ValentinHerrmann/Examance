import type { Translations } from '../types';

export const home: Translations['home'] = {
    title: 'Home',
    subtitle: 'Your courses, the newest exams and what is still open.',
    courses: {
        title: 'My courses',
        all: 'All courses',
        empty: 'No courses yet. Create a course with your class list, then enter grades here in one tap.',
        create: 'Create course',
        lastGrade: 'Last graded on {date}',
    },
    exams: {
        title: 'Newest exams',
        all: 'All exams',
        create: 'New exam',
        empty: 'No exams yet.',
    },
    tasks: {
        title: 'Open tasks',
        none: 'Nothing open. All done.',
        loading: 'Checking objections…',
        ungraded: '{count} scans not graded yet',
        objections: '{count} objections not answered yet',
        retention: '{count} exams are past their retention date',
        today: 'Today: {count} talks',
        week: 'This week: {count} talks',
        partlyGraded: '{count} not fully graded yet',
        former: '{count} former students can be deleted',
    },
    loadFailed: 'Part of the home page could not be loaded.',
};
