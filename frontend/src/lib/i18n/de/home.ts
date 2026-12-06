export const home = {
    title: 'Start',
    subtitle: 'Ihre Kurse, die neuesten Prüfungen und was noch offen ist.',
    courses: {
        title: 'Meine Kurse',
        all: 'Alle Kurse',
        empty: 'Noch keine Kurse. Legen Sie einen Kurs mit Ihrer Klassenliste an, dann tragen Sie hier mit einem Tipp Noten ein.',
        create: 'Kurs anlegen',
        lastGrade: 'Zuletzt bewertet am {date}',
    },
    exams: {
        title: 'Neueste Prüfungen',
        all: 'Alle Prüfungen',
        create: 'Neue Prüfung',
        empty: 'Noch keine Prüfungen.',
    },
    tasks: {
        title: 'Offene Aufgaben',
        none: 'Nichts offen. Alles erledigt.',
        loading: 'Einsprüche werden geprüft…',
        ungraded: '{count} Scans noch nicht bewertet',
        objections: '{count} Einsprüche noch nicht beantwortet',
        retention: '{count} Prüfungen haben ihr Aufbewahrungsdatum überschritten',
        partlyGraded: '{count} noch nicht fertig bewertet',
        former: '{count} ehemalige Schüler können gelöscht werden',
    },
    loadFailed: 'Ein Teil der Startseite konnte nicht geladen werden.',
} as const;
