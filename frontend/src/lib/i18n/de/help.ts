// In-app help: panel chrome, the manual topics and the short tooltip texts. German is the source of truth; `en/help.ts` must mirror this key structure.
export const help = {
    ui: {
        title: 'Hilfe',
        navLabel: 'Handbuch',
        manualTitle: 'Handbuch',
        contents: 'Themen',
        searchPlaceholder: 'Hilfe durchsuchen …',
        noResults: 'Kein Thema passt zu „{query}“.',
        openManual: 'Vollständiges Handbuch öffnen',
        backToOverview: 'Zurück zur Übersicht',
        openHelpFor: 'Hilfe zu: {topic}',
        openHelp: 'Hilfe öffnen',
        statusBarHint: 'Hilfe öffnen (F1)',
        moreInfo: 'Mehr dazu',
        showTip: 'Erklärung anzeigen',
        onboardingLink: 'Handbuch öffnen',
        onboardingCta: 'Neu hier? So funktioniert Examance',
        onboardingHint: 'Ein kurzer Überblick über Speicherorte, Aufgaben, Scannen und Korrigieren.',
        unlockLink: 'Handbuch',
        docsLink: 'Mehr in der Dokumentation',
        docsTopic: 'Dokumentation zu diesem Thema',
    },
    tips: {
        storageServer: 'Prüfungen, Aufgaben und Ergebnisse liegen auf dem Server, aber verschlüsselt: Der Schlüssel bleibt im Browser, der Server kann die Inhalte nicht lesen. Unverschlüsselt sind nur der LaTeX-Quelltext von Aufgaben und Prüfungen sowie die Gesamtpunktzahl.',
        storageHybrid: 'Aufgaben und Prüfungen liegen auf dem Server (gut für ein Fachschafts-Repertoire). Schülerdaten, Scans und Punkte bleiben nur in diesem Browser, verschlüsselt, und sind auf anderen Geräten nicht sichtbar.',
        latexLocal: 'Die Prüfung wird direkt im Browser gesetzt (WebAssembly-XeLaTeX). Der LaTeX-Quelltext verlässt das Gerät nicht. Die Engine wird nach der Anmeldung bzw. beim Umstellen im Hintergrund geladen (einmaliger Download); bis dahin dauert der erste Lauf länger.',
        latexServer: 'Der Server setzt die Prüfung. Langsamer und ohne Live-Vorschau, dafür auch auf Geräten, auf denen die Kompilierung im Browser nicht läuft; der LaTeX-Quelltext wird übertragen.',
        variantKey: 'Varianten sind unterschiedliche Fassungen derselben Aufgabe (Gruppe A/B/C). Sie teilen sich Auswertung und Statistik, verhindern aber das Abschreiben.',
        mcPenalty: 'Punktabzug für falsch angekreuzte Optionen. 0 bedeutet: keine Minuspunkte. Die Gesamtpunktzahl einer Aufgabe wird nie negativ.',
        exerciseScore: String.raw`Gezählt werden \BE (1 Punkt), \hBE (0,5) und \qBE (0,25) im Quelltext, bei MC jede richtige Option. Eine feste Punktzahl ersetzt die gezählte; Feld leeren, um wieder zu zählen.`,
        requirementLevel: 'Anforderungsbereich I: Wiedergeben, II: Anwenden und Übertragen, III: Reflektieren und Problemlösen. Erscheint nur im Erwartungshorizont.',
        partExercises: 'Teilaufgaben a), b), c) erhalten eine eigene Unterüberschrift und ein eigenes Punktekästchen. Eine leere Punktzahl zählt die Bewertungseinheiten der Teilaufgabe.',
        blindGrading: 'Während der Korrektur wird nur das Pseudonym angezeigt, nie der Name. Erst nach dem Korrekturgang werden Ergebnis und Person wieder verknüpft.',
        pseudonymQr: 'Auf dem Deckblatt jeder Arbeit steht der QR-Code der Person, als Aufkleber oder direkt aufgedruckt. Beim Scannen wird der Stapel daran automatisch getrennt und zugeordnet.',
        gradingKey: 'Der Notenschlüssel bestimmt, ab welcher Punktzahl welche Note gilt: linear, Oberstufen-gewichtet oder mit eigenen Grenzen.',
    },
    topics: {
        gettingStarted: {
            title: 'Erste Schritte',
            summary: 'Der komplette Weg von der ersten Aufgabe bis zur fertigen Auswertung.',
            organise: {
                h: 'Favoriten, Schuljahre und Archiv',
                p1: 'Die Prüfungsliste ist in einklappbare Abschnitte gegliedert: Favoriten (Stern auf der Karte), „Datum unklar“ für Prüfungen ohne vollständiges Datum, ein Abschnitt je Schuljahr (August bis Juli, nach dem Tag, an dem die Prüfung geschrieben wird) und das Archiv (Menü ⋯ der Karte). Archivieren löscht nichts.',
            },
            s1: {
                h: 'Was Examance macht',
                p1: 'Examance begleitet eine Prüfung über den gesamten Ablauf: Aufgaben sammeln, Prüfung setzen, gescannte Bögen einlesen, anonym korrigieren und auswerten.',
                p2: 'Alle sensiblen Daten werden im Browser verschlüsselt, bevor sie gespeichert werden. Der Schlüssel wird im Browser entsperrt und verlässt das Gerät nicht. Das Passwort erhält der Server bei der Anmeldung und speichert davon nur einen Hash.',
                p3: 'Zum Ausprobieren legt „Beispieldaten hinzufügen“ in der noch leeren Prüfungsübersicht Beispielaufgaben, zwei Beispielprüfungen und korrigierte Bögen erfundener Schüler:innen an. Einen schnellen Überblick geben die Poster unter „Poster: Funktionen und Datenschutz“ auf der Anmeldeseite.',
            },
            s2: {
                h: 'Der typische Ablauf',
                l1: 'Aufgaben in der Bibliothek anlegen oder vorhandene wiederverwenden.',
                l2: 'Eine Prüfung zusammenstellen, den Notenschlüssel festlegen und als PDF setzen.',
                l3: 'Die gedruckten Bögen mit QR-Aufkleber schreiben lassen und den Stapel als ein PDF scannen.',
                l4: 'Den Scan einlesen; Examance trennt und ordnet die Bögen anhand der QR-Codes zu.',
                l5: 'Anonym korrigieren, dann auswerten oder exportieren.',
            },
            home: {
                h: 'Die Startseite',
                p1: 'Die Startseite zeigt, was offen ist (unbewertete Scans, unbeantwortete Einsprüche, abgelaufene Aufbewahrung, ehemalige Schüler:innen), deine Kurse mit ihren offenen Noten dieses Halbjahrs zum Weitermachen und „Note eintragen“ und die neuesten Prüfungen mit ihrem nächsten Schritt. Alle Prüfungen findest du unter „Prüfungen“.',
            },
            s3: {
                h: 'Hilfe und Dokumentation',
                p1: 'Diese Hilfe gibt eine schnelle Orientierung; die ?-Schaltflächen und F1 öffnen sie zur aktuellen Seite. „Mehr in der Dokumentation“ führt zum passenden Abschnitt des Benutzerhandbuchs mit allen Details und Bildschirmfotos.',
                p2: 'Viele Namen sind anklickbar: Aufgaben öffnen sich direkt im Editor, Namen mit ↗ in einem neuen Tab, damit ungespeicherte Arbeit im aktuellen Tab erhalten bleibt.',
            },
            s4: {
                h: 'Arbeitsbereich sichern und Ergebnisse teilen',
                p1: '„Arbeitsbereich sichern oder teilen“ im Arbeitsbereich-Menü erstellt ein passwortgeschütztes .examance-Archiv mit allen Prüfungen, Aufgaben und Ergebnissen; „Exportieren“ an einer Prüfung sichert nur diese. Das Passwort braucht mindestens 12 Zeichen. Im Hybrid-Modus ist das die wichtigste Sicherung. Mit „Ohne Aufgabentexte (zum Teilen der Ergebnisse)“ gibst du Ergebnisse weiter, ohne deine Aufgaben mitzugeben.',
            },
            s5: {
                h: 'Mehrere Prüfungen auf einmal',
                p1: 'Hake Prüfungen in der Liste an (oder alle angezeigten über die Leiste darüber), um Angaben wie Thema, Fach oder Datum für alle zu ändern, LaTeX-Pakete hinzuzufügen, sie zusammen zu exportieren oder zu löschen. Vor dem Übernehmen zeigt der Dialog jede Änderung je Prüfung.',
            },
        },
        agents: {
            title: 'KI-Agenten (MCP)',
            summary: 'Einen KI-Agenten wie Claude Code über einen Connector mit Aufgaben und Prüfungen arbeiten lassen.',
            s1: { h: 'Connector einrichten', p1: 'Lade den Connector in den Einstellungen herunter, erstelle einen Zugang und trage beides mit dem Befehl, den der Dialog mit deinem Zugang zeigt, in deinem KI-Client ein; für Schülerdaten steht --allow-student-data nach dem Dateipfad. Der Connector aktualisiert sich bei jedem Start selbst. Der Agent läuft auf deinem Rechner; Examance spricht nie mit dem KI-Anbieter. Starte ihn in einem eigenen Ordner und bewahre den Zugang außerhalb davon auf; vorhandene Dateien ersetzt der Connector nie.' },
            s2: { h: 'Berechtigungen', p1: 'Jeder Zugang hat eigene Berechtigungen und läuft nach 1 bis 90 Tagen ab. Änderungen an Aufgaben werden als neue Version gespeichert, Gelöschtes landet im Papierkorb, Prüfungen kann ein Agent nicht löschen.' },
            s3: { h: 'Schülerdaten', p1: 'Nur wenn die Administration es freigibt, nur mit Ergebnissen auf dem Server und nur mit einer lokalen KI. Punktvorschläge zählen erst nach deiner Bestätigung, bei Aufgaben mit Teilaufgaben jede Teilaufgabe einzeln; im Schritt „Digitale Korrektur“, Reiter „Nach Aufgaben“, prüfst und bestätigst du sie. Markierungen und kurze Korrekturen des Agenten auf dem Scan sind orange und werden rot, wenn du die Aufgabe bestätigst; ein Hinweis über dem Blatt bittet dich, es durchzusehen („Durchgesehen“), darauf warten auch PDFs; er setzt sie neben die Antworten, nie auf das Geschriebene. Der Agent schreibt eine Schlussbemerkung nur bei sehr guten Arbeiten (ein lobendes Wort) oder einer klaren allgemeinen Schwäche (was gut läuft und ein allgemeiner Hinweis); sie blockiert die PDFs dieser Person, bis du sie bestätigst oder änderst.' },
            s4: { h: 'Widerrufen', p1: 'Widerrufen beendet einen Zugang sofort. Tu es, sobald du ihn nicht mehr brauchst.' },
        },
        storageModes: {
            title: 'Speicherorte und Verschlüsselung',
            summary: 'Wo deine Daten liegen: komplett auf dem Server oder mit den Ergebnissen nur im Browser.',
            s1: {
                h: 'Die zwei Speicherorte',
                l1: 'Alles auf dem Server: Prüfungen, Aufgaben und Ergebnisse liegen auf dem Server und sind in jedem Browser deines Kontos verfügbar, clientseitig verschlüsselt.',
                l2: 'Hybrid: Aufgaben und Prüfungen liegen auf dem Server, Schülerdaten, Scans und Punkte nur in dem Browser, in dem sie erfasst wurden. Sichere sie mit einem .examance-Archiv.',
                l3: 'Der Speicherort gehört zu deinem Konto und gilt in allen Browsern. Du wählst ihn bei der ersten Anmeldung; es gibt keine Voreinstellung.',
            },
            s2: {
                h: 'Was verschlüsselt wird',
                p1: 'Schülerdaten, Namen, Scans, Anmerkungen und Punkte werden im Browser verschlüsselt; der Server sieht nur Chiffretext. Unverschlüsselt bleiben technische Felder, der LaTeX-Quelltext von Aufgaben und Prüfungen sowie die Gesamtpunktzahl. Ohne Passwort und Wiederherstellungscode kann niemand die Daten wiederherstellen.',
            },
            s3: {
                h: 'Speicherort wechseln',
                p1: 'In den Einstellungen (Beschriftung „Daten“ in der Navigationsleiste) wechselst du den Speicherort. Examance verschiebt die Ergebnisse Prüfung für Prüfung, prüft, dass alles angekommen ist, und fragt danach, ob die alte Kopie bleiben oder gelöscht werden soll. Noch nicht gesendete Änderungen müssen vorher gesendet werden („Jetzt senden“).',
            },
            s4: {
                h: 'Hinweise zu lokalen Daten',
                p1: 'Der Browserspeicher gehört immer zu genau einem Konto auf einem Server. Liegen dort Daten eines anderen Kontos, aus früherer Hybrid-Nutzung oder aus dem früheren rein lokalen Modus, erklärt ein Hinweis, was zu tun ist.',
            },
            s5: {
                h: 'Gelöschtes zurückholen',
                p1: 'Was du löschst, liegt 7 Tage im Papierkorb (Kontomenü) und lässt sich dort wiederherstellen. Die Server-Kopie, die nach einem Wechsel zu „Hybrid“ übrig bleibt, wird nach 7 Tagen gelöscht und lässt sich in der App nicht zurückholen. Was dort noch im Papierkorb liegt, übernimmt beim Löschen der Kopie der Papierkorb dieses Browsers.',
            },
        },
        exercises: {
            title: 'Aufgabenbibliothek',
            summary: 'Aufgaben anlegen, verschlagworten, in Varianten und Versionen pflegen und mit anderen teilen.',
            favorites: {
                h: 'Favoriten und Archiv',
                p1: 'Markiere Aufgabengruppen mit dem Stern als Favorit oder archiviere sie unten in der aufgeklappten Gruppe. Favoriten stehen oben und zusätzlich unter „Alle“; das Archiv ist zunächst eingeklappt.',
            },
            s1: {
                h: 'Sammeln statt kopieren',
                p1: 'Aufgaben liegen in deiner Bibliothek, verschlagwortet nach Jahrgangsstufe, Fach und Thema. Die Filter oben grenzen die Bibliothek ein, „Sortieren nach“ ordnet sie. Ein aufgeklapptes Element zeigt, welche Prüfungen die Aufgabe verwenden; „Vorschau“ zeigt das zuletzt kompilierte PDF.',
            },
            noLatex: {
                h: 'Ohne LaTeX-Kenntnisse',
                p1: 'Du musst kein LaTeX lernen: Kopf, QR-Feld, Punktekästchen und Lösungsblatt setzt die Vorlage, du schreibst nur Aufgabe und Lösung. „LaTeX-Bausteine einfügen“ setzt Lösungsfelder, Formeln, Tabellen und Fachzeichnungen mit Platzhaltern ein; mit LaTeX im Browser tippst du direkt auf der Seite. Ankreuzaufgaben schreibst du im Formular, und schlägt das Setzen fehl, nennt Examance Zeile und Ursache.',
                p2: 'Zum Start eignen sich fertige Aufgaben: aus der Fachschaft, aus den Beispieldaten oder als Entwurf deines KI-Agenten.',
            },
            bulk: {
                h: 'Mehrere Gruppen auf einmal',
                p1: 'Hake Aufgabengruppen an, um Thema, Jahrgangsstufe und Fach für alle zu ändern, sie zu exportieren, zu teilen oder zu löschen. Gruppen, die eine Prüfung verwendet, werden beim Löschen behalten.',
            },
            s2: {
                h: 'Der Editor',
                p1: 'Jede Aufgabe ist ein LaTeX-Fragment mit Live-Vorschau: Mit LaTeX im Browser kompiliert sie nach dem ersten Kompilieren von selbst neu, während du tippst. „LaTeX-Bausteine einfügen“ über dem Quelltext bietet Bausteine für Lösungen, Punkte und Formatierung, dazu fachspezifische wie Baumdiagramme, Schaltungen oder Strukturformeln. Strg + F sucht, Strg + H ersetzt. Eine vorhandene Aufgabe speichert sich selbst; „Schließen“ speichert, was noch offen ist.',
                p2: 'Mit LaTeX im Browser ist die Vorschau ein zweiter Editor: Dein Cursor blinkt auf den Seiten, ein Klick setzt ihn (er leuchtet dann im Quelltext kurz auf), Doppel- und Dreifachklick markieren Wort und Zeile, Ziehen markiert (Leertaste oder mittlere Maustaste halten verschiebt die Seiten), und was du tippst, landet im LaTeX und erscheint nach etwa einer Sekunde auf der Seite. Text der Vorlage (Kopf, Punktekästchen, Aufgabentitel) zeigt nur einen Hinweis. In der Prüfungsvorschau öffnet ein Klick die Aufgabe im Editor an dieser Stelle.',
            },
            s3: {
                h: 'Punkte, Teilaufgaben und Anforderungsbereiche',
                p1: String.raw`Die Punktzahl wird aus dem Quelltext gezählt: \BE ist ein Punkt, \hBE ein halber, \qBE ein viertel, bei MC jede richtige Option einer. „Punkte und Aufbau“ über dem Quelltext zeigt, wie sie zustande kommt, und kann sie fest setzen.`,
                p2: '„Teilaufgabe hinzufügen“ teilt eine Aufgabe in a), b), c); bewertet wird je Aufgabe oder je Teilaufgabe. Anforderungsbereich und Kompetenzen erscheinen nur im Erwartungshorizont.',
            },
            s4: {
                h: 'Varianten und Versionen',
                p1: 'Varianten sind gleichwertige Fassungen derselben Aufgabe, etwa für Gruppe A und B; sie werden gemeinsam ausgewertet. Versionen halten die Überarbeitungen fest, ohne die Auswertung früherer Prüfungen zu verändern. „Duplizieren“ legt eine eigenständige Kopie der Gruppe an.',
            },
            s5: {
                h: 'Multiple Choice',
                p1: 'Ankreuzaufgaben speichern Optionen, richtige Antworten und einen optionalen Punktabzug. Die Kreuze werden beim Einlesen der Scans automatisch erkannt. Mehrere Ankreuzaufgaben lassen sich in der Prüfung zu einer MC-Gruppe zusammenfassen; das betrifft nur das Layout.',
            },
            s6: {
                h: 'Bilder, Dateien und Pakete',
                p1: 'Hänge Dateien an, die der Quelltext einbindet (kein SVG, vorher in PDF umwandeln). Eigene Pakete fügst du unter Einstellungen → „LaTeX und Druck“ → „LaTeX-Pakete“ für alle Prüfungen hinzu oder im Editor unter „Pakete dieser Aufgabe“ nur für diese Aufgabe.',
            },
            s7: {
                h: 'Wenn das Kompilieren scheitert',
                p1: 'Die Fehlermeldung nennt Aufgabe und Zeile und, wo erkannt, die wahrscheinliche Ursache. „Prompt für KI-Chat erstellen“ und „KI-Prompt erstellen“ im Editor bereiten einen Prompt für einen KI-Chat deiner Wahl vor; Examance selbst sendet nichts. Sieht ein PDF falsch aus, hilft „LaTeX-Layoutproblem melden“ unter der Vorschau.',
            },
            s8: {
                h: 'Aufgaben teilen und übernehmen',
                p1: '„Teilen“ macht eine Aufgabengruppe für alle Konten dieser Installation sichtbar, zusammen mit deiner E-Mail-Adresse. Nach dem Speichern einer eigenen, noch nicht geteilten Aufgabe fragt Examance einmal, ob du sie teilen möchtest. Unter „Von anderen geteilt“ übernimmst du Aufgaben als eigene Kopie in deine Bibliothek; „Aktualisierung verfügbar“ zeigt Änderungen am Original an.',
            },
            s9: {
                h: 'Änderungen dem Original vorschlagen',
                p1: '„Dem Original vorschlagen…“ schlägt deine Verbesserung der Person vor, die die Aufgabe teilt. Sie prüft den Vorschlag unter „Vorschläge“, kann ihn bearbeiten und annehmen oder ablehnen; Annehmen legt immer eine neue Version oder Variante an. Ein abgelehnter oder zurückgezogener Vorschlag liegt 7 Tage im Papierkorb.',
            },
            s10: {
                h: 'Exportieren (ZIP)',
                p1: '„Exportieren (ZIP)“ an einer Aufgabengruppe und „Bibliothek exportieren“ laden die Aufgaben als lesbares LaTeX mit ihren Dateien herunter, etwa für Overleaf. „Importieren“ liest beide ZIPs wieder ein, auch in eine andere Examance-Installation.',
            },
        },
        examCreation: {
            title: 'Prüfung erstellen',
            summary: 'Kopfdaten, Aufgabenauswahl, Notenschlüssel und der Satz als PDF.',
            s1: {
                h: 'Kopfdaten',
                p1: 'Fach, Klasse, Prüfungsart, Datum und Nummer stehen auf dem Deckblatt und werden immer auf Deutsch gedruckt. Das optionale Thema ordnet nur die Übersicht und wird nicht gedruckt.',
            },
            s2: {
                h: 'Aufgaben zusammenstellen',
                p1: '„Neue Prüfung“ fragt die Kopfdaten ab und öffnet die Prüfung. Dort wählst du Aufgaben aus der Bibliothek oder schreibst mit „Neue Aufgabe“ eine eigene; die Pfeile ändern die Reihenfolge. „Seitenumbruch einfügen“ beginnt eine Aufgabe auf einer neuen Seite.',
                p2: '„Duplizieren“ legt eine neue Prüfung mit denselben Aufgaben und Einstellungen an, etwa für eine Parallelklasse. Schüler:innen und Ergebnisse werden nie kopiert.',
            },
            s3: {
                h: 'Notenschlüssel',
                p1: 'Der Notenschlüssel legt fest, ab welchem Prozentsatz welche Note gilt: eine Vorlage oder eigene Grenzen für die Noten 1 bis 6.',
            },
            s4: {
                h: 'Layout-Optionen',
                p1: '„Namenszeile neben dem QR-Code-Feld drucken“ ergänzt eine Namenszeile auf dem Deckblatt. „Platz für weitere Lösungen am Ende“ füllt die letzte Seite mit einem Karobereich. „Bei jeder Multiple-Choice-Aufgabe zeigen, wie man ein Kreuz korrigiert“ druckt unter jede Ankreuzaufgabe eine kurze Anleitung zum Zurücknehmen und erneuten Wählen. Logo und LaTeX-Pakete einer einzelnen Prüfung stellst du unter „Prüfung bearbeiten“ ein. Die Vorlagen oben im Schritt Layout setzen alle Optionen außer dem Logo; über ⋮ an einer Vorlage speicherst du deine aktuellen Einstellungen hinein, benennst sie um oder setzt sie zurück.',
            },
            s5: {
                h: 'Setzen und drucken',
                p1: 'Der Satzlauf erzeugt ein druckfertiges PDF mit einem Feld für den QR-Code auf dem Deckblatt. Drucke die Bögen genau so, ohne Skalierung: Der QR-Code muss lesbar bleiben, sonst lässt sich der Scan später nicht automatisch zuordnen.',
            },
            s6: {
                h: 'Zeitzuschlag, Großdruck und Timer',
                p1: 'Trage bei den Prüfungsdaten die Arbeitszeit und bei Bedarf eine Einlesezeit in Minuten ein. Auf der Seite Schüler:innen bekommt jede Person bei Bedarf einen Zeitzuschlag (in Minuten oder Prozent) und Großdruck (A3). Der Zuschlag steht neben dem Namen auf Aufklebern und Exemplaren, Großdruck-Exemplare kommen als eigene A3-Datei. „Timer“ übergibt Arbeitszeit, Einlesezeit und Zuschläge an den Examtimer im Prüfungsraum.',
            },
            s7: {
                h: 'Gruppen und Nachtermine',
                p1: 'Mit „+“ neben den Reitern im Schritt Aufgaben legst du Gruppe B (bis D) gegen Abschreiben oder einen Nachtermin (N, N2 …) an. Jede Version hat eigene Aufgaben, MC-Blöcke und Seitenumbrüche; Kopfdaten, Layout, Bewertungsmaßstab, Schüler:innen und Ergebnisse bleiben gemeinsam. Der Titel bekommt „– B“, die Seitencodes nennen die Version, und der Scan sortiert jede Seite selbst richtig ein.',
            },
            share: {
                h: 'Prüfungen teilen und übernehmen',
                p1: '„Teilen…“ macht eine ganze Prüfung mit allen Gruppen, Layout und Kopfdaten für jedes Konto dieser Installation sichtbar, zusammen mit deiner E-Mail-Adresse; deine Aufgaben darin werden auch in der Bibliothek geteilt. Unter „Von anderen geteilt“ in der Prüfungsliste übernimmst du eine Prüfung als eigene Kopie; „Aktualisierung verfügbar“ zeigt Änderungen am Original. Schülerdaten und Ergebnisse werden nie geteilt.',
            },
        },
        scanning: {
            title: 'Scannen und Zuordnen',
            summary: 'Vom Papierstapel zum zugeordneten, verschlüsselten Bogen.',
            s1: {
                h: 'Stapel einlesen',
                p1: 'Scanne den ganzen Stapel am Kopierer in ein PDF und lade es hier hoch. Examance trennt es anhand der QR-Codes in einzelne Abgaben und verschlüsselt jede Seite sofort im Browser.',
            },
            s2: {
                h: 'Pseudonyme statt Namen',
                p1: 'Der QR-Code verweist auf ein Pseudonym, nicht auf einen Namen. Die Verknüpfung zwischen Person und Abgabe wird getrennt gespeichert und erst nach der Korrektur wiederhergestellt.',
            },
            s3: {
                h: 'Wenn die Zuordnung nicht klappt',
                p1: 'Seiten mit unlesbarem oder fehlendem QR-Code landen in einer eigenen Liste. Ordne sie mit dem Text des Aufklebers oder einem eigenen Code zu.',
            },
            s4: {
                h: 'MC-Erkennung prüfen',
                p1: 'Angekreuzte Kästchen werden beim Einlesen automatisch erkannt. Im Schritt „Digitale Korrektur“, Reiter „MC prüfen“, bestätigst oder korrigierst du unsichere Erkennungen zuerst; jede bestätigte oder korrigierte Frage gilt als geprüft. MC-Punkte änderst du nur dort, die Korrektur überspringt MC-Fragen. „Stichprobe prüfen“ öffnet eine zufällige sichere Erkennung.',
            },
            s5: {
                h: 'Erkennung erneut ausführen',
                p1: '„MC-Erkennung erneut ausführen“ wertet alle Scans mit den aktuellen Einstellungen neu aus. Geprüfte Fragen und von Hand eingetragene Punkte bleiben unverändert. Das Erkennungsverfahren wählst du unter Einstellungen → „Korrektur und Scans“ → „MC-Erkennung (OMR) feinjustieren“.',
            },
            s6: {
                h: 'QR-Codes',
                p1: 'Ohne QR-Code ordnet Examance die Seiten nicht von selbst zu. „QR-Codes drucken“ auf der Prüfungsseite druckt einen Etikettenbogen aus einer Namensliste, auf Wunsch mit einem persönlichen Schlüssel, den die Person behält. Oder es druckt die Codes direkt auf die Prüfungsexemplare: Die obere rechte Ecke von Seite 1 trägt dann Name und Schlüssel; du schneidest sie vor dem Austeilen ab.',
            },
        },
        grading: {
            title: 'Korrigieren',
            summary: 'Anonym auf dem Scan annotieren, Punkte vergeben, MC automatisch auswerten.',
            s1: {
                h: 'Anonym korrigieren',
                p1: 'Während der Korrektur siehst du die Handschrift und die Antwort, aber nicht den Namen. Das ist der Kern des Verfahrens: Die Bewertung entsteht, ohne die Person zu kennen.',
            },
            s2: {
                h: 'Annotieren',
                p1: 'Korrekturzeichen und Stempel liegen auf einer eigenen Ebene über dem Scan; das Original bleibt unverändert. Text schreibt eine kurze Korrektur (bis 3 Zeilen) dorthin, wo du tippst; die Schlussbemerkung unter der Punkteliste steht in einer Zeile unter der Punktetabelle, rechtsbündig mit ihrem rechten Rand. Ein Klick auf eine Aufgabe in der Punkteliste macht sie zum Stempelziel. Scrollen blättert durch die Seiten, Strg + Mausrad oder Zwei-Finger-Geste zoomt.',
                p2: 'Punkte werden pro Aufgabe vergeben. Gesamtpunktzahl und Note ergeben sich laufend aus dem Notenschlüssel.',
            },
            s8: {
                h: 'Nach Aufgaben korrigieren',
                p1: 'Die Startseite der Korrektur zeigt die empfohlene Reihenfolge: MC prüfen, Aufgabe für Aufgabe korrigieren, ganze Arbeiten durchsehen, veröffentlichen, Einsprüche beantworten. Beim Korrigieren nach Aufgaben siehst du nur den Ausschnitt der Aufgabe samt Schreibseiten, ohne andere Punkte oder Note.',
            },
            s6: {
                h: 'Teilaufgaben und Punktekästchen',
                p1: 'Aufgaben mit Teilaufgaben lassen sich je Teilaufgabe bewerten; die Aufgabe gilt als bewertet, sobald alle Teilaufgaben bewertet sind. Die gedruckten Punktekästchen und die Tabelle am Ende füllen sich auf dem Scan und im korrigierten PDF automatisch.',
            },
            s7: {
                h: 'Die richtige Aufgabe',
                p1: 'Außerhalb der gewählten Aufgabe ist der Scan abgedunkelt (der Schalter „Fokus“ in der Kopfzeile schaltet es für diese Arbeit aus). Ein Stempel oder Strich im Bereich einer anderen Aufgabe fragt, ob du dorthin wechselst; auf Zusatzpapier fragt Examance, zu welcher Aufgabe die Punkte gehören.',
            },
            s9: {
                h: 'Musterlösung',
                p1: 'Der Schalter „Lösung“ in der Kopfzeile zeigt die Musterlösung der aktuellen Aufgabe in einer Spalte neben dem Scan (zunächst 40/60, den Rand dazwischen ziehen ändert die Aufteilung), auf ihren Inhalt zugeschnitten; bei ganzen Arbeiten wird die Bewertungskarte dabei zu einer schmalen Zeile über der Lösung; ein Klick auf die Lösung vergrößert sie. Dieser Browser merkt sich, ob sie offen ist und wie breit.',
            },
            s3: {
                h: 'Ankreuzaufgaben',
                p1: 'Bei Single und Multiple Choice werden die erkannten Kreuze samt Punktabzug automatisch übernommen. Du kannst das Ergebnis vor dem Speichern prüfen und korrigieren.',
            },
            s4: {
                h: 'Auf Papier korrigierte Klassen',
                p1: 'Im Schritt „Papierkorrektur“ trägst du Punkte ohne Scans direkt in eine Tabelle ein oder fügst sie aus Excel ein (Strg + V).',
            },
            s5: {
                h: 'Zwischenstand',
                p1: 'Punkte und Anmerkungen speichern sich selbst, auch vor dem Wechsel zu einer anderen Person. Nur wenn das Speichern fehlschlägt, fragt Examance, ob die Änderungen verworfen werden sollen.',
            },
        },
        stats: {
            title: 'Prüfungsauswertung',
            summary: 'Notenverteilung, Grenzfälle und Export für eine einzelne Prüfung.',
            s1: {
                h: 'Notenverteilung',
                p1: 'Drei Diagramme zeigen Noten- und Prozentverteilung, immer vom besten Ergebnis links zum schlechtesten rechts und nach Note eingefärbt. Die Kacheln darüber nennen Durchschnitt, Bestehensquote, Median und Standardabweichung; ein Klick auf den Namen erklärt die Kennzahl. SVG, PDF und PNG laden ein Diagramm herunter.',
            },
            s2: {
                h: 'Grenzfälle',
                p1: 'Die Kachel „Grenzfälle“ zählt knappe Ergebnisse: „+“ knapp unter der besseren Note, „−“ knapp über der schlechteren. Die Tabelle darunter listet sie; ein Klick öffnet die Abgabe anonym in der Korrektur.',
            },
            s3: {
                h: 'Teilweise korrigierte Abgaben',
                p1: 'Abgaben, in denen noch nicht jede Aufgabe bewertet ist, gehen mit ihrem vorläufigen Prozentsatz ein und sind heller dargestellt.',
            },
            s4: {
                h: 'Export',
                p1: 'Der CSV-Export liefert die Noten für die Notenverwaltung der Schule. „Exportieren“ mit „Lesbares ZIP“ bündelt korrigierte Abgaben als PDF, LaTeX-Quelltext, Zusammenfassung und Noten. Beide enthalten echte Namen und sind unverschlüsselt.',
            },
            s5: {
                h: 'Mit Schüler:innen teilen',
                p1: '„Mit Schüler:innen teilen“ auf der Prüfungsseite gibt allen Schüler:innen einen persönlichen Link zu ihrer korrigierten Arbeit, ausgedruckt auf Zetteln zum Austeilen. Auf Wunsch kommt die Musterlösung dazu. Die Schüler:innen sehen beides nur im Browser, ohne Download; verschlüsselt wird im Browser, der Server kann nichts lesen, und die Links laufen ab.',
            },
            s6: {
                h: 'Einwände gegen die Korrektur',
                p1: 'Mit „Einwände erlauben bis …“ beim Teilen können Schüler:innen über ihren Link zu jeder (Teil-)Aufgabe einen Einwand schreiben (höchstens 500 Zeichen). Du antwortest auf der Korrekturseite unter der Aufgabe; „Antwort senden“ aktualisiert das Ergebnis unter demselben Link und benachrichtigt die Person auf Wunsch per E-Mail. Der Reiter „Einsprüche“ im Schritt Einsicht listet alle offenen und beantworteten Einsprüche mit dem ganzen Gespräch, zuerst ohne Namen.',
            },
        },
        analytics: {
            title: 'Übergreifende Analysen',
            summary: 'Aufgaben mit schwachen Ergebnissen und Variantenfairness über mehrere Prüfungen.',
            s1: {
                h: 'Über Prüfungen hinweg',
                p1: 'Die Analysen fassen mehrere Prüfungen zusammen und zeigen die Entwicklung über die Zeit, über Jahrgangsstufen und Fächer. Das Histogramm ordnet alle vollständig korrigierten Abgaben nach ihrem Prozentsatz; Farben und Bänder folgen einem gemeinsamen Referenzschlüssel.',
            },
            s2: {
                h: 'Aufgaben mit schwachen Ergebnissen',
                p1: 'Die Tabelle „Qualität der Aufgaben und Fragen“ beginnt mit den schwächsten Aufgaben. Die Prüfungen darin sind Links, der Name öffnet die Aufgabe. Die Kennzahl „Auffällige Aufgaben (< 60%)“ führt dorthin.',
            },
            s3: {
                h: 'Variantenfairness',
                p1: 'Bei Aufgaben mit Varianten vergleicht sie, ob eine Fassung systematisch schwerer war als die andere. Das ist die Grundlage, um eine unfaire Variante zu überarbeiten.',
            },
            s4: {
                h: 'Persönliche Statistiken',
                p1: 'Für jede korrigierte Prüfung führt Examance anonyme, verschlüsselte Statistiken ohne Namen und Scans, die nur du siehst. Sie bleiben erhalten, wenn die Ergebnisse nach der Aufbewahrungsfrist gelöscht werden, und auf Wunsch auch nach dem Löschen der Prüfung.',
            },
        },
        gradebook: {
            title: 'Notenbuch',
            summary: 'Mündliche Noten, Referate und Projekte je Kurs, mit Gewichtung und Durchschnitten.',
            s1: {
                h: 'Bewertungsschema wählen',
                p1: 'Im Kurs unter „Noten und Leistungsnachweise“ wählst du zuerst ein Schema: Bayern Sek I (große zu kleinen Leistungsnachweisen), Bayern Oberstufe (0–15 Punkte), schriftlich zu mündlich oder einfacher Durchschnitt. Kategorien, Gewichte, Halbjahre und Symbole passt du danach frei an. Tendenzen (2+, 2-) sind nur Anzeige und zählen wie die ganze Note; eine neue Skala rechnet eingetragene Noten nach der amtlichen Tabelle um.',
            },
            s2: {
                h: 'Neue Note',
                p1: 'Die Kurskarte zeigt bis zu drei noch nicht fertige Noten des Halbjahrs (mit „18/25 bewertet“); antippen macht dort weiter. „Neue Note“ (im Kurs oder auf der Kurskarte) fragt, wie du bewertest: Note direkt eintragen, mit Bewertungsraster (für jede Art von Leistung), Mitarbeit protokollieren oder aus Liste importieren; ein Tipp auf eine der darunter genannten Arten legt sofort los. Datum, Halbjahr, Kategorie und Gewicht kommen aus dem Schema, und die Klassenliste öffnet sich. „Weitere Einstellungen“ führt zu Rohpunkten mit Notenschlüssel, Gruppen oder einer anderen Kategorie; der Stift in der Spaltenüberschrift ändert sie später; der Titel öffnet die Details: bei einem Bewertungsraster die Seite der Präsentation, bei einer Prüfung ihre Übersicht, bei mündlicher Mitarbeit die Mitarbeit. Einfache Noten haben keine eigene Seite: Du änderst sie direkt in der Tabelle. Rohpunkte stehen als Note in der Tabelle, die Punkte klein darunter. Prüfungen des Kurses (auch Tests und Stegreifaufgaben) erscheinen von selbst mit ihren Noten. „Aus Liste importieren…“ übernimmt Noten aus einer eingefügten Liste, einer CSV-Datei oder einer Mebis-Bewertungstabelle: jede Notenspalte wird eine Bewertung, du siehst vorher alles in einer Vorschau, und ein Rückgängig nimmt den ganzen Import zurück.',
            },
            s3: {
                h: 'Noten eintragen',
                p1: 'Tippe auf eine Zelle der Tabelle: Noten wählst du mit 1 bis 6 und auf Wunsch + oder −, Punkte über die Gruppen 15–13 bis 0. Mit Maus und Tastatur tippst du „2-“ und Enter, und es geht zur nächsten Person. Jede Note wird sofort gespeichert und lässt sich in der Meldung unten rückgängig machen; ✕ entfernt sie. Die Klassenliste (als Liste oder einzeln nacheinander) ist für das Handy im Unterricht gemacht; Gruppen erhalten eine Note, die du für einzelne Mitglieder ändern kannst.',
            },
            s4: {
                h: 'Durchschnitte',
                p1: 'Die Tabelle zeigt je Halbjahr (und auf Wunsch für das ganze Jahr) die gewichteten Durchschnitte jeder Kategorie und insgesamt, auf zwei Stellen. Die Zeugnisnote trägst du selbst in der letzten Spalte ein.',
            },
        },
        rubrics: {
            title: 'Bewertungsraster',
            summary: 'Kriterien für Referate und Projekte: Punkte mit Faktor oder eine Note je Kriterium, auch für Gruppen.',
            s1: {
                h: 'Raster anlegen',
                p1: 'Unter „Bewertungsraster“ legst du ein Raster an. Bei „Punkte pro Kriterium“ bekommt jedes Kriterium Stufen wie 0–3 BE mit einer Beschreibung je Stufe und einen Faktor; ein negativer Faktor ist ein Abzug (etwa −5 für Unpünktlichkeit). Bei „Note pro Kriterium“ bekommt jedes Kriterium eine Note mit Gewicht. Kommentarzeilen nehmen freien Text auf und auf Wunsch eine Bewertung, die wie ein Kriterium zählt. Ein Raster kann mehrere Noten ergeben, jede aus eigenen Abschnitten.',
            },
            s2: {
                h: 'Mit dem Raster bewerten',
                p1: 'Im Notenbuch eines Kurses wählst du bei „Neue Note“ Referat oder Projekt und dann ein Raster; die Präsentation bekommt eine eigene Seite. Im Reiter „Plan“ legst du vorab Gruppen, Reihenfolge, Tage und Themen fest; „Bewerten“ öffnet am Tag beim ersten offenen Vortrag. Links steht der Plan mit dem Stand (fertig, teilweise, offen), rechts das Raster: Tippe Stufen oder Noten an und schreibe Kommentare; „Weiter“ folgt dem Plan. Die Gesamtnote rechnet sich von selbst (Punkte über den Notenschlüssel, Noten als gewichteter Durchschnitt); du kannst sie überschreiben. „Ergebnisse“ zeigt alle Noten, „Einstellungen“ Gewicht und Notenschlüssel. „Senden“ gibt allen Schüler:innen ihr ausgefülltes Raster als Link oder PDF, wie bei korrigierten Prüfungen (ohne Einwände). Spätere Änderungen am Raster übernimmt die Präsentation erst auf Wunsch im Reiter „Raster“.',
            },
            s3: {
                h: 'Gruppen',
                p1: 'Gruppen legst du im Reiter „Plan“ an: „Gruppen bilden“, Namen zwischen Gruppen ziehen, Gruppen aus einer Artemis-Teamdatei übernehmen; wer in keiner Gruppe ist, präsentiert allein. Sie gelten für alle Noten des Rasters. Wählst du links eine Gruppe, gilt jede Bewertung für alle Mitglieder. Je Kriterium oder Abschnitt legst du im Raster fest: gemeinsam, aber einzeln änderbar (Standard), gemeinsam (eine Änderung bei einem Mitglied gilt für die ganze Gruppe) oder einzeln (nur bei jeder Person).',
            },
            s4: {
                h: 'Drucken und teilen',
                p1: 'Drucke ein leeres Raster; auf der Seite einer Präsentation enthält „Drucken / Exportieren“ das Raster der gewählten Gruppe, alle ausgefüllten Raster, den Plan als PDF und die Artemis-Teamdatei. Ist Teilen für dein Konto erlaubt, kannst du Raster teilen und geteilte Raster anderer übernehmen; eine Kopie zeigt an, wenn es eine neue Fassung gibt.',
            },
        },
        collected: {
            title: 'Sammelnoten',
            summary: 'Viele kleine Leistungen wie Kurztests zu einer Note zusammenfassen, mit Regeln für Fehltage und Import aus Artemis oder Mebis.',
            parts: {
                h: 'Teile und Punkte',
                p1: 'Im Notenbuch wählst du bei „Neue Note“ „Sammelnote“; sie bekommt eine eigene Seite. Unter „Punkte“ legst du Teile an (Titel, Datum, Höchstpunktzahl) und trägst die Punkte ein; Enter springt zur nächsten Person. Ein leeres Feld ohne Fehltag zählt als 0. Rot markiert und oben gezählt sind Einträge zum Prüfen: am Testtag gefehlt, aber mit Punkten, oder anwesend, aber ohne oder mit 0 Punkten. Rechts stehen Prozent und Note über den Notenschlüssel; ein Tipp darauf setzt die Note von Hand, ein leeres Feld rechnet wieder.',
            },
            rules: {
                h: 'Regeln für Fehltage',
                p1: 'Über das Menü in einer Zelle markierst du „Am Testtag gefehlt“ oder „In der Stunde davor gefehlt“. Unter „Einstellungen“ legst du für beide Fälle fest, wie der Teil zählt: normal, gar nicht, nicht mit Punkten als Bonus, halb mit Bonus, nur wenn besser oder eine eigene Regel. Die Stunde davor ergibt sich aus deinen Unterrichtszeiten; du kannst sie je Teil ändern.',
            },
            import: {
                h: 'Punkte importieren',
                p1: '„Punkte importieren…“ liest einen Punkteexport aus Artemis oder Mebis, eine eingefügte Liste oder die Quizze eines Artemis-Kurses direkt. Jede Spalte wird ein neuer Teil oder füllt einen vorhandenen; für neue Teile trägst du das Datum ein. Die Vorschau zeigt Zuordnung und Abweichungen, bevor etwas gespeichert wird.',
            },
            absences: {
                h: 'Fehltage importieren',
                p1: '„Fehltage importieren…“ liest den Fehlzeitenbericht deiner Schule. Übernommen werden nur Tage, an denen ein Teil geschrieben wurde, und die Stunden davor, ohne Grund und ohne andere Schüler:innen; ein Teil-Fehltag zählt nur, wenn er deine Stunden berührt.',
            },
        },
        participation: {
            title: 'Mitarbeit',
            summary: 'Mündliche Mitarbeit im Unterricht per Tipp festhalten, aus der Liste oder dem Sitzplan, mit vollständigem Protokoll und Notenvorschlag.',
            notes: {
                h: 'Mitarbeit eintragen',
                p1: 'Im Kurs unter „Mitarbeit“ tippst du eine:n Schüler:in in der Liste oder im Sitzplan an und dann eines deiner Symbole (auch Noten, wenn „Auch Noten direkt eintragen“ an ist): Der Eintrag ist sofort gespeichert, mit dem Unterrichtsdatum, und lässt sich in der Meldung unten rückgängig machen. Für einen Kommentar schreibst du ihn zuerst und speicherst dann. Jede:r Schüler:in zeigt die eigenen Einträge als kleine Kürzel, ein Sprechblasen-Symbol steht für einen Kommentar. Ein anderes Datum gilt nur bis zum nächsten Laden und ist farbig hervorgehoben.',
            },
            seating: {
                h: 'Sitzplan',
                p1: 'Unter „Sitzpläne“ legst du bis zu zehn Pläne an: Tippe Felder des Rasters an, um Tische zu setzen (aneinanderliegende Felder bilden einen Tisch), und setze dann Schüler:innen: erst die Person antippen, dann den Platz. „Nur für heute“ ändert die Plätze für einen Tag; am nächsten Tag gilt wieder der gewohnte Plan.',
            },
            log: {
                h: 'Protokoll',
                p1: 'Das Uhr-Symbol öffnet das Protokoll einer Person mit allen Einträgen, auch aus früheren Zeiträumen: Unterrichtsdatum, Zeitpunkt der Eingabe und jede frühere Fassung. Gelöschte Einträge bleiben durchgestrichen sichtbar; nur ein Eintrag, der vor höchstens 100 Minuten getippt und nie geändert wurde, wird beim Löschen ganz entfernt. Das Protokoll lässt sich als CSV exportieren.',
            },
            grade: {
                h: 'Zeitraum und Notenvorschlag',
                p1: '„Neuer Zeitraum“ legt eine mündliche Note an, die alle Einträge des laufenden Halbjahrs sammelt. Die Liste zeigt je Schüler:in die Zahl der Einträge, einen Notenvorschlag und rechts die Mitarbeitsnote: Wähle dort den Vorschlag oder eine andere Note; erst dann zählt sie. Sie ist immer eine ganze Note, nie eine Dezimalzahl. „Alle übernehmen“ setzt alle Vorschläge auf einmal, von Hand gesetzte Noten bleiben. Unter dem Regler-Symbol legst du fest, welche Note ein Symbol zählt (etwa + = 1, o = 3, − = 5); der Vorschlag ist der Mittelwert. Eine Mindestzahl an Einträgen stellst du in den Einstellungen der Bewertung im Notenbuch ein.',
            },
        },
        courses: {
            title: 'Kurse und Schüler:innen',
            summary: 'Klassen einmal anlegen, Zeitzuschläge behalten, ins nächste Schuljahr mitnehmen.',
            s1: {
                h: 'Kurse anlegen',
                p1: 'Unter „Kurse“ legst du deine Klassen und Kurse an und importierst die Klassenliste einmal („Liste importieren“: Mebis, eingefügte Liste oder Artemis). Zeitzuschlag und A3-Druck trägst du bei der Person ein; sie gelten dann für jede Prüfung des Kurses.',
            },
            s2: {
                h: 'Prüfungen verknüpfen',
                p1: 'Wähle den Kurs beim Anlegen der Prüfung oder später in ihren Angaben in der ersten Zeile „Kurs“; Fach, Jahrgangsstufe und Klasse daneben füllt der Kurs aus, ein Klick auf den Stift ändert sie. Auf der Seite „Schüler:innen“ der Prüfung übernimmst du die Schüler:innen mit „Schüler:innen aus dem Kurs übernehmen“ (bei leerer Liste öffnet sich das von selbst) und bringst sie später mit „Mit Kurs abgleichen“ auf den neuesten Stand. Was du dort nur für diese Prüfung änderst, bleibt beim Abgleich erhalten; vor jedem Abgleich siehst du, was sich ändert.',
            },
            s3: {
                h: 'Austritte und neues Schuljahr',
                p1: 'Verlässt ein:e Schüler:in den Kurs, trage den Austritt ein: Die Person bleibt ausgegraut sichtbar, mit ihren bisherigen Prüfungen, kommt aber in neue Prüfungen nicht mehr. „Ins nächste Schuljahr“ (im Menü „Weitere Aktionen“) legt einen neuen Kurs mit den gewählten Schüler:innen an und archiviert auf Wunsch den alten; der Verlauf jeder Person bleibt erhalten.',
            },
            s4: {
                h: 'Datenschutz',
                p1: 'Nur der Kursname liegt unverschlüsselt auf dem Server. Alle Schülerdaten sind verschlüsselt und liegen dort, wo deine Ergebnisse liegen. Nach einer einstellbaren Zeit ohne laufenden Kurs schlägt die Seite vor, ehemalige Schüler:innen zu löschen.',
            },
        },
        trash: {
            title: 'Papierkorb',
            summary: 'Versehentlich Gelöschtes 7 Tage lang zurückholen.',
            s1: {
                h: 'Was im Papierkorb landet',
                p1: 'Fast alles, was du löschst, liegt zuerst 7 Tage im Papierkorb: Prüfungen mit ihren Ergebnissen, Aufgaben der Bibliothek (auch einzelne Versionen) und ihre Ressourcendateien, Logos, die du entfernst oder zurücksetzt, einzelne Schüler:innen, Scans und Abgaben, Punkte, zurückgesetzte Bewertungen und Anmerkungen, aus einer Prüfung entfernte Aufgaben sowie abgelehnte oder zurückgezogene Vorschläge zu geteilten Aufgaben. Was du in einem Zug löschst, erscheint als ein Eintrag.',
                p2: 'Den Papierkorb öffnest du im Kontomenü neben den Einstellungen, auf kleinen Bildschirmen im Navigationsmenü.',
            },
            s2: {
                h: 'Wiederherstellen oder endgültig löschen',
                p1: '„Wiederherstellen“ bringt zurück, was fehlt. Vorhandenes wird nie überschrieben: Hast du dasselbe inzwischen neu angelegt, bleibt die aktuelle Fassung. Konnte etwas nicht zurückkommen, etwa ein Scan, dessen Prüfung nicht mehr existiert, nennt die Seite, was und warum. „Endgültig löschen“ löscht einen Eintrag sofort samt Scans; ohne das verschwindet er nach 7 Tagen von selbst.',
            },
            s3: {
                h: 'Hybrid-Modus',
                p1: 'Im Hybrid-Modus liegen die Ergebnisse nur in diesem Browser, und ihr Papierkorb ebenfalls. Er erscheint auf derselben Seite, lässt sich aber nur in diesem Browser und nur so lange wiederherstellen, wie dein Konto im Hybrid-Modus bleibt. Er ersetzt keine .examance-Sicherung. Gibt es eine Prüfung auf dem Server nicht mehr, fragt Examance auf der Startseite, ob ihre Ergebnisse in diesem Browser gelöscht werden sollen.',
            },
            s4: {
                h: 'Was sofort gelöscht wird',
                p1: 'Die Löschung einer Person nach DSGVO in den Einstellungen wirkt sofort, läuft nicht über den Papierkorb und entfernt die Person auch aus Einträgen, die schon darin liegen. Ebenso sofort wirken das Löschen des Kontos und das Leeren des lokalen Arbeitsbereichs. Auch Ergebnisse, deren Aufbewahrungsfrist abläuft, werden direkt gelöscht.',
                p2: 'Für ältere Einträge wende dich an deine Administration: Sie kann Einträge aus der nächtlichen Sicherung in deinen Papierkorb zurückkopieren, solange eine Sicherung aus dieser Zeit noch existiert. Von dort stellst du sie wie gewohnt wieder her.',
            },
        },
        settings: {
            title: 'Einstellungen',
            summary: 'Ein Thema auf einmal: Funktionen, Korrektur und Scans, LaTeX und Druck, Speicher und Teilen, Kurse, Darstellung, Anmeldung und Sicherheit sowie Daten und Datenschutz.',
            shareDefault: {
                h: 'Neue Aufgaben teilen',
                p1: 'Legt fest, ob Examance nach dem Speichern einer eigenen, noch nicht geteilten Aufgabe fragt, ob sie geteilt werden soll, sie immer teilt oder nie fragt. „Immer teilen“ verlangt einmal die Bestätigung, dass deine Aufgaben keine personenbezogenen Daten enthalten.',
            },
            s1: {
                h: 'Speicherort',
                p1: 'Legt fest, wo die Ergebnisse liegen: komplett auf dem Server oder nur in diesem Browser (Hybrid). Die Einstellung gehört zum Konto und gilt in allen Browsern; welche Optionen dein Konto nutzen darf, entscheidet der Server.',
            },
            s2: {
                h: 'LaTeX-Kompilierung',
                p1: 'Im Browser (der Quelltext verlässt das Gerät nicht; der erste Lauf lädt die LaTeX-Umgebung, danach setzt eine Änderung nur den Teil ab der Änderung neu) oder auf dem Server (langsamer, ohne Live-Vorschau). Empfohlen und voreingestellt ist der Browser; kann er auf einem Gerät nicht kompilieren, springt der Server ein, sofern dein Konto das erlaubt. Beide verwenden dasselbe TeX Live. Gilt pro Browser.',
            },
            s3: {
                h: 'Sprache und Farbschema',
                p1: 'Oberfläche auf Deutsch oder Englisch, hell, dunkel oder wie das System; beides auch in der Navigationsleiste umschaltbar. Die gedruckte Prüfung bleibt immer deutsch.',
            },
            s4: {
                h: 'Logo auf der Prüfung',
                p1: 'Unter „Logo für Prüfungen“ lädst du ein eigenes Logo hoch (PNG, JPEG oder PDF, höchstens 2 MB), wählst „Kein Logo“ oder setzt auf das Standardlogo zurück. Eine einzelne Prüfung kann das Logo überschreiben.',
            },
            s5: {
                h: 'MC-Erkennung feinjustieren',
                p1: 'Erkennungsverfahren und Schwellwerte, etwa für sehr helle oder dunkle Scans. Speichert sich selbst, gilt nur für künftige Erkennungsläufe und nur in diesem Browser; „Auf Standardwerte zurücksetzen“ stellt die Vorgaben wieder her.',
            },
            s6: {
                h: 'MC-Erkennung verbessern (freiwillig)',
                p1: 'Ist die Option an, sendet der Browser für jede geprüfte Ankreuzfrage kleine anonymisierte Ausschnitte der Kästchen (ohne Fragetext, Namen oder Kennungen) an den Server dieser Installation. Standardmäßig aus, gilt nur für diesen Browser.',
            },
            s7: {
                h: 'Sitzung und Löschung',
                p1: 'Die Sitzung sperrt sich nach einer Weile ohne Aktivität. Unter „Daten und Datenschutz“ löschst du einzelne Schülerdatensätze (DSGVO-Anfragen); „Konto löschen“ löscht nach Bestätigung per E-Mail dein ganzes Konto. Beides ist endgültig und läuft nicht über den Papierkorb.',
            },
            s8: {
                h: 'Updates und Wartung',
                p1: 'Vor einem Update oder einer Wartung erinnert Examance zweimal ans Speichern; „Ich habe gespeichert“ meldet das den Administratoren. Lass den Tab einfach offen: Nicht durchgekommene Änderungen werden danach automatisch gesendet.',
            },
        },
        security: {
            title: 'Anmeldung und Sicherheit',
            summary: 'Faktoren prüfen und ändern, Passwort wechseln, Codes ersetzen.',
            s1: {
                h: 'Was diese Seite zeigt',
                p1: 'Für jeden Faktor: ob er eingerichtet ist, wann er zuletzt benutzt wurde und ob er auch deine verschlüsselten Daten öffnen kann. Eine Authenticator-App kann das nicht.',
            },
            s2: {
                h: 'Passwort ändern',
                p1: 'Du änderst dein Passwort hier direkt; nichts wird neu verschlüsselt, und du bleibst angemeldet. Andere Geräte werden abgemeldet, Passkeys und Wiederherstellungscode bleiben gültig.',
            },
            s3: {
                h: 'Backup-Codes und Wiederherstellungscode',
                p1: 'Backup-Codes ersetzen die Authenticator-App, jeder funktioniert einmal. Der Wiederherstellungscode öffnet deine verschlüsselten Daten, wenn du das Passwort vergisst; ein neuer macht den alten ungültig.',
            },
            s4: {
                h: 'Faktor entfernen',
                p1: 'Ein Faktor lässt sich nur entfernen, wenn danach noch zwei bleiben und mindestens einer davon deine Daten öffnen kann.',
            },
            s6: {
                h: 'Änderungen bestätigen',
                p1: 'Neue Faktoren, Backup-Codes und einen neuen Wiederherstellungscode bestätigst du mit Passkey, Authenticator-App oder Backup-Code. Hast du deinen einzigen zweiten Faktor verloren und keinen Backup-Code mehr, wende dich an deine Administration.',
            },
            s5: {
                h: 'Zweiten Faktor verloren',
                p1: 'Melde dich mit einem Backup-Code oder einem anderen eingerichteten Faktor an. Hast du beides nicht, setzt die Administration deine Anmeldefaktoren zurück. Vermutest du, dass jemand anderes dein Konto nutzt, sag das dazu: Dann wird auch dein bisheriges Passwort gesperrt.',
            },
        },
        accounts: {
            title: 'Konten und Rollen',
            summary: 'Konto beantragen, Freigabe und Funktionen, Rollen, Passwort zurücksetzen.',
            s1: {
                h: 'Konto beantragen',
                p1: 'Jede Nutzung braucht ein Serverkonto. Mit „Konto beantragen“ auf der Anmeldeseite bestätigst du deine E-Mail-Adresse und wählst ein Passwort. Bei einer erlaubten Domain ist das Konto sofort aktiv, sonst wartet es auf Freigabe durch die Administration.',
            },
            s2: {
                h: 'Freigabe und Funktionen',
                p1: 'Die Administration entscheidet, was dein Konto nutzen darf: Ergebnisse auf dem Server, LaTeX auf dem Server, Aufgaben teilen. Nicht erlaubte Optionen erscheinen als „nicht freigeschaltet“.',
            },
            s3: {
                h: 'Zwei Anmeldefaktoren',
                p1: 'Du meldest dich mit einem Passkey allein an oder mit zwei von drei Faktoren: Passwort, Authenticator-App, Passkey. Richte möglichst alle drei ein, dann ist der Verlust eines Faktors nur lästig.',
            },
            s4: {
                h: 'Passkeys',
                p1: 'Ein Passkey meldet dich mit Fingerabdruck, Gesicht oder Geräte-PIN an und genügt allein. Ob er auch deine verschlüsselten Daten öffnen kann, hängt vom Gerät ab; „Datenzugriff aktivieren“ richtet das ein.',
            },
            s5: {
                h: 'Passwort zurücksetzen',
                p1: '„Passwort vergessen“ setzt es zurück: mit einem zweiten Faktor bestätigen, neues Passwort wählen und einmal den Wiederherstellungscode eingeben, damit die vorhandenen Daten lesbar bleiben.',
            },
            s6: {
                h: 'Wiederherstellungscode',
                p1: 'Der Code wird genau einmal angezeigt. Bewahre ihn außerhalb des Browsers auf. Ohne ihn und ohne dein altes Passwort bleiben verschlüsselte Daten dauerhaft unlesbar, auch für die Administration.',
            },
            s7: {
                h: 'Zu viele Fehlversuche',
                p1: 'Nach mehreren falschen Passwörtern wird das Konto kurz gesperrt; die Sperre endet von selbst. Hast du das nicht ausgelöst, versucht jemand anderes, sich anzumelden.',
            },
            s8: {
                h: 'Rollen',
                p1: 'Lehrkräfte arbeiten mit Prüfungen, Aufgaben und Ergebnissen. Administratoren verwalten nur Konten und Server und sehen keine Prüfungsinhalte. Wer beides tut, nutzt zwei Konten.',
            },
            s9: {
                h: 'Für Administratoren: Konten verwalten',
                p1: 'In der Benutzerverwaltung lädst du per E-Mail ein, gibst Registrierungen frei, legst immer erlaubte Domains fest und schaltest Funktionen pro Konto. Trage nur Domains ein, deren Postfächer deine Einrichtung selbst vergibt.',
            },
            s10: {
                h: 'Für Administratoren: Layout-Meldungen',
                p1: 'Meldet eine Lehrkraft ein Layoutproblem, zeigt der Tab „Layout-Meldungen“ den LaTeX-Code, die PDFs und wer gemeldet hat. Veröffentlicht werden darf nur mit Zustimmung; „Als gelöst markieren“ benachrichtigt die Lehrkraft.',
            },
            s11: {
                h: 'Für Administratoren: Wartungsmodus',
                p1: 'Unter Benutzerverwaltung → Wartung kündigst du eine Wartung mit Vorlauf und Dauer an. Angemeldete Lehrkräfte werden erinnert, ab der zweiten Erinnerung ist die Anmeldung pausiert; „Jetzt beginnen“ verkürzt den Countdown.',
            },
            s12: {
                h: 'Schlüsselkopie geändert',
                p1: 'Hast du auf einem anderen Gerät Passwort, Wiederherstellungscode oder Passkeys geändert, fragt dieser Browser einmal nach. Bestätige nur, wenn du das selbst warst; sonst abbrechen, nicht anmelden und die Administration informieren.',
            },
        },
        privacy: {
            title: 'Datenschutz und Sicherheit',
            summary: 'Was verschlüsselt ist, was die Sitzung schützt, wie lange Daten bleiben.',
            s1: {
                h: 'Zero Knowledge',
                p1: 'Dein Datenschlüssel wird im Browser mit Passwort, Passkey oder Wiederherstellungscode entsperrt und nie übertragen. Schülerdaten, Scans, Anmerkungen und Punkte erreichen den Server nur verschlüsselt (AES-256-GCM).',
            },
            s2: {
                h: 'Sitzungshygiene',
                p1: 'Sperre die Sitzung, wenn du den Rechner verlässt; danach bleiben keine entschlüsselten Daten im Speicher. Nach längerer Inaktivität geschieht das automatisch; solange deine Anmeldung noch gilt (höchstens 7 Tage), öffnest du die Daten danach mit Passwort oder Passkey wieder, ohne dich neu anzumelden.',
            },
            s3: {
                h: 'Aufbewahrung',
                p1: 'Prüfungen tragen eine Aufbewahrungsfrist, nach der sie gelöscht werden können. Schülerbezogene Daten lassen sich einzeln löschen, ohne die Statistik der Prüfung zu verlieren. Gelöschtes liegt zunächst 7 Tage im Papierkorb; die DSGVO-Löschung in den Einstellungen wirkt dagegen sofort.',
            },
            s4: {
                h: 'Kein Passwort, keine Daten',
                p1: 'Es gibt keine Hintertür. Gehen Passwort und Wiederherstellungscode verloren, ist der verschlüsselte Inhalt deines Kontos endgültig verloren, im Hybrid-Modus auch die Ergebnisse in diesem Browser. Sichere sie regelmäßig als .examance-Archiv.',
            },
        },
    },
} as const;
