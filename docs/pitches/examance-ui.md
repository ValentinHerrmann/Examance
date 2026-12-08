---
marp: true
theme: examance
paginate: true
size: 16:9
header: '![](../screenshots/pitch/examance-logo.png) Examance <em>· examance.de</em>'
footer: 'Examance 0.10 (Beta) · Stand Dezember 2026 · Echte Oberfläche mit Demodaten, keine echten Schülerdaten · Chatverläufe nachgestellt'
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

<p class="lead" style="margin-bottom:22px">Wir begleiten sie durch ein Schuljahr: eine Klausur vorbereiten, korrigieren, zurückgeben und die Noten des Jahres führen. Drei Dinge machen Examance dabei anders:</p>

<div class="cols3">
<div class="card tint"><h3>Fair, weil anonym</h3><p style="margin:0">Ein QR-Aufkleber ersetzt den Namen. Sie bewerten die Leistung, nicht die Person, und vergleichen Aufgabe für Aufgabe.</p></div>
<div class="card tint"><h3>Schneller, weil verbunden</h3><p style="margin:0">Aufgabe, Klausur, Scan, Punkte, Rückgabe und Notenbuch hängen zusammen. Nichts wird zweimal abgetippt.</p></div>
<div class="card ok"><h3>Sicher, weil verschlüsselt</h3><p style="margin:0">Schülerdaten verschlüsselt Ihr Browser, bevor sie gespeichert werden. Der Server kann sie nicht lesen.</p></div>
</div>

<p class="small muted" style="margin-top:22px">Die Personen, Kurse und Arbeiten auf den folgenden Folien sind erfunden; die Oberfläche ist echt.</p>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 1 · September</span>

<p class="pain">Die erste Kurzarbeit steht an. Aufgaben liegen verstreut in alten Word-Dateien, die B-Gruppe wird von Hand abgeändert, der Erwartungshorizont in einer dritten Datei.</p>

# Einmal schreiben. Jedes Jahr wiederverwenden.

---

<div class="row">
<figure class="pic h400" style="flex:0 0 auto"><img src="../screenshots/story/library.jpg"></figure>
<div class="text">

## Die eigene Aufgabenbibliothek

- Jede Aufgabe mit Thema, Klasse, Punkten und Erwartungshorizont
- **Varianten** A und B in einer Gruppe, mit Versionen
- Sehen, in welcher Prüfung eine Aufgabe schon lief
- Mit Kolleginnen und Kollegen **teilen** und Änderungen vorschlagen

</div>
</div>

---

## Ihr KI-Assistent schreibt die Aufgabe, Sie entscheiden

<figure class="pic h360"><img src="../screenshots/story/ai-exercise.jpg"></figure>

<div class="chat across" style="margin-top:14px">
<div class="msg me"><span class="who">Frau Berger</span>Schreib mir eine Aufgabe zu SQL-JOINs für die 10. Klasse, 6 BE, mit Erwartungshorizont. Und gleich eine Variante B.</div>
<div class="msg ai"><span class="who">KI-Assistent</span>Fertig: „SQL-Abfragen mit JOIN“ (Verbund, Gruppieren) und Variante B mit anderer Klasse und anderem Datum. Beide kompilieren.<span class="tool">exercise_create · exercise_create_variant</span></div>
</div>

---

<div class="row">
<div class="text">

## Mit jeder KI, die Sie mögen

- Der **Examance-Connector** verbindet jeden MCP-fähigen KI-Client (z. B. Claude oder ein lokales Modell in LM Studio) mit Ihrer Bibliothek
- Die KI legt Aufgaben, Varianten, Prüfungen und **Bewertungsbögen** an und ändert sie, in Ihrer LaTeX-Vorlage
- Jede Änderung ist eine neue Version: **nichts geht verloren**
- Sie geben fein frei, was die KI darf; **Schülerdaten sieht sie nicht**, außer Sie erlauben es ausdrücklich für ein lokales Modell

</div>
<div class="card tint" style="flex:0 0 420px">
<h3>Ein Zugang, genau so viel wie nötig</h3>
<p class="small">„KI-Assistent für Aufgaben“</p>
<p><span class="tag green">Aufgaben lesen · schreiben</span><span class="tag green">Prüfungen lesen · schreiben</span><span class="tag green">Bewertungsbögen lesen · schreiben</span><span class="tag">Schülerdaten: aus</span></p>
<p class="small muted" style="margin:0">Gültig 30 Tage, jederzeit widerrufbar.</p>
</div>
</div>

---

<div class="row">
<div class="text">

## Druckfertig in Minuten

- Aufgaben in die Prüfung ziehen, Punkte und Notenschlüssel stehen
- Gesetzt in LaTeX: saubere Formeln, Code und Grafiken
- **QR-Feld** statt Namensfeld, Erwartungshorizont auf Knopfdruck
- Varianten, Nachschreiber und große Schrift für einzelne Schüler

</div>
<figure class="pic h400" style="flex:0 0 auto"><img src="../screenshots/story/exam-pdf.jpg"><figcaption>Die gedruckte Kurzarbeit, Seite 1</figcaption></figure>
</div>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 2 · Oktober</span>

<p class="pain">26 Arbeiten, ein Wochenende. Bei der zwanzigsten ist man strenger als bei der ersten, und man weiß, wessen Heft man gerade liest.</p>

# Anonym korrigieren. In der halben Zeit.

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/grading.jpg"></figure>
<div class="text">

## Korrigieren auf dem Scan

- Den Stapel einscannen: Examance ordnet jede Seite über den **QR-Aufkleber** zu, ohne Namen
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

