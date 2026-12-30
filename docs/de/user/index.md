---
editLink: false
---

# Erste Schritte

Examance begleitet eine Prüfung von Anfang bis Ende: Aufgaben sammeln, die Prüfung setzen, die gescannten Bögen einlesen, anonym korrigieren und die Ergebnisse auswerten. Alles Sensible (Namen, Scans, Anmerkungen, Punkte) wird in deinem Browser verschlüsselt, bevor es gespeichert wird. Der Schlüssel wird in deinem Browser entsperrt und nie an den Server gesendet; dort liegen diese Daten nur als Chiffrat. Wie mit deinem Passwort umgegangen wird: [Verschlüsselung](./security#encryption).

Dieses Benutzerhandbuch erklärt jede Seite im Detail. In der App öffnen die **?**-Schaltflächen (oder **F1**) eine kurze Hilfe zur aktuellen Seite, mit Links auf den passenden Abschnitt hier.

![Prüfungsliste](../../screenshots/pitch/01-dashboard.jpg)

## 1. Konto erhalten {#account}

Alle melden sich mit einem Konto auf einem Examance-Server an. Es gibt drei Wege zu einem Konto:

- **Einladung**: Eine Administratorin oder ein Administrator deiner Installation lädt deine E-Mail-Adresse ein; du folgst dem Link und wählst ein Passwort.
- **Konto beantragen** auf der Anmeldeseite: Du gibst deine E-Mail-Adresse ein, folgst dem Bestätigungslink und wählst ein Passwort; erst dann entsteht das Konto. Steht die Domain deiner Schule auf der Liste der erlaubten Domains der Installation, ist das Konto sofort aktiv. Andernfalls gibt die Administration es zuerst frei: Bis dahin meldet die Anmeldung nur „wartet auf Freigabe“, und du erhältst eine E-Mail, sobald das Konto freigeschaltet ist.
- **Einrichtung durch den Betrieb** bei der Installation des Servers.

Die Beantragungsseite verrät bewusst nicht, ob es für eine Adresse bereits ein Konto gibt. Kommt die E-Mail nicht an, sieh im Spam-Ordner nach.

Deine Administration legt außerdem fest, was dein Konto nutzen darf (Ergebnisse auf dem Server, LaTeX auf dem Server, Aufgaben teilen). Optionen, die du nicht nutzen darfst, zeigt die App als „nicht freigeschaltet“ an.

## 2. Zweiten Faktor einrichten {#second-factor}

Bei der ersten Anmeldung richtest du einen zweiten Anmeldefaktor ein: einen **Passkey** (wird zuerst angeboten) oder eine **Authenticator-App**. Richte nach Möglichkeit beides ein, dazu ein Passwort: Dann ist der Verlust eines einzelnen Faktors nur lästig. Einzelheiten: [Anmeldung und Sicherheit](./security#factors).

![Zweiter Faktor bei der Anmeldung](../../screenshots/pitch/12-signin-second-factor.jpg)

### Wiederherstellungscode aufbewahren {#recovery-code}

Examance zeigt dir einen **Wiederherstellungscode** genau einmal. Bewahre ihn außerhalb des Browsers auf, auf Papier oder in einem Passwortmanager: Ohne dein Passwort oder diesen Code lassen sich deine verschlüsselten Daten nicht wiederherstellen, auch nicht durch die Administration. Siehe [Passwort vergessen](./security#reset-password).

## 3. Speicherort der Ergebnisse wählen {#storage}

Bei der ersten Anmeldung wählst du einen Speicherort für dein Konto. Es gibt keine Voreinstellung; die Wahl gilt in jedem Browser, den du verwendest.

| Modus | Aufgaben und Prüfungen | Ergebnisse (Schülerdaten, Scans, Punkte) |
|---|---|---|
| **Alles auf dem Server** | auf dem Server | auf dem Server, verschlüsselt; in jedem Browser deines Kontos verfügbar |
| **Hybrid** | auf dem Server | nur in dem Browser, in dem du sie erfasst hast, verschlüsselt in dessen lokaler Datenbank |

Sichere im Hybrid-Modus deine Ergebnisse regelmäßig mit einem [`.examance`-Archiv](./backup), denn sie liegen nur in diesem einen Browser. Den Modus kannst du später in den [Einstellungen](./settings#switching) wechseln; Examance verschiebt die Ergebnisse Prüfung für Prüfung und prüft, dass alles angekommen ist, bevor es umschaltet. Ob „Alles auf dem Server“ angeboten wird, hängt von deiner Installation ab.

![Wahl des Speicherorts](../../screenshots/pitch/13-storage-choice.jpg)

## 4. Mit Beispieldaten ausprobieren {#example-data}

In der noch leeren Prüfungsübersicht legt **Beispieldaten hinzufügen** Beispielaufgaben, zwei Beispielprüfungen und korrigierte Bögen erfundener Schüler:innen an, darunter gescannte. Sie werden nicht geteilt, wie deine eigenen Daten gespeichert und verschlüsselt und lassen sich wie jede andere Prüfung und Aufgabe löschen.

Noch nie mit LaTeX gearbeitet? [Ohne LaTeX-Kenntnisse starten](./exercises#without-latex) zeigt, wie du trotzdem Aufgaben schreibst.

## Sich zurechtfinden {#navigation}

- Die **Startseite** zeigt, was offen ist (unbewertete Scans, unbeantwortete Einsprüche, Prüfungen nach ihrem Aufbewahrungsdatum, ehemalige Schüler:innen zum Löschen), deine Kurse mit ihren offenen Noten zum Weitermachen und **Note eintragen** und die neuesten Prüfungen mit einer Schaltfläche für ihren nächsten Schritt.
- Die **Navigationsleiste** führt zur Startseite, zu den Prüfungen, zur Aufgabenbibliothek, zu den Kursen, zur Auswertung, zu den Einstellungen und zum Hilfebereich. Dort lassen sich auch Sprache und Farbschema umschalten.
- Jede Prüfung hat eigene nummerierte Schritte in einer Seitenleiste (auf dem Handy: dem Menü), jeweils mit einem Status-Abzeichen: **Aufgaben**, **Layout**, **Schüler:innen**, **Drucken**, **Scans**, **Digitale Korrektur** oder **Papierkorrektur**, **Ergebnisse**, **Einsicht**, **Export**; darüber zeigt die **Übersicht** die Angaben der Prüfung. Jeder Schritt hat oben rechts eine Schaltfläche **Weiter: …**. Siehe [Die Schritte einer Prüfung](./exams#steps).
- **Viele Namen sind anklickbar.** Aufgaben öffnen sich überall direkt im Editor (im Schritt **Aufgaben**, beim Korrigieren, in der Auswertung); Prüfungen in der Bibliothek öffnen sich als Übersicht mit **In neuem Tab öffnen**. Namen mit dem Symbol **↗**, etwa Schüler:innen, öffnen sich in einem neuen Tab, damit ungespeicherte Arbeit im aktuellen Tab erhalten bleibt.
- Das **Arbeitsbereich-Menü** enthält Import, Sicherung und Export deines gesamten Arbeitsbereichs.

## Hilfe und Dokumentation {#help-and-docs}

- **?** neben einer Überschrift oder **F1** öffnet die Hilfe zur jeweiligen Seite. Sie gibt eine schnelle Orientierung; **Mehr in der Dokumentation** führt zum passenden Abschnitt dieses Handbuchs.
- **Vollständiges Handbuch öffnen** am Ende des Hilfebereichs zeigt alle Hilfethemen auf einer Seite. Es ist auch von der Anmeldeseite aus verlinkt.
- **Dokumentation** in der Fußzeile öffnet dieses Handbuch.
- In diesem Handbuch vergrößert ein Klick einen Screenshot; ein zweiter Klick oder **Esc** schließt ihn.
- [Infomaterial](./material): Foliensätze und Poster mit einem Rundgang in Screenshots und einer Erklärung zu Datenschutz und Sicherheit, auf Deutsch.

![Der Hilfe-Dialog mit Links in dieses Handbuch](../../screenshots/guide/help-dialog.jpg)

## Nächste Schritte {#next-steps}

- [Von der Aufgabe zur Auswertung](./workflow): der übliche Ablauf, Schritt für Schritt.
- [Aufgabenbibliothek](./exercises) und [Prüfung erstellen](./exams), um deine erste Prüfung vorzubereiten.
- [Löschen rückgängig machen (Papierkorb)](./trash): versehentlich gelöscht? Es bleibt 7 Tage im Papierkorb.
- [Datenfluss und Sicherheit (Englisch)](../../data_flow_and_security): wie die Verschlüsselung funktioniert, für technisch Interessierte.
