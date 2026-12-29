import type { Translations } from '../types';

export const forks: Translations['forks'] = {
    forkedFrom: 'Forked from {email}',
    fork: 'Fork',
    original: 'Original',
    headOwn: 'Your original',
    headUnavailable: 'Original no longer shared',
    lastShared: 'Last shared version',
    showForks: '{count} {count|fork|forks} with own changes',
    hideForks: 'Hide forks',
    unchanged: '+{count} unchanged',
    unchangedHint: 'Copies without own changes are not listed one by one.',
    unlink: 'Unlink from source',
    unlinkConfirm: 'Unlink from the source? You will get no more updates and your version becomes an original of its own. Your content stays as it is.',
    unlinked: 'Unlinked from the source.',
    menu: 'Sharing',
    share: 'Share…',
    stopSharing: 'Stop sharing',
    update: 'Update…',
    propose: 'Propose to original…',
    pause: {
        pause: 'Pause sharing',
        resume: 'Resume sharing',
        banner: 'Your sharing is paused: your shared exams and exercises are temporarily hidden from others. Your choices are kept.',
        failed: 'Sharing could not be paused or resumed.',
    },
};
