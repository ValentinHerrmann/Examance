---
editLink: false
---

# Prüfung erstellen

Eine Prüfung besteht aus einer Auswahl von Aufgaben aus Ihrer Bibliothek, Kopfdaten, einem Notenschlüssel und einigen Layout-Optionen. Examance setzt sie als druckfertiges PDF, dessen Deckblatt ein leeres Feld **QR Code** hat: Jede:r Schüler:in klebt dort einen QR-Namensaufkleber ein (siehe [QR-Aufkleber](./students#qr-stickers)), sodass sich die Scans später automatisch und anonym zuordnen lassen.

## Eine neue Prüfung anlegen {#new-exam}

**Neue Prüfung** (in der Prüfungsliste oder auf der Startseite) fragt nur die Kopfdaten ab, legt die Prüfung an und öffnet sie im Schritt **Aufgaben** mit der Aufgabenbibliothek. Aufgaben, Reihenfolge, MC-Gruppen und Vorschau erledigen Sie dort; wie die gedruckte Prüfung aussieht, stellen Sie im nächsten Schritt ein, dem [Layout](#layout).

### Kopfdaten {#header}

**Fach**, **Klasse**, **Testart**, **Datum** und **Nummer** erscheinen auf dem Deckblatt. Sie sind Prüfungsinhalt und werden deshalb immer auf Deutsch gedruckt, unabhängig von der Sprache der Oberfläche.

Diese Felder, der Name der Lehrkraft, die gedruckte Klasse, die Titel von Aufgaben und MC-Gruppen sowie Überschrift und Hinweis des Schreibplatzes werden genau so gedruckt, wie Sie sie eingeben: `_`, `&`, `#`, `%` oder `$` erscheinen so, wie sie dastehen. Für LaTeX darin (eine Formel mit `$x^2$`, fetter Text mit `\textbf{…}`) schalten Sie im Schritt **Layout** der Prüfung unter **Textformat** **LaTeX in Titeln und Kopfdaten verwenden** ein. Das gilt für Kopfdaten und Schreibplatz dieser Prüfung und für alle darin gedruckten Titel von Aufgaben und Gruppen; eine einzelne Aufgabe kann es im [Editor](./exercises#editor) auch nur für ihren eigenen Titel einschalten. Bei eingeschaltetem Schalter müssen Sonderzeichen maskiert werden (`\&` druckt &); ein `%` in der letzten Zeile wird weiter als Prozentzeichen gedruckt, und bei unpaarigen Klammern oder einem `\` am Ende wird der Text wörtlich gedruckt. Der **Infotext** ist immer LaTeX. In Examance selbst (Titel, Listen, Dateinamen) steht der Text so, wie Sie ihn eingegeben haben.

Der **Titel** entsteht aus diesen Angaben (zum Beispiel „Kurzarbeit 1 · Informatik 10a · 05.11.2026“) und ändert sich beim Bearbeiten mit. Er ist nur in Examance zu sehen und wird nicht gedruckt. Mit dem Stift daneben setzen Sie einen eigenen Titel: Er ist dann als **eigener Titel** markiert und ändert sich nicht mehr mit den Angaben; ↺ lässt ihn wieder automatisch entstehen.

Die **gedruckte Klasse** (`\Klasse` auf dem Deckblatt) entsteht aus Jahrgangsstufe und Klasse (10 und a ergeben „10a“) und steht als kleine Zeile unter dem Feld **Klasse** („Gedruckt: 10a“). Ein Klick darauf lässt Sie stattdessen etwas anderes drucken, zum Beispiel „Q11 Inf“; das ist dann als eigene Angabe markiert, und ↺ kehrt zu Jahrgangsstufe und Klasse zurück.

**Speichern** und **Änderungen verwerfen** erscheinen erst, wenn Sie etwas geändert haben.

Das optionale **Thema** (zum Beispiel „Rekursion“) ordnet Ihre Prüfungen in der Übersicht, wo Sie danach filtern und suchen können. Es wird nie gedruckt. Die Übersicht lässt sich außerdem nach Datum, Titel, Jahrgang oder Fach sortieren. Wie die Filterspalte auf schmaleren Bildschirmen zu einer Symbolleiste einklappt, steht unter [Aufgabenbibliothek](exercises.md#library).

Um die Kopfdaten später zu ändern, bearbeiten Sie sie direkt in der Karte **Angaben** der **Übersicht** und wählen **Speichern** (**Änderungen verwerfen** nimmt sie zurück; wer die Seite mit ungespeicherten Änderungen verlässt, wird vorher gefragt). Die Karte enthält nur die Angaben der Prüfung: Titel, Testart, Jahrgang/Klasse, Datum, Arbeitszeit in Minuten, Nummer, Fach, Lehrkraft, Thema und das Aufbewahrungsdatum. Das Aufbewahrungsdatum liegt zwischen heute und dem spätesten Datum, das dieser Server erlaubt (10 Jahre im Voraus, sofern der Betreiber nichts anderes eingestellt hat); liegt ein Datum außerhalb, nennt das Feld die Grenze. Layout-Einstellungen finden Sie im [Schritt Layout](#layout), den Notenschlüssel unter [Ergebnisse](./results#grading-key).

## Die Schritte einer Prüfung {#steps}

Jede Prüfung hat eine Seitenleiste (auf dem Handy: das Menü) mit nummerierten Schritten. Jeder Schritt trägt ein Abzeichen, das zeigt, wo Sie stehen: Zahl der Aufgaben, Schüler:innen oder Scans, was in der **Digitalen Korrektur** noch offen ist (MC-Prüfungen, KI-Vorschläge, unkorrigierte Arbeiten), geteilte Ergebnisse (rot: die Zahl der Ergebnis-E-Mails, die nicht angekommen sind). Die Zahl vor dem Namen eines Schritts nennt nur seinen Platz im Ablauf; das ⓘ neben den Prüfungsdaten erklärt das. Die Schritte 5A–6A (Scans, digitale Korrektur) und B (Papierkorrektur) sind Alternativen: B nutzen Sie für eine auf Papier korrigierte Klasse ohne Scans; beides brauchen Sie nie. Schalten Sie im Schritt Layout **In Examance korrigieren** aus, bleiben 5A–6A in der Liste, sind aber mit Begründung ausgegraut, und **Weiter** führt von **Drucken** zu B. Oben rechts auf jeder Schrittseite, neben Prüfungsname und Schritttitel, führt eine Schaltfläche **Weiter: …** zum nächsten Schritt; Erklärungen liegen hinter den ⓘ-Symbolen.

| Schritt | Was Sie dort tun |
|---|---|
| **Übersicht** | Angaben und Kennzahlen der Prüfung, siehe [unten](#overview) |
| 1 **Aufgaben** | Aufgaben und Vorschau, siehe [Aufgaben zusammenstellen](#assemble) und [Setzen](#typeset) |
| 2 **Layout** | Alles, was das Aussehen der Prüfung ändert, mit Live-Vorschau einer Beispielarbeit, siehe [Layout-Optionen](#layout) |
| 3 **Schüler:innen** | Die Klassenliste, siehe [Schülerdaten](./students#student-data) |
| 4 **Drucken** | PDFs und QR-Codes erstellen, siehe [Drucken](#print) |
| 5A **Scans** | Die gescannten Bögen einlesen, siehe [Scannen und Zuordnen](./scanning) |
| 6A **Digitale Korrektur** | Reiter **MC prüfen** (Multiple-Choice-Lesungen, siehe [MC-Erkennungen prüfen](./scanning#mc-verification)), **Nach Aufgaben** (eine Aufgabe für alle Schüler:innen korrigieren, siehe [Nach Aufgaben korrigieren](./grading#by-exercise)) und **Ganze Arbeiten** (siehe [Korrigieren](./grading)) |
| B **Papierkorrektur** | Statt 5A–6A: Punkte für auf Papier korrigierte Arbeiten eintragen, ohne Scans, siehe [Auf Papier korrigierte Klassen](./grading#paper) |
| 7 **Ergebnisse** | Notenverteilung, Kennzahlen und Grenzfälle, siehe [Ergebnisse und Auswertung](./results) |
| 8 **Einsicht** | Reiter **An Schüler:innen senden** und **Einsprüche** (bei gescannten Prüfungen auch Einsprüche nach Aufgaben), siehe [Ergebnisse teilen](./results#share), [Einsprüche](./students#grading-review) und [Einsprüche nach Aufgaben](./grading#objections-by-exercise) |
| 9 **Export** | Übersichtsblatt, korrigierte Prüfungen und mehr für Ihre Unterlagen, siehe [Die Seite Export](./results#archive) |

Auf jeder Schrittseite ist nur eine Schaltfläche farbig gefüllt: die Aufgabe des Schritts, solange sie offen ist (etwa **Druckdateien erstellen** oder **Scan-Dateien auswählen (nur PDF)**), danach **Weiter: …**. Während Daten geladen werden oder ein Upload läuft, ist keine gefüllt.

## Übersicht {#overview}

Die **Übersicht** (erster, nicht nummerierter Eintrag der Seitenleiste) zeigt einige Kennzahlen (Punkte, Durchschnitt, Notenschlüssel), die Angaben der Prüfung und unten den **Ablauf**: alle Schritte der Reihe nach mit ihrem Abzeichen, jeder ein Link; der Schritt, den Sie am ehesten als Nächstes brauchen, ist hervorgehoben. **Weiter mit: …** (gefolgt vom Namen des Schritts) öffnet diesen Schritt. Die Karte **Angaben** ändert die Kopfdaten direkt. Das Menü **⋯** (**Weitere Aktionen**) enthält **Sichern / Weitergeben**, **Timer**, **Duplizieren**, **Abgaben löschen** und **Löschen** (die Prüfung). **Sichern / Weitergeben** packt die Prüfung als lesbares ZIP oder als passwortgeschützte Sicherung, die Examance wieder importieren kann, zum Umziehen oder Weitergeben (siehe [Exportieren](#export)); zum Aufbewahren der Ergebnisse für Ihre Unterlagen nutzen Sie stattdessen den Schritt **Export**.

![Übersicht einer Prüfung](../../screenshots/pitch/04e-exam-overview.jpg)


## Aufgaben zusammenstellen {#assemble}

Im Schritt **Aufgaben** listet der Reiter **Aufgaben** die Aufgaben der Prüfung. Dort wählen Sie Aufgaben aus der Bibliothek (**Aufgaben hinzufügen**), jeweils mit der gewünschten Variante. Mit **Neue Aufgabe** schreiben Sie direkt dort eine neue; sie wird in Ihrer Bibliothek gespeichert und sofort ausgewählt.

- Mit den Pfeilen ändern Sie die Reihenfolge der Aufgaben.
- Die Gesamtpunktzahl wird laufend neu berechnet.
- Eine lange Aufgabe läuft einfach auf der nächsten Seite weiter; ihre Überschrift bleibt dabei immer mit den ersten Zeilen zusammen.

![Aufgaben für eine Prüfung auswählen](../../screenshots/pitch/04-exam-builder.jpg)

### Seitenumbrüche zwischen Aufgaben {#page-breaks}

Soll eine Aufgabe auf einer neuen Seite beginnen, fügen Sie zwischen zwei Aufgaben **Seitenumbruch einfügen** ein. Der Umbruch gehört zur Aufgabe darunter und wandert beim Verschieben mit. Seitenumbrüche *innerhalb* einer Aufgabe legen Sie in der Aufgabe selbst fest, siehe [Seitenumbrüche](./exercises#page-breaks).

![Aufgabenliste einer Prüfung mit MC-Gruppe, Seitenumbrüchen und Platz für weitere Lösungen](../../screenshots/guide/exam-exercises.jpg)

Ändern Sie Seitenumbrüche, nachdem Sie die Antwortbogen-Vorlage für die MC-Erkennung erstellt haben, erzeugen Sie die Vorlage neu.

### MC-Gruppen {#mc-groups}

Mehrere Ankreuzaufgaben können gemeinsam als **MC-Gruppe** gedruckt werden. Gruppen legen und bearbeiten Sie auf dem Reiter **Aufgaben** (**MC-Gruppen**). Eine Prüfung kann beliebig viele Gruppen beliebiger Größe enthalten; jede Frage gehört zu höchstens einer Gruppe.

Haken Sie im Aufgabendialog auf dem Reiter **MC-Gruppen** die Fragen an und geben Sie der Gruppe einen Titel. **Aufgaben und MC-Gruppe übernehmen** fügt die Gruppe zusammen mit den übrigen Aufgaben hinzu. Für mehrere Gruppen auf einmal klicken Sie nach jeder Gruppe auf **MC-Gruppe zur Prüfung hinzufügen**.

Der **Bewertungstext** der Gruppe, der auf der Lösung steht, ist ebenfalls LaTeX (`$\geq$` druckt ≥; `%` beginnt einen Kommentar, nur in der letzten Zeile wird es als Prozentzeichen gedruckt). Bei unpaarigen Klammern oder einem `\` am Ende wird der Text wörtlich gedruckt; der Editor weist darauf hin.

Gruppen betreffen nur das Layout: Korrektur und Statistik bleiben strikt pro Frage.

## Gruppen und Nachtermine {#versions}

Eine Prüfung kann in mehreren **Versionen** gedruckt werden: Gruppen **A** bis **D**, damit Nachbarn nicht abschreiben können, und bis zu neun **Nachtermine** (**N**, **N2** … **N9**) für Schüler:innen, die gefehlt haben. Alle Versionen gehören zu derselben Prüfung: Kopfdaten, Layout, Bewertungsmaßstab, Schüler:innen, Ergebnisse und Statistik sind gemeinsam. Jede Version hat eigene Aufgaben, MC-Gruppen und Seitenumbrüche; ein Nachtermin kann außerdem ein eigenes Datum haben.

- **Gruppe anlegen:** Klicken Sie im Schritt **Aufgaben** neben den Versions-Reitern auf **Version hinzufügen** und wählen Sie **Gruppe hinzufügen**. Die neue Gruppe beginnt als Kopie der gerade gezeigten Version; wo Ihre Bibliothek eine andere Variante einer Aufgabe mit gleicher Punktzahl hat, wird diese genommen.
- **Nachtermin anlegen:** Im Schritt **Aufgaben** unter **Version hinzufügen** → **Nachtermin hinzufügen**, in den Schritten **Schüler:innen** und **Drucken** als **Nachtermin anlegen**; alle drei öffnen denselben Dialog. Der Nachtermin beginnt als Kopie der ersten Version. Wählen Sie, wer den Nachtermin schreibt (vorausgewählt: Schüler:innen ohne Arbeit). Alle anderen ohne geplante Version werden der ersten Version zugeordnet, bereits gescannte Arbeiten müssen also nie von Hand geändert werden. Im Schritt **Export** lässt sich danach jede Version einzeln wählen, ein Nachtermin also auch allein herunterladen.
- **Strukturprüfung:** Gruppen sollten gleich aufgebaut sein und pro Aufgabe gleich viele Punkte haben. Weicht eine Version von Version A ab (Anzahl der Aufgaben, Punkte einer Aufgabe oder Aufbau eines MC-Blocks), zeigt ein Hinweis die Unterschiede. Gedruckt wird trotzdem.
- **Gedruckter Titel:** Ab zwei Versionen bekommt die Titelzeile den Buchstaben, z. B. „1. Schulaufgabe in Informatik – B“. Eine Prüfung mit nur einer Version wird genau wie bisher gedruckt.
- **Seitencodes** werden automatisch eingeschaltet und lassen sich bei mehreren Versionen nicht ausschalten: Über sie erkennt der Scan, zu welcher Version eine Seite gehört. Version A behält ihre bisherigen Codes. Die Arbeiten aller Versionen können Sie in einem Upload scannen; jede Seite wird selbst ihrer Version zugeordnet.
- **Schüler:innen:** Auf der Seite **Schüler:innen** können Sie planen, welche Version jemand schreibt. Personalisierte Exemplare brauchen für alle Schüler:innen eine Version, normale Bögen und Aufkleber nicht. Am Ende entscheidet der Scan: Hat jemand eine andere Version geschrieben als geplant, zeigt der Scan einen Hinweis, und die gescannte Version zählt. **Versionen zuweisen** verteilt Versionen an viele Schüler:innen auf einmal: abwechselnd in der Reihenfolge der Klassenliste (A B A B …, wie sie sitzen), in Blöcken oder zufällig, entweder an Schüler:innen ohne Version oder an alle. Wer schon eine Arbeit abgegeben hat, behält seine Version. **Nachtermin anlegen** wählt die Schüler:innen ohne Arbeit aus, legt den nächsten Nachtermin an und ordnet sie ihm zu.
- **Drucken:** Der Schritt **Drucken** listet die Versionen mit ihren Schüler:innen und zeigt, ob jede kompiliert ist. Kompiliert wird erst, wenn Sie einen Knopf drücken: das Pfeil-Symbol in der Zeile einer Version kompiliert genau diese Version und zeigt sie, **Alle kompilieren** jede Version, die nicht aktuell ist, und das Auge zeigt die kompilierte Angabe einer Version (nur dieser). **Alle kompilieren und Druckdateien erstellen** kompiliert jede Version und zeigt die Druckdateien aller Versionen: die personalisierten Exemplare in der gewählten Reihenfolge oder die Angaben aller Versionen nacheinander. Die Liste steht über dem Druckplan, so behält die Vorschau ihre volle Höhe. Die Druckaufträge bieten Angabe und Lösung pro Version an, mit der Anzahl der zu druckenden Exemplare. Personalisierte Exemplare kommen entweder als eine Datei in der Reihenfolge der Klassenliste (jede Person in ihrer Version, der Stapel läuft also A B A B …) oder als eine Datei pro Version.
- **Ergebnisse:** Jede Arbeit wird nach den Aufgaben ihrer eigenen Version korrigiert, mit demselben Bewertungsmaßstab. Der Schritt **Ergebnisse** filtert nach Version, zeigt eine Spalte Version (auch in der CSV-Datei) und vergleicht die Durchschnitte der Versionen pro Aufgabe, damit Sie sehen, ob es eine Gruppe schwerer hatte.
- **Version löschen:** Nur eine Version ohne Ergebnisse lässt sich löschen.

## Layout-Optionen {#layout}

Der Schritt **Layout** (Schritt 2, zwischen **Aufgaben** und **Schüler:innen**) enthält jede Option, die das Aussehen der gedruckten Prüfung ändert. Neben den Optionen zeigt eine Vorschau eine **Beispielarbeit** (nicht Ihren Inhalt) mit Ihren Einstellungen: eine Seite groß und alle Seiten eines Exemplars als kleine nummerierte Miniaturen, nach Blättern gruppiert. Auf breiten Bildschirmen füllt die Vorschau den Platz neben den Optionen und scrollt nie; die Seite wird dafür kleiner. Die Seiten sind Deckblatt, Aufgabenseiten, letzte Seite, Ihre Zusatzseiten und die **Füllseiten**, die jedes Exemplar auf ganze Blätter auffüllen (leere Schreibseiten). Zeigen Sie auf eine Option, hebt die Vorschau ihr Element auf der gezeigten Seite hervor; klicken Sie hinein oder wählen Sie sie per Tastatur, wechselt die Vorschau auf die Seite, die sie ändert; ein Klick auf eine Miniatur zeigt diese Seite groß. Die Beispielarbeit zeigt Ihren eigenen Infotext, im Kopf 30 Minuten Arbeitszeit plus 5 Minuten Einlesezeit und eine:n Beispielschüler:in, Max Mustermann, mit 20 % Zeitverlängerung. Nummern auf der Seite passen zur Liste daneben, die jedes Element erklärt und sagt, **wo der Name steht**: auf dem Aufkleber (klein über dem QR-Code), auf der abgeschnittenen Ecke eines personalisierten Exemplars oder handschriftlich auf der Namenszeile, und ob er auf dem korrigierten Blatt noch zu sehen ist. Wurde Ihre Arbeit im Schritt **Aufgaben** schon in der Vorschau angezeigt, steht darunter, wie viele Seiten und Blätter Ihre eigene Arbeit hat. Reihenfolge der Optionen: Vorlage, Bewertung und Scanhilfen, Druckform, Deckblatt, jede Seite, Schreibplatz. Jede Zeile zeigt kleine Kacheln mit der Beschriftung links; die Zeile darunter erklärt die gewählte Option oder die, auf die Sie zeigen. Jede Änderung wird von selbst gespeichert; der Kartenkopf zeigt dazu ein Symbol (Kreisel: wird gespeichert, Häkchen: gespeichert, Warnzeichen: fehlgeschlagen; Antippen oder Zeigen nennt den Stand). Änderungen erscheinen im PDF erst, wenn Sie erneut kompilieren.

**Vorlagen** ganz oben setzen alle Optionen dieser Seite außer dem Logo; alle bleiben danach änderbar. Die Seite zeigt, welche Vorlage zu Ihren Einstellungen passt, sonst „eigene Einstellungen“ (Infotext und Platz für weitere Lösungen entscheiden nie darüber).

- **Examance, personalisiertes Heft**: alle Scanhilfen, ein gefaltetes A3-Heft pro Schüler:in mit aufgedrucktem QR-Code, keine Namenszeile.
- **Examance, anonym**: alle Scanhilfen, gleiche beidseitige A4-Exemplare und ein QR-Aufkleber auf jedem Blatt.
- **Anonym auf Papier**: von Hand korrigiert; ein QR-Aufkleber auf dem Deckblatt, der Name auf der abgeschnittenen Ecke, beidseitiges A4.
- **Klassisch auf Papier**: von Hand korrigiert; keine Scanhilfen und kein QR-Code, beidseitiges A4, die Schüler:innen schreiben ihren Namen.

Alle vier beginnen mit kariertem Schreibpapier, ohne Zusatzseiten und mit Korrekturhinweis für Multiple-Choice. Die Vorlagen gehören zu Ihrem Konto, und Sie können sie ändern: die Schaltfläche **⋮** neben einer Vorlage bietet

- **Aktuelle Einstellungen hier speichern**: die Vorlage übernimmt alle Optionen dieser Seite außer dem Logo, auch Infotext und Platz für weitere Lösungen. Ihre anderen Arbeiten ändern sich nicht.
- **Umbenennen …**: eigener Name und kurze Beschreibung.
- **Auf Standard zurücksetzen** (nur bei einer geänderten Vorlage): Name und Einstellungen des Standards kommen zurück.

Bringt eine Vorlage eigenen Infotext oder Platz für weitere Lösungen mit und hat Ihre Arbeit schon einen anderen, fragt Examance, ob er ersetzt werden soll oder Ihrer bleibt. Die Standardvorlagen ändern diese Texte nie.

Darunter sind die Optionen gruppiert:

- **Bewertung und Scanhilfen**: Eckmarkierungen, Schnittecke, [Seitencodes](#multi-sheet) und der Falzstreifen der Broschüre, jeweils ein oder aus, siehe [unten](#digital-grading).
- **Druckform**: [Aufkleber oder personalisierte Exemplare](#multi-sheet-print), beidseitiges A4 oder Broschüre sowie Aufkleber pro Schüler:in (nur bei Aufklebern und nur mit QR-Feld auf dem Deckblatt).
- **Deckblatt**: die [Namenswahl](#name-line), Infotext und das [Logo](#logo-packages).
- **Jede Seite**: der [Korrekturhinweis für Multiple-Choice](#mc-hint) und die [Schriftgröße](#font-size).
- **Schreibplatz**: Papier, [Zusatzhinweis und Zusatzseiten](#extra-paper).

![Schritt Layout mit Vorlagen und Vorschau](../../screenshots/pitch/04c-exam-layout.jpg)

### Schriftgröße {#font-size}

**Schriftgröße** legt die Grundgröße der ganzen Arbeit und des Erwartungshorizonts fest: **10 pt** (Standard), **11 pt** oder **12 pt**, zum Beispiel für den Nachteilsausgleich. Überschriften und kleinere Texte wachsen mit. Aufgaben werden in 10 pt geschrieben und in der Vorschau gezeigt; eine größere Schrift kann deshalb ihr Layout verschieben: Zeilen brechen anders um, Tabellen, Grafiken und Antwortfelder werden breiter oder rutschen auf die nächste Seite. Prüfen Sie vor dem Drucken die Vorschau der ganzen Arbeit.

![Schriftgröße im Schritt Layout](../../screenshots/pitch/44-exam-font-size.jpg)

### Korrektur außerhalb von Examance {#digital-grading}

Jede Scanhilfe ist unter **Bewertung und Scanhilfen** ein eigener Schalter; eine abgeschaltete Hilfe lässt ihren Platz frei, alles andere bleibt genau an seinem Platz:

- **Eckmarkierungen**: die vier schwarzen Quadrate, an denen der Scanner jede Seite ausrichtet. Die Korrektur in Examance braucht sie: Schalten Sie sie aus, wenn Sie die Arbeit nur mit Examance erstellen und auf Papier korrigieren. Scannen, MC-Prüfung und digitale Korrektur sind dann ausgegraut (nie ausgeblendet), und **Weiter** führt von **Drucken** zur Papierkorrektur.
- **Schnittecke**: die graue Ecke mit gestrichelter Schnittlinie und Scheren auf jeder Seite. Personalisierte Exemplare behalten sie immer, weil dort Name und Schlüssel stehen.
- **Seitencodes**: ein kleiner QR-Code auf jeder Seite. Ohne Eckmarkierungen werden sie trotzdem gedruckt (auf personalisierten Exemplaren nennen sie die Person), aber nur beim Scannen in Examance gelesen.
- **Falzstreifen**: der graue Streifen an der Falz einer Broschüre, entlang dem Sie sie zum Scannen aufschneiden (nur bei Broschüren).

Technisch nötig für die Korrektur in Examance sind nur die Eckmarkierungen; fehlen sie, zeigt der Schritt Layout eine Warnung. Die anderen Hilfen erleichtern Schneiden und Scannen. **Alle Scanhilfen einschalten** schaltet alle auf einmal ein.

 **Personalisierte Exemplare gehen weiterhin**: jedes Exemplar bekommt seinen aufgedruckten QR-Code, Name und persönlicher Schlüssel stehen auf der Ecke, die Sie vor dem Austeilen abschneiden. So korrigieren Sie anonym auf Papier (Vorlage **Anonym auf Papier korrigieren, personalisiert**). Die Papier-Korrektur und die Statistik bleiben verfügbar.

### Namenswahl {#name-line}

Was das Deckblatt für den Namen anbietet, hängt von der Korrekturwahl ab:

- Mit Eckmarkierungen (Korrektur in Examance) oder mit personalisierten Exemplaren: **Nur QR-Code** oder **QR-Code und Namenszeile**. Das QR-Code-Feld bleibt in beiden Fällen an derselben Stelle, Scannen und Zuordnen funktionieren also wie bisher; mit Namenszeile entfällt nur das Initialenfeld im Feld.
- Ohne Korrektur in Examance und mit Aufklebern: **Nur Namenszeile**, **Nur QR-Feld** (anonym; Sie ordnen die Ergebnisse später über den QR-Code zu, z. B. außerhalb von Examance) oder **QR-Feld und Namenszeile** (z. B. um Ergebnisse mit DiRueLei zu verschicken). Ohne Namenszeile behält Seite 1 das QR-Aufkleberfeld mit Initialenfeld.

Bestehende, auf Papier korrigierte Prüfungen behalten ihre Namenszeile.

### Abschneide-Ecke {#cut-corner}

Jede Prüfung hält auf jeder Seite die **äußere obere Ecke** frei: auf ungeraden Seiten oben rechts, auf geraden oben links. Auf geraden Seiten ist die Kopfzeile gespiegelt. Im normalen Prüfungs-PDF bleibt die Ecke leer und ist hellgrau getönt. Drucken Sie die QR-Codes [direkt auf die Prüfungsexemplare](./students#printed-copies), trägt die Ecke auf Seite 1 Name und persönlichen Schlüssel, und eine gestrichelte Linie mit zwei kleinen Scheren zeigt, wo Sie sie vor dem Austeilen abschneiden; alle anderen Seiten zeigen dieselbe Linie, so ist der ganze Stapel markiert. Bei beidseitigem und Broschürendruck können Sie auch den ganzen Stapel auf einmal mit der Schneidemaschine schneiden. Alle Prüfungen haben dieses Layout, so findet das Einlesen die Eckmarkierungen immer an denselben Stellen, egal wie die Blätter gedruckt wurden.

Der Text und auf Seite 1 das QR-Feld mit den Hinweisen daneben reichen bis an die Eckmarkierungen. Die Kopfzeile von Seite 1 zeigt das Logo, dann den Titel und darunter in einer Zeile Kurs, Datum, Arbeitszeit und Lehrkraft; die anderen Seiten zeigen den Titel und „Seite X“. Die Punktetabelle füllt den Streifen zwischen den unteren Markierungen.

Die Skizze zeigt den nutzbaren Platz auf ungeraden und geraden Seiten: Textbereich, Kopfzeile, Punktetabelle, den Abschnitt mit seiner Toleranz und die Eckmarkierungen. Das [PDF](../../screenshots/guide/cut-corner-layout-de.pdf) ist in Originalgröße auf A4 gezeichnet; Maße auf einem Ausdruck in 100 % sind echte Millimeter.

![Nutzbarer Platz mit Abschneide-Ecke: ungerade Seite (links) und gerade Seite (rechts)](../../screenshots/guide/cut-corner-layout-de.png)

### Wie man ein Kreuz korrigiert {#mc-hint}

**Bei jeder Multiple-Choice-Aufgabe zeigen, wie man ein Kreuz korrigiert** (Abschnitt **Jede Seite** im Schritt Layout) druckt zu Beginn jeder Multiple-Choice-Aufgabe eine kurze Zeile, in der Prüfung und im Erwartungshorizont:

- Kästchen **ankreuzen**, um eine Option zu wählen;
- Kästchen **ganz ausmalen**, um ein Kreuz zurückzunehmen;
- **links neben** ein ausgemaltes Kästchen kreuzen, um es wieder zu wählen.

![Die Korrekturzeile unter der Überschrift der Ankreuzaufgaben](../../screenshots/guide/exam-mc-hint.jpg)

Die MC-Erkennung liest genau diese Markierungen, siehe [MC-Erkennungen prüfen](./scanning#mc-verification). Wenn Sie die Option ein- oder ausschalten, wird die Antwortbogen-Vorlage neu erzeugt; setzen und drucken Sie die Prüfung danach erneut.

### Logo {#logo-packages}

Jede Prüfung druckt oben links auf der ersten Seite ein Logo. Im Abschnitt **Deckblatt** des Schritts Layout wählen Sie das Logo aus Ihren Einstellungen, kein Logo oder ein Logo nur für diese Prüfung (siehe [Logo auf der Prüfung](./settings#logo)). In der Prüfungsübersicht zeigt jede aufgeklappte Prüfung, welches Logo sie druckt.

LaTeX-Pakete stellen Sie nicht mehr pro Prüfung ein: Sie kommen aus Ihrem Konto (**Einstellungen → LaTeX und Druck → LaTeX-Pakete**, siehe [Einstellungen](./settings)) und aus den Aufgaben selbst (Paketbereich im Aufgabeneditor, siehe [LaTeX-Pakete](./exercises#packages)).

## Mehrere Blätter {#multi-sheet}

Eine Prüfung über mehrere Blätter lässt sich leichter handhaben, wenn jede Seite weiß, wer und was sie ist. Dafür gibt es im Abschnitt **Jede Seite** des Schritts Layout eine Option, und die gedruckten Exemplare füllen immer ganze Blätter:

- **Seitencode auf jeder Seite.** Ein kleiner QR-Code (14 mm) oben auf jeder Seite, auf der Seite der Abschneide-Ecke, direkt innerhalb der Eckmarkierung, sagt dem Scanner, welche Seite es ist. Auf [personalisierten Exemplaren](./students#printed-copies) enthält er auch die ID der Person (die kurze Aufkleber-ID oder die Mebis- bzw. Artemis-ID, nie den Namen). Dadurch spielt die Reihenfolge der gescannten Blätter keine Rolle mehr, fehlende Seiten werden gemeldet und lose Blätter werden der richtigen Person zugeordnet. Der Code ist ab 200 ppi zuverlässig lesbar; 300 ppi ist besser. Für neue Prüfungen ist die Option voreingestellt. Ältere Prüfungen behalten ihr Layout, bis Sie sie einschalten; das ändert das Seitenlayout, früher gedruckte Exemplare passen dann nicht mehr.
- **Ganze Blätter.** Jedes gedruckte Exemplar wird auf ganze Blätter aufgefüllt (gerade Seitenzahl bei beidseitigem Druck, Vielfaches von 4 als Broschüre), so dass jedes Exemplar auf einem neuen Blatt beginnt. Die ergänzten Seiten sind [Zusatzseiten](#extra-paper) zum Schreiben. Welches Vielfache gilt, folgt aus der Druckform, die Sie im Schritt Layout wählen; deshalb lässt die Vorschau im Schritt **Aufgaben** diese Seiten weg, der Schritt Drucken zeigt sie. Sie werden wie jede andere Seite gescannt, archiviert und exportiert.

Wie Sie diese Blätter drucken (beidseitig oder als Broschüre, Aufkleber pro Blatt), wählen Sie unter **Druckform** im Schritt Layout, siehe [unten](#multi-sheet-print); wie der Drucker beschickt wird, fragt der Schritt Drucken.

### Mehrere Blätter drucken {#multi-sheet-print}

Der Abschnitt **Druckform** im Schritt Layout enthält diese Auswahl; der Schritt **Drucken** zeigt sie in einer Zusammenfassung mit dem Link **Im Schritt Layout ändern**:

- **Personalisierte Exemplare** oder **Normale Exemplare + Aufkleber** (personalisierte Exemplare auch ohne Korrektur in Examance).
- **Wie drucken Sie?** **Beidseitig (A4, zwei Seiten pro Blatt)** oder **Broschüre (gefaltetes A3, vier Seiten pro Blatt)**.
- Bei Broschüren fragt der Schritt **Drucken** **Wer ordnet die Seiten an?** **Examance (A3-Blätter, jeder Drucker)**: auf A3 drucken, beidseitig, Wenden an der kurzen Kante, in Originalgröße (100 %, „An Seite anpassen“, „Auf Seitengröße skalieren“ und automatisches Zentrieren ausgeschaltet), an der gedruckten Mittellinie falten und heften. Druckt Ihr Drucker die Bögen trotzdem außermittig, hilft **Verschiebung (mm)** darunter: Drucken Sie einmal den **Testbogen**, falten Sie ihn Kante auf Kante, lesen Sie ab, wo der Knick das Lineal kreuzt (rechts der Mitte positiv), und tragen Sie diesen Wert ein. Er wird mit der Prüfung gespeichert, und Examance verschiebt jeden A3-Bogen darum. Oder **Broschürenfunktion meines Druckers**: Personalisierte Exemplare laden Sie dann als ZIP mit einer PDF pro Schüler:in herunter und drucken sie einzeln.
- **Aufkleber pro Schüler:in** bzw. Aufkleberfelder (nur bei normalen Exemplaren + Aufklebern). Beidseitig: einer für die ganze Prüfung (auf dem Deckblatt) oder einer pro Blatt. Broschüre: einer für die ganze Prüfung, einer pro A3-Blatt oder einer pro A4-Blatt nach dem Schneiden. Aufkleber auf späteren Blättern kommen auf eine sehr hellgraue, unbeschriftete Stelle von 35 × 35 mm oben auf der Seite, auf der Seite abseits der Abschneide-Ecke, über die Kopfzeile. Personalisierte Exemplare brauchen keine zusätzlichen Aufkleber: Jeder Seitencode nennt die Person.

**Druckdateien erstellen** setzt, was der Plan druckt (die Lösung nur bei angekreuztem **mit Lösung**; unveränderte Teile werden wiederverwendet) und erstellt den Aufkleberbogen oder die personalisierten Exemplare. Jede Auftragskarte hat danach **PDF herunterladen** und den Haken **gedruckt**.

Vor den personalisierten Exemplaren warnt der Schritt vor Schüler:innen ohne ID (nur ihr Deckblatt trägt den Code; ihre übrigen Seiten werden nach der Reihenfolge zugeordnet) und sperrt die Exemplare, wenn zwei Schüler:innen dieselbe ID haben. Beides beheben Sie auf der Seite [Schüler:innen](./students#student-data).

**Schnittzone bei Broschüren.** Jede Broschürenseite hat 6 mm von der Falz eine gestrichelte Schnittlinie mit sechs Scheren über die ganze Höhe und einen hellgrauen Streifen zwischen Linie und Falz. Bögen, die Examance anordnet, tragen zusätzlich eine dünne durchgezogene Linie genau auf der Falz mit kräftigeren Strichen oben und unten: Schneiden und falten Sie an ihr, statt vom Papierrand aus zu messen, den ein Drucker verschoben haben kann. Dort schreibt niemand, und Sie können die Broschüre an beliebiger Stelle innerhalb dieses 12-mm-Bands entlang der Falz aufschneiden; ein leicht schiefer Schnitt schadet also nicht. Der Text beginnt 8 mm von der Falz. Die Abschneide-Ecke wird wie bisher abgeschnitten.

Wie Sie diese Blätter scannen: [Den Stapel scannen](./scanning#scan).

## Zusatzpapier {#extra-paper}

Manche Schüler:innen brauchen mehr Platz, als die Angabe bietet. Dafür hat der Schritt Layout den Abschnitt **Schreibplatz**:

- **Papier zum Schreiben**: **Kariert** (5 mm, Standard für neue Prüfungen), **Gepunktet** (5-mm-Punktraster), **Liniert** (8 mm) oder **Leer**. Es gilt für jeden Schreibplatz: den Rest der letzten Seite, die Zusatzseiten und die Zusatzblätter. Das Muster ist hellgrau, darüber Geschriebenes bleibt gut lesbar.
- **Karo-Felder als Punktraster**: ein Schalter unter der Papierwahl. Er druckt jedes Karo-Feld (das Quick-Insert Karopapier und `\kariert`) auf dem Schülerbogen als 5-mm-Punktraster; der Erwartungshorizont bleibt unverändert. Das Quick-Insert **Punktraster** druckt immer Punkte, unabhängig von diesem Schalter.
- **Überschrift** und **Hinweis** des Schreibplatzes (vorbelegt mit „Platz für weitere Lösungen“ und einem kurzen Hinweis, auf Deutsch gedruckt). Sie stehen über dem Feld am Ende und über jeder Zusatzseite; der Hinweis steht in der Zeile der Überschrift.
- <a id="extra-space"></a>**Rest der letzten Seite füllen**: Der Schülerbogen endet mit einem Schreibfeld zwischen einer **Mindesthöhe** und einer **Maximalhöhe** in cm. Es füllt den Rest der letzten Seite. Passt nicht einmal die Mindesthöhe, nimmt es stattdessen eine ganze neue Seite ein. Der Erwartungshorizont enthält es nicht.
- **Zusatzseiten (mindestens)** (0 bis 20): ganze Seiten zum Schreiben nach der Punktetabelle, für Lehrkräfte, die eine kompakte Angabe und freies Papier für die Lösungen bevorzugen. Das ist ein Mindestwert: Das gedruckte Exemplar bekommt weitere, bis es ganze Blätter füllt (siehe [Mehrere Blätter](#multi-sheet)). Sie gehören zu jedem Exemplar wie jede andere Seite: Seitencodes, Aufkleberfelder, personalisierte Exemplare und der Scan behandeln sie als Prüfungsseiten.
**Zusatzblätter auf Vorrat.** Der Schritt **Drucken** zeigt immer die Karte **Zusatzblatt (Vorrat)**. **Druckdateien erstellen** erzeugt dabei auch ein beidseitiges Blatt im Papier der Prüfung; drucken Sie so viele, wie Sie möchten, und bewahren Sie sie für jede Prüfung auf. Das Blatt trägt keinen Prüfungstitel. Sein Code oben sagt nur „Zusatzblatt“; der QR-Aufkleber der Person vorne sagt, wem es gehört.

**Loses Papier geht auch.** Ein:e Schüler:in kann auch auf ein beliebiges Blatt schreiben, solange der eigene QR-Aufkleber darauf klebt. In Prüfungen mit Seitencode steht es nach den Prüfungsseiten dieser Person, und der Scan meldet es als angehängte Seite.

**Aufkleber für Zusatzpapier.** Der Aufkleberbogen enthält dafür keine Reserve. Nimmt ein:e Schüler:in Zusatzpapier, klicken Sie auf der Karte **Zusatzblatt (Vorrat)** auf **Aufkleber für Zusatzblatt …**, wählen die Person (oder mehrere) und laden einen Aufkleberbogen nur mit deren Aufklebern; **Schon benutzt** überspringt bereits benutzte Etiketten, sodass ein Etikettenbogen lange reicht. Das geht auch bei personalisierten Exemplaren, die sonst keine Aufkleber brauchen. Ein Nachdruck ergibt immer denselben Code, das Zusatzblatt kommt also zu den Seiten dieser Person.

**Zusatzpapier scannen.** Scannen Sie Zusatzblätter mit der Prüfung oder später für sich. Sie stehen immer nach den Prüfungsseiten der Person; später gescannte Seiten werden an ihren vorhandenen Scan angehängt, die Korrektur bleibt erhalten. Die Rückseite eines Zusatzblatts hat kein Aufkleberfeld und folgt ihrer Vorderseite: Scannen Sie beide Seiten zusammen.

## Setzen {#typeset}

**Live-Vorschau PDF** setzt die Prüfung und den Erwartungshorizont. Auf breiten Bildschirmen steht die Vorschau neben Aufgaben und Layout; auf kleineren ist sie ein zweiter Reiter, **Vorschau**, neben **Aufgaben**. Dabei entsteht ein druckfertiges PDF. Sein Deckblatt hat ein leeres Feld **QR Code** für den QR-Aufkleber der Person, siehe [QR-Aufkleber](./students#qr-stickers). Examance kompiliert nie von selbst: Nach einer Änderung an der Prüfung bleibt die letzte Vorschau sichtbar und ist als veraltet markiert, bis Sie erneut auf **Live-Vorschau PDF** klicken. Die Statuszeile sagt, wie lange das Erstellen gedauert hat und ob der Server oder der Browser kompiliert hat. Kompilierte PDFs bleiben verschlüsselt in diesem Browser, bis Sie sich abmelden: Nach dem Neuladen der Seite ist die letzte Vorschau sofort wieder da, und eine Änderung, die das Seitenlayout nicht verschiebt, ist meist schneller fertig als das erste Kompilieren. Fachpakete (Chemie, Schaltungen, UML, Struktogramme, Quelltext) lädt Examance nur, wenn eine Aufgabe sie verwendet.

Nachdem Sie die Vorschau in diesem Besuch kompiliert haben, öffnet ein Klick auf den Text einer Aufgabe diese Aufgabe im Editor, mit dem Cursor auf dem angeklickten Wort; ein Klick auf Text, den die Vorlage erzeugt, zeigt stattdessen einen kurzen Hinweis.

Je nach Ihren Einstellungen und Ihrem Konto wird die Prüfung

- **in Ihrem Browser** gesetzt (empfohlen, voreingestellt): am schnellsten; der LaTeX-Quelltext verlässt zum Kompilieren Ihr Gerät nicht, nur der allererste Lauf lädt einmalig die LaTeX-Umgebung herunter;
- **auf dem Server** gesetzt: langsamer; der LaTeX-Quelltext wird dabei an den Server gesendet.

Siehe [LaTeX-Kompilierung](./settings#latex). Sieht etwas falsch aus, [melden Sie ein Layoutproblem](./exercises#layout-reports); schlägt das Kompilieren fehl, siehe [Wenn das Kompilieren fehlschlägt](./exercises#compile-errors).

![Kompilierte Prüfung und Lösung](../../screenshots/pitch/04b-exam-setup.jpg)

### Vorschau aus der Übersicht {#preview}

In der Prüfungsübersicht öffnet **Vorschau** in einem aufgeklappten Eintrag das zuletzt kompilierte PDF. Gibt es noch keines, fragt Examance nach, kompiliert die Prüfung und zeigt sie direkt im Fenster an. Die Vorschau bleibt bis zum Abmelden erhalten, auch über ein Neuladen der Seite hinweg.

## Drucken {#print}

Der Schritt **Drucken** zeigt links den **Druckplan** und rechts (auf kleineren Bildschirmen darunter) die PDFs. Die Vorschau zeigt nur, was der Plan druckt, und nur, wenn es aktuell ist: bei personalisierten Exemplaren ohne Lösung also nur die personalisierten Exemplare. Ordnet Examance eine Broschüre an, zeigt sie die A3-Bögen genau so, wie sie gedruckt werden. Eine Schaltfläche, **Druckdateien erstellen**, setzt, was der Plan druckt, frischt die Scan-Vorlage für die MC-Erkennung auf und erstellt die PDF mit Aufklebern oder Exemplaren. Direkt darüber steht **Bereit zum Drucken?**.

Die Druckform (**Normale Exemplare und ein QR-Aufkleberbogen** oder **Personalisierte Exemplare mit aufgedrucktem QR-Code**: ein Exemplar pro Schüler:in mit QR-Code, Name und persönlichem Schlüssel, siehe [QR-Aufkleber](./students#qr-stickers) und [aufgedruckte Exemplare](./students#printed-copies); beidseitig oder Broschüre; Aufkleber pro Blatt) wählen Sie im [Schritt Layout](#multi-sheet-print); der Plan zeigt sie in einer Zeile mit dem Link **Im Schritt Layout ändern**. Im Plan selbst wählen Sie, wie eine Broschüre gedruckt wird (von Examance angeordnet oder mit der Broschürenfunktion Ihres Druckers), Broschüren-Verschiebung und Testbogen, ob die **Lösung** mitgedruckt wird, und den Stapel Zusatzblätter. **Bereit zum Drucken?** prüft von selbst, ob die Prüfung Aufgaben hat, die Schülerliste gefüllt ist, die PDFs zum aktuellen Stand passen und, bei MC-Aufgaben, die Scan-Vorlage aktuell ist.

Darunter stehen genau die Druckaufträge Ihres Plans (Exemplare und Aufkleberbogen oder die personalisierten Exemplare, dazu die Lösung). Jeder Auftrag funktioniert gleich: sein Kopf hat **PDF herunterladen**, darunter stehen seine Optionen (bei Aufklebern: wie viele pro Schüler:in, schon verbrauchte Etiketten und **Was drucken?**, siehe [QR-Aufkleber](./students#qr-stickers)), und der Haken **gedruckt** schließt ihn ab. **Einzelne Schüler:innen …** im Kopf der Aufträge für Aufkleber und Exemplare druckt Aufkleber oder personalisierte Exemplare nur für ausgewählte Schüler:innen, etwa einen verlorenen Aufkleber oder ein verdorbenes Exemplar; die Datei wird sofort heruntergeladen, Datei und Haken des Auftrags bleiben unverändert. Ein erstellter Aufkleberbogen oder die personalisierten Exemplare erscheinen als weiterer Bereich neben Angabe und Lösung. Erstellte PDFs hält Examance nur bereit, solange die Seite offen ist. Kommen Sie später zurück, erstellt **PDF herunterladen** die Datei kurz neu; Aufkleber dann mit den Vorgaben des Formulars, also prüfen Sie dort vorher **Was drucken?**. Nur Sie setzen die Haken, und erst, wenn die PDF des Auftrags zum aktuellen Stand existiert: bei Angabe und Lösung die aktuelle Vorschau, bei Aufklebern und personalisierten Exemplaren eine hier erstellte PDF. Ein Haken verschwindet nur, wenn sich ändert, wofür er gesetzt wurde: Inhalt oder Layout bei Angabe und Lösung, die Schülerliste beim Aufkleberbogen, beides bei personalisierten Exemplaren. Das Zeichen des Schritts in der Seitenleiste zeigt den Stand: Sind alle Dateien erstellt, aber noch nichts abgehakt, erscheint ein gelber Haken (**Dateien erstellt, noch nicht als gedruckt abgehakt**), mit einem Teil der Haken ein gelbes „1/3“, mit allen ein grünes Zeichen. Ändern Sie die Prüfung, ist der Schritt wieder offen.

Drucken Sie die Bögen **genau so, wie sie gesetzt wurden**: nicht „An Seite anpassen“, keine Skalierung, kein Beschneiden. Der QR-Aufkleber und die Eckmarken müssen lesbar bleiben, sonst lässt sich der Scan nicht automatisch zuordnen und angekreuzte Kästchen nicht erkennen.

![Schritt Drucken: Druckdateien und Haken „gedruckt“](../../screenshots/pitch/04d-exam-print.jpg)

### Gemerkte Layouts {#pinned-layout}

Sobald Sie die Angabe oder die personalisierten Exemplare herunterladen oder als **gedruckt** abhaken, merkt sich Examance das Layout des Antwortbogens: wo die Kästchen, Punktefelder und Eckmarkierungen liegen. Ändern Sie danach eine Aufgabe, das Layout oder kommt ein Update, werden die schon gedruckten Bögen trotzdem richtig gelesen: Beim Einlesen probiert Examance zuerst das zuletzt gemerkte Layout und nimmt, falls es nicht passt, das gemerkte Layout, dessen Kästchen auf dem Scan liegen. Die Liste **Gemerkte Antwortbogen-Layouts** unter den Druckaufträgen zeigt jedes Layout mit Datum; ein Layout einer Fassung, die nie ausgeteilt wurde, können Sie dort entfernen. Haben Sie die Prüfung nach dem Druck geändert, weist der Schritt **Aufgaben** darauf hin. Gemerkte Layouts liegen verschlüsselt auf dem Server, damit sie auch in einem anderen Browser gelten.

Nach der Prüfung geht es weiter mit [Scannen und Zuordnen](./scanning).

## Favoriten, Schuljahre und Archiv {#organise}

Die Prüfungsliste ist in Abschnitte gegliedert, die Sie einklappen können; Ihr Browser merkt sich, welche offen sind.

- **Favoriten**: Prüfungen, die Sie mit dem **Stern** auf ihrer Karte markiert haben. Sie bleiben zusätzlich in ihrem Schuljahr.
- **Datum unklar**: Prüfungen, deren Datum kein vollständiges Datum ist (zum Beispiel *24.09.* ohne Jahr oder gar kein Datum). Sie tragen das Abzeichen **Datum unklar**, und das Datumsfeld in den Prüfungsangaben bittet um ein vollständiges Datum wie *24.09.2026*. Sobald Sie eines eintragen, wandert die Prüfung in ihr Schuljahr.
- **Schuljahr** (zum Beispiel *Schuljahr 2026/27*, August bis Juli): Jede Prüfung steht unter dem Tag, an dem sie geschrieben wird, also dem Datum in ihren Angaben. Das aktuelle Schuljahr ist offen, frühere sind zunächst eingeklappt.
- **Archiv**: Prüfungen, die Sie über **Archivieren** im Menü **⋯** der Karte archiviert haben. Es ist zunächst eingeklappt; **Aus dem Archiv holen** holt eine Prüfung zurück.

Favoriten und Archiv dienen nur Ihrer Übersicht: Archivieren löscht nichts und lässt Ergebnisse, Aufbewahrung und Statistik unverändert. Eine duplizierte Prüfung beginnt ohne Stern und außerhalb des Archivs. Filter und Suche gelten in allen Abschnitten.

## Mehrere Prüfungen auf einmal {#bulk}

Jede Karte in der Prüfungsliste hat ein Kästchen. Haken Sie die gewünschten Prüfungen an, oder haken Sie das Kästchen in der Leiste über der Liste an, um alle Prüfungen auszuwählen, die die Filter zeigen. Ändern Sie einen Filter, fallen nicht mehr angezeigte Prüfungen aus der Auswahl; eine Aktion trifft also nie eine Prüfung, die Sie nicht sehen. Die Schaltflächen der Leiste sind ausgegraut, bis etwas ausgewählt ist, mit dem Grund darunter.

- **Bearbeiten** setzt Angaben für alle ausgewählten Prüfungen auf einmal: Testart, Nummer, Fach, Jahrgangsstufe, Klasse, gedruckte Klasse, Thema, Datum, Lehrkraft und Infotext. Ein Feld zeigt den gemeinsamen Wert oder „Verschiedene Werte“, wenn sie sich unterscheiden; übernommen werden nur Felder, die Sie ändern, und **Überall leeren** leert ein Feld bei allen. Geänderte Felder werden hervorgehoben, und vor dem Übernehmen listet der Dialog für jede Prüfung auf, was sich von welchem alten zu welchem neuen Wert ändert. Ein erzeugter Titel folgt den neuen Angaben; ein selbst eingegebener Titel bleibt.
- **Favorit** / **Archivieren** markiert alle ausgewählten Prüfungen auf einmal oder hebt die Markierung auf.
- **Exportieren** lädt die ausgewählten Prüfungen als eine lesbare ZIP-Datei mit einem Ordner pro Prüfung herunter oder als ein passwortgeschütztes Backup. Nur das Backup lässt sich als mehrere Prüfungen wieder importieren.
- **Löschen** verschiebt die ausgewählten Prüfungen als einen Eintrag in den Papierkorb (siehe [Papierkorb](./trash)). Der Dialog listet die Prüfungen mit Abgaben auf, und eine Wahl **in meiner Statistik behalten** gilt für alle.

## Eine Prüfung duplizieren {#duplicate}

**Duplizieren** (in der Prüfungsliste und im Menü **⋯** der **Übersicht** der Prüfung) legt eine neue Prüfung mit denselben Kopfdaten, Aufgaben, MC-Gruppen, demselben Notenschlüssel und denselben Einstellungen an, zum Beispiel für eine Parallelklasse oder das nächste Schuljahr. Schülerdaten, Scans und Ergebnisse werden nie mitkopiert; die Kopie beginnt ohne sie.

## Exportieren {#export}

**Sichern / Weitergeben** an einer Prüfung (im Menü ihrer Karte in der Prüfungsliste oder in der **Übersicht** der Prüfung) lädt sie entweder als lesbares ZIP oder als passwortgeschützte Sicherung herunter, siehe [Ergebnisse exportieren](./results#export) und [Sicherung und Übertragung](./backup#exam-backup).

![Prüfung exportieren](../../screenshots/guide/exam-export.jpg)
