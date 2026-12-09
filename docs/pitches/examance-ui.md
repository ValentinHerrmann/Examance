---
marp: true
theme: examance
paginate: true
size: 16:9
header: '![](../screenshots/pitch/examance-logo.png) Examance <em>· examance.de</em>'
footer: 'Examance 0.10.1 (Beta) · Stand Dezember 2026 · Echte Oberfläche mit Demodaten, keine echten Schülerdaten · Chatverläufe nachgestellt'
---

<!-- _class: title -->
<!-- _paginate: false -->

<div class="row">
<div class="text">
<img class="logo" src="../screenshots/pitch/examance-logo.png">
<span class="kicker">Ein Schuljahr mit Examance</span>

# Weniger Wochenenden mit Korrekturstapeln.

<p class="lead">Aufgaben schreiben, Klausuren setzen, anonym und fair korrigieren, zurückgeben und das ganze Schuljahr im Blick behalten: <em>an einem Ort</em>, im Browser, mit verschlüsselten Schülerdaten.</p>
</div>
<figure class="pic h360" style="flex:0 0 auto"><img src="../screenshots/story/grading.jpg"></figure>
</div>

---

<span class="kicker">Worum es geht</span>

# Frau Berger unterrichtet Informatik in vier Kursen.

<p class="lead" style="margin-bottom:22px">9c, 10a, 10b und Q12. Wir begleiten sie durch ein Schuljahr: eine Kurzarbeit vorbereiten, korrigieren, zurückgeben und die Noten des Jahres führen. Drei Dinge machen Examance dabei anders:</p>

<div class="cols3">
<div class="card tint"><h3>Fair, weil anonym</h3><p style="margin:0">Ein QR-Aufkleber ersetzt den Namen. Sie bewerten die Leistung, nicht die Person, und vergleichen Aufgabe für Aufgabe.</p></div>
<div class="card tint"><h3>Schneller, weil verbunden</h3><p style="margin:0">Aufgabe, Klausur, Scan, Punkte, Rückgabe und Notenbuch hängen zusammen. Nichts wird zweimal abgetippt.</p></div>
<div class="card ok"><h3>Sicher, weil verschlüsselt</h3><p style="margin:0">Schülerdaten verschlüsselt Ihr Browser, bevor sie gespeichert werden. Der Server kann sie nicht lesen.</p></div>
</div>

<p class="small muted" style="margin-top:22px">Die Personen, Kurse und Arbeiten auf den folgenden Folien sind erfunden; die Oberfläche ist echt.</p>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 1 · September</span>

<p class="pain">Die nächste Kurzarbeit steht an. Aufgaben liegen verstreut in alten Word-Dateien, die B-Gruppe wird von Hand abgeändert, der Erwartungshorizont steht in einer dritten Datei.</p>

# Einmal schreiben. Jedes Jahr wiederverwenden.

---

<div class="row">
<figure class="pic h400" style="flex:0 0 auto"><img src="../screenshots/story/library.jpg"></figure>
<div class="text">

## Die eigene Aufgabenbibliothek

- Jede Aufgabe mit Thema, Klasse, Punkten und Erwartungshorizont
- **Varianten** A und B in einer Gruppe, frühere Fassungen als **Versionen**
- Sehen, in welcher Prüfung eine Aufgabe schon lief
- Eine Bibliothek statt verstreuter Dateien: Export jederzeit als lesbares LaTeX

</div>
</div>

---

<div class="row">
<div class="text">

## Frau Berger hat nie LaTeX gelernt

- **Die Vorlage setzt alles Drumherum**: Kopf, QR-Feld, Punktekästchen, Lösungsblatt. Sie schreibt nur die Aufgabe
- **Bausteine per Klick**: Bruch, Baumdiagramm, Schaltplan, Strukturformel; Multiple Choice im Formular
- **Direkt auf der Seite tippen**: die Vorschau ist ein zweiter Editor
- **Hilfe, wenn es hakt**: Fehler mit Zeile und wahrscheinlicher Ursache; fertige Aufgaben von Fachschaft und KI-Agent

</div>
<figure class="pic h440" style="flex:0 0 auto"><img src="../screenshots/story/latex-editor.jpg"></figure>
</div>

<p class="small muted" style="margin-top:18px">Wer LaTeX kann, bekommt mehr als LaTeX: Aufgabe und Lösung aus einer Quelle (<code>\LoesungKaro</code>, <code>\LoesungLine</code>), jedes <code>\BE</code> zählt der Editor mit, Ankreuzkästchen liest der Scanner. Varianten und Versionen statt Dateikopien; Export samt <code>.sty</code>, etwa für Overleaf.</p>