<span class="kicker">Kapitel 3 · Rückgabe</span>

<p class="pain">Hefte austeilen, Fragen beantworten, Einsprüche nachrechnen, Nachschreiber nicht vergessen.</p>

# Korrigiert zurückgeben, auch digital.

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/student.jpg"></figure>
<div class="text">

## Was die Schülerin sieht

- Ihre korrigierte Arbeit mit allen Anmerkungen und die Musterlösung
- Per Zettel mit QR-Code, E-Mail, **Artemis** oder als Rückmeldedatei für **Mebis**
- Geöffnet nur mit ihrem persönlichen Schlüssel
- Einspruch zu einer Aufgabe: Sie sehen ihn **ohne Namen** und antworten direkt
- Nachschreiber bekommen ihre eigene Version im selben Ablauf

</div>
</div>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 4 · Das ganze Schuljahr</span>

<p class="pain">Noten im Kalender, Referate auf Zetteln, Mitarbeit im Kopf. Und am Ende des Halbjahrs die große Rechnerei.</p>

# Jede Note an einem Ort. Das ganze Jahr.

---

## Die Startseite sagt, was heute zu tun ist

<figure class="pic h360"><img src="../screenshots/story/home.jpg"><figcaption>Offene Scans, halb bewertete Referate und unbeantwortete Einsprüche über alle Kurse – <em>nichts fällt durch</em></figcaption></figure>

---

## Das Notenbuch zeigt, wie sich jeder entwickelt

<figure class="pic h460" style="--h:460px"><img src="../screenshots/story/gradebook.jpg" style="height:460px;width:auto"><figcaption>Klausuren kommen von selbst hinein, Abfragen tippt man ein. Die Farbe folgt der Note – <em>wer abrutscht, fällt sofort auf</em></figcaption></figure>

---

## Bewertungsbogen für das Projekt: von der KI vorgeschlagen

<figure class="pic h340"><img src="../screenshots/story/rubric-ai.jpg" style="height:340px;width:auto"></figure>

<div class="chat across" style="margin-top:14px">
<div class="msg me"><span class="who">Frau Berger</span>Die 10a baut in Zweiergruppen eine Website. Mach mir einen Bewertungsbogen: Umsetzung für die Gruppe, Vorstellung für jeden einzeln.</div>
<div class="msg ai"><span class="who">KI-Assistent</span>Angelegt: „Website-Projekt (Klasse 10)“ mit 4 Kriterien zur Umsetzung (HTML doppelt gewichtet) und 2 zur Vorstellung, Stufen 0–3.<span class="tool">rubric_create</span></div>
</div>

---

## Referate am Tag bewerten, mit einem Tipp je Kriterium

<figure class="pic"><img src="../screenshots/story/rubric-grading.jpg" style="width:1152px"><figcaption>Gruppen und Termine plant Examance mit; die Gruppenwertung gilt für alle, der Vortrag zählt einzeln – <em>die Note steht, wenn der Vortrag endet</em></figcaption></figure>

---

<div class="row">
<figure class="pic h480" style="flex:0 0 auto"><img src="../screenshots/story/phone.jpg"></figure>
<div class="text">

## Mitarbeit im Unterricht, am Handy

- Auf den Namen tippen, Zeichen wählen: **gespeichert**
- Kommentar dazu, wenn es zählt
- Am Halbjahr schlägt Examance eine Note vor, Sie übernehmen sie ins Notenbuch
- Jede Änderung bleibt nachvollziehbar protokolliert

</div>
</div>

---

## Die Klasse so, wie sie sitzt

<figure class="pic h440"><img src="../screenshots/story/seating.jpg"><figcaption>Räume einmal anlegen, für jeden Kurs wiederverwenden; Einträge direkt am Platz, Sitzplan als PDF zum Aushang – <em>auch für die Vertretung</em></figcaption></figure>

---

<!-- _class: chapter -->

<span class="kicker">Kapitel 5 · Vertrauen</span>

<p class="pain">Noten, Namen und Scans von Minderjährigen gehören zu den sensibelsten Daten einer Schule.</p>

# Schülerdaten sind nur mit Ihrem Schlüssel lesbar.

---

<span class="kicker">Datenschutz eingebaut, nicht angebaut</span>

## Was der Server sieht – und was nicht

<figure class="diagram" style="margin-top:6px"><img src="diagrams/what-server-sees.svg"></figure>

<p class="lead" style="margin-top:12px">Inhalte mit jeder KI; Schülerdaten nur, wenn Sie es erlauben, und nur lokal. Ergebnisse auf Wunsch <em>nur in diesem Browser</em>.</p>

---

<!-- _class: center -->

<span class="kicker">Loslegen</span>

# In zehn Minuten die erste eigene Klausur.

<div class="steps four" style="margin-top:14px">
<div><b>Konto anlegen</b><span>Auf examance.de oder dem Server Ihrer Schule; Passkey oder zwei Faktoren.</span></div>
<div><b>Beispieldaten laden</b><span>Drei Kurse mit Notenbuch, Referaten, Sitzplan und zwei korrigierte Klausuren zum Ausprobieren.</span></div>
<div><b>Aufgaben schreiben</b><span>Selbst, aus der geteilten Bibliothek oder mit Ihrem KI-Assistenten.</span></div>
<div><b>Klausur drucken</b><span>Scannen, anonym korrigieren, zurückgeben – das Notenbuch füllt sich selbst.</span></div>
</div>

<p class="lead" style="margin-top:24px">Ausprobieren: <strong>examance.de</strong> · Technik und Datenschutz im Detail: Informationspräsentation</p>
