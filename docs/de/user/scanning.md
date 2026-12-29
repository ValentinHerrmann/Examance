---
editLink: false
---

# Scannen und Zuordnen

Nach der Prüfung wird der ganze Stapel beschriebener Bögen zu einem PDF. Examance trennt es anhand der QR-Codes in eine Abgabe pro Schüler:in, verschlüsselt jede Seite in Ihrem Browser und erkennt die angekreuzten Kästchen der Multiple-Choice-Fragen.

## Den Stapel scannen {#scan}

- Scannen Sie den **ganzen Stapel am Schulkopierer in ein einziges PDF**. Mehrere PDFs funktionieren ebenfalls; Sie können sie zusammen oder nacheinander hochladen.
- Scannen Sie **beidseitig**.
- Mit [Seitencodes](./exams#multi-sheet) spielt die Reihenfolge keine Rolle: Examance sortiert die Seiten nach ihrem Seitencode, und die Codes sagen ihm, welche Seite zu wem gehört. Seitencodes sind ab 200 ppi zuverlässig lesbar; 300 ppi ist besser.
- Ältere Prüfungen ohne Seitencodes tragen den Code nur auf dem Deckblatt. Dort müssen die Seiten jeder Person zusammenbleiben, in der richtigen Reihenfolge, das Deckblatt zuerst.
- **Broschüren** lassen sich auf zwei Arten scannen: entlang der Falz aufschneiden (an beliebiger Stelle im grauen Band neben der Falz, siehe [Schnittzone bei Broschüren](./exams#multi-sheet-print)) und die A4-Blätter scannen, oder die aufgeklappten A3-Blätter scannen. Examance teilt jedes A3-Blatt in seine Seiten und hängt den originalen A3-Scan an den Scan der Person (er wandert mit den korrigierten PDFs mit).
- Keine gescannte Seite geht verloren. Doppelt gescannte Seiten oder Seiten ohne lesbaren Seitencode kommen hinter die Prüfungsseiten, ebenso eine Seite, deren Code eine höhere Seitenzahl nennt, als Seitencodes gedruckt werden (über 40); ein Hinweis führt dann zu **Seiten ordnen**. Mit Seitencodes kommen Seiten einer Person mit vorhandenem Scan zu diesem Scan: Eine fehlende Seite ersetzt ihren Platzhalter und wird gelesen, eine Seite, die der Scan noch nicht hatte, wird angehängt und gelesen, und eine Seite, die er schon enthält, kommt ans Ende, ohne dass ihre Multiple-Choice-Antworten gelesen werden; Geprüftes bleibt also, wie es ist. Von Ihnen geprüfte oder von Hand gesetzte Antworten werden nie überschrieben. Ein Hinweis nennt doppelte Seiten: War der Aufkleber einer zweiten Person unlesbar, teilen Sie den Scan dort und führen Sie für den neuen Teil die MC-Erkennung erneut aus (ein schon von Hand bewerteter Scan lässt sich nicht teilen; scannen Sie dann die Arbeit dieser Person mit lesbarem Aufkleber erneut). Ohne Seitencodes beginnt ein neuer Scan eine neue Abgabe; Seiten einer anderen Prüfung oder mit einer ID, die keine Person hat, werden zu einer nicht zugeordneten Abgabe. Eine Seite, die sich gar nicht lesen lässt, wird ebenfalls eine eigene nicht zugeordnete Abgabe; ein roter Hinweis nach dem Upload nennt sie und jede Datei, die sich nicht öffnen ließ. Wird die Sitzung während eines Uploads gesperrt oder fällt der QR-Leser aus, bricht der Upload vor dem Speichern ab; laden Sie die Dateien dann erneut hoch.
- Für eine fehlende Seite gibt es eine Platzhalterseite „Seite n fehlt / Page n missing“ und nach dem Hochladen eine Warnung. Wird die Seite später gescannt, ersetzt sie den Platzhalter automatisch.
- **Schief gescannte Seiten** werden unverändert gespeichert. Examance liest die Schräglage an den vier Eckmarken ab (auch auf Zusatzblättern) und nennt nach dem Hochladen jeden Scan mit einer Seite, die 1° oder mehr schief liegt. **Prüfen und ausrichten** zeigt jede solche Seite wie gescannt neben einer gerade ausgerichteten Vorschau; gedreht werden nur die Seiten, die angehakt bleiben (der gescannte Inhalt selbst bleibt unverändert). Bietet der Kopierer „automatisch gerade ausrichten“ (Auto-Deskew), können Sie es ausschalten: Eine Seite mit etwas Aufgeklebtem kann es täuschen.
- **Ein neu gedruckter, aufgeklebter Teil** (etwa wenn ein:e Schüler:in eine Aufgabe neu braucht): Schneiden Sie seine Eckmarken und QR-Codes nach Möglichkeit ab oder kleben Sie ihn auf ein [Zusatzblatt](./exams#extra-paper). Examance wählt die vier Marken, die die Seite bilden, sodass ein paar zusätzliche Marken es nicht mehr durcheinanderbringen; weniger ist aber sicherer.

![Synthetisch gescannte Prüfungsseite](../../screenshots/pitch/17-scanned-sheet.jpg)

![Prüfen und ausrichten: die Seite wie gescannt neben der ausgerichteten Vorschau](../../screenshots/pitch/43-scan-tilt.jpg)

## Die Scans einlesen {#import}

Im Schritt **Scans** der Prüfung liest **Scan-Dateien auswählen (nur PDF)** in der Seitenkopfzeile die Dateien ein; Sie können PDFs auch an beliebiger Stelle der Seite ablegen. Examance

1. liest den QR-Aufkleber auf dem Deckblatt und ordnet die Seiten dieser Person zu,
2. fasst die Seiten je Schüler:in zu einer Abgabe („Bogen“) zusammen,
3. **verschlüsselt jede Seite im Browser**, bevor sie gespeichert wird.

Im Hybrid-Modus verlassen die Scans Ihr Gerät nie; im Modus „Alles auf dem Server“ erreichen sie den Server nur als Chiffrat. (Die einzige optionale Ausnahme sind anonymisierte Bildausschnitte einzelner Kästchen, wenn Sie [MC-Erkennung verbessern](./settings#donation) eingeschaltet haben.)

Angaben zum Gerät (CPU-Kerne, Arbeitsspeicher, WASM) stehen hinter dem ⓘ **Leistung dieses Geräts**. Als Zeile erscheinen sie nur, wenn das Gerät die Verarbeitung bremst.

Die Liste darunter zeigt jede eingelesene Abgabe. Jede Zeile hat **Vorschau**, **Korrigieren** und das Download-Symbol (PDF-Export); im Menü ⋯ liegen **Seiten ordnen**, **Seiten gerade ausrichten** (dieselbe Prüfung wie nach dem Hochladen: schiefe Seiten mit gerade ausgerichteter Vorschau, gedreht werden nur angehakte; nicht mehr verfügbar, sobald Sie den Scan von Hand korrigiert haben, und die MC-Antworten werden neu gelesen), **Wie gescannt wiederherstellen** (macht ein Ausrichten rückgängig: jede gerade ausgerichtete Seite des Scans wird wieder so gespeichert, wie sie gescannt wurde, die MC-Antworten werden neu gelesen; nicht mehr verfügbar, sobald Sie den Scan von Hand korrigiert haben), **Aufteilen** (ein versehentlich zusammengeführter Bogen; erkannte MC-Antworten der abgetrennten Seiten wandern mit, ein schon von Hand korrigierter Scan lässt sich nicht aufteilen), **Zusammenführen / zuordnen** (siehe [Wenn die Zuordnung nicht klappt](#assignment)), **Bewertung löschen** und **Löschen**. Solange ein Upload gespeichert wird, sind diese Aktionen gesperrt, damit der Upload sie nicht überschreibt; wer die Seite während eines Uploads verlässt, wird vorher gefragt, weil der Upload dann abbricht. Korrigieren Sie einen Scan in einem anderen Tab, während eine dieser Aktionen läuft, bricht die Aktion ab, statt Ihre Korrektur zu überschreiben. Auf dem Handy zeigt die Liste **Vorschau** und **Korrigieren** als Symbole und blendet die Spalten Schüler-ID und Datum aus.

Ein Scan mit schiefen Seiten zeigt neben seinem Code ein **Zuschneiden-Drehen-Symbol** mit der Zahl der schiefen Seiten; ein Klick darauf öffnet die Prüfung für diesen Scan. **Alle schiefen Seiten ausrichten** über der Liste öffnet dieselbe Prüfung für alle Scans auf einmal: Sie misst auch Scans, die vor diesem Hinweis hochgeladen wurden, nennt schon von Hand korrigierte Scans als übersprungen und zeigt jede schiefe Seite mit ihrer Vorschau. Beim Anwenden werden die angehakten Seiten gedreht; jeder geprüfte Scan gilt als erledigt und verliert seinen Hinweis, auch wenn Sie eine Seite nicht angehakt haben.

**Seiten ordnen** hilft, wenn der Seitencode einer Seite nicht gelesen wurde: Sie steht dann nach den Prüfungsseiten, und ein Platzhalter „Seite fehlt“ hält ihren Platz. Der Dialog zeigt die Prüfungsseiten der Reihe nach (eine fehlende als leere Kachel) und darunter die nicht zugeordneten Seiten. Tippen Sie eine gescannte Seite an und dann den Platz, an den sie gehört: Ein Platzhalter dort verschwindet, eine Seite dort tauscht den Platz (oder kommt zu den nicht zugeordneten Seiten). **Übernehmen** speichert die neue Reihenfolge und liest die MC-Antworten neu; geprüfte oder von Hand gesetzte Antworten bleiben, wie sie sind. Keine Seite geht verloren. Wie **Aufteilen** steht es nicht mehr zur Verfügung, sobald Sie den Scan von Hand korrigiert haben. Nach einem Upload führt der Hinweis zu fehlenden Seiten direkt zu diesem Dialog. Wurde der Seitencode einer Rückseite nicht gelesen, kommt die Seite gleich hinter ihre Vorderseite, und ein Hinweis bittet Sie, das zu prüfen.

Nach jedem Upload lädt **Scanbericht (CSV)** unter den Hinweisen eine Zeile pro gescannter Seite herunter: was auf ihr gelesen wurde, in welchen Scan sie kam und an welche Stelle. Er enthält Namen und bleibt in Ihrem Browser; so sehen Sie am schnellsten, warum eine Seite dort gelandet ist.

![Scan-Import](../../screenshots/pitch/05-scan-import.jpg)

## Pseudonyme statt Namen {#pseudonyms}

Der QR-Aufkleber verweist auf ein **Pseudonym**, nicht auf einen Namen. Die Verknüpfung zwischen Person und Abgabe wird getrennt und verschlüsselt gespeichert und erst nach der Korrektur verwendet (für die Notenliste und den Export). Das macht die [anonyme Korrektur](./grading#blind) möglich.

## Wenn die Zuordnung nicht klappt {#assignment}

Die Seiten einer Person landen immer in einem Scan, egal in welcher Reihenfolge sie hochgeladen werden: Eine Seite, deren Code nur die Schüler-ID nennt, findet ihre Person über den Aufkleber auf einer anderen Seite desselben Uploads, auch wenn die Klassenliste leer ist (etwa nach einem ZIP-Import).

Seiten, die trotzdem keiner Person zugeordnet werden können, stehen über der Liste unter **Nicht zugeordnete Abgaben** (eine ID, die keine Person und kein Aufkleber trägt, erscheint als `ID-<Nummer>`). Der QR-Code klebt entweder als Aufkleber im Feld **QR Code** oder ist dort aufgedruckt, siehe [QR-Aufkleber](./students#qr-stickers) und [aufgedruckte Exemplare](./students#printed-copies). **Schüler:in zuordnen** öffnet **Zusammenführen / zuordnen**, das auch im Menü ⋯ jeder Zeile steht:

- Wählen Sie den Scan, zu dem diese Seiten gehören: Sie füllen dessen Platzhalter „Seite fehlt“, alle übrigen Seiten kommen hinter seine Seiten, und erkannte MC-Antworten wandern mit. Seiten und Bewertung des anderen Scans bleiben, wo sie sind. Ein schon von Hand korrigierter Scan lässt sich nicht in einen anderen verschieben; führen Sie dann den anderen Scan in ihn zusammen.
- Oder wählen Sie eine:n Schüler:in ohne Scan: Die Abgabe wechselt einfach zu dieser Person.

Bei einem Scan `ID-<Nummer>` wird die Person mit dieser ID vorgeschlagen. Der eingefügte Scan kommt in den Papierkorb.

Typische Ursachen sind ein vergessener Aufkleber, eine geknickte oder gefaltete Ecke, ein von Handschrift verdeckter Code oder eine skaliert gedruckte Seite.

![Zusammenführen / zuordnen: eine Seite ohne Aufkleber kommt zum Scan der Person](../../screenshots/pitch/42-scan-merge.jpg)

## MC-Erkennungen prüfen {#mc-verification}

Angekreuzte Kästchen werden beim Einlesen automatisch erkannt, auch zurückgenommene Kreuze (ein ganz ausgemaltes Kästchen) und wieder gewählte Kästchen (ein Kreuz links neben einem ausgemalten Kästchen); die Prüfungsoption [Wie man ein Kreuz korrigiert](./exams#mc-hint) druckt diese Regeln zu jeder Ankreuzaufgabe. Der Schritt **Digitale Korrektur**, Reiter **MC prüfen**, listet jede Erkennung in drei Warteschlangen auf (die [Punkte eines KI-Agenten](./agents#suggestions) prüfen Sie im Reiter **Nach Aufgaben** daneben):

- **a) Fehlgeschlagene Erkennungen**: Die Seite konnte nicht ausgerichtet werden; kreuzen Sie die markierten Optionen in der Einzelansicht von Hand an.
- **b) Unsichere / mehrdeutige Erkennungen**: Bitte sehen Sie sich jede davon an.
- **c) Alle übrigen Erkennungen**: sichere. Ob Sie sie ansehen, entscheiden Sie (eine Stichproben-Schaltfläche hilft).

Oben auf der Seite zeigen drei Balken, wie viele nicht erkannte, unsichere und sichere Erkennungen Sie geprüft haben; ein Balken wird grün, sobald in seiner Liste nichts mehr offen ist. Das Öffnen der Seite hakt nichts ab. Im **Stand der MC-Prüfung** wählen Sie, wie Sie die sicheren Erkennungen prüfen: **Alle einzeln ansehen**, **Stichproben** (5–30 %; **Stichprobe prüfen** öffnet eine zufällige ungeprüfte) oder **Nicht prüfen, der Erkennung vertrauen**. Das Zeichen des Schritts wird zum Haken, sobald nichts Unsicheres mehr offen ist und so viele sichere angesehen sind, wie die Wahl verlangt. **Alle sicheren als geprüft markieren** bestätigt alle noch ungeprüften sicheren Erkennungen auf einmal, ohne Punkte zu ändern; **Rückgängig** nimmt genau diese Sammel-Markierung zurück, einzeln geprüfte bleiben geprüft.

Öffnen Sie einen Eintrag, sehen Sie den Ausschnitt der Frage auf dem Scan, die Antwortoptionen wie gedruckt und die erkannten Markierungen. Bestätigen Sie die Erkennung oder schalten Sie Kästchen um, um sie zu korrigieren. Jede bestätigte oder korrigierte Frage gilt als **geprüft**. MC-Punkte ändern Sie nur hier: Die Korrekturansicht zeigt sie schreibgeschützt mit einem Link **MC prüfen** zu diesem Eintrag.

- Beim Bestätigen bleibt die gespeicherte Punktzahl erhalten, auch eine von Hand eingetragene; erst das Umschalten eines Kästchens berechnet sie neu. Weicht die gespeicherte Punktzahl vom Lösungsschlüssel ab, bietet die Karte **Schlüssel-Punkte übernehmen** an.
- Die Ansicht bewertet mit dem **aktuellen** Lösungsschlüssel der Aufgabe. Passt die Zahl der Kästchen auf dem Scan nicht mehr zur Aufgabe (weil sie nach dem Druck geändert wurde), weist die Ansicht darauf hin und bewertet die Frage nicht; tippen Sie die Punkte dann in der Korrekturansicht ein (ihr Punktefeld bleibt in diesem Fall bearbeitbar).
- Ein Tipp auf den Scan-Ausschnitt vergrößert ihn zum Zoomen und Verschieben. Auf dem Handy lässt sich der Ausschnitt seitlich wischen, und eine Leiste am unteren Rand hält die Antwortkästchen (A, B, C …), **Als korrekt bestätigen** sowie Zurück und Weiter immer in Reichweite.
- **Stichprobe prüfen** öffnet eine zufällige sichere Erkennung, die noch niemand geprüft hat, sodass Sie auch unauffällige Fragen kontrollieren können.

![MC-Prüfung](../../screenshots/pitch/07-mc-review.jpg)

Neben den Erkennungseinstellungen steht unter **Antwortbogen-Layout**, mit welchem Layout die Antworten gelesen wurden: dem [beim Drucken gemerkten](./exams#pinned-layout) (mit Datum) oder dem aktuellen. Jede einzelne Antwort zeigt es auch oben in der Prüfansicht.

### Unsichere Markierungen {#unsure}

Neben dem Füllgrad eines Kästchens betrachtet die Erkennung auch die **Form** einer Markierung:

- Ein gleichmäßig ausgefülltes Kästchen gilt als **zurückgenommen** (die übliche Art, ein Kreuz zu streichen);
- eine Markierung, die weit über das Kästchen hinausreicht, oder eine sehr blasse wird als **unsicher** gekennzeichnet. Der Grund steht neben der Option.

Bis zur Prüfung zählt ein unsicheres Kästchen vorläufig als das Ergebnis, dem seine Messwerte näher liegen, angekreuzt oder nicht angekreuzt; die Ansicht zeigt dazu „Vorläufig als angekreuzt / nicht angekreuzt gewertet“. Unsichere Kästchen behalten ihren gelben Rahmen, bis die Frage geprüft ist.

![Ankreuzaufgaben auf einem gescannten Bogen: Korrekturzeile, ein zurückgenommenes und ein neu gesetztes Kreuz](../../screenshots/pitch/18-scanned-sheet-mc.jpg)

## Erkennung erneut ausführen {#rerun}

**MC-Erkennung erneut ausführen** wertet alle Scans mit den aktuellen Einstellungen neu aus:

- **Nicht geprüfte** Fragen übernehmen das neue Ergebnis;
- **geprüfte** Fragen behalten Ihre Antwort und Punktzahl; nur ihre Erkennung wird zum Vergleich neu berechnet;
- von Hand eingetragene Punktzahlen bleiben unberührt.

Ein Dialog zeigt zuerst, was sich ändert und ob die Einstellungen vom letzten Lauf abweichen. **Manuelle Verifikation zurücksetzen** bewirkt das Gegenteil: Jede Frage geht auf ihre ursprüngliche Erkennung zurück, und alle Bestätigungen und Korrekturen gehen verloren.

## Erkennungsverfahren und Einstellungen {#detection-methods}

Unter **Einstellungen → Korrektur und Scans → MC-Erkennung (OMR) feinjustieren** wählen Sie das Verfahren:

- **v4** (Standard) analysiert die Strichform;
- **v2** (älter) misst den Füllgrad; seine Formanalyse lässt sich abschalten.

Das jeweils andere Verfahren läuft immer mit. Der Bereich **Erkennungseinstellungen** der Prüfansicht (aufklappen mit **Alle Einstellungen anzeigen**, wieder einklappen mit **Nur geänderte Einstellungen anzeigen**) zeigt, wie viele Ihrer geprüften Kästchen jedes Verfahren richtig erkannt hätte, und vergleicht die Einstellungen des letzten Laufs mit denen, die ein erneuter Lauf verwenden würde. Wie Sie die Schwellenwerte feinjustieren: [MC-Erkennung feinjustieren](./settings#mc-detection).