---

## Ein Klick, und die Zeichnung steht

<p class="small muted" style="margin:0 0 16px">Je Fach ein Baustein aus der Palette, eingefügt in eine leere Aufgabe: oben der Knopf, darunter, was Examance daraus setzt. Werte und Beschriftungen überschreiben Sie im Platzhalter.</p>

<div class="snips">
<figure><span class="subj">Mathematik</span><img class="chip" src="../screenshots/story/snippet-math-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-math.png"></figure>
<figure><span class="subj">Informatik</span><img class="chip" src="../screenshots/story/snippet-cs-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-cs.png"></figure>
<figure><span class="subj">Physik</span><img class="chip" src="../screenshots/story/snippet-phys-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-phys.png"></figure>
<figure><span class="subj">Chemie</span><img class="chip" src="../screenshots/story/snippet-chem-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-chem.png"></figure>
<figure><span class="subj">Biologie</span><img class="chip" src="../screenshots/story/snippet-bio-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-bio.png"></figure>
<figure><span class="subj">Sprachen</span><img class="chip" src="../screenshots/story/snippet-lang-chip.png"><span class="arrow">↓</span><img class="out" src="../screenshots/story/snippet-lang.png"></figure>
</div>

---

## Die Fachschaft schreibt mit

<figure class="pic h480"><img src="../screenshots/story/sharing.jpg"><figcaption>Frau Berger ergänzt eine geteilte Aufgabe aus der Fachschaft; wer sie geschrieben hat, sieht den Unterschied und übernimmt ihn als neue Version – <em>ein gemeinsamer Aufgabenpool, nur Aufgabentexte, nie Schülerdaten</em></figcaption></figure>

---

## Ihr KI-Agent entwirft die Aufgabe, Sie entscheiden

<figure class="pic h300"><img src="../screenshots/story/ai-exercise.jpg"></figure>

<div class="chat across" style="margin-top:12px">
<div class="msg me"><span class="who">Frau Berger</span>Schreib mir eine Aufgabe zu SQL-JOINs für die 10. Klasse, 6 BE, mit Erwartungshorizont. Und gleich eine Variante B.</div>
<div class="msg ai"><span class="who">KI-Agent</span>Fertig: „SQL-Abfragen mit JOIN“ (Verbund, Gruppieren) und Variante B mit anderer Klasse und anderem Datum. Beide kompilieren.<span class="tool">exercise_create · exercise_create_variant</span></div>
</div>

<p class="small muted" style="margin-top:12px">Examance selbst enthält keine KI. Ihr eigener KI-Agent, etwa Claude Code, Claude Desktop oder ein lokales Modell in LM Studio, arbeitet über den <strong>Examance-Connector</strong> auf Ihrem Rechner mit Ihrer Bibliothek. Jede Änderung wird eine neue Version; für Aufgaben braucht der Zugang keine Schülerdaten.</p>

---

<div class="row">
<div class="text">

## Druckfertig in Minuten

- Aufgaben aus der Bibliothek hinzufügen; Punkte und Notenschlüssel stehen
- Gesetzt in LaTeX: saubere Formeln, Code und Grafiken
- **QR-Feld** statt Namensfeld, Erwartungshorizont auf Knopfdruck
- Gruppe B füllt Examance mit punktgleichen Varianten

</div>
<figure class="pic h400" style="flex:0 0 auto"><img src="../screenshots/story/exam-pdf.jpg"><figcaption>Die gedruckte Kurzarbeit, Seite 1</figcaption></figure>
</div>

---

## Nachteilsausgleich, ohne eigene Liste

<figure class="pic h440"><img src="../screenshots/story/extensions.jpg"><figcaption>Zeitzuschlag und Großdruck (A3) stehen einmal im Kurs und gelten in jeder Prüfung; <b>Timer</b> gibt die Zeiten an den Examtimer für den Beamer, <b>Nachtermin anlegen</b> plant die Nachschrift für alle, die gefehlt haben – <em>niemand wird vergessen</em></figcaption></figure>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 2 · Oktober</span>

<p class="pain">26 Arbeiten, ein Wochenende. Bei der zwanzigsten ist man strenger als bei der ersten, und man weiß, wessen Heft man gerade liest.</p>

