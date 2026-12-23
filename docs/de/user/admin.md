---
editLink: false
---

# Für Administratorinnen und Administratoren

Die Administration einer Examance-Installation verwaltet **Konten und den Server**, sonst nichts. Diese Seite behandelt die Benutzerverwaltung in der App; Installation und Betrieb des Servers sind in [Einrichtung und Updates (Englisch)](../../hosting) und [Konten und Verwaltung (Englisch)](../../account_creation_and_management) beschrieben.

## Rollen {#roles}

- **Lehrkräfte** arbeiten mit Prüfungen, Aufgaben und Ergebnissen und sehen ausschließlich ihre eigenen.
- **Administratorinnen und Administratoren** verwalten nur Konten und den Server. Sie können keine Prüfungen oder Aufgaben anlegen oder öffnen; die App zeigt ihnen nur Benutzerverwaltung, Einstellungen und Hilfe. Wer verwaltet und selbst unterrichtet, nutzt **zwei Konten**.

Auch die Administration erhält keinen Zugriff auf die Prüfungsinhalte anderer, denn diese sind im Browser der Lehrkraft verschlüsselt. Die einzige Ausnahme sind [Layout-Meldungen](#layout-reports), die eine Lehrkraft bewusst sendet.

## Jemanden einladen {#invite}

**Benutzerverwaltung → Einladen**: Geben Sie eine E-Mail-Adresse ein und wählen Sie **Einladung senden**. Das Konto ist sofort freigegeben, und die Adresse gilt als bestätigt; die Person wählt über den Link in der E-Mail ein Passwort.

## Registrierungen freigeben {#approvals}

Personen können auch auf der Anmeldeseite ein **Konto beantragen**. Nachdem sie ihre E-Mail-Adresse bestätigt und ein Passwort gewählt haben, wartet die Registrierung unter **Freigaben** (es sei denn, ihre Domain ist immer erlaubt, siehe unten). **Freigeben** aktiviert das Konto und benachrichtigt die Person per E-Mail; **Ablehnen** löscht die Registrierung und sendet eine kurze Mitteilung.

![Offene Freigaben](../../screenshots/pitch/15-admin-approvals.jpg)

## Immer erlaubte Domains {#domains}

Registrierungen von Domains, die unter **Domains** aufgeführt sind, werden nach der Bestätigung der Adresse automatisch freigegeben, mit den dort gewählten Funktionen. Änderungen gelten nur für künftige Registrierungen.

Tragen Sie nur Domains ein, deren Postfächer Ihre Einrichtung selbst vergibt (zum Beispiel die eigene Domain der Schule), **nie öffentliche E-Mail-Anbieter**.

![Erlaubte Domains](../../screenshots/pitch/16-admin-domains.jpg)

## Funktionen pro Konto {#features}

Unter **Konten** legen Sie für jedes Konto fest, was es nutzen darf:

| Funktion | Wenn aus |
|---|---|
| **Schülerdaten und Ergebnisse auf dem Server** | Ergebnisse bleiben im Browser der Lehrkraft (nur Hybrid-Modus) |
| **LaTeX auf dem Server kompilieren** | der Browser kompiliert; der Schalter ist ohne Wirkung und ausgegraut, wenn auf dieser Installation der LaTeX-Dienst nicht eingerichtet ist |
| **Aufgaben teilen und übernehmen** | kein Teilen, kein Übernehmen geteilter Aufgaben |
| **Korrigierte Arbeiten per E-Mail und Artemis verschicken** | nur Zettel; eingeschaltet laufen E-Mail-Adressen und Artemis-Tokens über den Server, siehe [Per E-Mail verschicken](./students#email); E-Mail braucht außerdem einen auf dieser Installation eingerichteten Mailserver (sonst sehen Lehrkräfte sie ausgegraut) |
| **Schüler:innen bilden Gruppen selbst über einen Link** | der Reiter Plan bietet keinen Gruppen-Link, offene Links funktionieren nicht mehr; die Namen der Schüler:innen ohne Gruppe kann lesen, wer einen Link hat, siehe [Schüler:innen bilden Gruppen selbst](./criterion-sheets#team-signup) |
| **KI-Agenten (MCP) mit Prüfungen und Aufgaben arbeiten lassen** | das Konto kann keine Agenten-Zugänge erstellen; Ausschalten widerruft alle sofort, siehe [KI-Agenten](./agents#admin) |
| **KI-Agenten Zugriff auf Schülerdaten erlauben (nur lokale KI)** | Agenten-Zugänge erreichen keine Ergebnisse, Namen oder Scans; wirkt nur mit Ergebnissen auf dem Server und ist nur für eine lokale KI gedacht |

Beide KI-Agenten-Schalter sind für neue Konten und Domains aus, bis Sie sie einschalten. Prüfungen und Aufgaben liegen immer auf dem Server. Optionen, die ein Konto nicht nutzen darf, zeigt die App der Lehrkraft als „nicht freigeschaltet“ an. Funktionen lassen sich jederzeit ändern; schalten Sie „Schülerdaten auf dem Server“ ab, verschiebt die App die Ergebnisse dieser Lehrkraft beim nächsten Öffnen in ihren Browser. Dabei geht nichts verloren.

**Sichtbare Funktionen** blendet Teile der App für ein Konto aus, dieselben, die Lehrkräfte unter [Einstellungen › Funktionen](./settings#features) selbst abschalten können; bei einer Domain gilt das für künftige Registrierungen. Ausblenden dient einer schlichteren Oberfläche; wo eine Funktion den Server belastet oder personenbezogene Daten speichert, lehnt der Server auch neue Daten dazu ab: Kurslisten, Noten, Mitarbeitsnotizen, Scans, MC-Trainingsspenden, an Schüler:innen gesendete Ergebnisse und Einspruchsfristen. Vorhandene Daten bleiben lesbar und löschbar.

## Anmeldefaktoren zurücksetzen {#reset-factors}

Hat eine Lehrkraft ihr Telefon oder ihren Sicherheitsschlüssel verloren und auch keinen Backup-Code und keinen anderen Faktor mehr, setzen Sie unter **Konten** mit dem Schlüsselsymbol ihre Anmeldefaktoren zurück. Authenticator-App, Backup-Codes und alle Passkeys werden entfernt, und das Konto wird auf allen Geräten sofort abgemeldet. Sie wählen, was passiert ist:

| | **Gerät verloren** | **Verdacht auf Missbrauch** |
|---|---|---|
| Wann | Das Gerät ist weg oder defekt, sonst nichts | Jemand anderes könnte das Passwort kennen oder angemeldet sein |
| Passwort | gilt weiter | wird sofort gesperrt; ein Link für ein neues geht per E-Mail an die Person |
| Danach | Die Person meldet sich an und richtet einen neuen zweiten Faktor ein | Die Person wählt ein neues, anderes Passwort, gibt einmal ihren Wiederherstellungscode ein und richtet einen neuen zweiten Faktor ein |

Hat die Person ihre Daten bisher nur mit einem Passkey geöffnet, braucht sie auch bei „Gerät verloren“ danach ihren Wiederherstellungscode. Ein bereits gesperrtes Passwort bleibt gesperrt; sie erhält dann einen neuen Link.

Bei Verdacht auf Missbrauch beachten Sie zweierlei: Könnte auch das **E-Mail-Postfach** betroffen sein, lassen Sie zuerst dessen Passwort ändern. Und fragen Sie, ob der **Wiederherstellungscode** vorliegt; ohne ihn bleiben die bisherigen Schülerdaten und Korrekturen unlesbar. Kam die E-Mail nicht an, senden Sie sie mit **Link erneut senden** noch einmal.

Die Faktoren eines **Admin-Kontos**, auch Ihres eigenen, lassen sich nur auf dem Server zurücksetzen, siehe [Konten und Verwaltung (Englisch)](../../account_creation_and_management).

## Konten löschen {#delete-accounts}

Unter **Konten** können Sie auch Konten löschen (mit der Option, die Aufgaben ohne Namen zu behalten).

![Kontenverwaltung](../../screenshots/pitch/14-admin-accounts.jpg)

## Layout-Meldungen {#layout-reports}

Meldet eine Lehrkraft ein LaTeX-Layoutproblem, erhält die Administration eine E-Mail ohne Inhalt, und der Tab **Layout-Meldungen** zeigt die Beschreibung, den mitgesendeten LaTeX-Code, die PDFs und wer gemeldet hat.

- Hat die Lehrkraft der Veröffentlichung zugestimmt, lässt sich der Text unter **Für GitHub** in ein neues GitHub-Issue einfügen. Er enthält die Beschreibung der Lehrkraft, Art und Stelle des Fehlers und den LaTeX-Code der Aufgaben; der Prüfungskopf besteht aus Platzhaltern, und was sich nicht veröffentlichen lässt, ist als „left out“ vermerkt. Lesen Sie ihn vor dem Veröffentlichen auf Namen und andere persönliche Angaben durch. **Hängen Sie die PDFs und Dateien nicht an**: Die PDFs zeigen den vollständigen Prüfungskopf. Andernfalls darf die Meldung nicht veröffentlicht werden.
- **Als gelöst markieren** benachrichtigt die Lehrkraft per E-Mail, wahlweise mit einer Notiz.

## Wartungsmodus {#maintenance}

**Benutzerverwaltung → Wartung** kündigt ein Wartungsfenster mit Vorlaufzeit (auch 0 Minuten) und erwarteter Dauer an:

- Angemeldete Lehrkräfte werden **5 Minuten und 1 Minute** vorher erinnert (bei höchstens 1 Minute Vorlauf: sofort und 10 Sekunden vorher).
- Ab der zweiten Erinnerung ist die Anmeldung für alle außer der Administration pausiert.
- Ab Beginn können keine Prüfungsdaten mehr geändert werden, bis Sie die Wartung beenden.
- Auf Wunsch wird die Datenbank bei Beginn der Wartung gesichert; beginnen Sie Ihre Arbeiten erst, wenn die Sicherung fertig ist.

![Wartung ankündigen](../../screenshots/guide/admin-maintenance.jpg)

Die Zähler zeigen, wie viele Lehrkräfte online sind, wie viele die Ankündigung gesehen und wie viele bestätigt haben, dass sie gespeichert haben. Ist niemand mehr angemeldet, verkürzt **Jetzt beginnen** den Countdown.

Updates beim Deployment kündigen sich genauso an (5 Minuten vorher) und sichern die Datenbank immer vorher. Einzelheiten für den Betrieb: [Wartungsmodus (Englisch)](../../dev/maintenance_mode).
