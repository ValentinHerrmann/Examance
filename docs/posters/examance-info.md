---
marp: true
theme: examance-poster
size: a3
paginate: false
header: '![](../screenshots/pitch/examance-logo.png) Examance <em>· Funktionsweise, Datenschutz und Sicherheit</em>'
footer: 'Examance 0.10.1 (Beta) · Stand Dezember 2026 · Screenshots: echte Oberfläche mit Demodaten · Details: docs/data_flow_and_security.md · examance.de'
---

<span class="kicker">Teil 1 · Was Examance tut und wie</span>

# Klausuren in LaTeX setzen, auf Papier schreiben, anonym bewerten.

<p class="lead">Aufgabenbibliothek, Kurse mit Notenbuch, Klausursatz, anonyme Korrektur und Rückgabe an die Schüler:innen in einem – eine Web-Anwendung unter GPL-3.0 (Beta 0.10.1). Korrigiert wird auf Papier oder anonym am Bildschirm; Schülerdaten verschlüsselt der Browser, bevor sie gespeichert werden.</p>

<figure class="diagram" style="margin-top:14px"><img src="../pitches/diagrams/pipeline.svg"></figure>

<div class="band">

## Funktionen

<div class="feat">
<div class="card"><span class="tag blue">Erstellen</span><h3>Mit und ohne LaTeX</h3><p>Die Vorlage setzt Kopf, Punkte und Lösungsblatt; Bausteine per Klick, MC im Formular, Tippen in der Vorschau, Fehler mit Ursache. Für Profis: eine Quelle für Aufgabe und Lösung, Varianten, Versionen, LaTeX-Export.</p></div>
<div class="card"><span class="tag blue">Erstellen</span><h3>Klausur setzen</h3><p>Kurs wählen, Aufgaben anhaken, Layout per Vorlage; Gruppe B als punktgleiche Variante, der Nachtermin als eigene Version. Prüfung und Lösung als PDF, gesetzt im Browser oder auf dem Server.</p></div>
<div class="card"><span class="tag teal">Kurse und Noten</span><h3>Das ganze Schuljahr</h3><p>Mebis-Listen, Zeitzuschläge, Übergang ins nächste Schuljahr; Notenbuch mit Verlauf und Zeugnisvorschlag, Bewertungsbögen für Referate; Mitarbeit mit einem Tipp im Sitzplan, lückenlos protokolliert, nach dem System der Lehrkraft.</p></div>
<div class="card"><span class="tag teal">Gemeinsam</span><h3>Teilen und Vorschläge</h3><p>Nur Aufgabentexte, nie Schülerdaten. Kopien übernehmen, Verbesserungen vorschlagen, die Autorin entscheidet.</p></div>
<div class="card"><span class="tag amber">Korrigieren</span><h3>Papier oder Scan</h3><p>Punkte eintippen oder aus Excel einfügen – oder ein Scan-PDF: QR-Zuordnung, Stempel je Teilaufgabe, nach Aufgaben mit Musterlösung, MC-Erkennung mit Prüfansicht.</p></div>
<div class="card"><span class="tag blue">KI-Agent</span><h3>Aufgaben und Bögen entwerfen</h3><p>Examance enthält keine KI. Ihr KI-Agent (z. B. Claude Code, LM Studio) legt über den Examance-Connector Aufgaben, Varianten und Bewertungsbögen an; Schülerdaten nur mit Freigabe der Administration, nur für lokale oder selbst betriebene KI.</p></div>
<div class="card"><span class="tag green">Zurückgeben</span><h3>Link je Schüler:in</h3><p>Korrigierte Arbeit und Musterlösung verschlüsselt per Zettel, E-Mail, Artemis oder Mebis; Einsprüche je Aufgabe.</p></div>
<div class="card"><span class="tag green">Auswerten</span><h3>Statistik im Browser</h3><p>Notenspiegel, Grenzfälle, Aufgabenqualität, Variantenvergleich; Namen nur in Notenliste und Export.</p></div>
<div class="card"><span class="tag red">Betrieb</span><h3>Offen und selbst betreibbar</h3><p>SvelteKit im Browser; FastAPI, PostgreSQL, Redis in Docker. LaTeX als WASM oder mit TeX Live auf dem Server.</p></div>
</div>
</div>