# Anonym korrigieren. Ohne Nachrechnen.

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/grading.jpg"></figure>
<div class="text">

## Korrigieren auf dem Scan

- Den Stapel einscannen: Examance ordnet jede Seite über den **QR-Aufkleber** zu; beim Korrigieren sehen Sie keinen Namen
- Haken und Halbe stempeln, **die Punkte zählen sich selbst**
- Kreuze bei Multiple Choice liest Examance, Sie prüfen nur Unsicheres
- Mit Stift, Maus oder Tablet

</div>
</div>

---

## Aufgabe für Aufgabe: jede Arbeit gleich streng

<figure class="pic h440"><img src="../screenshots/story/grading-pass.jpg"><figcaption>Aufgabe 3 der ganzen Klasse hintereinander, die Musterlösung daneben – <em>gleicher Maßstab für alle</em></figcaption></figure>

---

<div class="row">
<figure class="pic h440" style="flex:0 0 auto"><img src="../screenshots/story/results.jpg"></figure>
<div class="text">

## Das Ergebnis auf einen Blick

- Notenspiegel, Durchschnitt und Grenzfälle sofort nach der letzten Arbeit
- Notenschlüssel ändern und die Folgen direkt sehen
- Welche Aufgabe war zu schwer? Die Auswertung je Aufgabe zeigt es
- Die Noten landen von selbst im Notenbuch des Kurses, Export als CSV

</div>
</div>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 3 · November</span>

<p class="pain">Hefte austeilen, Fragen beantworten, Einsprüche nachrechnen und jede geänderte Note nachtragen.</p>

# Korrigiert zurückgeben, auch digital.

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/student.jpg"></figure>
<div class="text">

## Was die Schülerin sieht

- Ihre korrigierte Arbeit mit allen Anmerkungen, auf Wunsch mit Musterlösung
- Per Zettel mit QR-Code, E-Mail, **Artemis** oder als Rückmeldedatei für **Mebis**
- Verschlüsselt: den Schlüssel trägt nur ihr Link, auf Wunsch zusätzlich ein persönlicher Code
- Kein Konto, keine App: ein Browser genügt

</div>
</div>

---

## Ein Einspruch, fair beantwortet

<figure class="pic"><img src="../screenshots/story/objection.jpg" style="width:1152px"></figure>

<div class="cols" style="margin-top:20px; gap:28px">
<div class="card tint"><h3>Ohne Namen</h3><p style="margin:0">Die Schülerin schreibt zu einer Aufgabe. Sie lesen den Einspruch beim Korrigieren, neben ihrer Antwort, und sehen nicht, von wem er kommt.</p></div>
<div class="card tint"><h3>Unter demselben Link</h3><p style="margin:0">Punkte anpassen, antworten, senden: Die korrigierte Arbeit aktualisiert sich unter ihrem Link, die Note im Notenbuch folgt.</p></div>
</div>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 4 · Bis zum Halbjahr</span>

<p class="pain">Noten im Kalender, Referate auf Zetteln, Mitarbeit im Kopf. Und am Ende des Halbjahrs die große Rechnerei.</p>

# Jede Note an einem Ort. Das ganze Jahr.

---

## Die Startseite sagt, was heute zu tun ist

<figure class="pic h360"><img src="../screenshots/story/home.jpg"><figcaption>Offene Scans, halb bewertete Referate und unbeantwortete Einsprüche über alle Kurse – <em>nichts fällt durch</em></figcaption></figure>

---

## Das Notenbuch zeigt, wie sich jeder entwickelt

<figure class="pic h460" style="--h:460px"><img src="../screenshots/story/gradebook.jpg" style="height:460px;width:auto"><figcaption>Klausuren kommen von selbst hinein, Abfragen tippt man ein; die Farbe folgt der Note, rechts Schnitt und Trend, die Zeugnisnote schlägt Examance vor – <em>wer abrutscht, fällt sofort auf</em></figcaption></figure>

---

## Bewertungsbogen für das Projekt: vom KI-Agenten entworfen

<figure class="pic h340"><img src="../screenshots/story/rubric-ai.jpg" style="height:340px;width:auto"></figure>

<div class="chat across" style="margin-top:14px">
<div class="msg me"><span class="who">Frau Berger</span>Die 10a baut in Zweiergruppen eine Website. Mach mir einen Bewertungsbogen: Umsetzung für die Gruppe, Vorstellung für jeden einzeln.</div>
<div class="msg ai"><span class="who">KI-Agent</span>Angelegt: „Website-Projekt (Klasse 10)“ mit 4 Kriterien zur Umsetzung (HTML doppelt gewichtet) und 2 zur Vorstellung, Stufen 0–3.<span class="tool">rubric_create</span></div>
</div>

