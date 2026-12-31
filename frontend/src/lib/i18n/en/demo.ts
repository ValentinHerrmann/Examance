import type { Translations } from '../types';

export const demo: Translations['demo'] = {
    strip: 'Demo with invented data. Nothing is saved.',
    restart: 'Restart demo',
    toApp: 'Go to Examance',
    loading: 'Preparing the demo …',
    loadFailed: 'The example data could not be loaded.',
    tryLink: 'Try the demo without an account',
    unavailable: {
        title: 'Not available in the demo',
        body: 'This needs an account on an Examance server. In the demo nothing leaves your browser.',
    },
    scan: {
        title: 'Two students are still waiting for their scan',
        body: 'Try the import with the sample scans, or download them and drop them on this page yourself.',
        use: 'Import sample scans',
        download: 'Download sample scans',
    },
    privacy: {
        heading: 'This demo',
        text: 'This website is a demo without an account and without an Examance server. All people and grades in it are invented. What you enter or upload is processed by your browser only; it is not transmitted, and it is no longer accessible after you reload or close the tab. Only the language, the appearance and cached program files stay in the browser; the demo deletes remains of changed exams and exercises the next time it is opened. Section 2 applies to the delivery of the website; section 1 and the sections from 10 on apply as well. The other sections describe Examance with an account.',
    },
    result: {
        title: 'How your students see their result',
        body: 'Open one of the links you just made.',
        openWithCode: '{name}, code {code}',
        notHere: 'This link comes from the demo and only works in the tab that made it. On a real server it opens on any device.',
    },
};