<div class="cols band" style="gap:14px; grid-template-columns: repeat(4, 1fr)">
<figure class="shot"><div class="snips mini tiny"><figure><img class="chip" src="../screenshots/story/snippet-math-chip.png"><img class="out" src="../screenshots/story/snippet-math.png"></figure><figure><img class="chip" src="../screenshots/story/snippet-cs-chip.png"><img class="out" src="../screenshots/story/snippet-cs.png"></figure><figure><img class="chip" src="../screenshots/story/snippet-phys-chip.png"><img class="out" src="../screenshots/story/snippet-phys.png"></figure><figure><img class="chip" src="../screenshots/story/snippet-chem-chip.png"><img class="out" src="../screenshots/story/snippet-chem.png"></figure><figure><img class="chip" src="../screenshots/story/snippet-bio-chip.png"><img class="out" src="../screenshots/story/snippet-bio.png"></figure><figure><img class="chip" src="../screenshots/story/snippet-lang-chip.png"><img class="out" src="../screenshots/story/snippet-lang.png"></figure></div><figcaption>Fachbausteine per Klick</figcaption></figure>
<figure class="shot"><img style="height:150px; object-fit:cover; object-position:top left" src="../screenshots/story/grading.jpg"><figcaption>Korrektur ohne Namen</figcaption></figure>
<figure class="shot"><img style="height:150px; object-fit:cover; object-position:top left" src="../screenshots/story/gradebook.jpg"><figcaption>Notenbuch: Prüfungen zählen mit</figcaption></figure>
<figure class="shot"><img style="height:150px; object-fit:cover; object-position:top left" src="../screenshots/pitch/08d-student-result.jpg"><figcaption>Rückgabe: korrigierte Arbeit per Link</figcaption></figure>
</div>

---

<span class="kicker">Teil 2 · Datenschutz und Sicherheit</span>

# Der Server speichert, was er nicht lesen kann.

<figure class="diagram" style="margin-top:10px"><img src="../pitches/diagrams/what-server-sees.svg"></figure>

<div class="band">

## Schlüsselhierarchie

<figure class="diagram"><img src="../pitches/diagrams/key-hierarchy.svg"></figure>
</div>

<div class="cols band" style="gap:16px; grid-template-columns: 1fr 1fr 1fr">
<div class="card"><h3>Anmeldung</h3><p>Passkey allein oder zwei von drei Faktoren: Passwort, Authenticator-App, Passkey. Erst nach dem ersten Faktor erfährt man, welche fehlen. Zeitweise Sperre nach Fehlversuchen.</p></div>
<div class="card"><h3>Speicherort pro Konto</h3><p><strong>Server-Modus:</strong> Ergebnisse als Chiffrat auf dem Server, mehrere Geräte. <strong>Hybrid:</strong> Ergebnisse nur in diesem Browser. Wechsel = geprüfter Umzug. Gelöschtes 7 Tage im Papierkorb.</p></div>
<div class="card"><h3>Administration</h3><p>Gibt Konten frei, setzt Faktoren zurück und schaltet pro Konto Server-Ergebnisse, Server-LaTeX, Teilen, Versand und KI-Agenten. Kein Zugriff auf Klausuren, Aufgaben oder Ergebnisse.</p></div>
</div>

<div class="cols band" style="gap:16px">
<div class="card warn"><h3>Offen gesagt</h3><p>Sitzungsschlüssel versiegelt in <code>sessionStorage</code>, solange der Tab entsperrt ist (Skript auf derselben Origin kann ihn nutzen) · LaTeX, Klausurmetadaten und Gesamtpunktzahl lesbar auf dem Server · TOTP nicht Zero-Knowledge · das Passwort erreicht beim Anmelden den Server (gespeichert nur als Hash) · pseudonym ist nicht anonym.</p></div>
<div class="card tint"><h3>Vor einem Einsatz</h3><p>Rechtsgrundlage, Aufbewahrungsfrist, Betriebsmodell (selbst, Dienstleister, privat), DSFA und Verzeichnis, Regel für private Geräte. Vorlagen liegen bei – Arbeitsvorlagen, keine Rechtsberatung. Vorschlag: erst ein begrenzter Pilot.</p></div>
</div>
