import type { Translations } from '../types';

export const forks: Translations['forks'] = {
    forkedFrom: 'Forked from {email}',
    fork: 'Fork',
    original: 'Original',
    headOwn: 'Your original',
    headUnavailable: 'Original no longer shared',
    lastShared: 'Last shared version',
    showForks: '{count} fork(s) with own changes',
    hideForks: 'Hide forks',
    unchanged: '+{count} unchanged',
    unchangedHint: 'Copies without own changes are not listed one by one.',
    unlink: 'Unlink from source',
    unlinkConfirm: 'Unlink from the source? You will get no more updates and your version becomes an original of its own. Your content stays as it is.',
    unlinked: 'Unlinked from the source.',
};
