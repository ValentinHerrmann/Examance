import type { Translations } from '../types';

export const about: Translations['about'] = {
    title: 'Discover Examance',
    subtitle: 'The posters show what Examance does, what the interface looks like and how your data is protected.',
    tabsLabel: 'Posters',
    posters: {
        info: {
            title: 'Features and privacy',
            description: 'What Examance does, why the server only stores results encrypted, and what a school should settle before using it.',
        },
        ui: {
            title: 'A school year with Examance',
            description: 'From the exercise through anonymous grading to the gradebook: the real interface with invented demo data.',
        },
        sonntag: {
            title: 'Sunday evening, free this time',
            description: 'A Sunday with 26 tests to grade, without and with Examance, plus the key features. Large format (A2) for the notice board.',
        },
        schuljahr: {
            title: 'A school year, no retyping',
            description: 'September to December: write, grade anonymously, give back, grades in the gradebook, plus the key features. Large format (A2) for the notice board.',
        },
        stimmen: {
            title: '"I enjoy grading again."',
            description: 'Four sentences from an invented teacher, each with the real interface, plus the key features. Large format (A2) for the notice board.',
        },
    },
    germanOnly: 'The posters are available in German only.',
    openPdf: 'Open in new tab',
    downloadPdf: 'Download PDF',
    backToSignIn: 'Back to sign-in',
    headerLink: 'Posters: features and privacy',
};
