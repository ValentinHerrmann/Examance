---
editLink: false
---

# KI-Agenten (MCP)

Ein KI-Agent wie **Claude Code**, Claude Desktop oder eine lokale KI in LM Studio kann mit Ihrem Examance-Konto arbeiten: Ihre Aufgabensammlung durchsehen, neue Aufgaben schreiben, prüfen, ob sie sich kompilieren lassen, und Prüfungen zusammenstellen. Der Agent läuft auf **Ihrem Rechner** und erreicht Examance über einen kleinen **Connector** (MCP), den Sie in Examance herunterladen. Examance selbst spricht nie mit dem KI-Anbieter.

Ob Ihr Konto Agenten verwenden darf, entscheidet die Administration Ihrer Installation. Darf es das nicht, steht das in den Einstellungen, und Sie können keine Zugänge erstellen.

## Connector einrichten {#setup}

1. Installieren Sie [Node.js](https://nodejs.org/) 22 oder neuer auf Ihrem Rechner.
2. Öffnen Sie in Examance **Einstellungen → KI-Agenten (MCP)** und klicken Sie auf **Connector herunterladen**. Speichern Sie die Datei `examance-mcp.mjs` in einem Ordner Ihrer Wahl.
3. Erstellen Sie einen Zugang (siehe unten) und kopieren Sie ihn.
4. Tragen Sie den Connector in Ihrem KI-Client ein. Die Einstellungen zeigen einen fertigen Befehl für **Claude Code** und einen Konfigurationsblock für **andere MCP-Clients** (Claude Desktop, LM Studio, Cline, …). Ersetzen Sie `/path/to/examance-mcp.mjs` durch den Speicherort der Datei und `exa_…` durch Ihren Zugang.

Beim ersten Kompilieren lädt der Connector die LaTeX-Engine und die LaTeX-Dateien (etwa 100 MB) herunter und legt sie in einem Cache-Ordner auf Ihrem Rechner ab; spätere Kompiliervorgänge sind dann schnell. Melden die Einstellungen den Connector als **veraltet**, laden Sie ihn neu herunter.

## Schnellere Antworten {#speed}

Die meiste Wartezeit entsteht beim Nachdenken des KI-Clients, nicht in Examance. In Claude Code laden die lesenden Werkzeuge des Connectors sofort; die übrigen laden erst, wenn der Agent sie braucht, was einen zusätzlichen Schritt kostet. Starten Sie Claude Code mit `ENABLE_TOOL_SEARCH=false`, damit alle Werkzeuge sofort laden. `claude --debug=mcp` zeigt, wie lange jeder Werkzeugaufruf auf Examance-Seite gedauert hat.

Dateien auf Ihrem Rechner lesen und schreiben Agenten nur **im Ordner, in dem Sie sie gestartet haben** (und im Cache des Connectors): Bilder zum Anhängen und PDFs, die sie kompilieren.

## Zugang erstellen {#token}

**Neuer Zugang** in den Einstellungen öffnet einen Dialog:

- **Name**: damit Sie den Zugang später wiedererkennen, etwa „Claude Code am Schul-Laptop“.
- **Gültig für**: 1, 7, 30 oder 90 Tage. Danach funktioniert der Zugang nicht mehr.
- **Berechtigungen**: Haken Sie nur an, was der Agent braucht (siehe unten). Berechtigungen, die Ihr Konto gerade nicht nutzen kann, sind mit dem Grund ausgegraut.
- **Bestätigen Sie, dass Sie es sind**, mit Passwort, Authenticator-Code oder Passkey.

Der Zugang wird **nur einmal** angezeigt. Kopieren Sie ihn direkt in die Konfiguration Ihres KI-Clients und bewahren Sie ihn wie ein Passwort auf.

## Berechtigungen {#permissions}

| Berechtigung | Was der Agent darf |
|---|---|
| Aufgaben lesen | Ihre Aufgaben mit allen Varianten und Versionen lesen, ihre Dateien auf Ihrem Rechner speichern und sie kompilieren |
| Aufgaben schreiben | Aufgaben anlegen, einer Aufgabe **Varianten** hinzufügen und Aufgaben duplizieren; Name, Thema, Jahrgangsstufe und Fach aller Varianten auf einmal ändern, Aufgaben als Favorit markieren oder archivieren; Bilder und PDFs anhängen, umbenennen und entfernen. Jede Änderung am Aufgabentext wird als **neue Version** gespeichert, Ihre bisherige Version bleibt erhalten. Löschen verschiebt eine Aufgabe in den [Papierkorb](./trash). |
| Prüfungen lesen | Ihre Prüfungen mit Aufgaben und Reihenfolge lesen und kompilieren |
| Prüfungen schreiben | Prüfungen anlegen und duplizieren (nie mit Schülerinnen, Schülern oder Ergebnissen), ihre Angaben ändern, Aufgaben hinzufügen, entfernen und umordnen sowie **Versionen** hinzufügen oder entfernen (Gruppen B–D und Nachschriften, wie in der App mit punktgleichen Varianten gefüllt). Löschen kann ein Agent Prüfungen nicht. |
| Geteilte Aufgaben | In Aufgaben suchen, die Kolleginnen und Kollegen geteilt haben, und sie in die eigene Sammlung übernehmen |
| Auf dem Server kompilieren | Nur als Ausweg, wenn die Engine auf Ihrem Rechner versagt |

Drucklayout, Schülerinnen und Schüler, Scannen und Korrigieren bleiben in der App.

## Schülerdaten {#student-data}

Die vier Berechtigungen für Schülerdaten (Ergebnisse, Namen, Scans, Punkte vorschlagen) erscheinen nur, wenn Ihre Administration sie freigegeben hat und Ihre Ergebnisse **auf dem Server** liegen. Im Modus „Ergebnisse nur in diesem Browser“ kann ein Agent keine Schülerdaten erreichen.

Diese Berechtigungen sind **nur für eine lokale oder selbst betriebene KI** gedacht: Schülerdaten dürfen keinen Cloud-KI-Dienst erreichen. Der Dialog lässt Sie das bestätigen und markiert die betroffenen Berechtigungen. Der Connector gibt Schülerdaten außerdem nur weiter, wenn er mit `--allow-student-data` gestartet wird.

Die Werkzeuge des Connectors für Schülerdaten sind noch in Arbeit; die Berechtigungen lassen sich schon setzen.

## Punktvorschläge {#suggestions}

Mit **Punkte vorschlagen** darf ein Agent Punkte vorschlagen; er bewertet nie selbst. Ein Vorschlag erscheint beim Korrigieren mit einem **KI**-Abzeichen und der Begründung des Agenten und zählt erst, wenn Sie ihn **bestätigen**. Solange ein Vorschlag offen ist, lassen sich Ergebnisse nicht teilen, verschicken oder exportieren. Nach der EU-KI-Verordnung ist KI, die Lernergebnisse bewertet, Hochrisiko-KI, und nach Art. 22 DSGVO darf keine Note allein automatisiert entschieden werden: Prüfen Sie jeden Vorschlag selbst.

## Zugang widerrufen {#revoke}

**Widerrufen** neben einem Zugang in den Einstellungen beendet ihn sofort, ohne Rückfrage. Widerrufen Sie einen Zugang, sobald Sie ihn nicht mehr brauchen oder vermuten, dass jemand anderes ihn hat. Die Einstellungen zeigen außerdem, wann jeder Zugang zuletzt benutzt wurde und mit welcher Connector-Version.

## Für Administratoren {#admin}

Zwei Schalter je Konto und je freigegebener Domain steuern Agenten: **KI-Agenten (MCP) mit Prüfungen und Aufgaben arbeiten lassen** und **KI-Agenten Zugriff auf Schülerdaten erlauben (nur lokale KI)**. Beide sind standardmäßig **aus**. Wer KI-Agenten ausschaltet, widerruft sofort alle Zugänge des Kontos; wer Schülerdaten ausschaltet, entfernt die Schlüsselkopien der Zugänge, sodass deren Schülerdaten-Berechtigungen nicht mehr wirken.
