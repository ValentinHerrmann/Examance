// Content written by an AI assistant through the real connector (issue #361, no student data): a new SQL exercise, a parallel variant B and a criterion sheet for the 10a website project.
// The deck pairs these results with a short chat; the token comes from seed-agent.mjs.
import { readState, writeState, connector, createToken } from './lib.mjs';

const done = readState('progress.json', {});
if (done['agent-content']) process.exit(0);
const token = await createToken({ contentOnly: true });

const join = (a, b) => String.raw`\begin{Aufgabe}{SQL-Abfragen mit JOIN}
Gegeben sind die Tabellen \texttt{Schueler(id, name, klasse)} und \texttt{Ausleihe(schueler\_id, buch, datum)} der Schulbibliothek.

\begin{Teilaufgabe}{Verbund}
Gib die Namen aller Schüler der Klasse ${a} zusammen mit den Titeln der Bücher aus, die sie ausgeliehen haben.

\LoesungLine{\texttt{SELECT s.name, a.buch} \BE \\ \texttt{FROM Schueler s JOIN Ausleihe a ON a.schueler\_id = s.id} \BE \\ \texttt{WHERE s.klasse = '${a}'} \BE}{4}
\end{Teilaufgabe}

\begin{Teilaufgabe}{Gruppieren}
Gib für jede Klasse die Anzahl der Ausleihen seit dem ${b} aus, absteigend sortiert.

\LoesungLine{\texttt{SELECT s.klasse, COUNT(*) AS anzahl} \BE \\ \texttt{\ldots\ WHERE a.datum >= '${b}' GROUP BY s.klasse} \BE \\ \texttt{ORDER BY anzahl DESC} \BE}{4}
\end{Teilaufgabe}
\end{Aufgabe}`;

const crit = (id, title, description, levelTexts, extra = {}) => ({ id, kind: 'criterion', title, description, levelTexts, ...extra });
const SHEET = {
  name: 'Website-Projekt (Klasse 10)',
  content: {
    mode: 'points',
    levels: [0, 1, 2, 3],
    intro: 'Projekt in Zweiergruppen: Umsetzung gilt für die Gruppe, die Vorstellung für jede Person.',
    grades: [{ id: 'g1', title: 'Website-Projekt', sections: [
      { id: 's1', title: 'Umsetzung', teamMode: 'common', rows: [
        crit('c1', 'HTML-Struktur', 'Semantische Elemente, gültiges Markup', ['fehlt weitgehend', 'lückenhaft', 'überwiegend sauber', 'durchgehend sauber'], { factor: 2 }),
        crit('c2', 'Gestaltung mit CSS', 'Einheitlich, lesbar, auch auf dem Handy', ['keine', 'uneinheitlich', 'stimmig', 'stimmig und responsiv']),
        crit('c3', 'Navigation', 'Alle Seiten erreichbar, Links funktionieren', ['kaputt', 'teilweise', 'vollständig', 'vollständig und klar']),
        crit('c4', 'Quellen und Bildrechte', '', ['keine', 'unvollständig', 'vollständig', 'vollständig mit Lizenz']),
      ] },
      { id: 's2', title: 'Vorstellung', teamMode: 'individual', rows: [
        crit('c5', 'Erklärt den eigenen Code', '', ['nicht', 'mit Hilfe', 'weitgehend', 'sicher und frei']),
        crit('c6', 'Antworten auf Fragen', '', ['keine', 'unsicher', 'treffend', 'treffend und begründet']),
        { id: 'r1', kind: 'comment', title: 'Rückmeldung' },
      ] },
    ] }],
  },
};

const mcp = connector(token, { studentData: false });
await mcp.init();
const ids = readState('content.json', {});
if (!ids.exercise) {
  const r = await mcp.call('exercise_create', { name: 'SQL-Abfragen mit JOIN', latex_body: join('10b', '01.09.2026'), topic_tag: 'Datenbanken', grade: '10', subject: 'Informatik' });
  ids.exercise = r.id ?? r.exercise_id;
  ids.fixed = true;
  writeState('content.json', ids);
}
if (!ids.variant) {
  const r = await mcp.call('exercise_create_variant', { exercise_id: ids.exercise, variant_key: 'B', latex_body: join('10a', '15.09.2026') });
  ids.variant = r.id ?? r.exercise_id;
  writeState('content.json', ids);
}
// Runs before this fix used a macro that does not exist; the agent's update leaves the broken text in the version history.
if (!ids.fixed) {
  await mcp.call('exercise_update', { exercise_id: ids.exercise, latex_body: join('10b', '01.09.2026') });
  await mcp.call('exercise_update', { exercise_id: ids.variant, latex_body: join('10a', '15.09.2026') });
  ids.fixed = true;
  writeState('content.json', ids);
}
if (!ids.sheet) {
  const r = await mcp.call('rubric_create', SHEET);
  ids.sheet = r.id;
  writeState('content.json', ids);
}
mcp.close();
console.log('agent content:', ids);
done['agent-content'] = true;
writeState('progress.json', done);
