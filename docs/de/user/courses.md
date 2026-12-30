---
editLink: false
---

# Kurse und Schüler:innen {#courses}

Unter **Kurse** (in der Navigationsleiste) verwaltest du deine Klassen und Kurse mit ihren Schüler:innen, über alle Prüfungen und Schuljahre hinweg. Du importierst eine Klassenliste einmal, trägst Zeitzuschläge und Großdruck einmal ein und übernimmst die Schüler:innen dann in jede Prüfung des Kurses.

## Kurs anlegen und Schüler:innen eintragen {#create}

- **Neuer Kurs** legt einen Kurs an: Name (zum Beispiel *10a Mathematik*), Fach, Schuljahr, Jahrgangsstufe und Notizen.
- **Klassenliste importieren** funktioniert mit einer Mebis-Liste, einer eingefügten Liste oder einem Artemis-Kurs, siehe [unten](#import).
- **Schüler:in hinzufügen** (oben in der Karte mit der Schülerliste) legt eine einzelne Person von Hand an.
- **Bearbeiten** ändert Name, Schülernummer, Mebis-ID, Artemis-ID, E-Mail-Adresse, [Zeitzuschlag und Großdruck (A3)](students.md#special-needs), für eine Zeile oder mehrere angekreuzte auf einmal. Zeitzuschlag und Großdruck gelten ab dann für jede Prüfung, in die du die Schüler:innen übernimmst.
- **Reihenfolge** und die Pfeile in einer Zeile legen die Nummern in der Kursliste fest; sie werden in Prüfungen übernommen und auf Aufkleber gedruckt.
- Jede Person bekommt beim Anlegen einen festen QR-Code-Inhalt. Dadurch tragen ihre Aufkleber in allen Prüfungen denselben Code und denselben [persönlichen Schlüssel](students.md#personal-keys), auch wenn du später den Namen änderst.

Auf der Kursseite stehen die Schüler:innen zuerst. Die Prüfungen des Kurses und andere Schuljahre stehen auf sehr breiten Bildschirmen rechts daneben, sonst darunter. In der Kopfzeile findest du unter **Weitere Aktionen** unter anderem **Ins nächste Schuljahr** und **Archivieren**.

### Klassenliste importieren {#import}

In einem leeren Kurs ist der Import schon auf der Seite offen. Hat der Kurs Schüler:innen, öffnet **Liste importieren** oben in der Karte den Import als Dialog. In einem archivierten Kurs gibt es keinen Import.

1. Wähle **Datei**, **Einfügen** oder **Artemis-Kurs**. Eine eingefügte Liste prüfst du mit **Liste prüfen**.
2. Examance zeigt vorher, was neu dazukommt und was sich ändert. Wer schon im Kurs ist, wird über die ID erkannt, sonst über den Namen. Passt ein Name zu mehreren Schüler:innen (oder steht ein Name zweimal in der Liste), rät Examance nicht: du wählst für jede solche Zeile, wen sie meint, oder legst sie als neue:n Schüler:in an. Die Vorschau nennt auch, wer im Kurs ist, aber nicht in der Liste steht (diese Schüler:innen bleiben im Kurs), und wer in der Liste steht, aber als ausgetreten eingetragen ist (das bleibt so).
3. **Übernehmen** speichert. Danach meldet die Seite, wie viele neu und wie viele aktualisiert sind.

Bricht das Speichern ab, sagt Examance, wie viele schon gespeichert sind. **Übernehmen** speichert den Rest, niemand wird doppelt angelegt. Schließt du den Dialog oder verlässt du die Seite mit eingefügtem Text oder offener Vorschau, fragt Examance vorher nach.

![Kursliste mit dem laufenden Schuljahr und dem Archiv](../../screenshots/pitch/22-courses.jpg)

## Prüfungen mit einem Kurs verknüpfen {#exams}

1. Wähle beim Anlegen einer Prüfung (**Neue Prüfung**) oder später in ihren Angaben (Übersicht) in der ersten Zeile **Kurs** einen deiner Kurse. In derselben Zeile stehen die Angaben, die der Kurs ausfüllt: **Fach** und **Jgst.** (soweit beim Kurs eingetragen), **Klasse** und die gedruckte Klasse (der Kursname). Sie erscheinen als Text mit Stift: Ein Klick ändert sie. Weicht ein Wert vom Kurs ab, ist er hervorgehoben, und der Pfeil daneben holt den Wert des Kurses zurück.
2. Auf der Seite **Schüler:innen** der Prüfung steht der Kurs oben in einer Leiste; ohne Kurs wählst du ihn dort oder legst ihn an, denn eine ganze Klasse kommt immer aus einem Kurs (einzelne Schüler:innen fügst du auch ohne Kurs hinzu). **Schüler:innen aus dem Kurs übernehmen** übernimmt alle Schüler:innen, die noch im Kurs sind, mit Zeitzuschlag, Großdruck und Nummer. Ist die Liste der Prüfung noch leer, öffnet sich diese Übernahme beim ersten Besuch der Seite von selbst. Die Klassenliste selbst importierst du auf der Kursseite.
3. Ändert sich später etwas im Kurs (neue Schüler:innen, eine neue E-Mail-Adresse, ein geänderter Zeitzuschlag), bringt **Mit Kurs abgleichen** die Prüfung auf den neuesten Stand.

Vor jedem Abgleich zeigt Examance, wer neu dazukommt, was sich bei wem ändert und wer den Kurs verlassen hat. Erst **Übernehmen** schreibt etwas. Schüler:innen, die du vor der Verknüpfung schon von Hand oder aus Mebis eingetragen hattest, erkennt der Abgleich über den QR-Code oder den Namen und verknüpft sie, statt sie doppelt anzulegen.

**Nur für diese Prüfung.** Die Liste der Prüfung ist eine Kopie: Was du in einer Prüfung änderst, ändert den Kurs nicht, und ein Kurs ändert eine Prüfung nie von selbst.
- Änderst du bei einer Person aus dem Kurs etwas auf der Seite Schüler:innen der Prüfung (etwa einen Zeitzuschlag nur für diese Arbeit oder die Reihenfolge), trägt die Zeile den Hinweis *nur diese Prüfung*. Der Abgleich lässt diese Angaben stehen und führt sie unter „Nur für diese Prüfung geändert“ auf; ein Haken dort nimmt wieder die Werte des Kurses. In der Tabelle steht neben jedem geänderten Wert ein kleines ↺, das nur diesen Wert sofort wieder aus dem Kurs übernimmt.
- Einzelne Schüler:innen kannst du in der Prüfung hinzufügen oder entfernen. Fehlt beim Abgleich jemand aus dem Kurs, bietet Examance die Person zum Hinzufügen an: angehakt, wenn sie am Tag des Anlegens der Prüfung oder später in den Kurs kam, sonst nicht angehakt, weil du sie dann wohl absichtlich entfernt hast. Wer den Kurs verlassen hat, steht ebenfalls in der Liste; entfernt wird die Person aus der Prüfung nur, wenn du sie anhakst (gescannte bleiben immer).

![Ein Kurs mit seinen Schüler:innen und Prüfungen](../../screenshots/pitch/23-course-roster.jpg)

## Austritte {#leaving}

Verlässt jemand den Kurs während des Schuljahres (Schulwechsel, Abbruch), kreuze die Person an und wähle **Austritt eintragen**, mit Datum und einer kurzen Notiz.

- Die Person bleibt ausgegraut in der Kursliste und in allen bisherigen Prüfungen, mit ihren Ergebnissen.
- In neue Prüfungen wird sie nicht mehr übernommen. Beim Abgleich einer bestehenden Prüfung kannst du sie entfernen, solange ihre Arbeit nicht eingescannt ist; eingescannte Arbeiten bleiben immer.
- **Wieder aufnehmen** macht einen Austritt rückgängig.
- **Aus Kurs entfernen** nimmt eine Person nur aus diesem Kurs; **Löschen** löscht sie mit allen Kurszuordnungen. Beides landet im [Papierkorb](trash.md). Ihre Zeilen in bestehenden Prüfungen bleiben in beiden Fällen.

## Neues Schuljahr {#years}

**Ins nächste Schuljahr** (im Menü **Weitere Aktionen** der Kursseite) legt einen neuen Kurs an: Examance schlägt Namen und Schuljahr vor (die letzte Zahl im Namen zählt hoch: *10a* → *11a*, *Mathe 2025/26* → *Mathe 2026/27*), du wählst die Schüler:innen, die mitgehen (ausgetretene sind nicht angekreuzt). Der bisherige Kurs bleibt bestehen; kreuze **Bisherigen Kurs archivieren** an, wenn du ihn nicht mehr brauchst. Zeitzuschläge, Großdruck und die Reihenfolge gehen mit. Bricht die Verbindung mittendrin ab, bleibt der Dialog offen: **Fortsetzen** vervollständigt denselben neuen Kurs und trägt nur die noch fehlenden Schüler:innen ein. Hast du den Dialog vorher geschlossen oder die Seite neu geladen, öffne **Ins nächste Schuljahr** noch einmal: Es bietet **Diesen Kurs fortsetzen** für den schon angelegten neuen Kurs an, sodass kein zweiter entsteht.

Ein Kurs über zwei Schuljahre (die Vorlage Oberstufe im [Notenbuch](gradebook.md#scheme)) hat kein **Ins nächste Schuljahr**: Er umfasst beide Jahre schon und endet mit ihnen. Er zeigt beide Schuljahre (etwa *2025/26–2026/27*); sein Feld Schuljahr ist das erste.

Jede Person bleibt dieselbe, auch über Jahre und Kurse hinweg. **Verlauf** (Uhr-Symbol in der Zeile) zeigt ihre Kurse mit Schuljahr und Austrittsdatum und die Prüfungen, in die sie übernommen wurde. Ihre Noten in jedem Kurs stehen im [Notenbuch](gradebook.md) des Kurses.

Die Seite Kurse ordnet die Kurse wie die Prüfungsliste nach Schuljahr (das laufende und spätere sind aufgeklappt; ein Kurs über zwei Schuljahre steht beim laufenden, solange er läuft), dazu „Ohne Schuljahr“ und ganz unten das Archiv. Archivierte Kurse lassen sich ansehen, aber nicht bearbeiten, bis du sie aus dem Archiv holst.

![Einen Kurs ins nächste Schuljahr übernehmen](../../screenshots/pitch/24-course-rollover.jpg)

## Datenschutz {#privacy}

- Nur der **Kursname** wird unverschlüsselt auf dem Server gespeichert, wie die Klasse einer Prüfung. Fach, Schuljahr, Jahrgangsstufe, Notizen und alle Schülerdaten (Namen, IDs, Adressen, Zeitzuschläge, Großdruck, Austritte) sind verschlüsselt.
- Sie liegen dort, wo deine Ergebnisse liegen: im Modus „Alles auf dem Server“ auf dem Server, im Hybrid-Modus nur in diesem Browser. Beim [Wechsel des Speichermodus](settings.md#switching) ziehen sie mit um.
- Die [Sicherung](backup.md) eines ganzen Arbeitsbereichs enthält Kurse und Schüler:innen; die Sicherung einer einzelnen Prüfung nur deren Verknüpfung.
- **Ehemalige Schüler:innen.** Sind Schüler:innen länger als die eingestellte Zeit (Standard 24 Monate, **Einstellungen → Kurse → Erinnerung an ehemalige Schüler:innen**) in keinem laufenden Kurs, schlägt die Seite Kurse vor, sie zu löschen. Gelöscht wird nichts von selbst.
- **Auskunft und Löschung (DSGVO).** Im **Verlauf** exportiert **Daten exportieren** alles, was die Kursverwaltung über eine Person weiß. **DSGVO-Löschung** löscht eine Person sofort und ohne Papierkorb aus allen Kursen und beendet ihre Links zu Bewertungsrastern. Warten noch Änderungen an Kursen oder Noten auf die Übertragung, bittet Examance dich, diese zuerst zu senden oder zu verwerfen. Lassen sich Kurs- oder Notendaten nicht entschlüsseln, nennt es ihre Zahl. Ergebnisse in Prüfungen exportierst und löschst du in der jeweiligen Prüfung.
