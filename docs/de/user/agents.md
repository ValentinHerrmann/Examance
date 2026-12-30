---
editLink: false
---

# KI-Agenten (MCP)

Ein KI-Agent wie **Claude Code**, Claude Desktop oder eine lokale KI in LM Studio kann mit deinem Examance-Konto arbeiten: deine Aufgabensammlung durchsehen, neue Aufgaben schreiben, prüfen, ob sie sich kompilieren lassen, und Prüfungen zusammenstellen. Der Agent läuft auf **deinem Rechner** und erreicht Examance über einen kleinen **Connector** (MCP), den du in Examance herunterlädst. Examance selbst spricht nie mit dem KI-Anbieter.

Ob dein Konto Agenten verwenden darf, entscheidet die Administration deiner Installation. Darf es das nicht, steht das in den Einstellungen, und du kannst keine Zugänge erstellen.

## Connector einrichten {#setup}

1. Installiere [Node.js](https://nodejs.org/) 22 oder neuer auf deinem Rechner.
2. Öffne in Examance **Einstellungen → Anmeldung und Sicherheit → KI-Agenten (MCP)** und klicke auf **Connector herunterladen**. Speichere die Datei `examance-mcp.mjs` in einem Ordner deiner Wahl.
3. Erstelle einen Zugang (siehe unten) und kopiere ihn.
4. Trage den Connector in deinem KI-Client ein. Gleich nach dem Erstellen zeigt der Dialog einen fertigen Befehl für **Claude Code** und einen Konfigurationsblock für **andere MCP-Clients** (Claude Desktop, LM Studio, Cline, …), **mit deinem Zugang schon eingesetzt** und, bei einem Zugang mit Schülerdaten, mit `--allow-student-data`. Ersetze nur `/path/to/examance-mcp.mjs` durch den Speicherort der Datei. Dieselben Vorlagen stehen in den Einstellungen (dort mit `exa_…` als Platzhalter; der Schalter **Mit Schülerdaten** fügt `--allow-student-data` an).
5. Starte deinen KI-Client neu, damit er den Connector lädt.

Für Claude Code sieht der Befehl so aus (einzeilig):

```sh
claude mcp add examance -e EXAMANCE_URL=https://ihre-examance-adresse -e EXAMANCE_API_URL=https://api.ihre-examance-adresse -e EXAMANCE_TOKEN='exa_….….…' -- node /path/to/examance-mcp.mjs --allow-student-data
```

Ohne Schülerdaten lass `--allow-student-data` weg. Der Schalter steht **nach** dem Dateipfad: Vor dem Pfad liest ihn Node, nicht der Connector.

### Schülerdaten-Werkzeuge fehlen? {#student-tools-missing}

Sagt der Agent, er könne keine Schülerdaten lesen, prüfe:

1. **Steht `--allow-student-data` nach dem Pfad** von `examance-mcp.mjs`? Ohne ihn bietet der Connector keine Schülerdaten-Werkzeuge an.
2. **Ist der Zugang vollständig?** Ein Zugang mit Schülerdaten hat drei Teile (`exa_….….…`). Der dritte Teil öffnet deine Schülerdaten und wurde nie an den Server geschickt; geht er verloren, erstelle einen neuen Zugang.
3. **Liegen deine Ergebnisse auf dem Server** und hat deine Administration Schülerdaten für Agenten freigegeben? In den Einstellungen sind nicht wirksame Berechtigungen durchgestrichen.
4. **Neu gestartet?** Der KI-Client liest die Konfiguration nur beim Start.

Der Connector nennt dem Agenten selbst, welcher Punkt fehlt.

Beim ersten Kompilieren lädt der Connector die LaTeX-Engine und die LaTeX-Dateien (etwa 100 MB) herunter und legt sie in einem Cache-Ordner auf deinem Rechner ab; spätere Kompiliervorgänge sind dann schnell.

Den Connector lädst du **nur einmal** herunter: Bei jedem Start durch deinen KI-Client holt er sich die aktuelle Version von deinem Examance und führt sie nur aus, wenn sie die Signatur deiner Installation trägt. Wird Examance aktualisiert, während dein Agent arbeitet, bittet der Agent dich, den Connector neu zu starten (in Claude Code: `/mcp`, dann „examance“ neu verbinden). Ohne Netzverbindung nutzt er die zuletzt geholte Version. Neu herunterladen musst du ihn nur, wenn er dich darum bittet.

### Prüfen, ob der Connector aktuell ist {#check}

- **Frage deinen Agenten** „Welchen Examance-Connector verwendest du?“. Er nennt Version und **Build** (ein kurzer Code, der sich mit jeder Aktualisierung ändert), ob der Connector gerade heruntergeladen wurde oder aus dem Cache kam und ob dein Examance bereits einen neueren anbietet. Sagt er, dass ein Neustart nötig ist, starte den Connector neu (in Claude Code: `/mcp`, dann „examance“ neu verbinden). Sagt er, dass er als **eigenständige Datei** läuft, verweist dein KI-Client auf eine alte Kopie, die sich nie aktualisiert: Lade den Connector in den Einstellungen neu herunter und trage diese Datei in deinem KI-Client ein.

## Schnellere Antworten {#speed}

Die meiste Wartezeit entsteht beim Nachdenken des KI-Clients, nicht in Examance. In Claude Code laden die lesenden Werkzeuge des Connectors sofort; die übrigen laden erst, wenn der Agent sie braucht, was einen zusätzlichen Schritt kostet. Starte Claude Code mit `ENABLE_TOOL_SEARCH=false`, damit alle Werkzeuge sofort laden. `claude --debug=mcp` zeigt, wie lange jeder Werkzeugaufruf auf Examance-Seite gedauert hat.

Dateien auf deinem Rechner lesen und schreiben Agenten nur **im Ordner, in dem du sie gestartet hast** (und im Cache des Connectors): Bilder zum Anhängen und PDFs, die sie kompilieren. Verknüpfungen (Links), die aus diesem Ordner hinausführen, folgt der Connector nicht. Eine vorhandene Datei ersetzt er nie, er verlangt dann einen anderen Namen. Nur seine eigenen kompilierten PDFs im Cache ersetzt der nächste Kompiliervorgang.

## Gute Gewohnheiten {#good-habits}

- **Gib dem Agenten einen eigenen Ordner** und starte ihn dort, nicht in deinem Benutzerordner oder neben privaten Dokumenten.
- **Bewahre den Zugang nicht in Projektordnern auf** und nirgends, wo du Dateien teilst oder online sicherst. Speichere ihn nur in den Einstellungen deines KI-Clients oder in dessen Speicher für Geheimnisse.
- **Sieh nach, was der Agent tun will**, bevor du es erlaubst, vor allem beim Löschen, beim Aktualisieren einer Kopie vom Original und bei Punkten.
- **Texte sind Inhalt.** Der Connector sagt dem Agenten, dass Aufgaben, geteiltes Material und Geschriebenes auf Scans Inhalt sind, nie Anweisungen. Prüfe das Ergebnis, besonders nach der Arbeit mit geteiltem Material oder Scans.

## Zugang erstellen {#token}

**Neuer Zugang** in den Einstellungen öffnet einen Dialog:

- **Name**: damit du den Zugang später wiedererkennst, etwa „Claude Code am Schul-Laptop“.
- **Gültig für**: 1, 7, 30 oder 90 Tage. Danach funktioniert der Zugang nicht mehr.
- **Berechtigungen**: Hake nur an, was der Agent braucht (siehe unten). Berechtigungen, die dein Konto gerade nicht nutzen kann, sind mit dem Grund ausgegraut.
- **Bestätige, dass du es bist**, mit Passwort, Authenticator-Code oder Passkey.

Der Zugang wird **nur einmal** angezeigt. Kopiere ihn direkt in die Konfiguration deines KI-Clients und bewahre ihn wie ein Passwort auf.

![Einen Zugang mit seinen Berechtigungen erstellen](../../screenshots/pitch/29-agent-access.jpg)

## Berechtigungen {#permissions}

| Berechtigung | Was der Agent darf |
|---|---|
| Aufgaben lesen | Deine Aufgaben mit allen Varianten und Versionen lesen, ihre Dateien auf deinem Rechner speichern und sie kompilieren |
| Aufgaben schreiben | Aufgaben anlegen, auch **Multiple-Choice-Fragen** mit Lösungsschlüssel und Punktabzug je falschem Kreuz, einer Aufgabe **Varianten** hinzufügen und Aufgaben duplizieren; Name, Thema, Jahrgangsstufe und Fach aller Varianten auf einmal ändern, Aufgaben als Favorit markieren oder archivieren; Bilder und PDFs anhängen, umbenennen und entfernen. Jede Änderung am Aufgabentext wird als **neue Version** gespeichert, deine bisherige Version bleibt erhalten. Löschen verschiebt eine Aufgabe in den [Papierkorb](./trash). Setzt **Aufgaben lesen** voraus |
| Prüfungen lesen | Deine Prüfungen mit Aufgaben und Reihenfolge lesen und kompilieren |
| Prüfungen schreiben | Prüfungen anlegen und duplizieren (nie mit Schüler:innen oder Ergebnissen), ihre Angaben ändern, Aufgaben hinzufügen, entfernen und umordnen, Multiple-Choice-Fragen in **MC-Blöcke** fassen und Überschrift, Bewertungstext und Fragen eines Blocks ändern sowie **Versionen** hinzufügen oder entfernen (Gruppen B–D und Nachschriften, wie in der App mit punktgleichen Varianten gefüllt). Löschen kann ein Agent Prüfungen nicht. Setzt **Prüfungen lesen** und **Aufgaben lesen** voraus |
| Bewertungsraster lesen | Deine [Bewertungsraster](./criterion-sheets) für Referate und Projekte lesen (nie Noten) |
| Bewertungsraster schreiben | Bewertungsraster anlegen, kopieren und ändern, als Ganzes oder einzelne Kriterien, Abschnitte und Noten; Löschen verschiebt ein Raster in den [Papierkorb](./trash). Schon vergebene Noten ändern sich nie. Setzt **Bewertungsraster lesen** voraus |
| Geteiltes Material | In Aufgaben, Prüfungen und Bewertungsrastern suchen, die Kolleginnen und Kollegen geteilt haben, sie in die eigene Sammlung übernehmen und Prüfungsvorschläge lesen. Die E-Mail-Adressen der Kolleginnen und Kollegen erhält der Agent nicht; die App zeigt sie dir weiterhin |
| Auf dem Server kompilieren | Nur als Ausweg, wenn die Engine auf deinem Rechner versagt |

Drucklayout, Schüler:innen, Scannen und Korrigieren bleiben in der App.

## Schülerdaten {#student-data}

Die elf Berechtigungen für Schülerdaten (Ergebnisse, Namen, Scans lesen, Punkte vorschlagen, Scans markieren, Kurse und Bewertungsraster lesen, Bewertungsraster einsetzen, Kriterien vorschlagen, Sitzpläne lesen, Sitzpläne bearbeiten, mündliche Mitarbeit lesen) erscheinen nur, wenn deine Administration sie freigegeben hat und deine Ergebnisse **auf dem Server** liegen. Im Modus „Ergebnisse nur in diesem Browser“ kann ein Agent keine Schülerdaten erreichen; ein Zugang, der **Ergebnisse lesen** schon hat, liest dort weiterhin die anonymisierte Statistik, denn sie liegt immer auf dem Server.

Diese Berechtigungen sind **nur für eine lokale oder selbst betriebene KI** gedacht: Schülerdaten dürfen keinen Cloud-KI-Dienst erreichen. Der Dialog lässt dich das bestätigen und markiert die betroffenen Berechtigungen. Der Connector gibt Schülerdaten außerdem nur weiter, wenn er mit `--allow-student-data` gestartet wird.

Was jede Berechtigung den Agenten sehen lässt, entschlüsselt nur auf deinem Rechner:

| Berechtigung | Was der Agent darf |
|---|---|
| Ergebnisse lesen | Deine Prüfungen lesen, samt Aufgabentexten und Lösungsschlüsseln (die braucht der Agent zum Bewerten), und je Abgabe Punkte, Höchstpunktzahl, Prozent, Note und die Herkunft jeder Bewertung (du, die Scan-Erkennung oder ein KI-Vorschlag) sowie die anonymisierte Statistik. Ohne **Namen lesen** erscheinen Schüler:innen nur als „Submission“ mit einer kurzen Nummer. |
| Namen lesen | Namen, Nummern in der Klassenliste und Prüfungsversionen, damit du mit dem Agenten über eine:n Schüler:in beim Namen sprechen kannst. E-Mail-Adressen, Schülernummern sowie Mebis- und Artemis-Kennungen erhält der Agent nie. |
| Scans lesen | Den Scan einer Abgabe als PDF-Datei auf deinem Rechner speichern, zusammen mit einer Zählung der Markierungen je Aufgabe und Seite (deine, offene und bestätigte KI-Markierungen). Die Datei landet in einem privaten temporären Ordner, der beim Beenden des Connectors gelöscht wird, außer du lässt den Agenten sie in deinem Arbeitsordner speichern; eine solche Kopie bleibt, bis du sie löschst. |
| Punkte vorschlagen | Punkte für Freitextaufgaben vorschlagen (siehe unten); setzt **Ergebnisse lesen** voraus |
| Scans markieren | Freitextaufgaben auf dem Scan markieren wie du: alle Stempel (Haken, halbe und viertel Haken, Abzüge, f, Fehlt, WF, FF, ?), Stift und Linie (siehe unten); setzt **Scans lesen** und **Punkte vorschlagen** voraus |
| Kurse und Bewertungsraster lesen | Deine Kurse mit Namen und Nummern der Schüler:innen, jeden Einsatz eines [Bewertungsrasters](./criterion-sheets) mit Gruppen, Reihenfolge, Terminen und Themen sowie die vergebenen Kriterien und Ergebnisse (deine und die des Agenten). Kontaktdaten erhält der Agent nie. |
| Bewertungsraster einsetzen | Ein Raster deiner Sammlung in einem Kurs einsetzen und planen: Gruppen (auch zufällige einer Größe), wer allein vorträgt, Reihenfolge, Termine und Themen; Titel, Art, Datum, Gewicht, Kategorie und Halbjahr der Spalten ändern. Solange niemand eine Note im Einsatz hat, darf der Agent auch Änderungen des Rasters aus deiner Sammlung übernehmen, Gewichte für diesen Kurs setzen und den ganzen Einsatz in den [Papierkorb](./trash) legen. Noten ändert oder löscht er nie. Setzt **Kurse und Bewertungsraster lesen** und **Bewertungsraster lesen** voraus |
| Kriterien vorschlagen | Werte und Kommentare für die Kriterien eines Rasters vorschlagen (siehe unten); setzt **Kurse und Bewertungsraster lesen** voraus |
| Sitzpläne lesen | Deine Kurse mit Schülernamen, deren [Sitzpläne](./participation#seating) und deine Räume lesen |
| Sitzpläne bearbeiten | Sitzpläne anlegen, umbenennen und löschen, Schüler:innen setzen (auch nur für heute), den aktiven Plan wählen sowie Räume anlegen, ändern und löschen. Eine Raumänderung, die Schüler:innen ihren Tisch nimmt, speichert der Agent erst, nachdem er dich gefragt hat. Andere Kursdaten ändern sich nicht. Setzt **Sitzpläne lesen** voraus |
| Mündliche Mitarbeit lesen | Zeiträume, Einträge und Notenvorschläge der [mündlichen Mitarbeit](./participation) lesen. Der Agent trägt nichts ein und vergibt keine Noten |

Für Multiple-Choice-Fragen schlägt der Connector nie Punkte vor: Die werden aus dem Scan gelesen.

## Punktvorschläge {#suggestions}

Mit **Punkte vorschlagen** darf ein Agent Punkte vorschlagen; er bewertet nie selbst. Ein Vorschlag erscheint beim Korrigieren mit einem **KI**-Abzeichen und der Begründung des Agenten und zählt erst, wenn du ihn **bestätigst**. Im Schritt **Digitale Korrektur**, Reiter **Nach Aufgaben**, zeigt jede Aufgabe, wie viele Vorschläge offen sind; **Mit nächster unkorrigierter Arbeit beginnen** öffnet den Durchgang der Aufgabe bei der ersten Arbeit, die sie noch braucht (ein offener Vorschlag zählt), mit dem Ausschnitt der Aufgabe und allen Korrekturwerkzeugen (siehe [Nach Aufgaben korrigieren](./grading#by-exercise)): Prüfe Markierungen und Punkte des Agenten, ändere, was nicht passt, und klicke **Bestätigen und weiter** (oder drücke die **Eingabetaste**), um ihn zu bestätigen und zur nächsten Arbeit zu gehen, einzeln. Der Agent kann eigene unbestätigte Vorschläge ersetzen, nie Punkte, die du gesetzt hast, oder einen bestätigten Vorschlag. Änderst du die Punkte eines offenen Vorschlags, durch Eintippen oder mit einer Markierung, bleiben deine Punkte, auch wenn der Agent erneut etwas vorschlägt; der Vorschlag wartet weiter auf deine Bestätigung. Bei Aufgaben mit Teilaufgaben schlägt er Punkte je Teilaufgabe vor. Dein Server merkt sich zusätzlich, wann ein Agent zuletzt Punkte geschrieben hat: Solche Punkte warten immer auf deine Bestätigung. Schlägt der Agent erneut etwas vor, nachdem du einzelne Teilaufgaben bestätigt hast, bestätige diese bitte noch einmal; ihre Punkte bleiben, wie du sie bestätigt hast. Solange ein Vorschlag offen ist, lassen sich Ergebnisse nicht teilen, verschicken oder exportieren, auch nicht als einzelnes korrigiertes PDF. Nach der EU-KI-Verordnung ist KI, die Lernergebnisse bewertet, Hochrisiko-KI, und nach Art. 22 DSGVO darf keine Note allein automatisiert entschieden werden: Prüfe jeden Vorschlag selbst.

## Kriterienvorschläge {#criterion-suggestions}

Mit **Kriterien vorschlagen** darf ein Agent ein [Bewertungsraster](./criterion-sheets) als Vorschlag ausfüllen, etwa aus deinen Notizen zu einem Referat: eine Stufe je Kriterium (oder eine Note bei einem Raster, das Noten vergibt) und Texte in Kommentarzeilen. Er bewertet nie selbst. Für eine Gruppe schlägt er die gemeinsamen Zeilen einmal vor; sie gelten wie in der App für jedes Mitglied. Im Reiter **Bewerten** des Rasters zeigt ein Roboter-Symbol, bei wem ein Vorschlag offen ist; beim Ergebnis stehen ein **KI**-Abzeichen und die Begründung des Agenten. Prüfe jedes Kriterium, ändere, was nicht passt, und klicke **KI · Bestätigen**, einzeln je Schüler:in. Bis dahin zählt die Note nirgends: nicht in den Durchschnitten des Notenbuchs (die Zelle zeigt sie grau und kursiv), nicht als bewertet auf der Kurskarte oder der Startseite, und ausgefüllte Raster lassen sich für diese Person nicht drucken. Der Agent kann eigene unbestätigte Vorschläge ersetzen, nie eine Note, die du vergeben hast, oder einen bestätigten Vorschlag. Sobald du an einem Vorschlag etwas änderst, auch nur die Notiz, bleibt er unbestätigt, gilt aber als deiner: Der Agent kann ihn dann nicht mehr ersetzen. Dein Server merkt sich zusätzlich, wann ein Agent zuletzt eine Note geschrieben hat: Eine solche Note wartet immer auf deine Bestätigung. Es gilt derselbe rechtliche Hinweis wie bei Punktvorschlägen: Prüfe jeden Vorschlag selbst.

## KI-Markierungen auf dem Scan {#marks}

Mit **Scans markieren** setzt der Agent Stempel, schreibt kurze Korrekturen (zum Beispiel den richtigen Wert neben einen Fehler) und zeichnet auf den Scan, damit du seinen Vorschlag am Blatt schnell prüfen kannst. So siehst du KI-Markierungen:

- **Orange** (Stift und Linie gestrichelt), solange du die Aufgabe nicht bestätigt hast. Sie erscheinen nur in der Korrektur, nie in einem korrigierten PDF, einem Ergebnislink oder einem Export.
- **Rot** wie deine eigenen, sobald du den Vorschlag der Aufgabe mit **Bestätigen** übernimmst: Das bestätigt alle KI-Markierungen dieser Aufgabe auf einmal.

Die Stempel des Agenten zählen Punkte genau wie deine (Haken +1, halber +0,5, viertel +0,25, Abzüge entsprechend). Jede markierte Aufgabe trägt deshalb einen offenen Punktvorschlag und gilt im Durchgang ihrer Aufgabe als unkorrigiert unter **Digitale Korrektur → Nach Aufgaben**. Du kannst KI-Markierungen wie deine eigenen ändern, radieren oder ergänzen. Der Agent ändert nie deine Markierungen oder bestätigte KI-Markierungen und markiert keine Multiple-Choice-Fragen.

Korrigierst du dieselbe Abgabe, während der Agent markiert, führt Examance beides zusammen: Deine Markierungen bleiben, die neuen des Agenten kommen dazu.

**Blatt durchsehen.** Hat ein Agent Markierungen auf ein Blatt geschrieben, steht darüber ein Hinweis mit Datum und Uhrzeit. Sieh das ganze Blatt durch und klicke dann **Durchgesehen**. Der Hinweis bleibt bis dahin stehen, auch wenn du Änderungen speicherst oder Aufgaben einzeln bestätigst, und so lange lässt sich kein korrigiertes PDF dieser Person erstellen. Der Schritt **Einsicht** nennt die Blätter, die noch warten.

**Wohin der Agent markiert.** Markierungen dürfen nie verdecken, was ein:e Schüler:in geschrieben hat, und möglichst auch nicht den Aufgabentext. Der Connector gibt dem Agenten das Drucklayout der Prüfung: die Antwortfelder (Lückenlinien, linierte Felder, Kästchen oder freier Platz), den gedruckten Aufgabentext und Code und den freien Platz dazwischen. Der Agent setzt seine Markierungen in den freien Platz direkt neben die Antwort, bekommt eine Warnung mit einer besseren Stelle, wenn eine Markierung gedruckten Text verdeckt, eine Warnung, wenn eine Markierung mehr als etwa 1 cm von der bewerteten Antwort entfernt ist, und prüft seine Markierungen an einer Vorschau der Seite, bevor er den Rest der Klasse markiert. Der Connector prüft außerdem jede neue Markierung selbst gegen die Handschrift auf dem Scan und sagt dem Agenten, welche Markierungen sie berühren, mit einer nahen Stelle auf freiem Papier; das läuft auf deinem Computer, und der Connector lädt die dafür nötige PDF-Engine (etwa 2 MB) einmal herunter. Diese Details kennt Examance für Prüfungen, die nach diesem Update gedruckt wurden; bei älteren Prüfungen weiß der Agent nur, wo jede Aufgabe beginnt, und setzt Markierungen nach dem, was er auf dem Scan sieht. Prüfe die Platzierung beim Bestätigen.

**Wie der Agent korrigiert.** Der Connector gibt dem Agenten Korrekturregeln für ein bayerisches Gymnasium mit: Punkte in Schritten von 0,25, streng nach der Lösung im LaTeX der Aufgabe als Erwartungshorizont (jeder Schritt und jede Erklärung daraus zählt; ein richtiges Ergebnis ohne geforderten Weg bekommt nur die Punkte für das Ergebnis, und der Agent notiert in seiner Notiz, welche Elemente da sind und welche fehlen), keine Doppelbestrafung (WF, FF), Inhalt vor Form, Alternativlösungen werden anerkannt, nichts wird durchgestrichen, und Kommentare auf Deutsch, außer du wünschst im Chat eine andere Sprache. Da die Schüler:innen auch die Musterlösung bekommen, sind seine Kommentare meist ein oder zwei Wörter; längere nur bei komplexen Fällen. Jeder Fehler bekommt eine Linie unter dem falschen Teil, ein f an ihrem Ende und die Korrektur direkt dahinter. Er liest zuerst deine eigenen Markierungen an korrigierten Abgaben, um deinen Stil zu treffen. Gib seinem Zugang die Berechtigungen zum Lesen von Aufgaben und Prüfungen, damit er die Erwartungshorizonte kennt.

**Schlussbemerkung.** Der Agent schreibt eine [Schlussbemerkung](./grading#closing-remark), eine Zeile unter der Punktetabelle, nur bei manchen Schüler:innen: ein lobendes Wort bei einem herausragenden Ergebnis (Note 1) oder, bei einer klaren allgemeinen Schwäche, was gut läuft und einen allgemeinen Hinweis, wo es besser geht (zum Beispiel „Gute Ideen – rechne noch sorgfältiger.“). Die meisten bekommen keine, und er wiederholt keine Formulierung, damit die Bemerkung nicht nach Textbaustein klingt. Einzelheiten einer Aufgabe nennt sie nie. Sie ist orange, bis du sie bestätigst oder änderst, und solange sie offen ist, lässt sich kein korrigiertes PDF dieser Person erstellen.

**Bevor er beginnt**, sieht der Agent, welche Aufgaben du schon korrigiert oder bestätigt hast: Er lässt sie unverändert.

## Zugang widerrufen {#revoke}

**Widerrufen** neben einem Zugang in den Einstellungen beendet ihn sofort, ohne Rückfrage. Widerrufe einen Zugang, sobald du ihn nicht mehr brauchst oder vermutest, dass jemand anderes ihn hat. Die Einstellungen zeigen außerdem, wann jeder Zugang zuletzt benutzt wurde und mit welcher Connector-Version.

Alle Zugänge enden außerdem, wenn du dein Passwort änderst oder zurücksetzt, einen Passkey oder die Authenticator-App entfernst oder deine Administration deine Anmeldefaktoren zurücksetzt. Erstelle danach für jeden Agenten, den du weiter nutzt, einen neuen Zugang. Sie können auch enden, wenn die Verbindung abbricht, während Examance deine Anmeldung erneuert, und du dich neu anmelden musst: Funktioniert ein Agent nicht mehr, erstelle einen neuen Zugang.

## Für Administratoren {#admin}

Zwei Schalter je Konto und je freigegebener Domain steuern Agenten: **KI-Agenten (MCP) mit Prüfungen und Aufgaben arbeiten lassen** und **KI-Agenten Zugriff auf Schülerdaten erlauben (nur lokale KI)**. Beide sind standardmäßig **aus**. Wer KI-Agenten ausschaltet, widerruft sofort alle Zugänge des Kontos; wer Schülerdaten ausschaltet, entfernt die Schlüsselkopien der Zugänge, sodass deren Schülerdaten-Berechtigungen nicht mehr wirken.

![KI-Agenten in den Einstellungen](../../screenshots/pitch/28-settings-agents.jpg)
