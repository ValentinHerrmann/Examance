---
editLink: false
---

# QR-Aufkleber und Ergebnisse für Schüler:innen

Zwei Dinge gehören hier zusammen: **QR-Codes**, als Aufkleber, die Schüler:innen auf ihren Prüfungsbogen kleben, oder direkt aufgedruckt, damit Examance weiß, wessen Arbeit es ist, und **persönliche Links**, über die jede:r Schüler:in später die korrigierte Prüfung herunterlädt. Die QR-Codes erstellen Sie im Schritt **Drucken**, die Links unter **Einsicht → An Schüler:innen senden**. Die Schüler:innen selbst, mit Mebis- bzw. Artemis-ID und E-Mail-Adresse, pflegen Sie an einer Stelle: auf der Seite **Schüler:innen** der Prüfung.

## Schülerdaten {#student-data}

**Schüler:innen** (Schritt 3 in der Seitenleiste der Prüfung) enthält die Klassenliste der Prüfung: Namen, Mebis- bzw. Artemis-ID und E-Mail-Adresse. Alles andere liest nur daraus: die QR-Aufkleber, die bedruckten Prüfungsexemplare und das Teilen der Ergebnisse per E-Mail, Artemis oder Mebis.

- **Die Klasse kommt aus einem Kurs.** Oben auf der Seite steht der [Kurs](courses.md#exams) der Prüfung mit **Schüler:innen aus dem Kurs übernehmen** bzw. **Mit Kurs abgleichen**. Hat die Prüfung noch keinen Kurs, wählen Sie dort einen oder legen mit **Neuer Kurs** einen an; Examance verknüpft die Prüfung, füllt Fach, Jahrgangsstufe und Klasse aus und bietet die Übernahme an. Ist die Liste der Prüfung leer, stehen dort auch **Kurs wählen** (bzw. **Schüler:innen aus dem Kurs übernehmen**) und **Schüler:in hinzufügen**. Die Klassenliste (Mebis-Datei, eingefügte Liste oder Artemis-Kurs) importieren Sie auf der Kursseite. Daneben stehen die Werkzeuge der Prüfung: **Timer**, **Versionen zuweisen** und **Nachtermin anlegen**.
- **Schüler:in hinzufügen** (rechts über der Tabelle) legt eine einzelne Person nur für diese Prüfung an, auch ohne Kurs, etwa für einen gemeinsamen Nachtermin mit Schüler:innen aus verschiedenen Kursen; sie bekommt einen QR-Code und einen persönlichen Schlüssel. Ganze Klassen kommen immer aus einem Kurs.
- Was Sie hier bei Schüler:innen aus dem Kurs ändern, gilt nur für diese Prüfung und bleibt beim nächsten Abgleich erhalten (Hinweis *nur diese Prüfung*); das ↺ neben einem geänderten Wert übernimmt wieder den Wert aus dem Kurs.
- Mit **Bearbeiten** korrigieren Sie in einer Zeile Namen oder E-Mail-Adresse. Derselbe Dialog bearbeitet auch mehrere auf einmal: Kreuzen Sie die Zeilen an (das Kästchen links in der Leiste wählt alle) und wählen Sie in der Leiste über der Tabelle **Bearbeiten** (ihre Schaltflächen sind ausgegraut, bis die Auswahl passt, der Grund steht darunter); Name, Schülernummer, Mebis-ID, Artemis-ID und E-Mail stehen dann in einer Tabelle. Examance nennt vorher mögliche Folgen (etwa ein:e umbenannte:r Schüler:in mit schon eingescannter Arbeit, eine geänderte ID, eine entfernte Adresse, eine doppelt vergebene ID); mit **Trotzdem speichern** speichern Sie trotzdem.
- **Mögliche doppelte Einträge.** Steht eine Person zweimal in der Liste (etwa Aufkleber ohne ID gedruckt, danach die Mebis- oder Artemis-Liste übernommen und dann eingescannt; oder ein Eintrag aus Mebis und einer aus Artemis), schlägt die Seite die Paare vor. **Zusammenführen** behält den Eintrag mit der eingescannten Arbeit, damit QR-Code und Schlüssel gültig bleiben, und übernimmt IDs und Adresse des anderen. Wo beide Einträge einen Wert haben, wählen Sie, welcher bleibt. Vor dem Zusammenführen zeigt Examance den entstehenden Eintrag und ob die Person dann über Mebis, Artemis und E-Mail erreichbar ist; zusammengeführt wird erst, wenn Sie **Ich habe das Ergebnis geprüft** ankreuzen. Sie können auch genau zwei Zeilen ankreuzen und **Zusammenführen** wählen. Der übernommene Eintrag kommt in den Papierkorb.
- **Löschen** sagt, was mitgeht: Ist die Arbeit eingescannt, werden Scan und alle Korrekturen mit gelöscht, und geteilte Links funktionieren nicht mehr. Das müssen Sie ausdrücklich bestätigen; alles landet im Papierkorb und lässt sich dort wiederherstellen.
- Schüler:innen ohne ID bekommen eine feste, aus dem Namen abgeleitete ID.
- **Reihenfolge und Nummern.** Jede Person hat eine Nummer in der Klassenliste (Spalte **#**). Sie steht vor dem Namen auf den QR-Aufklebern, den Schlüsselstreifen und -zetteln und in der Ecke der bedruckten Prüfungsexemplare (`07  Muster, Max`), damit Sie einen Stapel Arbeiten schnell sortieren können. Eine übernommene Liste behält die Reihenfolge ihrer Datei; später hinzugefügte Schüler:innen bekommen die nächste freie Nummer, sodass bereits gedruckte Aufkleber gültig bleiben. **Reihenfolge** über der Tabelle nummeriert die ganze Klasse nach Nachnamen oder nach Vornamen neu (für Systeme, die den Vornamen zuerst nennen); die Pfeile in einer Zeile verschieben eine Person nach oben oder unten. Vor dem Neunummerieren gedruckte Aufkleber behalten ihre alten Nummern.
- **Zeitzuschlag und Großdruck.** Siehe [Zeitzuschlag, Großdruck und Timer im Prüfungsraum](#special-needs).

Die Liste wird **verschlüsselt** bei der Prüfung gespeichert, wie die Ergebnisse (im Hybridmodus nur in diesem Browser). Beim Einscannen wird jede Seite über den QR-Code ihrer Person zugeordnet; Adresse und Name bleiben, wie eingetragen. Wird ein Scan gelöscht, bleibt die Person in der Liste.

![Schüler:innen einer Prüfung, aus dem Kurs übernommen](../../screenshots/pitch/25-exam-students.jpg)

## Zeitzuschlag, Großdruck und Timer im Prüfungsraum {#special-needs}

Manche Schüler:innen bekommen mehr Arbeitszeit oder brauchen größeres Papier. Beides stellen Sie pro Person im Dialog **Bearbeiten** auf der Seite Schüler:innen ein; es wird wie der Name verschlüsselt bei der Person gespeichert. Tragen Sie es einmal im [Kurs](courses.md#create) ein, gilt es für jede Prüfung, in die Sie die Schüler:innen übernehmen.

- **Arbeitszeit.** Tragen Sie die Arbeitszeit der Prüfung als ganze **Minuten** in ihren Angaben ein (Übersicht). Bei einer älteren Prüfung, deren Dauer als freier Text eingetragen war und sich nicht als Minuten lesen ließ (zum Beispiel *2 Schulstunden*), wird dieser Text weiter gedruckt, bis Sie die Minuten eintragen. Eine **Einlesezeit** (ganze Minuten, leer oder 0 für keine) tragen Sie im Feld daneben ein; sie gilt für alle und steht in der Kopfzeile: *14.08.2026 (45 Minuten + 5 Minuten Einlesezeit)*.
- **Zeitzuschlag.** Geben Sie eine Zahl ein und wählen Sie **%** oder **Min** (höchstens 1000 % oder 1440 Minuten). Ein Anteil wird von Arbeitszeit plus Einlesezeit genommen und auf halbe Minuten aufgerundet, damit niemand weniger bekommt als gewährt: 25 % von 30 Minuten sind 7,5 Minuten, mit 5 Minuten Einlesezeit 9 Minuten.
- **Auf dem Papier.** Gedruckt wird nur der Zuschlag, direkt hinter Name und Listennummer, überall wo der Name steht: auf QR-Aufklebern, Schlüsselstreifen und -zetteln und in der Ecke der personalisierten Exemplare, als `+10 Min` oder `+25 % (+7,5 Min)`. Die Ecke mit dem Namen wird vor der Korrektur abgeschnitten; auf der korrigierten Arbeit eines personalisierten Exemplars ist der Zuschlag also nicht zu sehen. Ändern Sie einen Zuschlag, gelten die Druckdateien als veraltet.
- **Großdruck (A3).** Setzen Sie bei der Person den Haken **Großdruck (A3)**. Beim Erstellen der [personalisierten Exemplare](#printed-copies) werden die Exemplare dieser Schüler:innen von A4 auf A3 vergrößert und sind im Schritt Drucken eine eigene Druckdatei, **Personalisierte Exemplare in Großdruck (A3)**, mit eigener Vorschau, eigenem Download und eigenem Haken „gedruckt“; die übrigen Exemplare enthalten sie nicht. Drucken Sie die A3-Datei beidseitig auf A3-Papier. A3-Exemplare sind immer lose Blätter, auch wenn der Rest der Klasse Hefte bekommt. Seitenumbrüche, Codes und Antwortfelder sind die des A4-Bogens, der Scan wird also wie jeder andere gelesen: Scannen Sie die A3-Blätter **hochkant**, zusammen mit den übrigen oder getrennt.
- **Timer im Prüfungsraum.** **Timer** (im Menü **⋯** der Übersicht der Prüfung und auf der Seite Schüler:innen) übergibt Klasse, Fach, Prüfung, Arbeitszeit, Einlesezeit und die Zuschläge an den [Examtimer](https://examtimer.valentin-herrmann.com/), der die verbleibende Zeit am Beamer zeigt. **Im Examtimer öffnen** öffnet ihn in einem neuen Tab; **Timer-Datei herunterladen** speichert eine Datei, die Sie dort importieren, etwa am Rechner im Klassenzimmer. Jeder Zuschlag erscheint einmal, in Minuten genau wie auf dem Papier (ein Anteil schon umgerechnet). Ein Fach, das der Examtimer nicht kennt, erscheint dort als *Sonstige*. Mehr als 20 verschiedene Zuschläge lassen sich nicht als Link öffnen; nehmen Sie dann die Datei. Namen bleiben weg; mit **Vornamen anzeigen** wird ein Zuschlag, den genau eine Person hat, mit deren Vornamen beschriftet, der dann im Examtimer sichtbar ist. Die Daten stecken im Link selbst und werden an keinen Server geschickt. Ihre eigene Examtimer-Adresse stellen Sie unter **Einstellungen → LaTeX und Druck → Examtimer** ein (gilt für diesen Browser).

![Export für den Examtimer mit der Arbeitszeit je Schüler:in](../../screenshots/pitch/26-examtimer.jpg)

## QR-Aufkleber {#qr-stickers}

Die gedruckte Prüfung hat auf dem Deckblatt ein leeres Feld mit der Beschriftung **QR Code**. Jede:r Schüler:in klebt dort einen QR-Namensaufkleber ein. Beim Scannen liest Examance den Aufkleber und ordnet die Seiten automatisch dieser Person zu, siehe [Scannen und Zuordnen](./scanning#import).

Die Karte **QR-Codes für Schüler:innen** im Schritt **Drucken** bereitet die Aufkleber vor. Mit **Aufkleberbogen** druckt sie einen A4-Bogen mit **5 × 7 Etiketten**:

1. Die Aufkleber entstehen für die Schüler:innen auf der Seite [Schüler:innen](#student-data); legen Sie sie zuerst dort an. Ein erneuter Druck ergibt dieselben Aufkleber.
2. Legen Sie die **Aufkleber pro Schüler:in** fest und wie viele Etiketten **schon benutzt** auf dem ersten Bogen sind, damit ein angebrochener Bogen nicht verschwendet wird.
3. Drucken Sie den Bogen mit 100 % (nicht „An Seite anpassen“) und schneiden Sie die Etiketten aus oder ziehen Sie sie ab.

Bei mehreren Blättern können Sie im Schritt **Drucken** ([Mehrere Blätter drucken](./exams#multi-sheet-print)) die **Aufkleber pro Schüler:in** wählen: einen für die ganze Prüfung (Deckblatt) oder einen pro Blatt; bei Broschüren einen für die ganze Prüfung, einen pro A3-Blatt oder einen pro A4-Blatt nach dem Schneiden. Aufkleber auf späteren Blättern kommen auf eine sehr hellgraue, unbeschriftete Stelle von 35 × 35 mm oben auf der Seite, auf der Seite abseits der Abschneide-Ecke, über die Kopfzeile. Der Bogen schlägt einen Aufkleber pro Stelle plus das Deckblatt vor.

Aufkleber anderer Programme im Format `Nachname, Vorname_ID` funktionieren ebenfalls. Von Hand oder aus nicht zugeordneten Seiten angelegte Schüler:innen haben keinen Aufkleber.

Alles wird in Ihrem Browser berechnet; kein externer Dienst zeichnet die Codes.

## QR-Codes direkt auf den Prüfungsexemplaren {#printed-copies}

Statt Aufklebern kann Examance den QR-Code jeder Person **direkt auf ihr eigenes Prüfungsexemplar** drucken. Mit **Direkt auf die Prüfungsexemplare drucken** auf derselben Karte erhalten Sie ein PDF mit einem Exemplar pro Schüler:in, in der Reihenfolge der Liste:

- Der QR-Code steht im QR-Feld auf dem Deckblatt, genau dort, wo sonst der Aufkleber hinkommt; das Scannen funktioniert also wie mit Aufklebern. Ersatzexemplare aus dem normalen Prüfungs-PDF behalten Beschriftung und Initialenfeld des Felds, sodass, wer ein neues Blatt braucht, stattdessen einen Aufkleber bekommt.
- Die **obere rechte Ecke von Seite 1** trägt jenseits einer gestrichelten Diagonale mit kleiner Schere **Name und persönlichen Schlüssel**. **Schneiden Sie die Ecke vor dem Austeilen** an der Linie ab. Den ganzen Stapel dürfen Sie auf einmal mit der Schneidemaschine schneiden. Die Person erkennt daran ihr Exemplar und behält die Ecke; mit dem Schlüssel öffnet sie später ihr [geteiltes Ergebnis](#share-results).
- Rund um die Linie ist freier Platz, ein ungenauer Schnitt trifft also weder den Namen noch die Prüfung.
- Schneiden Sie die Ecken **vor dem Einscannen** ab. Examance speichert jede Seite genau so, wie sie gescannt wurde, und deckt nichts ab: Bei einer nicht abgeschnittenen Ecke ist der Name beim Korrigieren und in Exporten zu sehen.

Die Option ist bei Prüfungen, die ohne Aufgabentexte importiert wurden, ausgegraut.

Jede Prüfung hält diese Ecke auf jeder Seite frei ([Layout](./exams#cut-corner)): auf ungeraden Seiten oben rechts, auf geraden oben links, also die Ecke, die ein Schnitt durch einen beidseitig oder als Broschüre gedruckten Stapel abtrennt. Im normalen Prüfungs-PDF bleibt sie leer und hellgrau.

**Drucken und Schneiden:** Drucken Sie die Exemplare **beidseitig mit Wenden an der langen Kante** oder als Broschüre. Jede Seite zeigt die gestrichelte Schnittlinie an ihrer äußeren Ecke, so dass Sie den ganzen Stapel auf einmal mit der Schneidemaschine entlang der Linie auf dem obersten Blatt schneiden können. Bei Prüfungen ohne Seitencodes bekommt ein Exemplar mit ungerader Seitenzahl eine leere Seite, sodass jedes Exemplar auf einem neuen Blatt beginnt. Mit [Seitencodes](./exams#multi-sheet) wird jedes Exemplar mit Füllseiten auf ganze Blätter (bei Broschüren auf gefaltete A3-Blätter) aufgefüllt; die Füllseiten gehören zur Prüfung und werden wie jede andere Seite gescannt. Jeder Seitencode enthält die ID der Person (nie den Namen), personalisierte Exemplare brauchen also keine zusätzlichen Aufkleber. Bei Broschüren können Sie im Schritt **Drucken** außerdem wählen, [wer die Seiten anordnet](./exams#multi-sheet-print). Drucken Sie in Originalgröße, ohne „An Seite anpassen“.

Vor den personalisierten Exemplaren warnt der Schritt **Drucken** vor Schüler:innen ohne ID: Nur ihr Deckblatt trägt den Code, ihre übrigen Seiten werden nach der Reihenfolge zugeordnet. Er sperrt die Exemplare, wenn zwei Schüler:innen dieselbe ID haben; beheben Sie das auf der Seite Schüler:innen ([mögliche doppelte Einträge](#student-data)).

## Persönliche Schlüssel {#personal-keys}

Unter **Was drucken?** wählen Sie eine von drei Möglichkeiten. Mit **Aufkleber mit persönlichem Schlüssel** (Voreinstellung) trägt der erste Aufkleber jeder Person über dem QR-Code einen **Streifen mit Name und Schlüssel**, abgetrennt durch eine gestrichelte Linie. Es wird kein zusätzliches Etikett verbraucht. **Schneiden Sie den Streifen ab und geben Sie ihn der Person, bevor der Aufkleber auf die Arbeit kommt**; sie bewahrt ihn auf. Der QR-Code darunter ordnet die Arbeit auch ohne Streifen zu. Der Schlüssel gehört zum Aufkleber und ist bei jedem erneuten Druck derselbe, es muss also nichts gespeichert werden.

Ein persönlicher Schlüssel wird nur gebraucht, wenn Sie Ergebnis-Links später damit schützen, siehe [Linkschutz](#link-protection). **Nur Aufkleber** druckt die QR-Codes ohne Schlüssel. Tragen Schüler:innen bereits einen Aufkleber (von einem früheren Bogen oder einem anderen Programm), wählen Sie **Nur Schlüsselzettel (auf normales Papier)**: Die Schlüssel der Schüler:innen der Prüfung werden als kleine Zettel auf **normales Papier** gedruckt, es werden keine Etiketten verbraucht.

## Korrigierte Prüfungen mit Schüler:innen teilen {#share-results}

Nach der Korrektur gibt **Einsicht → An Schüler:innen senden** jedem:jeder Schüler:in das korrigierte PDF, mit Ihren Anmerkungen, der Punktzahl und dem Namen in Rot oben auf jeder Seite. Es ist eine Seite mit vier nummerierten Schritten und einer Schaltfläche zum Senden, die unten sichtbar bleibt:

1. **Schüler:innen auswählen.** Vorausgewählt sind Schüler:innen mit einer Korrektur, denen noch keine Nachricht geschickt wurde oder die sie nicht erreicht hat. **Alle korrigierten** wählt alle aus, etwa um eine neue Fassung zu teilen.
2. **Weg wählen** (**Weg zu den Schüler:innen**):
   - **Zettel zum Austeilen**: ein PDF mit einem Zettel pro Person, auf dem ein QR-Code und der Link stehen.
   - **Per E-Mail**, siehe [Per E-Mail verschicken](#email).
   - **Über Artemis**, siehe [Mebis und Artemis](#artemis).
   - **Rückmeldedateien für Mebis (Download)**: eine ZIP-Datei mit der korrigierten Arbeit jeder Person als PDF zum Hochladen in der Mebis-Aufgabe, siehe [Mebis und Artemis](#lms).

   Ein Weg, der nicht verfügbar ist, wird ausgegraut und darunter begründet: Ihre Administration hat das Versenden für Ihr Konto nicht freigeschaltet, oder für E-Mail ist kein Mailserver eingerichtet.
   Die Einrichtung des Wegs (zum Beispiel der Artemis-Kurs) und die **Sprache der Nachricht** gehören zu diesem Schritt.
3. **Schutz und Optionen**: der Schutz der Links, siehe [unten](#link-protection), und die Gültigkeit („Gültig für“) von 7, 14, 30 oder 90 Tagen (standardmäßig 30). Optional **Musterlösung mitschicken** ankreuzen: Die Schüler:innen sehen dann auf derselben Seite auch die Musterlösung der Prüfung. Sie wird einmal für alle kompiliert. Bei Prüfungen, deren Aufgaben ohne Code importiert wurden, ist das nicht möglich. **Notenschlüssel zeigen** listet unter der Arbeit, ab wie vielen Punkten welche Note gilt (für die Version, die die Person geschrieben hat). **Klassenstatistik zeigen** ergänzt über die fertig korrigierten Arbeiten deren Zahl, den Punktedurchschnitt, den Notendurchschnitt und wie viele Arbeiten welche Note bekamen; Einzelergebnisse erscheinen nicht, in einer sehr kleinen Klasse können Schüler:innen aber trotzdem auf die Noten anderer schließen, entscheiden Sie also je Klasse. Sind weniger als fünf Arbeiten vollständig korrigiert, erscheint beim Ankreuzen ein Hinweis mit ihrer Zahl. Beides gibt es nur auf der Schülerseite, nicht beim Versand als PDF über Mebis oder Artemis. **Schlüssel drucken** aus diesem Schritt öffnet sich darüber und behält alle Auswahlen.
4. **Vorschau und Senden**: Prüfen Sie die Vorschau und senden Sie dann. Für Zettel bereitet **Teilen und Zettel erstellen** die korrigierten PDFs in Ihrem Browser vor, lädt sie verschlüsselt hoch und lädt das Zettel-PDF herunter. Drucken Sie es und schneiden Sie die Zettel auseinander.

Teilen Sie eine Person **erneut**, behält sie ihren Link, auch wenn Sie einen anderen Weg oder einen anderen Schutz wählen: Früher ausgegebene Zettel und Nachrichten funktionieren weiter, und der:die Schüler:in sieht die neue Fassung. Unter **Gültig für** ist **Bisherige Gültigkeit behalten** vorausgewählt; eine Anzahl Tage zählt ab heute. Ein Link ändert sich nur, wenn Sie ihn **widerrufen**; beim nächsten Teilen entsteht dann ein neuer. Teilen Sie einen Link mit Schlüssel oder Code erneut **ohne** Schutz, fragt Examance vorher nach: Wer eine frühere Nachricht erhalten hat (etwa der E-Mail-Anbieter oder Artemis), könnte das Ergebnis dann öffnen.

::: tip Hybrid-Modus
Liegen Ihre Ergebnisse nur in diesem Browser, ist das Teilen die einzige Ausnahme: Die korrigierten PDFs werden **verschlüsselt** auf den Server hochgeladen, damit die Schüler:innen sie abrufen können. Die Seite weist darauf hin. Nur wer den Link hat, kann sie öffnen.
:::

![Korrigierte Arbeiten mit den Schüler:innen teilen](../../screenshots/pitch/08c-share-results.jpg)

## Linkschutz {#link-protection}

Schon der Link schützt das PDF: Ohne ihn kann es niemand abrufen. Sie können einen zweiten Faktor hinzufügen, falls ein Link weitergegeben wird oder andere einen Zettel sehen.

| Schutz | Der:die Schüler:in braucht |
|---|---|
| **Nur der Link** | den Link oder den QR-Code auf dem Zettel |
| **Link und Schlüssel vom QR-Aufkleber** | den Link und den persönlichen Schlüssel von ihrem oder seinem Aufkleberbogen, siehe [Persönliche Schlüssel](#personal-keys) |
| **Link und Code auf eigenem Zettel** | den Link und einen achtstelligen Code (etwa `ABCD-EFGH`) auf einem Zettel, den Sie getrennt austeilen |

Der Code auf dem eigenen Zettel **ist der persönliche Schlüssel** der Person, derselbe wie beim QR-Aufkleber bzw. auf dem Prüfungsexemplar. Die Code-Zettel ersetzen also auch einen verlorenen Schlüssel. Nur wer keinen Aufkleber hat, bekommt einen neu erzeugten Code; teilen Sie erneut mit Code, bekommt diese Person einen neuen, und der frühere Code gilt nicht mehr.

Optionen, die nicht zu Ihrer Auswahl passen, sind ausgegraut, und die Seite nennt den Grund. Schüler:innen ohne QR-Aufkleber können zum Beispiel den Aufkleberschlüssel nicht verwenden; hier hilft **Schlüssel drucken**; es öffnet sich darüber und behält alle Auswahlen.

**Schlüssel in der Nachricht.** Bei E-Mail und Artemis können Sie **Schlüssel bzw. Code in die Nachricht schreiben** ankreuzen. Der Link öffnet sich dann ohne Zettel oder Aufkleber, was Schüler:innen hilft, die ihren Schlüssel verloren haben. Das ist weniger sicher: Wer die Nachricht lesen kann (Mailanbieter, Artemis, jemand mit Zugriff auf das Postfach), kann die Arbeit öffnen. Standardmäßig ist es aus.

**Sprache.** E-Mails und Artemis-Nachrichten an die Schüler:innen sind deutsch, außer Sie wählen unter **Sprache der Nachricht** (Schritt 2) Englisch.

## Per E-Mail verschicken {#email}

Jede:r Schüler:in bekommt eine E-Mail mit dem Link. Dafür brauchen die Schüler:innen der Prüfung eine E-Mail-Adresse:

- Tragen Sie sie auf der Seite [Schüler:innen](#student-data) ein: aus einer Mebis-Liste, einem Artemis-Kurs oder einer eingefügten Liste, oder einzeln mit **Bearbeiten**. Unter **Per E-Mail** zeigt die Seite **An Schüler:innen senden**, wie viele Schüler:innen eine Adresse haben, und verlinkt dorthin.
- Die Schülerliste auf der Seite **An Schüler:innen senden** zeigt die Mebis-/Artemis-ID und die E-Mail-Adresse jeder Person; ein leeres Feld heißt, dass keine bekannt ist.

Weil die E-Mail über den Examance-Server geht, darf ein per E-Mail verschickter Link die Arbeit nie allein öffnen: Es gibt nur **Schlüssel vom QR-Aufkleber** und **Code auf eigenem Zettel** (außer Sie schreiben den Schlüssel selbst in die Nachricht, siehe [Linkschutz](#link-protection)). Mit Codes werden am Ende die Code-Zettel heruntergeladen; teilen Sie sie im Unterricht aus.

Pro Tag können Sie **250 Ergebnis-E-Mails** verschicken (Ihre Installation kann eine andere Grenze festlegen); Antworten auf Einwände und [Bewertungsraster](./criterion-sheets) zählen mit. Examance verschickt E-Mails in Gruppen von bis zu 20; passt eine Gruppe nicht mehr in die Tagesgrenze, endet der Versand dort. Die Schüler:innen ab dieser Gruppe stehen unter **Zustellung** als **Noch nicht gesendet**; ihre Links bleiben gültig. Die Seite wählt dann genau diese Schüler:innen aus, auch wenn Sie sie am nächsten Tag wieder öffnen: Senden Sie erneut, und niemand bekommt die E-Mail doppelt. Das gilt auch, wenn der Versand aus einem anderen Grund endet, etwa weil die Verbindung abbricht. E-Mails, die der Mailserver nicht angenommen hat, zählen nicht.

Verwenden Sie **Code auf eigenem Zettel**, geben Sie diesen Schüler:innen die Zettel des zweiten Versands: Dabei werden neue Zettel heruntergeladen, und wer keinen QR-Aufkleber hat, bekommt einen neuen Code, der den früheren ersetzt.

## Mebis und Artemis {#lms}

Examance arbeitet mit Mebis und Artemis so zusammen wie DiRueLei. Über Mebis oder Artemis erreichbar ist ein:e Schüler:in nur mit einer Kennung dieser Plattform: aus der importierten Liste oder auf der Seite Schüler:innen eingetragen. Die Nummer auf einem QR-Aufkleber allein zählt nicht, weil sie nicht verrät, zu welcher Plattform sie gehört.

**Mebis** hat keine direkte Verbindung; Sie tauschen Dateien aus:

1. Laden Sie in der Mebis-Aufgabe die **Bewertungstabelle** herunter (oder exportieren Sie die Teilnehmerliste als CSV). Sie enthält die Mebis-Kennungen und E-Mail-Adressen der Schüler:innen.
2. Importieren Sie diese Datei auf der Seite des [Kurses](courses.md#create), übernehmen Sie die Schüler:innen in die Prüfung und drucken Sie die [QR-Aufkleber](#qr-stickers) oder Exemplare: Die Mebis-Kennung steckt dann in jedem Code.
3. Wählen Sie nach der Korrektur unter **Einsicht → An Schüler:innen senden** den Weg **Rückmeldedateien für Mebis (Download)**. Sie erhalten eine `…_mebis_feedback.zip`. Laden Sie sie in der Mebis-Aufgabe unter **Mehrere Feedbackdateien in einer ZIP-Datei hochladen** hoch. Jede:r Schüler:in sieht die eigene korrigierte Arbeit dann als Feedback.

Schüler:innen ohne Mebis-ID (weder aus der Klassenliste noch im QR-Aufkleber) werden übersprungen und nach dem Download in den Hinweisen genannt.

### Artemis {#artemis}

**Artemis** wird über den Examance-Server angebunden, der nur an freigegebene Artemis-Adressen weiterleitet (zum Beispiel `artemis.tum.de`):

- **Kurs-ID**: die Zahl in der Kurs-Adresse (`…/courses/123`).
- **Artemis-Token**: der Wert des Cookies `jwt` aus Ihrem angemeldeten Artemis (Entwicklerwerkzeuge des Browsers → Speicher → Cookies). Er wird nur für diesen Vorgang verwendet und nirgends gespeichert.

Damit können Sie **die Kursmitglieder auf der Seite [Schüler:innen](#student-data) laden** (jeder QR-Code trägt dann die Kennung des Artemis-Kontos) und später **Ergebnisse über Artemis verschicken**: Jede Person bekommt eine Direktnachricht von Ihnen, entweder

- mit dem **Link** (geschützt durch Aufkleber-Schlüssel oder Code wie bei E-Mail; die Arbeit bleibt verschlüsselt, läuft ab und lässt sich widerrufen), oder
- mit der **korrigierten Arbeit als PDF**: Dann geht das PDF unverschlüsselt an Artemis und bleibt dort gespeichert; Ablauf und Widerruf gelten dafür nicht, deshalb blendet die Seite **Gültig für** aus.

### Vorschau vor dem Versand {#delivery-preview}

Bevor etwas per E-Mail oder Artemis verschickt wird, zeigt eine **Vorschau** jede Person mit Empfänger (Adresse oder Artemis-Konto) und was sie bekommt, nennt übersprungene Schüler:innen mit Grund und sagt, welche Daten verwendet werden, wohin sie gehen und wo sie gespeichert sind. Erst nach Ihrer Bestätigung wird gesendet. Während des Versands zeigt die Seite den Fortschritt (zum Beispiel „20 von 25 E-Mails verschickt“) mit einem Balken; lassen Sie den Tab offen, bis alles fertig ist.

## Ist es angekommen? {#delivery-status}

Nach dem Versand per E-Mail oder Artemis zeigt die Seite **An Schüler:innen senden** je Schüler:in eine Spalte **Zustellung**:

| Status | Bedeutung |
|---|---|
| **Gesendet** | Der Mailserver oder Artemis hat die Nachricht angenommen. Es kam nichts zurück; dass die Person sie gelesen hat, ist damit nicht gesagt. |
| **Verzögert** | Der empfangende Mailserver versucht es noch. |
| **Nicht zugestellt** | Die E-Mail kam zurück, etwa weil die Adresse nicht existiert oder das Postfach voll ist. Fahren Sie über das Abzeichen, um den Code des Mailservers zu sehen. |
| **Noch nicht gesendet** | Der Versand endete vor dieser E-Mail, etwa an der Tagesgrenze. Senden Sie erneut, um fortzufahren. |
| **Unklar** | Bei der Übergabe der E-Mail kam keine eindeutige Antwort; sie kann angekommen sein. Die Seite wählt diese Schüler:innen nie von selbst aus: Fragen Sie nach, oder wählen Sie **Unklare auswählen** und senden Sie erneut. |
| **Fehlgeschlagen** | Die Nachricht wurde nicht verschickt. Fahren Sie über das Abzeichen, um den Grund zu sehen, etwa einen abgelaufenen Link. |
| **Link widerrufen** | Die Nachricht wurde verschickt, aber der Link darin funktioniert nicht mehr: Sie haben ihn widerrufen oder er ist abgelaufen. Senden Sie erneut, um einen neuen Link zu verschicken. |

Hat Ihre Installation ein eigenes Postfach für Ergebnis-Mails, werden sie von dort verschickt und bitten die Schüler:innen, nicht zu antworten, sondern sich auf anderem Weg an Sie zu wenden: Antworten erreichen Sie nicht.

Nach einem E-Mail-Versand wartet die Seite etwa 30 Sekunden und prüft, ob E-Mails zurückkommen. Sie können sie vorher verlassen: Später zurückkommende E-Mails werden an Ihre eigene Adresse weitergeleitet, und das Abzeichen des Schritts **Einsicht** zeigt dann rot, wie viele Schüler:innen nicht erreicht wurden. Zum erneuten Senden korrigieren Sie die Adresse oder Artemis-ID auf der [Schülerseite](#student-data), öffnen **Einsicht → An Schüler:innen senden**, wählen **Nicht erreichte auswählen** und senden.

Sagt die Seite, dass zurückkommende E-Mails nicht überwacht werden, hat Ihre Installation kein eigenes Postfach für Ergebnis-Mails: Dann heißt „Gesendet“ nur, dass der Mailserver die Nachricht angenommen hat.

## Was Schüler:innen sehen {#student-view}

Schüler:innen scannen den QR-Code oder geben den Link ein (eine Adresse, die mit `/result#` beginnt). Es öffnet sich eine Seite, die nach dem Schlüssel oder Code fragt, falls der Schutz einen braucht (Feld **Schlüssel**, dann **Öffnen**). Danach wird die korrigierte Arbeit, und falls mitgeschickt die Musterlösung, **im Browser angezeigt, nur zum Ansehen**: Es gibt keinen Download-Knopf. Das verhindert beiläufiges Herunterladen, aber nicht entschlossene Schüler:innen, die weiterhin Bildschirmfotos machen können. Ein falscher Schlüssel wird einfach als falsch gemeldet. Falls Sie sie gewählt haben, folgen unter der Arbeit der Notenschlüssel und die Klassenstatistik.

Eine Anmeldung oder ein Konto ist nicht nötig. Das PDF wird nur im Browser der Person entschlüsselt.

![Was ein:e Schüler:in hinter dem Ergebnis-Link sieht](../../screenshots/pitch/08d-student-result.jpg)

### Wenn ein Link nicht öffnet {#link-trouble}

Das gilt für Ergebnis-Links und für Links zur Gruppenanmeldung gleichermaßen.

- **Ein Link wurde unterwegs verändert** (manche Mail-Apps, Messenger und QR-Apps schreiben das `#` oder die Großbuchstaben um): Er repariert sich selbst, der:die Schüler:in landet auf der richtigen Seite, nicht auf einer Anmeldeseite.
- **Viele gleichzeitig** oder **schwache Verbindung**: Die Seite wartet und versucht es selbst erneut, danach bietet sie **Erneut versuchen** an. Eine Minute zu warten hilft meist.
- **„Nicht (mehr) verfügbar“**: Der Link ist abgelaufen oder wurde widerrufen. Schicken Sie ihn erneut.
- **„Die Seite konnte nicht geladen werden“**: **Neu laden** drücken, und wenn das nicht hilft, den Link in einem anderen Browser öffnen (zum Beispiel Chrome oder Safari statt der App, in der der Link ankam). Die kleine technische Angabe unten sagt Ihrer Administration, was schiefging; solche Fehler werden außerdem anonym an den Server gemeldet (ohne Link, Namen oder Adresse).

## Einsicht und Einwände {#grading-review}

Schüler:innen können über ihren Ergebnislink Einwände gegen die Bewertung einzelner Aufgaben erheben, und Sie antworten in der App.

- **Einschalten.** In Schritt 3 von **An Schüler:innen senden** **Einwände erlauben bis** ankreuzen und eine Frist wählen (voreingestellt 14 Tage; nie später als die Gültigkeit des Links). Standardmäßig ist es aus.
- **Was Schüler:innen sehen.** Unter der korrigierten Prüfung ein Feld je Aufgabe und Teilaufgabe (je 500 Zeichen). Sie können einen Einwand ändern oder zurückziehen, bis Sie ihn öffnen oder die Frist abläuft; danach ist er gesperrt.
- **Benachrichtigung.** Sie erhalten pro Einwand eine E-Mail mit Prüfungstitel und Link, nie mit Namen oder Text der Person, und ein Zähler an **Einsicht** in der Seitenleiste der Prüfung. Die E-Mail lässt sich unter [Einstellungen → Korrektur und Scans → Einsprüche](settings.md#review-mail) ausschalten.
- **Antworten.** Öffnen Sie die Abgabe auf der Korrekturseite: Die Punktezeile jeder beanstandeten Aufgabe trägt das Kennzeichen **Einspruch**. Das Öffnen der Abgabe sperrt den Einspruch für den:die Schüler:in. Das Kennzeichen oder die Schaltfläche **Bearbeiten** in der Fußzeile öffnet einen Dialog mit Einspruch, Punkten und Ihrer Antwort; passen Sie bei Bedarf die Punkte an, schreiben Sie Ihre Antwort und wählen Sie **Antwort senden**. Das speichert die Punkte, aktualisiert die korrigierte Prüfung unter **demselben Link** und zeigt Antwort und neue Punkte („Bewertung aktualisiert am ...“). Hat der:die Schüler:in eine E-Mail-Adresse, kommt auf Wunsch eine kurze Benachrichtigung per E-Mail. Lässt sich diese E-Mail nicht senden, etwa weil die [Tagesgrenze](#email) erreicht ist, steht das in der Fußzeile, und Sie können dort **E-Mail erneut senden** wählen, auch wenn Sie die Abgabe am nächsten Tag wieder öffnen. Ein Link, der ohne Schlüssel oder Code ausgegeben wurde, wird nie per E-Mail verschickt: Die Option ist dann ausgegraut.
- **Übersicht.** Der Reiter **Einsprüche** im Schritt **Einsicht** listet alle Einsprüche der Prüfung, gefiltert nach **Offen** (noch nicht beantwortet, auch aus ersetzten Links) und **Beantwortet**, mit dem ganzen Gespräch je Aufgabe und den Punkten vorher und nachher. Ein Einspruch gilt erst als beantwortet, wenn jede beanstandete Aufgabe eine Antwort oder geänderte Punkte hat; bis dahin steht er als **Teilweise beantwortet** unter **Offen** (auch im Kennzeichen und unter **An Schüler:innen senden**). Die Liste zeigt Pseudonyme; **Namen anzeigen** (oder das Auge in einer Zeile) blendet Namen ein, bis Sie die Seite verlassen. Das Lesen dort sperrt nichts: Erst **Zur Bewertung** öffnet den Einspruch und sperrt ihn für den:die Schüler:in.
- **Funktion später gesperrt?** Schaltet Ihre Administration Einsprüche ab, gelten schon verschickte Fristen weiter: Schüler:innen können bis dahin Einwände senden, und Sie sehen und beantworten sie wie gewohnt.
- **Andere Änderungen.** Punkteänderungen ohne Antwort werden nicht von selbst veröffentlicht: Nutzen Sie **Geteiltes Ergebnis aktualisieren** in der Zeile auf der Seite An Schüler:innen senden.
- **Ältere Links.** Links aus der Zeit vor dieser Funktion können keine Einwände tragen und nicht aktualisiert werden; teilen Sie das Ergebnis erneut (der alte Link funktioniert dann nicht mehr).
- **Erneut teilen oder widerrufen.** Ein noch nicht beantworteter Einwand geht nicht verloren: Bevor Sie erneut teilen (oder den Link widerrufen), wird der Einwand in der Bewertung gespeichert, beim erneuten Teilen bleibt er außerdem am Link der Person sichtbar, und der Dialog nennt die betroffenen Schüler:innen. Auf der Korrekturseite ist er mit „von einem ersetzten Link“ markiert, und Sie können ihn weiter beantworten; die Antwort wird gespeichert und in den aktuellen Link der Person übernommen. Lässt sich ein Einwand nicht lesen, bleibt dieser Link unverändert, und eine Warnung weist darauf hin.
- **Verlauf aufbewahren.** Der Verlauf wird bei den Ergebnissen der Prüfung gespeichert (dort, wo Ihre Ergebnisse liegen, je nach Speichermodus). Überall, wo Sie korrigierte PDFs herunterladen (Export-Dialog, ZIP-Liste und gemeinsame Druck-PDF auf der Seite **Export**, Download einer einzelnen Arbeit auf der Scan-Seite), erscheint **Einsicht drucken**, sobald es einen Einwand gibt; sonst steht dort eine kurze Zeile, dass es keinen gibt. Sie können beliebig kombinieren: **Kurz unter dem Punktefeld** (eine kleine rote Zeile „Einsicht: 3 -> 4 P.“; voreingestellt), **Randstreifen seitlich** oder **unten** (ein Streifen mit Einwand, Antwort und Punkten; der Scan wird nicht verdeckt; nur einer von beiden). Der angefügte Streifen ist grau, als Ergänzung beschriftet und durch eine gestrichelte Linie mit Schere vom gescannten Papier getrennt, sodass Sie ihn am Ausdruck abschneiden und das Original-Papier zurückerhalten, **Zusatzseite am Ende** und **Volltext als Anhang** (der vollständige Verlauf als Textdatei in der PDF, damit auch ein gekürzter Text nicht verloren geht). Ihre Auswahl merkt sich dieser Browser. In der gemeinsamen Druck-PDF ist kein Anhang möglich (ausgegraut; die ZIP-Datei enthält ihn). Die Kopie, die Schüler:innen über ihren Link sehen, nutzt dieselben Möglichkeiten (getrennt gemerkt), aber ohne Anhang, weil Schüler:innen die PDF nur ansehen.

![Ein:e Schüler:in erhebt über den Ergebnis-Link Einspruch gegen eine Aufgabe](../../screenshots/pitch/08g-student-objection.jpg)

![Einsprüche der Schüler:innen, nach Status gefiltert](../../screenshots/pitch/08e-objections.jpg)

## Links widerrufen und Ablauf {#revoke}

**Einsicht → An Schüler:innen senden** listet die **aktiven Links** auf. Mit dem Symbol in seiner Zeile widerrufen Sie einen Link, mit **Alle Links widerrufen** alle auf einmal; widerrufene Links funktionieren sofort nicht mehr, und ihre Daten werden gelöscht.

Links enden auch von selbst:

- wenn ihre Gültigkeit (7 bis 90 Tage) abgelaufen ist: abgelaufene Links werden gelöscht;
- wenn Sie die Prüfung oder den:die Schüler:in löschen;
- sie werden nie zusammen mit einer Prüfung aus dem [Papierkorb](./trash) wiederhergestellt.

## Datenschutz {#privacy}

- Das PDF wird **in Ihrem Browser verschlüsselt**, bevor es hochgeladen wird. Der Schlüssel steckt im Link, und der Teil nach dem `#` wird nie an den Server gesendet. Der Server speichert nur Chiffrat und kann kein Ergebnis lesen, auch keine Namen.
- Mit einem zweiten Faktor öffnet ein weitergegebener Link allein das PDF nicht.
- Schüler:innen melden sich nicht an; der Server erfährt nur, dass ein Link geöffnet wurde. Er begrenzt die Versuche pro Adresse und beantwortet jeden unbekannten, abgelaufenen oder widerrufenen Link gleich.
- Einwände und Ihre Antworten sind genauso verschlüsselt; der Server speichert nur Chiffrat und kann sie nicht lesen.
- Behandeln Sie einen Zettel wie die korrigierte Arbeit selbst: Geben Sie ihn dem:der Schüler:in persönlich.
- **E-Mail und Artemis**: Adresse oder Artemis-Kennung, Link und Artemis-Token laufen nur zum Zustellen über den Examance-Server; gespeichert oder protokolliert werden sie dort nicht. Nur die PDF-Option für Artemis verschickt ein lesbares Ergebnis, und die Vorschau sagt das.

Mehr zur Technik steht in der [Sicherheitsbeschreibung (Englisch)](../../data_flow_and_security).