---

## Referate am Tag bewerten, mit einem Tipp je Kriterium

<figure class="pic"><img src="../screenshots/story/rubric-grading.jpg" style="width:1152px"><figcaption>Referate der Q12 in Gruppen: Gruppen und Termine plant Examance mit; die Gruppenwertung gilt für alle, der Vortrag zählt einzeln – <em>die Note steht, wenn der Vortrag endet</em></figcaption></figure>

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/phone.jpg"></figure>
<div class="text">

## Mitarbeit im Unterricht, am Handy

- Platz oder Namen antippen, Zeichen wählen: **sofort gespeichert**; ein Fehltipp ist mit „Rückgängig“ weg
- **Lückenloses Protokoll:** der Zeitpunkt des Eintrags steht fest, Änderungen behalten die alte Fassung, spätere Löschungen bleiben durchgestrichen; als CSV je Schüler oder Kurs
- **Ihr System:** Zeichen und ihren Wert legen Sie fest, gerechnet wird als Schnitt oder mit Punkten und eigenen Schwellen
- Daraus je Zeitraum, etwa dem Halbjahr, ein Notenvorschlag; Sie übernehmen oder ändern ihn

</div>
</div>

---

## Die Klasse so, wie sie sitzt

<figure class="pic h440"><img src="../screenshots/story/seating.jpg"><figcaption>Ein Tipp auf den Platz, und die Mitarbeit steht im Protokoll; am Platz stehen Anzahl und Zeichen des Zeitraums. Räume einmal anlegen, für jeden Kurs wiederverwenden; Sitzplan als PDF – <em>auch für die Vertretung</em></figcaption></figure>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 5 · Die ganze Zeit</span>

<p class="pain">Noten, Namen und Scans von Minderjährigen gehören zu den sensibelsten Daten einer Schule.</p>

# Schülerdaten sind nur mit Ihrem Schlüssel lesbar.

---

<span class="kicker">Datenschutz eingebaut, nicht angebaut</span>

## Was der Server sieht – und was nicht

<figure class="diagram" style="margin-top:6px"><img src="diagrams/what-server-sees.svg"></figure>

<p class="small" style="margin-top:10px"><strong>Keine KI in Examance:</strong> Examance spricht mit keinem KI-Anbieter. Ein KI-Agent erhält Schülerdaten nur, wenn die Administration es freischaltet, Ihre Ergebnisse auf dem Server liegen und Sie eine lokale oder selbst betriebene KI bestätigen. Ergebnisse auf Wunsch <em>nur in diesem Browser</em>.</p>

---

<!-- _class: chapter -->

<span class="kicker">Im Dezember</span>

<p class="pain">Die Kurzarbeit ist zurückgegeben, der Einspruch beantwortet, die Website-Projekte der 10a sind bewertet. Für die Zeugnisse liegen die Vorschläge bereit; abgetippt hat Frau Berger dafür nichts.</p>

# Das Wochenende gehört wieder ihr.

---

<!-- _class: center -->

<span class="kicker">Loslegen</span>

# Probieren Sie es aus.

<div class="steps four" style="margin-top:14px">
<div><b>Registrieren</b><span>Auf examance.de oder dem Server Ihrer Schule; nach der Freigabe anmelden, mit Passkey oder zwei Faktoren.</span></div>
<div><b>Beispieldaten hinzufügen</b><span>Drei Kurse mit Notenbuch, Referaten und Sitzplan, dazu zwei korrigierte Klausuren, alles erfunden.</span></div>
<div><b>Aufgaben schreiben</b><span>Selbst, aus der Fachschaft oder mit Ihrem KI-Agenten.</span></div>
<div><b>Klausur drucken</b><span>Scannen, anonym korrigieren, zurückgeben – das Notenbuch füllt sich selbst.</span></div>
</div>

<p class="small muted" style="margin-top:20px">Examance ist in der Beta: erst mit den Beispieldaten ausprobieren und vor echten Schülerdaten mit der Schule klären, was die Informationspräsentation beschreibt.</p>

<p class="lead" style="margin-top:10px">Ausprobieren: <strong>examance.de</strong> · Technik und Datenschutz im Detail: Informationspräsentation</p>
