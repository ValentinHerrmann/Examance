// Fork networks in the shared views (issue #251): an original, its changed copies, and what was folded away.
export const forks = {
    forkedFrom: 'Abgewandelt von {email}',
    fork: 'Abwandlung',
    original: 'Original',
    headOwn: 'Ihr Original',
    headUnavailable: 'Original nicht mehr geteilt',
    lastShared: 'Zuletzt geteilte Fassung',
    showForks: '{count} Abwandlung(en) mit eigenen Änderungen',
    hideForks: 'Abwandlungen ausblenden',
    unchanged: '+{count} unverändert',
    unchangedHint: 'Kopien ohne eigene Änderungen werden nicht einzeln gezeigt.',
    unlink: 'Von Quelle lösen',
    unlinkConfirm: 'Von der Quelle lösen? Danach erhalten Sie keine Aktualisierungen mehr, und Ihre Fassung wird ein eigenes Original. Ihre Inhalte bleiben unverändert.',
    unlinked: 'Von der Quelle gelöst.',
} as const;
