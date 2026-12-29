---
editLink: false
---

# Einstellungen

Die **Einstellungen** (dorthin führt auch die Angabe **Daten** in der Navigationsleiste) zeigen ein Thema auf einmal. Auf breiten Bildschirmen wählen Sie das Thema links; darunter stehen die Karten des offenen Themas. Auf dem Handy und auf schmaleren Bildschirmen wählen Sie es im Feld **Thema**. Jedes Thema hat eine eigene Adresse: **Zurück** führt zum vorigen Thema, und nach dem Neuladen bleibt es offen. Konnte eine Eingabe nicht gespeichert werden, steht beim Thema **nicht gespeichert**, auch wenn Sie inzwischen ein anderes geöffnet haben.

| Thema | Karten |
|---|---|
| **Funktionen** | [Funktionen](#features) |
| **Korrektur und Scans** | [MC-Erkennung (OMR) feinjustieren](#mc-detection), [Anordnung der Korrekturansicht](#grading-layout), [Stifteingabe auf diesem Gerät](#pen-input), [Einsprüche](#review-mail), [MC-Erkennung verbessern](#donation) |
| **LaTeX und Druck** | [LaTeX-Kompilierung](#latex), [LaTeX-Pakete](#packages), [Logo für Prüfungen](#logo), [Examtimer](./students#special-needs). Die Vorlagen für das Layout finden Sie nicht hier, sondern in jeder Prüfung im Schritt **Layout**. |
| **Speicher und Teilen** | [Speicherort](#storage), [Neue Aufgaben teilen](#share-default), [Neue Prüfungen teilen](#share-exam-default) |
| **Kurse** | [Erinnerung an ehemalige Schüler:innen](./courses#privacy), [Räume](#rooms) |
| **Darstellung** | [Sprache und Farbschema](#language) |
| **Anmeldung und Sicherheit** | [Anmeldung und Sicherheit](./security#security-page), [KI-Agenten (MCP)](#agents) |
| **Daten und Datenschutz** | [Ihre Kontodaten](#account-data), [Daten löschen](#deletion), [Konto löschen](#delete-account) |

Ein Thema erscheint nur, wenn Ihr Konto darin mindestens eine Karte hat. Administratorkonten sehen nur **Darstellung** (mit der Stifteingabe), **Anmeldung und Sicherheit** und **Daten und Datenschutz**. Manche Einstellungen gehören zu Ihrem Konto und gelten in jedem Browser; andere werden nur in dem Browser gespeichert, den Sie gerade verwenden. Jeder Abschnitt unten sagt, was zutrifft.

![Speicherort in den Einstellungen](../../screenshots/guide/settings-storage.jpg)

## Funktionen {#features}

Examance kann vieles, und nicht alle brauchen alles. Im Thema **Funktionen** schalten Sie aus, was Sie nicht nutzen; Menüs, Prüfungsschritte, Aufgaben auf der Startseite und Einstellungen dazu verschwinden. Ihre Daten bleiben erhalten und sind wieder da, sobald Sie die Funktion einschalten. Die Auswahl gehört zu Ihrem Konto und gilt in jedem Browser.

| Funktion | Wenn aus |
|---|---|
| **Kurse** | kein Menü Kurse und kein Kursbereich auf der Startseite; Prüfungen bekommen ihre Schüler:innen nur aus eingegebenen oder importierten Listen |
| **Notenbuch** | kein Reiter Noten in Kursen |
| **Mitarbeit** | kein Reiter Mitarbeit, und mündliche Noten sammeln keine Notizen |
| **Sitzpläne** | kein Reiter Sitzplan und keine Räume |
| **Bewertungsraster** | keine Bibliothek der Bewertungsraster und kein Reiter Bewertungsraster in Kursen (die Bibliothek geht auch ohne Kurse) |
| **Planung von Referaten und Projekten** | der Plan einer Präsentation enthält nur die Gruppen: keine Termine, Themen, Beamer-Ansicht oder Ablaufplan |
| **Gruppenanmeldung durch Schüler:innen** | kein Anmeldelink: Sie bilden die Gruppen selbst |
| **Korrektur** | Prüfungen enden mit Drucken und Export: keine Schritte für Korrektur, Ergebnisse und Versand |
| **Auswertungen** | kein Menü Auswertungen (die Ergebnisse einer Prüfung bleiben) |
| **Scans** | kein Hochladen von Scans; Sie tippen die Punkte von Papierkorrekturen ein, und neue Prüfungen sind für die Papierkorrektur eingerichtet |
| **Automatische MC-Erkennung** | hochgeladene Scans werden nicht auf Kreuze geprüft, und es gibt keine MC-Kontrolle; MC-Punkte tippen Sie wie andere Aufgaben ein |
| **Korrektur am Bildschirm** | Sie korrigieren mit Stift auf Papier, scannen bei Bedarf danach und tippen die Punkte ein |
| **Ergebnisse an Schüler:innen senden** | kein Versandschritt für Prüfungen und Bewertungsraster (Prüfungsergebnisse zu senden braucht auch Scans) |
| **Einsprüche** | Ergebnisse gehen ohne Einspruchsmöglichkeit hinaus (braucht auch die Korrektur am Bildschirm, dort antworten Sie) |
| **Examtimer** | keine Timer-Knöpfe |

Manche Funktionen brauchen andere: Wer eine einschaltet, schaltet mit ein, was sie braucht (die MC-Erkennung braucht Scans, diese die Korrektur), und wer eine ausschaltet, schaltet mit aus, was auf ihr aufbaut. Braucht eine Funktion zwei andere, steht das unter ihrem Namen. Eine Funktion, die Ihre Administration abgeschaltet hat, erscheint ausgegraut.

Nach dem Update, das diese Schalter bringt, und immer wenn ein späteres Update eine Funktion hinzufügt, fragt Examance Sie einmal, welche Funktionen Sie nutzen möchten. **In 2 Tagen erinnern** verschiebt die Frage.

## MC-Erkennung feinjustieren {#mc-detection}

*Wird in diesem Browser gespeichert.* Wählen Sie das Erkennungsverfahren (v4 oder v2, siehe [Erkennungsverfahren](./scanning#detection-methods)) und passen Sie die Schwellenwerte an, zum Beispiel wenn ein Scanner sehr helle oder sehr dunkle Scans erzeugt. Die Standardwerte passen zu den meisten Scannern.

![MC-Erkennung feinjustieren](../../screenshots/guide/settings-mc-detection.jpg)

- Änderungen gelten nur für **künftige** Erkennungsläufe (neue Scans oder **MC-Erkennung erneut ausführen**). Bereits erkannte und geprüfte Ergebnisse ändern sich nicht.
- Jeder Lauf speichert die verwendeten Werte mit, sodass die Prüfansicht sie vergleichen kann.
- Jede Änderung wird von selbst gespeichert; der Kartenkopf zeigt dazu ein Symbol (Kreisel: wird gespeichert, Häkchen: gespeichert, Warnzeichen: fehlgeschlagen; Antippen oder Zeigen nennt den Stand). Ein Wert außerhalb des erlaubten Bereichs wird rot markiert und erst gespeichert, wenn er stimmt; bis dahin steht im Kartenkopf **Nicht gespeichert, bitte Eingaben prüfen**.
- **Auf Standardwerte zurücksetzen** stellt die mitgelieferten Werte wieder her.

## Anordnung der Korrekturansicht {#grading-layout}

*Gehört zu Ihrem Konto.* Legt fest, auf welcher Seite der Korrekturansicht das Feld **Bewertung**, die Stempel und der Zoom liegen: **Rechtshänder: Bedienelemente links** (Standard) oder **Linkshänder: Bedienelemente rechts**. Gilt auf breiten Bildschirmen (Tablet quer und größer) auf jedem Gerät, auf dem Sie sich anmelden; auf Smartphones und Tablets im Hochformat bleiben die Bedienelemente über und unter dem Scan.

## Stifteingabe {#pen-input}

*Wird in diesem Browser gespeichert.* Sobald Sie in der Korrekturansicht einmal einen Stift benutzen, blättern und zoomen Finger dort nur noch und zeichnen nicht mehr, damit eine aufgelegte Handfläche keine Striche macht. Die Karte zeigt, ob auf diesem Gerät ein Stift erkannt wurde. **Stifterkennung zurücksetzen** lässt Finger wieder zeichnen, bis Sie das nächste Mal einen Stift benutzen. Administratorkonten finden diese Karte im Thema **Darstellung**.

*Gehört zu Ihrem Konto.* **Durch Kritzeln radieren** (standardmäßig an): Ein schnelles Hin-und-her-Kritzeln mit dem Werkzeug **Stift** (per Stift, Maus oder Finger) löscht die Striche und Stempel darunter, auf jedem Gerät, auf dem Sie sich anmelden ([so funktioniert es](grading.md#tools)). **Rückgängig** in der Korrekturansicht holt alles zurück, was es gelöscht hat.

## Einsprüche {#review-mail}

*Gehört zu Ihrem Konto.* **E-Mail bei neuen Einsprüchen**: Sie erhalten eine E-Mail mit Prüfungstitel und Link, sobald ein:e Schüler:in einen [Einspruch](./students#grading-review) sendet. Namen oder Texte stehen nie darin.

## MC-Erkennung verbessern (freiwillig) {#donation}

*Wird in diesem Browser gespeichert, standardmäßig aus.* Schalten Sie sie ein, sendet der Browser für jedes Kästchen einer Ankreuzfrage, die Sie **geprüft oder korrigiert** haben, einen kleinen Bildausschnitt an den Server Ihrer Installation: 80 × 48 Pixel, Graustufen, nur das Kästchen und sein Korrekturfeld, kein Fragetext. Dazu kommen Ihre Entscheidung (angekreuzt oder nicht), die ursprüngliche Erkennung und einige Messwerte.

Nie gesendet werden: Namen, Pseudonyme, Prüfungs-, Abgabe- oder Fragen-Kennungen, Zeitstempel. Jedes Kästchen trägt nur eine zufällige Kennung, sodass eine spätere Korrektur die frühere Wertung ersetzt. Zum Beitragen müssen Sie angemeldet sein (das dient nur dem Missbrauchsschutz; Ihr Konto wird nicht mit den Ausschnitten gespeichert).

Ziel ist ein gemeinsamer, besserer Klassifikator, damit auch neue Installationen von Anfang an eine gute Erkennung haben. Schalten Sie die Option aus, endet alles sofort, auch bereits vorbereitete Ausschnitte.

## LaTeX-Kompilierung {#latex}

*Wird in diesem Browser gespeichert.* Legt unabhängig vom Speicherort fest, wo Prüfungen und Aufgaben gesetzt werden:

- **Im Browser** (empfohlen, voreingestellt): am schnellsten, mit Live-Vorschau beim Tippen; der LaTeX-Quelltext verlässt zum Kompilieren Ihr Gerät nicht. Er verwendet dasselbe TeX Live wie der Server, ein Dokument sieht also auf beiden Wegen gleich aus. Die Engine und die Dateien, die die Prüfungsvorlage braucht (etwa 30 MB), werden nach der Anmeldung (oder beim Umstellen auf diese Option) einmalig im Hintergrund heruntergeladen; bis dahin dauert der erste Lauf länger. Ein Paket, das Ihre Dokumente zum ersten Mal verwenden, wird bei Bedarf von Ihrem Examance-Server geholt und danach im Browser behalten. Kann die Engine auf Ihrem Gerät nicht laufen (zu wenig Arbeitsspeicher, oder sie lädt nicht), kompiliert Examance stattdessen auf dem Server, sofern Ihr Konto das erlaubt, und fragt, ob dieser Browser ab jetzt auf dem Server kompilieren soll. Ein LaTeX-Fehler in Ihrem Dokument wird wie gewohnt angezeigt; er schlüge auch auf dem Server fehl.
- **Server**: langsamer und ohne Live-Vorschau; der LaTeX-Quelltext wird an den Server gesendet. Nur verfügbar, wenn Ihr Konto es erlaubt und Ihr Server es anbietet.

Browser, die bisher auf dem Server kompiliert haben, wurden einmalig auf den Browser umgestellt, mit einem kurzen Hinweis nach der Anmeldung; **Weiter auf dem Server kompilieren** in diesem Hinweis oder diese Einstellung stellt zurück.

Auf Geräten mit wenig Arbeitsspeicher, etwa iPads, kann das Kompilieren im Browser den Tab abstürzen lassen. Erlaubt Ihr Konto den Server, werden diese Geräte einmalig und ohne Hinweis auf **Server** umgestellt, und die Option „Im Browser“ zeigt einen Hinweis; wählen können Sie sie weiterhin.

## LaTeX-Pakete {#packages}

*Gehört zu Ihrem Konto.* Listet die Pakete auf, die die Vorlage lädt, und lässt Sie Pakete, TikZ-Bibliotheken und Optionen für alle Ihre Prüfungen hinzufügen. Wie Pakete von Konto, Prüfung und Aufgabe zusammenwirken, steht unter [LaTeX-Pakete](./exercises#packages). Jede Änderung wird von selbst gespeichert, sobald die Liste gültig ist; die Überschrift zeigt dazu ein Symbol (Kreisel: wird gespeichert, Häkchen: gespeichert, Warnzeichen: fehlgeschlagen; Antippen oder Zeigen nennt den Stand). Ist die Liste nicht gültig, steht dort **Nicht gespeichert, bitte Eingaben prüfen**.

Der Schalter **Alle Fachpakete immer laden** (wird sofort gespeichert) lässt jedes Dokument die Pakete für Chemie, Schaltkreise, UML, Struktogramme, Quelltext und SVG laden, auch wenn es sie nicht verwendet. Lassen Sie ihn für schnelleres Kompilieren aus; die Liste der Vorlage kennzeichnet diese Pakete als **wird bei Bedarf geladen**.

![LaTeX-Pakete für das ganze Konto](../../screenshots/guide/settings-latex-packages.jpg)

## Logo auf der Prüfung {#logo}

*Gehört zu Ihrem Konto.* Oben links auf der ersten Seite jeder Prüfung wird ein Logo gedruckt. Unter **Logo für Prüfungen** laden Sie ein eigenes hoch (PNG, JPEG oder PDF, höchstens 2 MB), wählen **Kein Logo** oder setzen auf das Standardlogo zurück. Ohne Logo bleibt die Stelle frei; das Seitenlayout und die Lage der Antwortkästchen ändern sich dadurch nicht.

Eine einzelne Prüfung kann das Logo im Abschnitt **Deckblatt** des Schritts Layout der Prüfung überschreiben, siehe [Logo](./exams#logo-packages).

## Speicherort {#storage}

*Gehört zu Ihrem Konto.* Legt fest, wo die **Ergebnisse** (Schülerdaten, Abgaben mit Scans, Punkte) liegen. Aufgaben und Prüfungen liegen immer auf dem Server.

| Modus | Ergebnisse liegen | Geeignet für |
|---|---|---|
| **Alles auf dem Server** | auf dem Server, vorher in Ihrem Browser verschlüsselt; in jedem Browser Ihres Kontos verfügbar | Arbeiten auf mehreren Geräten |
| **Hybrid** | nur in dem Browser, in dem Sie sie erfasst haben, verschlüsselt in dessen lokaler Datenbank | Ergebnisse auf einem Gerät behalten |

Sie wählen bei der ersten Anmeldung; es gibt keine Voreinstellung. Welche Modi Ihr Konto nutzen darf, legt Ihre Administration fest („nicht freigeschaltet“ kennzeichnet einen Modus, den Sie nicht nutzen dürfen).

In beiden Modi kann der Server Ihre Ergebnisse nicht lesen: Sie sind mit einem Datenschlüssel verschlüsselt, der nur in Ihrem Browser entsperrt wird. Siehe [Verschlüsselung](./security#encryption).

### Den Modus wechseln {#switching}

Sie können jederzeit wechseln. Der Wechsel **verschiebt die Ergebnisse direkt**, Prüfung für Prüfung, und prüft, dass jeder Datensatz angekommen ist, bevor sich der Modus Ihres Kontos ändert; danach lädt die Seite neu. Es ist kein Export und erneuter Import nötig, aber der Dialog bietet vorher eine `.examance`-Sicherung an.

- **Noch nicht übertragene Änderungen** müssen zuerst gesendet werden (**Jetzt senden**), sonst wird der Wechsel abgelehnt.
- **Andere geöffnete Tabs** sind währenddessen gesperrt und laden danach neu.
- **Die alte Kopie**: Examance fragt, ob Sie sie behalten oder löschen möchten. Beim Wechsel zu Hybrid wird die Kopie auf dem Server zum Löschen vorgemerkt: Sie wird nach 7 Tagen Frist entfernt und lässt sich in der App nicht zurückholen ([Details](#restore)); beim Wechsel zu „Alles auf dem Server“ wird die lokale Kopie für jede vollständig angekommene Prüfung geleert. Eine Prüfung, die nicht verschoben werden konnte, behält ihre lokale Kopie.

Schaltet eine Administratorin oder ein Administrator „Schülerdaten auf dem Server“ für Ihr Konto ab, bittet die App Sie beim nächsten Öffnen, Ihre Ergebnisse in den Browser zu verschieben. Dabei geht nichts verloren.

### Hinweise zu lokalen Daten {#notices}

- Ein Browser im Modus „Alles auf dem Server“, der noch lokale Ergebnisse enthält (zum Beispiel aus früherer Hybrid-Nutzung), bietet an, sie **hochzuladen**.
- **Änderungen warten in diesem Browser**: Haben Sie den Speicherort auf einem anderen Gerät zu Hybrid geändert oder hat Ihre Administration das Speichern auf dem Server ausgeschaltet, nimmt der Server Ergebnisse, die dieser Browser noch senden wollte, nicht mehr an. Sie bleiben hier gespeichert; Sie können sie verwerfen oder nach einem Wechsel zu „Alles auf dem Server“ senden. Wechseln Sie dafür zuerst auf dem Gerät, das die Ergebnisse gespeichert hat. Hat Ihre Administration eine Funktion abgeschaltet, nennt der Hinweis sie. Auch Änderungen an Sitzplätzen oder Teams warten, wenn danach auf einem anderen Gerät ein:e Schüler:in endgültig gelöscht wurde; beim Senden bleiben nur Schüler:innen darin, die es in Ihrem Konto noch gibt. Was der Server beim Senden ablehnt, bleibt mit dem Grund hier, bis Sie es verwerfen. Wurde etwas anderswo gespeichert, bevor dieser Browser seine Änderung senden konnte, bleibt der Hinweis, bis Sie mit **Jetzt entscheiden** eine Fassung wählen; bis dahin warten auch alle späteren Änderungen dieses Browsers, auch nach „Später entscheiden“.
- Im Hybrid-Modus weist ein Browser ohne Ergebnisse darauf hin: Die Ergebnisse liegen nur in dem Browser, in dem sie erfasst wurden.
- Der lokale Speicher eines Browsers gehört genau **einem Konto auf einem Server**. Daten eines anderen Kontos werden nicht geöffnet; der Hinweis erklärt, wie Sie sich mit dem passenden Konto anmelden oder den Speicher zurücksetzen.
- Daten aus dem früheren rein lokalen Modus (ohne Konto) lassen sich nicht mehr öffnen. Sie können sie löschen und weiterarbeiten; sie werden nicht übernommen.

### Gelöschtes zurückholen {#restore}

Was Sie in der App löschen (Prüfungen, Aufgaben, Dateien, Logos, Schüler:innen, Scans, Punkte und Bewertungen), liegt 7 Tage lang im [Papierkorb](./trash) und lässt sich dort wiederherstellen. Anders ist es mit der **Kopie auf dem Server, die nach einem Wechsel zu Hybrid übrig bleibt**: Sie wird zur Sicherheit ebenfalls 7 Tage aufbewahrt, liegt aber nicht im Papierkorb und lässt sich in der App nicht zurückholen. Ihre Ergebnisse sind nach dem Wechsel in diesem Browser, es geht also nichts verloren. Was Sie kurz vorher gelöscht hatten, übernimmt der Papierkorb dieses Browsers für seine restlichen Tage; die Kopie auf dem Server wird dabei gelöscht. Einträge, die sich nicht übernehmen lassen (etwa weil der Speicherplatz fehlt), bleiben bis zum Ende ihrer 7 Tage auf dem Server, und Examance nennt ihre Zahl.

## Neue Aufgaben teilen {#share-default}

*Gespeichert mit Ihrem Konto; nur sichtbar, wenn Ihr Konto teilen darf.* Nach dem Speichern einer eigenen, noch nicht geteilten Aufgabe fragt Examance einmal, ob Sie sie teilen möchten (siehe [Aufgaben und Prüfungen teilen](./sharing#ask-after-save)). Hier wählen Sie:

- **Jedes Mal fragen** (Standard): Die Frage erscheint einmal pro Aufgabe.
- **Immer teilen**: Neue Aufgaben werden ohne Nachfrage geteilt. Dafür bestätigen Sie, dass Ihre Aufgaben keine personenbezogenen Daten von Schüler:innen enthalten und Sie sie weitergeben dürfen.
- **Nie teilen**: Es wird nicht gefragt; teilen können Sie weiterhin in der Bibliothek.

Eigene Aufgaben, die Sie zu einer [geteilten Prüfung](./sharing#share-exam) hinzufügen, folgen derselben Wahl; bei **Jedes Mal fragen** wird bei jeder hinzugefügten Aufgabe gefragt.

## Neue Prüfungen teilen {#share-exam-default}

*Gespeichert mit Ihrem Konto; nur sichtbar, wenn Ihr Konto teilen darf.* Nach dem Anlegen einer neuen Prüfung fragt Examance einmal, ob Sie sie teilen möchten (siehe [Eine Prüfung teilen](./sharing#share-exam)). Hier wählen Sie:

- **Jedes Mal fragen** (Standard): Die Frage erscheint einmal pro neuer Prüfung.
- **Immer teilen**: Neue Prüfungen werden ohne Nachfrage geteilt, mit derselben Bestätigung wie oben.
- **Nie teilen**: Es wird nicht gefragt; teilen können Sie weiterhin in der Prüfungsliste.

## Räume {#rooms}

*Unverschlüsselt mit Ihrem Konto gespeichert; enthält keine Schülerdaten.* Die Tischanordnungen Ihrer Klassenzimmer für die [Sitzpläne](participation.md#seating). Zu jedem Raum sehen Sie, wie viele Tische er hat und welche Kurse ihn verwenden. **Neuer Raum** legt einen an; **Bearbeiten** öffnet seine Tische, dort können Sie ihn auch löschen. Eine Änderung der Tische gilt in jedem Kurs, der den Raum verwendet, mit denselben Warnungen wie im Sitzplan-Editor.

## Sprache und Farbschema {#language}

*Wird in diesem Browser gespeichert.* Die Oberfläche gibt es auf Deutsch und Englisch; das Farbschema kann hell, dunkel oder **Wie System** sein. Beides lässt sich auch in der Navigationsleiste umschalten. Keines von beiden betrifft die gedruckte Prüfung, die immer auf Deutsch ist.

## Sitzungssperre {#session}

Die Sitzung **sperrt sich nach einer Zeit der Inaktivität selbst**; danach sind die Inhalte nur noch mit Ihrem Passwort (oder Passkey) erreichbar. Solange Ihre Anmeldung noch gilt (höchstens 7 Tage nach der letzten Anmeldung mit beiden Faktoren), begrüßt Sie die Anmeldeseite mit **Willkommen zurück** und braucht nur Passwort oder Passkey; auf einem Handy, das Examance schon einmal mit Passkey geöffnet hat, erscheint die Passkey-Abfrage von selbst. **Sitzung sperren** im Menü meldet Sie vollständig ab: Nutzen Sie es, wenn Sie einen geteilten Rechner verlassen; danach bleiben keine entschlüsselten Daten im Speicher. Dabei werden auch die Vorschläge in Eingabefeldern (Klasse, Thema, Fach und so weiter) gelöscht.

## KI-Agenten (MCP) {#agents}

Verbinden Sie einen KI-Agenten wie Claude Code mit Ihrem Konto: Connector herunterladen, Zugänge mit eigenen Berechtigungen erstellen und widerrufen. Einzelheiten: [KI-Agenten (MCP)](./agents).

## Daten löschen {#deletion}

- **Einzelne Schüler:innen** (Karte **Schüleridentitäten: Auskunft und Löschung**): Löschen Sie einen Schülerdatensatz, zum Beispiel bei einem Auskunfts- oder Löschersuchen nach DSGVO. Vor dem Löschen steht ein Auskunftsexport zur Verfügung; er enthält auch Zeitzuschlag, IDs, angekreuzte Antworten, Ergebnis-Links und den Versandstatus. Das Löschen beendet auch die Ergebnis-Links der Person und verwirft Änderungen an ihren Daten, die noch auf die Übertragung warten. Ist der Server nicht erreichbar, bleibt entweder alles bestehen und Sie wiederholen es, oder Examance meldet, dass die Löschung läuft, sobald die Verbindung steht. Änderungen, die ein anderes Gerät vor dem Löschen gemacht hat, werden beim Eintreffen damit verglichen; Änderungen an Sitzplätzen oder Teams warten auf diesem Gerät, bis Sie entscheiden. Die Statistik der Prüfung bleibt erhalten.
- **Sitzungsdaten bereinigen**: leert alles, was in diesem Browser zwischengespeichert ist, und meldet Sie ab.

Diese Löschungen sind endgültig und laufen nicht über den [Papierkorb](./trash).

### Ihre Kontodaten {#account-data}

**Meine Kontodaten herunterladen** speichert eine JSON-Datei mit Ihren Kontoangaben, Ihren Prüfungen samt der Angabe, welche Aufgaben sie enthalten (ohne Schülerdaten), Ihren eigenen Aufgaben mit vollständigem LaTeX-Text, den gemeldeten Layoutfehlern, Namen und Daten Ihrer Anmeldefaktoren, Sitzungen und KI-Zugänge (nie Schlüssel) und dem Protokoll Ihrer Aktionen. So sehen Sie diese Daten ein oder nehmen sie mit. Schülerdaten gehören nicht dazu: Nur Sie können sie nach dem Entsperren lesen, der Server nicht. Exportieren Sie sie pro Schüler:in unter [Daten löschen](#deletion).

### Konto löschen {#delete-account}

**Konto löschen** sendet Ihnen eine E-Mail mit einem Bestätigungslink; gelöscht wird erst, wenn Sie ihn öffnen und bestätigen. Dann wird alles entfernt, was zum Konto auf dem Server gespeichert ist (Prüfungen, Ergebnisse, Anmeldefaktoren), und der Browser, in dem Sie bestätigen, wird geleert. Andere Browser behalten ihre lokale Kopie, die ohne das Konto nicht mehr gelesen werden kann.

Mit **Meine Aufgaben auf dem Server behalten** bleiben Ihre Aufgaben ohne Ihren Namen auf dem Server, sodass sie später geteilt werden können. Administratorinnen und Administratoren können andere Konten mit derselben Option löschen.

## Updates und Wartung {#maintenance}

Vor einem Update oder einem Wartungsfenster erinnert Examance Sie zweimal (meist 5 Minuten und 1 Minute vorher), Ihre Arbeit zu speichern. Mit **Ich habe gespeichert** sieht die Administration, dass Sie bereit sind. Ab der zweiten Erinnerung sind neue Anmeldungen kurz pausiert. Wird die Wartung abgesagt, meldet Examance das ausdrücklich.

Lassen Sie den Tab während der Unterbrechung offen: Gespeichertes ist danach wie gewohnt da, und Änderungen, die in dieser Zeit nicht ankamen, werden automatisch gesendet.

Nach einem Update fasst ein Hinweis „Aktualisiert auf …“ die Änderungen zusammen.
