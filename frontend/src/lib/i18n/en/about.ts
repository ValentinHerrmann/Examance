import type { Translations } from '../types';

export const about: Translations['about'] = {
    title: 'Discover Examance',
    subtitle: 'Two posters show what Examance does, what the interface looks like and how your data is protected.',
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
    },
    germanOnly: 'The posters are available in German only.',
    openPdf: 'Open in new tab',
    downloadPdf: 'Download PDF',
    backToSignIn: 'Back to sign-in',
    headerLink: 'Posters: features & privacy',
};
