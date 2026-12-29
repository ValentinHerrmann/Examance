---
editLink: false
---

# Korrigieren

Korrigiert wird auf dem Scan selbst: Sie sehen die Handschrift und die Antworten, markieren sie mit Stift und Stempeln und vergeben Punkte pro Aufgabe. Summe und Note ergeben sich laufend aus dem Notenschlüssel. Klassen, die auf Papier korrigiert wurden, tragen Sie stattdessen in ein Punkteraster ein.

## Anonym korrigieren {#blind}

Während des Korrekturgangs sehen Sie **„Anonyme:r Schüler:in #3 von 26“**, nie einen Namen. Das ist der Kern des Verfahrens: Die Bewertung entsteht ohne Kenntnis der Person. Namen kehren nur dort zurück, wo Sie sie danach brauchen, für die Notenliste und den Export.

![Anonyme Korrektur](../../screenshots/pitch/06-grading.jpg)

## Die empfohlene Reihenfolge {#workflow}

Der Schritt **Digitale Korrektur** enthält alles, was die Scans braucht, als drei Reiter in der empfohlenen Reihenfolge:

1. **MC prüfen**: die Multiple-Choice-Erkennungen bestätigen, siehe [MC-Erkennungen prüfen](./scanning#mc-verification). Solange MC-Erkennungen offen sind, öffnet der Schritt hier.
2. **Nach Aufgaben**: eine Aufgabe für alle Schüler:innen, dann die nächste, siehe [Nach Aufgaben korrigieren](#by-exercise).
3. **Ganze Arbeiten**: jede Arbeit noch einmal als Ganzes, Person für Person, mit allen Werkzeugen; korrigieren Sie, was die enge Ansicht übersehen hat. Der Reiter zeigt, wie viele Arbeiten vollständig korrigiert sind, und dieselben zwei Start-Schaltflächen wie **Nach Aufgaben**.

Die Reiter **MC prüfen**, **Nach Aufgaben** und **Ganze Arbeiten** sind die Reihenfolge der Arbeit. Der Reiter **Nach Aufgaben** listet jede Aufgabe mit der Zahl der korrigierten Arbeiten und der offenen KI-Vorschläge und zwei Schaltflächen: **Mit nächster unkorrigierter Arbeit beginnen** (solange eine Arbeit diese Aufgabe noch braucht) und **Von Anfang an**. Veröffentlichen und Einsprüche folgen im Schritt **Einsicht**, genau wie bei einer auf Papier korrigierten Klasse.

Gibt es noch keine Scans, führt die Schaltfläche **Zu den Scans** dorthin.

## Nach Aufgaben korrigieren {#by-exercise}

Beide Schaltflächen öffnen einen Durchgang durch eine Aufgabe, der **alle** Arbeiten mit dieser Aufgabe durchgeht, korrigiert oder nicht. Jede Ansicht (jede Aufgabe und die ganzen Arbeiten) nutzt dieselbe gemischte Reihenfolge, die für die Prüfung gleich bleibt, auch nach dem Neuladen; korrigierte Arbeiten behalten ihren Platz. **Von Anfang an** öffnet die erste Arbeit dieser Reihenfolge, **Mit nächster unkorrigierter Arbeit beginnen** die erste, die noch Punkte braucht oder einen offenen KI-Vorschlag hat. Eine Zeile über dem Scan enthält alles: **Übersicht** (zurück), die Aufgabe, den Schalter **Teilaufgaben einzeln**, die Pfeile (‹ ›) und die Position der Arbeit und die Hauptschaltfläche (**Bestätigen und weiter** bei offenem KI-Vorschlag, sonst **Nächste Arbeit**; jeder Vorschlag wird weiterhin einzeln bestätigt). Bei einem KI-Vorschlag steht die Begründung des Agenten vollständig in einer schmalen Zeile darunter.

- **Teilaufgaben einzeln** (voreingestellt): Bei einer Aufgabe mit Teilaufgaben erst eine Teilaufgabe für alle Arbeiten, dann die nächste. Ausgeschaltet korrigieren Sie die ganze Aufgabe je Arbeit; eine Teilaufgabe wählen Sie dann mit einem Klick auf ihre Zeile in der Punktekarte.
- **Nur diese Aufgabe:** Der Scan zeigt den Ausschnitt der Aufgabe (mit etwas Rand). Schreibseiten und Zusatzblätter sind darunter in einer Leiste **Zusätzlicher Schreibplatz (n Seiten)** zusammengeklappt; **Zeigen** öffnet sie, bei der nächsten Arbeit sind sie wieder zu. Der Schalter **Fokus** in der Kopfzeile schaltet für diese Arbeit auf ganze Seiten. Ohne gedruckte Punktekästchen oder wenn dem Scan Seiten fehlen, erscheinen ganze Seiten, und ein Hinweis sagt das.
- **Keine anderen Punkte:** Ab Tablet-Breite gibt es keine Punktekarte: Das Punktefeld der aktuellen Teilaufgabe steht in der Kopfzeile neben **Bestätigen und weiter** (seine Pfeile wechseln zwischen den Teilaufgaben), ein Einwand der Person erscheint in der Zeile darunter. Auf Smartphones zeigt die Punktekarte nur diese Aufgabe. In beiden Fällen sind Summe, Note, Schlussbemerkung, die anderen Punktekästchen und die Multiple-Choice-Markierungen auf dem Scan ausgeblendet, damit andere Aufgaben die Punkte nicht beeinflussen.
- **KI-Vorschläge mit Teilaufgaben:** Jede Teilaufgabe wird einzeln bestätigt, mit dem Abzeichen **KI · Bestätigen** in ihrer Zeile (auch im Punktefeld der Kopfzeile), in jeder Ansicht; die Zeile der Aufgabe selbst hat keines. Die Aufgabe gilt als bestätigt, und Ergebnisse lassen sich erst freigeben, wenn alle ihre Teilaufgaben bestätigt sind. Andere Punkte einzutragen bestätigt keine Teilaufgabe.
- **Weiter:** **←** und **→** (außerhalb eines Textfelds) gehen zur vorigen und nächsten Arbeit, korrigiert oder nicht; **Nächste unkorrigierte** in der Kopfzeile springt über korrigierte Arbeiten hinweg zur nächsten, die noch Punkte braucht (ausgegraut, wenn keine mehr folgt; sie beginnt nicht wieder von vorn), die **Eingabetaste** bestätigt einen offenen KI-Vorschlag und geht weiter, wie bei der MC-Prüfung (Teilaufgabe für Teilaufgabe nur die aktuelle, bei der ganzen Aufgabe alle ihre Teilaufgaben); auch die **Eingabetaste** in einem Punktefeld geht weiter. Nach der letzten Arbeit bietet Examance die nächste Aufgabe mit offenen Arbeiten, die bei dieser übersprungenen Arbeiten oder die Übersicht an.
- Markierungen auf Schreibseiten zählen ohne Rückfrage für diese Aufgabe.

![Startseite der Korrektur: ein Durchgang je Aufgabe](../../screenshots/pitch/06b-grading-by-exercise.jpg)

## Einsprüche nach Aufgaben {#objections-by-exercise}

Bei gescannten Prüfungen listet der Reiter **Einsprüche** im Schritt **Einsicht** jede Aufgabe mit unbeantworteten Einsprüchen; **n Einsprüche beantworten** öffnet die Arbeiten mit einem unbeantworteten Einspruch dazu, den ältesten zuerst, mit demselben Ausschnitt des Scans. Antworten Sie wie gewohnt im Einspruchsdialog. Ihre Antworttexte werden sofort gespeichert und aufbewahrt, bis jede beanstandete Aufgabe dieser Person einen Antworttext hat; erst dann können Sie **Antwort senden**, sodass jede:r Schüler:in ein aktualisiertes Ergebnis und eine E-Mail bekommt. Eine Teilantwort senden Sie sofort über **Ganze Arbeiten**.

![Einen Einspruch an der Arbeit beantworten](../../screenshots/pitch/08f-objection-reply.jpg)

## Die Korrekturansicht {#workspace}

- **Bedienelemente links:** Ab Tablet-Breite schweben Werkzeugleiste, die Karte **Bewertung** und die untere Leiste links über dem Scan, damit eine rechte Schreibhand nichts davon verdeckt; die Seite steht daneben. Linkshänder legen sie unter [Einstellungen → Korrektur und Scans → Anordnung der Korrekturansicht](settings.md#grading-layout) nach rechts. Auf Smartphones liegt die Werkzeugleiste über dem Scan und die Karte **Bewertung** als Leiste darunter.
- **Karte Bewertung:** Oben die bisherigen Punkte und die Note, als *(vorl.)* markiert, bis alle Aufgaben bewertet sind; die vorläufige Note ist aus den bisher bewerteten Aufgaben hochgerechnet. Darunter zwei Prozentsätze: der bewerteten Aufgaben und der ganzen Prüfung (eine Zahl, sobald alles bewertet ist), sowie wie viele Punkte die nächstbessere (▲) oder -schlechtere (▼) Note entfernt ist. Dann die Aufgaben („1“, „2 a)“). Ganz unten wechseln **Vorherige Aufgabe** (‹) und **Nächste Aufgabe** (›) das Stempelziel, Teilaufgabe für Teilaufgabe; ebenso **Enter** in einem Punktefeld. Nach der letzten Aufgabe fragt Examance, ob es mit der nächsten Arbeit weitergeht (vor der ersten: mit der vorherigen); die andere Arbeit beginnt bei der ersten Aufgabe. Der Pfeil in der Ecke der Karte klappt sie auf ihren Kopf und das aktuelle Stempelziel mit seinem Punktefeld zusammen (zugeklappt zeigt er nach unten); die Seite bekommt dann den Platz. Dieser Browser merkt sich die Wahl.
- **Alle Seiten einer Abgabe stehen untereinander.** Blättern Sie mit dem Mausrad oder der Scrollleiste durch, auf Touchgeräten mit dem Finger.
- **Stift oder Finger:** Ein Stift und die Maus zeichnen immer. Auf Geräten ohne Stift zeichnet ein Finger, zwei Finger blättern. Sobald Sie einmal einen Stift benutzen, merkt sich Examance das auf diesem Gerät: Danach blättern und zoomen Finger und eine aufgelegte Handfläche nur noch und zeichnen nie. Solange der Stift den Bildschirm berührt, und eine halbe Sekunde danach, markiert eine aufgelegte Handfläche auch keinen Text, drückt keine Schaltfläche und verschiebt den Scan nicht. Ein kurzer Hinweis meldet das, wenn der Stift zum ersten Mal erkannt wird; damit Finger wieder zeichnen, setzen Sie es unter [Einstellungen → Korrektur und Scans → Stifteingabe auf diesem Gerät](settings.md#pen-input) zurück.
- **Untere Leiste:** **Rückgängig** und **Wiederholen**, die angezeigte Seite (mehrseitige Scans; zum Blättern scrollen Sie), Verkleinern und Vergrößern sowie **Anpassen**, das die Seite an die Ansicht anpasst. **Strg + Mausrad** oder Zwei-Finger-Zoom vergrößert ebenfalls.
- Die Pfeile **Vorherige:r** und **Nächste:r Schüler:in** links und rechts neben der anonymen Person in der Kopfzeile (auch **←** und **→** außerhalb eines Textfelds) wechseln zwischen den Abgaben, und **Nächste unkorrigierte** daneben springt zur nächsten Abgabe mit noch offener Aufgabe; daneben zeigt ein Symbol, ob gespeichert ist. Die Aufgabennummern im Feld **Bewertung** sind keine Links, ein Antippen öffnet also nicht versehentlich die Aufgabe.

Das Feld **Bewertung** listet die Aufgaben mit ihren Punkten auf. Klicken Sie auf eine Zeile, um sie zum **Stempelziel** zu machen: Stempel, die Sie danach setzen, zählen für diese Aufgabe. Das Stempelziel ist die hervorgehobene Zeile mit dem dicken Balken links.

## Musterlösung {#solution}

Der Schalter **Lösung** in der Kopfzeile (neben **Teilaufgaben einzeln** und **Fokus**) zeigt die Musterlösung der aktuellen Aufgabe neben dem Scan: das Stempelziel bei ganzen Arbeiten, die Aufgabe des Durchgangs beim Korrigieren nach Aufgaben. Lösung und Scan stehen dann in zwei Spalten nebeneinander, die Lösung auf derselben Seite wie die übrigen Bedienelemente, sodass Ihre Schreibhand frei bleibt: zunächst 40 % für die Lösung und 60 % für den Scan; ziehen Sie den Rand zwischen beiden, um die Aufteilung zu ändern. Bei ganzen Arbeiten wird die Karte **Bewertung** währenddessen zu einer schmalen Zeile oben in der Lösungsspalte (bisherige Punkte und das aktuelle Punktefeld); ihr Pfeil öffnet dort die ganze Liste. Nichts verdeckt den Scan. Die Lösung ist auf ihren Inhalt zugeschnitten, lange leere Antwortbereiche sind gekürzt; ein Klick zeigt sie größer, schließen Sie sie mit **×** oder mit dem Schalter. Dieser Browser merkt sich, ob sie offen ist und wie breit.

Die Lösung wird beim ersten Öffnen aus dem LaTeX der Aufgabe kompiliert, was einen Moment dauern kann; danach erscheint sie sofort. Aufgaben, deren Code nicht verfügbar ist (etwa ohne Code geteilt), haben keine Lösung zum Anzeigen.

![Eine Aufgabe korrigieren, die Musterlösung neben dem Scan](../../screenshots/pitch/06c-grading-pass.jpg)

## Stift und Stempel {#tools}

Korrekturzeichen entstehen auf einer eigenen Ebene über dem Scan. Das Original bleibt unverändert und lässt sich jederzeit ohne Anmerkungen anzeigen.

Mit einem Stempel oder dem Textwerkzeug zeigt ein blasser Schatten unter der Maus oder dem schwebenden Stift, wo das Zeichen landet (bei Text ein Cursor dort, wo der erste Buchstabe beginnt). Einen schon gesetzten Stempel oder Text verschieben Sie, indem Sie ihn mit einem Stempel oder dem Textwerkzeug ziehen; mit dem Textwerkzeug öffnet ein Tippen auf einen Text seine Worte und Größe zum Ändern.

![Der blasse Schatten zeigt, wo der Stempel „?“ landet](../../screenshots/pitch/45-stamp-preview.jpg)

Die Werkzeugleiste enthält nur Zeichenwerkzeuge und Stempel und scrollt nie: Ist der Bildschirm für alle Schaltflächen zu niedrig, werden sie zuerst etwas flacher, und erst wenn das nicht reicht, wandern die Stempel in Schubladen (zuerst **Plus**, **Minus** und **Weitere**, dann **Punkte** und **Weitere**, zuletzt eine Schublade **Stempel**). Eine Schublade zeigt den daraus gewählten Stempel; antippen zeigt die anderen.

| Werkzeug | Funktion |
|---|---|
| **Stift**, **Linie**, **Radierer** | Freihandmarkierungen in Rot, gerade Linien, Radieren |
| **Text** | Schreibt eine kurze Korrektur (z. B. den richtigen Wert; bis 3 Zeilen mit je 40 Zeichen, an Wortgrenzen umbrochen, Umschalt+Enter beginnt eine neue Zeile) dorthin, wo Sie tippen, in einer Handschrift, damit das Blatt zeigt, dass von Hand korrigiert wurde; klein, normal oder groß wählen und Enter drücken. Zählt keine Punkte |
| **+1.0**, **+0.5**, **+0.25** | Richtig, halb oder viertel richtig: addiert die Punkte zum Stempelziel |
| **-1.0**, **-0.5**, **-0.25** | Abzüge |
| **Falsch**, **Fehlt** | Markierungen ohne Punkte |
| **WF**, **FF** | Wiederholungsfehler, Folgefehler |
| **?** | Unklar oder fraglich; zählt keine Punkte |
| **Rückgängig**, **Wiederholen** (untere Leiste) | Gehen Ihre Änderungen an den Anmerkungen schrittweise zurück und wieder vor (jeder Strich, Stempel, Radiervorgang, jedes Gekritzel und Löschen ist ein Schritt), auch mit Strg+Z und Strg+Umschalt+Z (am Mac Cmd); die berechneten Punkte folgen. Für jede:n Schüler:in beginnt der Verlauf neu. |
| **Löschen** | Entfernt sofort jede Zeichnung und jeden Stempel der Abgabe und setzt die berechneten Punkte zurück; ein Hinweis bietet **Rückgängig** an |

**Durch Kritzeln radieren:** Kritzeln Sie mit dem Werkzeug **Stift** (per Stift, Maus oder Finger) schnell hin und her über Striche, Linien oder Stempel (mindestens fünfmal), um sie ohne Wechsel zum **Radierer** zu löschen; Stempel nehmen ihre Punkte mit. Nur Markierungen entlang des Gekritzels verschwinden, ein langer Strich, den es nur kreuzt, bleibt, und das Gekritzel selbst bleibt nie stehen. Die Markierungen leuchten eine halbe Sekunde bernsteinfarben, bevor sie verschwinden, damit ein Versehen auffällt, und ein Hinweis nennt, wie viele verschwunden sind, und bietet **Rückgängig** an. Ausschalten lässt es sich unter [Einstellungen → Korrektur und Scans → Stifteingabe auf diesem Gerät](settings.md#pen-input).

Sie können die Punkte einer Aufgabe auch direkt eintippen. **Als unkorrigiert zurücksetzen** leert eine Zeile wieder.

## Punkte, Summe und Note {#scores}

Punkte werden **pro Aufgabe** vergeben. Summe und Note werden laufend aus dem [Notenschlüssel](./results#grading-key) der Prüfung neu berechnet. Neben der Note zeigt Examance, wie viele Punkte bis zur nächstbesseren Note fehlen und wie groß der Puffer vor der nächstschlechteren ist.

Eine Abgabe gilt als **teilweise korrigiert**, bis jede Aufgabe Punkte hat. Teilweise korrigierte Abgaben erscheinen bereits mit einem vorläufigen Wert in der Statistik, siehe [teilweise korrigierte Abgaben](./results#partial).

## Je Teilaufgabe bewerten {#parts}

Bei einer Aufgabe mit [Teilaufgaben](./exercises#parts) zeigt die Punkteliste unter der Aufgabe eine Zeile je Teilaufgabe (**Teilaufgabe a)**, **Teilaufgabe b)**, …). Ein Klick auf die Zeile einer Teilaufgabe macht sie zum Stempelziel (die Zeile der Aufgabe wählt ihre erste Teilaufgabe), sodass Stempel für diese Teilaufgabe zählen; Sie können ihre Punkte auch eintippen.

![Zeilen der Teilaufgaben in der Punkteliste und ausgefüllte Punktekästchen auf dem Scan](../../screenshots/guide/grading-parts.jpg)

- Das Feld der Aufgabe selbst lässt sich nicht eintippen, es zeigt **Ergibt sich aus den Teilaufgaben, sobald alle bewertet sind**: Die Aufgabe gilt erst als bewertet, wenn jede Teilaufgabe Punkte hat.
- Punkte außerhalb der Teilaufgaben (etwa eine Bewertungseinheit in der Einleitung) sammelt die Zeile **Ohne Teilaufgabe**, im Schrittwechsel „Rest“. Erhält sie mehr Punkte, als die Aufgabe außerhalb ihrer Teilaufgaben hat, warnt die Zeile: Vermutlich ist ein Stempel ohne Teilaufgabe gesetzt worden.

## Die richtige Aufgabe für jede Markierung {#exercise-check}

Examance weiß aus den gedruckten Punktekästchen, wo auf der Seite jede Aufgabe und jede Teilaufgabe beginnt, und erkennt so, zu welcher Aufgabe eine Markierung gehört:

- **Fokus:** Außerhalb der gewählten Aufgabe oder Teilaufgabe ist der Scan abgedunkelt. Ist eine Teilaufgabe gewählt, bleibt nur sie hell (nicht die Einleitung ihrer Aufgabe). Der Kopf über der ersten Aufgabe (Name, Datum, Titel) und die Punktetabelle am Ende sind immer abgedunkelt, Schreibseiten und Zusatzpapier nie. Wählen Sie eine Aufgabe in der Karte **Bewertung** oder mit den Pfeilen, und wenn die nächste Arbeit öffnet, springt der Scan zur gewählten Aufgabe. Der Schalter **Fokus** in der Kopfzeile schaltet das Abdunkeln für die aktuelle Arbeit aus; mit der nächsten ist es wieder an.
- **Nachfrage vor der falschen Aufgabe:** Beginnen Sie einen Stempel oder einen Stiftstrich im Bereich einer anderen Aufgabe oder Teilaufgabe, fragt Examance, ob Sie mit dieser weitermachen (**Zu … wechseln**) oder bei der gewählten bleiben (**Bei … bleiben**). Nach **Bei … bleiben** fragt es 30 Sekunden lang nicht erneut, sodass Sie eine Anmerkung, die in die nächste Aufgabe reicht, in Ruhe beenden können; ein Hinweis über dem Scan zeigt die verbleibende Zeit als schrumpfenden Balken, und **Jetzt fortsetzen** (oder Schließen) fragt sofort wieder. Markierungen bis 5 mm über eine Grenze hinaus fragen nie; so weit reicht der nicht abgedunkelte Bereich. Eine Markierung in der Einleitung der Aufgabe, deren Teilaufgabe gewählt ist, fragt stattdessen **Zu welcher Teilaufgabe gehört das?** und bietet ihre anderen Teilaufgaben an; **Bei … bleiben** pausiert auch hier die Nachfragen. Ein Stempel wird nach Ihrer Antwort auf die gewählte Aufgabe gesetzt, einen Stiftstrich ziehen Sie einfach noch einmal. **Esc** verwirft die Markierung.
- **Bereiche ohne Aufgabe** (Zusatzpapier, Schreibseiten, das Deckblatt über der ersten Aufgabe): Examance fragt, zu welcher Aufgabe die Punkte gehören, mit der gewählten vorausgewählt, und merkt sich die Wahl für diese Seite der Arbeit.
- Eine Aufgabe mit Teilaufgaben und ohne eigene Punkte lässt sich nie selbst auswählen: Ihre Zeile wählt ihre erste Teilaufgabe.

Ohne aktuelle Antwortbogen-Vorlage (dieselbe, die die [Punktekästchen](#score-boxes) brauchen) kennt Examance die Bereiche nicht: Dann wird nichts abgedunkelt und nichts gefragt.

## Punktekästchen füllen sich selbst {#score-boxes}

Die Prüfung druckt neben jeder Aufgabe und jeder Teilaufgabe ein Punktekästchen und am Ende eine Tabelle mit allen Aufgaben, der Summe (Σ) und der Note. Während Sie korrigieren, trägt Examance die Punkte in diese Kästchen auf dem Scan ein, ebenso im korrigierten PDF, das Sie exportieren oder zurückgeben. Das Kästchen einer Aufgabe wird gefüllt, sobald sie bewertet ist; Summe und Note folgen, wenn die Abgabe vollständig ist. Die Tabelle füllen Sie nie von Hand aus. Wurde die Prüfung nach dem Erzeugen ihrer Antwortbogen-Vorlage geändert, bleiben die Kästchen leer, weil der gedruckte Bogen nicht mehr passt.

## Schlussbemerkung {#closing-remark}

Unter den Aufgaben hat die Punkteliste ein Feld **Schlussbemerkung**, z. B. „Super!“. Examance schreibt sie in einer Zeile unter die Punktetabelle des Deckblatts, rechtsbündig mit ihrem rechten Rand, in derselben Handschrift, und sie kommt ins korrigierte PDF. Ändern Sie den Text, um sie zu ändern; leeren Sie das Feld, um sie zu entfernen. Rückgängig wirkt wie bei jeder Markierung. Ohne gedruckte Punktetabelle steht sie unten rechts auf Seite 1.

## Multiple Choice beim Korrigieren {#multiple-choice}

Bei Single- und Multiple-Choice-Fragen werden die erkannten Kreuze automatisch übernommen, einschließlich des Punktabzugs der Aufgabe für falsche Kreuze. Die Punktekarte zeigt ihre Punkte schreibgeschützt mit einem Link **MC prüfen**: Geprüft und korrigiert werden die Kreuze nur unter **Automatik prüfen → MC-Erkennung**, das unsichere Erkennungen zuerst auflistet, siehe [MC-Erkennungen prüfen](./scanning#mc-verification). Die Aufgabennavigation überspringt Multiple-Choice-Fragen, und eine Arbeit öffnet bei der ersten anderen Aufgabe. Hat der Scan keine verwertbare Lesung einer Frage (etwa weil ihre Optionen nach dem Druck geändert wurden), bleibt ihr Punktefeld hier bearbeitbar.

## Vorschläge und Markierungen eines KI-Agenten {#ai-suggestions}

Hat ein [KI-Agent](./agents#suggestions) Punkte vorgeschlagen, trägt die Zeile der Aufgabe ein **KI**-Abzeichen mit seiner Begründung. Seine Markierungen auf dem Scan sind **orange** (Stift und Linie gestrichelt). Prüfen Sie Vorschlag und Markierungen am Blatt, ändern Sie, was nicht passt, und klicken Sie **Bestätigen**: Der Vorschlag zählt dann wie Ihre eigene Bewertung, und alle KI-Markierungen der Aufgabe werden rot. Bis dahin bleiben sie in keinem korrigierten PDF, und Ergebnisse lassen sich nicht teilen, verschicken oder exportieren. Eine Schlussbemerkung des Agenten ist ebenfalls orange, mit **KI · Bestätigen** über dem Feld: Bestätigen Sie sie oder ändern Sie ihren Text (dann gilt sie als Ihre). Bis dahin lässt sich kein korrigiertes PDF dieser Person erstellen. Ein Hinweis über dem Blatt zeigt, wann ein Agent Markierungen geschrieben hat: Sehen Sie das ganze Blatt durch und klicken Sie **Durchgesehen**. Markiert der Agent, während Sie dieselbe Abgabe korrigieren, führt Examance beides zusammen, siehe [KI-Markierungen auf dem Scan](./agents#marks).

![Markierungen und Punktvorschlag eines KI-Agenten, zur Bestätigung](../../screenshots/pitch/06d-ai-review.jpg)

## Auf Papier korrigierte Klassen {#paper}

Nicht jede Prüfung braucht Scans. Im Schritt **Papierkorrektur** tragen Sie Punkte direkt ein:

- **Aufgabenweise Eingabe**: alle Schüler:innen für eine Aufgabe, dann die nächste Aufgabe.
- **Schülerweise Eingabe**: alle Aufgaben einer Person, dann die nächste Person.
- **Schüler:innen**: Die Schüler:innen der Prüfung stammen von der [Seite Schüler:innen](./students#student-data); fehlende legen Sie dort an.
- **Aus Excel importieren (Strg+V)**: Markieren Sie die Zellen in Excel oder Google Tabellen, kopieren Sie sie und fügen Sie sie hier ein. Examance zeigt eine Vorschau, in der Sie wählen können, welche Spalten Name und Schüler-ID enthalten, und füllt dann das Raster. Eingefügte Zeilen, die zu keiner Person auf der Seite Schüler:innen passen, werden übersprungen, mit einem Hinweis; ebenso Namen, die mehrere Schüler:innen tragen, sofern die Schüler-ID nicht entscheidet. Nennen zwei Zeilen dieselbe Person, wird nur die letzte importiert; die Vorschau markiert die früheren als ersetzt. MC-Punkte, die der MC-Check aus den Ankreuzungen setzt, werden nicht importiert: Die Vorschau streicht sie durch und weist darauf hin. Im Raster sind diese Punkte schreibgeschützt; Sie ändern sie im MC-Check.

Jede Punktzahl speichert sich, sobald Sie das Feld verlassen oder Enter drücken; daneben zeigt ein Symbol den Stand (Kreisel: wird gespeichert, Häkchen: gespeichert, Warnzeichen: fehlgeschlagen; Antippen oder Zeigen nennt den Stand). **Vorherige:r** und **Nächste:r Schüler:in** speichern vor dem Wechsel.

Diese Ergebnisse fließen wie gescannte in Statistik, Auswertung und Export ein.

![Punkte aus einer Tabellenkalkulation einfügen](../../screenshots/pitch/08b-paper-entry.jpg)

## Speichern {#saving}

Punkte und Markierungen speichern sich wenige Sekunden nach Ihrer letzten Änderung selbst, verschlüsselt. Das Symbol neben **Nächste:r Schüler:in** in der Kopfzeile zeigt, ob gespeichert wird oder ist; schlägt das Speichern fehl, steht dort der Grund. Beim Wechsel zu einer anderen Person oder beim Verlassen der Seite wird zuerst gespeichert. Nur wenn das fehlschlägt, fragt Examance, ob die Änderungen verworfen werden sollen.

Haben Sie dieselbe Arbeit auf einem anderen Gerät oder in einem anderen Tab bewertet, während sie hier offen war, fragt Examance beim nächsten Speichern, welche Fassung gilt: **Meine Änderungen behalten** behält die Aufgaben, die Sie hier geändert haben, und übernimmt alle anderen Punkte von dort (die Markierungen auf dem Scan bleiben, wie sie hier sind); **Gespeicherte Fassung übernehmen** verwirft Ihre Änderungen hier und zeigt den gespeicherten Stand.

Bricht die Verbindung ab, werden Änderungen, die nicht gesendet werden konnten, im Browser zwischengespeichert und später automatisch gesendet.
