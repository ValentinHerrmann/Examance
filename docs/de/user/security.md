---
editLink: false
---

# Anmeldung und Sicherheit

Examance schützt zwei Dinge getrennt: den **Zugang zu deinem Konto** (Anmeldefaktoren) und den **Zugang zu deinen Daten** (der Verschlüsselungsschlüssel, den nur du besitzt). Diese Seite erklärt beides und was zu tun ist, wenn ein Passwort, Telefon oder Gerät verloren geht.

## Anmeldefaktoren {#factors}

Du meldest dich mit einem **Passkey allein** oder mit **zwei von drei Faktoren** an:

| Faktor | Allein ausreichend? | Kann deine verschlüsselten Daten öffnen? |
|---|---|---|
| **Passwort** | nein | ja |
| **Authenticator-App** (sechsstellige Codes) | nein | nein: ihr Geheimnis liegt auf dem Server, und sechs Ziffern reichen nicht, um daraus einen Schlüssel abzuleiten |
| **Passkey** (Fingerabdruck, Gesicht oder Geräte-PIN) | ja | hängt vom Gerät ab, siehe unten |

Ein erratenes Passwort allein nützt nichts. Bei der ersten Anmeldung richtest du den zweiten Faktor ein: einen Passkey (wird zuerst angeboten) oder eine Authenticator-App.

**Richte nach Möglichkeit alle drei ein.** Dann ist der Verlust eines einzelnen Faktors nur lästig. Mit genau zwei bedeutet der Verlust eines Faktors, dass nur die Administration dir wieder Zugang verschaffen kann, und zwar nur zum Konto, nicht zu den verschlüsselten Daten.

![Zweiter Faktor bei der ersten Anmeldung](../../screenshots/pitch/12-signin-second-factor.jpg)

### Einstellungen → Anmeldung und Sicherheit {#security-page}

Der Abschnitt **Anmeldung und Sicherheit** der Einstellungen zeigt für jeden Faktor, ob er eingerichtet ist, wann er zuletzt verwendet wurde und ob er auch deine verschlüsselten Daten öffnen kann. Hier fügst du Faktoren hinzu und entfernst sie, änderst dein Passwort und ersetzt deine Codes.

![Anmeldefaktoren](../../screenshots/guide/settings-security.jpg)

### Änderungen bestätigen {#confirm}

Bevor du in den Einstellungen einen Passkey oder eine Authenticator-App hinzufügst, neue Backup-Codes oder einen neuen Wiederherstellungscode erzeugst, bestätigst du das noch einmal mit einem Faktor, den du schon hast: Passkey, Authenticator-App oder Backup-Code. Das Passwort genügt dafür nicht. Bei der ersten Einrichtung entfällt das.

Bist du angemeldet, hast aber deinen einzigen zweiten Faktor verloren, bestätige mit einem **Backup-Code**. Hast du keinen mehr, wende dich an deine Administration, siehe [Zweiten Faktor verloren](#lost-factor).

## Passkeys {#passkeys}

Ein Passkey meldet dich mit Fingerabdruck, Gesicht oder Geräte-PIN an, ohne Passwort. Weil das Gerät selbst dich prüft, genügt er allein. Nach einer Anmeldung mit Passwort öffnet sich die Passkey-Abfrage automatisch als zweiter Faktor; brich sie ab, um stattdessen die Authenticator-App zu verwenden.

Ob ein Passkey auch **deine verschlüsselten Daten öffnen** kann, hängt vom Gerät und vom Passkey-Anbieter ab. Der Abschnitt **Anmeldung und Sicherheit** zeigt das je Passkey an; mit **Datenzugriff aktivieren** richtest du es dort ohne Passwort ein. In Bitwarden gespeicherte Passkeys können das derzeit nicht. Wo ein Passkey es nicht kann, bleiben Passwort und Wiederherstellungscode für den Datenzugriff zuständig.

## Passwort ändern {#change-password}

Unter **Einstellungen → Anmeldung und Sicherheit** kannst du dein Passwort direkt ändern, ohne den Weg über „Passwort vergessen“. Dein Datenschlüssel wird dabei im Browser neu verpackt und mit dem neuen Passwort gespeichert: Es wird nichts neu verschlüsselt, und du bleibst angemeldet. Andere Geräte werden abgemeldet, und alle [Agenten-Zugänge](./agents#revoke) enden; deine Passkeys und dein Wiederherstellungscode bleiben gültig.

## Backup-Codes und der Wiederherstellungscode {#codes}

Zwei verschiedene Arten von Codes:

- **Backup-Codes** ersetzen die **Authenticator-App**, wenn du dein Telefon nicht zur Hand hast. Jeder funktioniert genau einmal. Erzeuge rechtzeitig neue, bevor der letzte verbraucht ist: Auch das bestätigst du mit einem zweiten Faktor.
- Der **Wiederherstellungscode** öffnet deine **verschlüsselten Daten**, wenn du dein Passwort vergisst. Er wird genau einmal angezeigt: wenn dein Schlüssel erstmals hinterlegt wird, und erneut nach jedem Zurücksetzen. Unter **Anmeldung und Sicherheit** kannst du ihn ersetzen; der bisherige wird dann ungültig. Du bestätigst das noch einmal mit deinem zweiten Faktor (Passkey, Authenticator-App oder Backup-Code).

Bewahre beide **außerhalb des Browsers** auf: auf Papier oder in einem Passwortmanager.

## Einen Faktor entfernen {#remove-factor}

Ein Faktor lässt sich nur entfernen, solange danach noch **zwei übrig bleiben** und **mindestens einer davon deine Daten öffnen kann**. Wird das Entfernen abgelehnt, steht in der Meldung, welche der beiden Regeln greift.

Das Entfernen meldet deine anderen Geräte sofort ab und beendet alle [Agenten-Zugänge](./agents#revoke); erstelle neue für die Agenten, die du weiter nutzt.

## Zweiten Faktor verloren {#lost-factor}

Ist dein Telefon oder Sicherheitsschlüssel weg, gehe in dieser Reihenfolge vor:

1. Verwende bei der Anmeldung statt der Authenticator-App einen **Backup-Code**. Füge danach unter **Anmeldung und Sicherheit** einen Passkey hinzu, das bestätigst du mit einem zweiten Backup-Code, und entferne die verlorene Authenticator-App. Hast du dafür keinen Code mehr, hilft deine Administration.
2. Oder melde dich mit einem **anderen Faktor** an, den du eingerichtet hast, zum Beispiel einem Passkey auf einem anderen Gerät. Entferne danach den verlorenen und richte einen neuen ein.
3. Hast du nichts davon, wende dich an deine **Administration**. Sie kann deine Anmeldefaktoren zurücksetzen. Dein Passwort gilt dann weiter, und bei der nächsten Anmeldung richtest du einen neuen zweiten Faktor ein.

**Vermutest du, dass jemand anderes dein Konto nutzt oder dein Passwort kennt**, sag das der Administration dazu. Sie sperrt dann auch dein bisheriges Passwort, und du erhältst per E-Mail einen Link für ein neues, anderes. Halte deinen **Wiederherstellungscode** bereit: Du brauchst ihn danach einmal, um deine bisherigen Daten zu öffnen.

## Passwort vergessen {#reset-password}

**Passwort vergessen** auf der Anmeldeseite setzt es zurück:

1. Bestätige mit einem zweiten Faktor (Passkey oder Authenticator-App).
2. Wähle ein neues Passwort.
3. Gib einmalig deinen **Wiederherstellungscode** ein, damit deine vorhandenen verschlüsselten Daten wieder lesbar werden. Du erhältst dabei einen neuen Wiederherstellungscode. Überspringst du diesen Schritt, fragt Examance bei der nächsten Anmeldung nach dem Code.

Es wird nichts neu verschlüsselt. Alle Geräte werden abgemeldet, und verbundene [KI-Agenten](./agents#revoke) brauchen einen neuen Zugang.

### Schlüsselkopie auf einem anderen Gerät geändert {#key-copy}

Deine verschlüsselte Schlüsselkopie auf dem Server ändert sich, wenn du dein Passwort änderst oder zurücksetzt, einen neuen Wiederherstellungscode erzeugst oder einen Passkey hinzufügst oder entfernst. Jeder andere Browser, den du nutzt, bemerkt das bei der nächsten Anmeldung und fragt, ob du das selbst warst:

- **Wenn ja**, wähle **Ich habe das selbst geändert — neuen Schlüssel annehmen**. Dieser Browser merkt sich die neue Schlüsselkopie und fragt nicht erneut.
- **Wenn du nichts geändert hast**, brich ab und melde dich nicht an. Informiere die Administration: Der Server könnte manipuliert worden sein, und ein Bestätigen würde eine gefälschte Schlüsselkopie übernehmen.

### Ohne Passwort und Wiederherstellungscode {#recovery-code}

Es gibt keine Hintertür. Ohne dein Passwort und ohne den Wiederherstellungscode bleiben bereits verschlüsselte Prüfungen, Schülerdaten und Korrekturen **dauerhaft unlesbar**. Auch deine Administration kann sie nicht wiederherstellen, weil der Server den Schlüssel nie kennt. Was du danach anlegst, ist davon nicht betroffen.

Im Hybrid-Modus gehören dazu auch die Ergebnisse, die nur in deinem Browser liegen; sichere sie deshalb regelmäßig als [`.examance`-Archiv](./backup).

## Zu viele Fehlversuche {#lockout}

Nach mehreren falschen Passwörtern wird das Konto kurzzeitig gesperrt. Die Wartezeit verlängert sich mit jedem weiteren Fehlversuch und endet von selbst. Siehst du das, ohne es ausgelöst zu haben, versucht jemand anderes, sich bei deinem Konto anzumelden: Informiere deine Administration.

## Wie deine Daten verschlüsselt werden {#encryption}

- Dein Datenschlüssel wird **im Browser** mit deinem Passwort, Passkey oder Wiederherstellungscode entsperrt (Argon2id, HKDF-SHA-256) und nie übertragen.
- Dein Passwort wird über eine verschlüsselte Verbindung (TLS) an den Server gesendet, wenn du dich damit anmeldest, etwas damit bestätigst oder ein neues festlegst. Der Server prüft es, behält nur einen Argon2id-Hash und speichert oder protokolliert das Passwort selbst nie. Eine Anmeldung mit Passkey sendet kein Passwort.
- Alles Sensible wird mit AES-256-GCM verschlüsselt, **bevor** es gespeichert oder gesendet wird: Schülerdaten und Namen, Scans, Anmerkungen und Punkte je Aufgabe. Der Server speichert nur Chiffrat, das auch bei einem Einbruch in die Serverdatenbank unlesbar bleibt.
- Pseudonyme werden nur als Kennung gespeichert, die **je Prüfung** mit deinem Datenschlüssel gebildet wird: Der Server kann keine Namen durchprobieren und niemanden über Prüfungen hinweg verknüpfen.
- Jeder verschlüsselte Datensatz ist an seinen eigenen Platz gebunden; Chiffrat lässt sich nicht unbemerkt zwischen Datensätzen vertauschen.
- Solange ein Tab entsperrt ist, liegt sein Sitzungsschlüssel versiegelt mit einem Schlüssel, der diesen Tab nicht verlassen kann.
- Unverschlüsselt gespeichert werden: Aufgaben und Prüfungen (ihr LaTeX-Quelltext), technische Felder wie Kennungen und Reihenfolgen sowie im Modus „Alles auf dem Server“ die Gesamtpunktzahl je Pseudonym.

Die technischen Einzelheiten stehen unter [Datenfluss und Sicherheit (Englisch)](../../data_flow_and_security).

## Aufbewahrung {#retention}

Prüfungen tragen eine Aufbewahrungsfrist, nach deren Ablauf sie gelöscht werden können. Schülerbezogene Daten lassen sich einzeln löschen, ohne die Statistik der Prüfung zu verlieren, siehe [Daten löschen](./settings#deletion).

Nach dem Aufbewahrungsdatum einer Prüfung löscht die Installation sie automatisch: Prüfung, Schülerliste, Scans und Ergebnisse werden beim nächsten nächtlichen Lauf entfernt und nach weiteren 7 Tagen endgültig gelöscht. Im Hybrid-Modus liegen die Ergebnisse in deinem Browser: Sobald du dort die Startseite oder die Prüfungsliste öffnest, meldet Examance, dass es die Prüfung nicht mehr gibt, und fragt, ob die Ergebnisse gelöscht werden sollen. Aufgaben in deiner Bibliothek bleiben erhalten. Die Aufbewahrungsfristen deiner Installation stehen in deren Datenschutzerklärung (**Datenschutz** in der Fußzeile).

## Umzug auf eine neue Adresse {#domain-move}

Zieht deine Installation auf eine neue Adresse um (zum Beispiel von `examance.valentin-herrmann.com` nach `examance.de`), kommen dein Konto, deine Prüfungen und Aufgaben mit: Sie liegen auf dem Server. Nur wenige Dinge gehören zur alten Adresse selbst.

1. **Nur im Hybrid-Modus: Ergebnisse zuerst mitnehmen.** Ergebnisse, die nur in diesem Browser liegen, gehören zur alten Adresse. Angemeldet zeigt Examance dort nur noch eine Seite zum Mitnehmen: **Ergebnisse auf den Server verschieben** (danach geht es automatisch auf der neuen Adresse weiter, dort kannst du wieder auf Hybrid wechseln) oder **Arbeitsbereich sichern** und die Datei auf der neuen Adresse [importieren](./backup#import). Stelle vorher aus dem [Papierkorb](./trash#hybrid) wieder her, was du noch brauchst: Was du im Hybrid-Modus gelöscht hast, bleibt im Papierkorb dieses Browsers und lässt sich nach dem Umzug nicht wiederherstellen. Ab einem Stichtag leitet die alte Adresse auf die neue weiter, und zurückgelassene Ergebnisse sind nicht mehr erreichbar.
2. **Alle anderen werden weitergeleitet.** Meldest du dich auf der alten Adresse an und gibt es nichts mitzunehmen, öffnet Examance die neue. Melde dich dort mit derselben E-Mail-Adresse an; dein Passwort-Manager hat das Passwort unter der alten Adresse gespeichert, schlage es dort nach, falls es nicht vorgeschlagen wird.
3. **Dein Passkey funktioniert noch einmal.** Passkeys gehören zu ihrer Adresse. Auf der neuen Adresse meldet **Bisherigen Passkey verwenden** (unter der Passkey-Schaltfläche) dich in Chrome, Edge und Safari mit deinem bisherigen Passkey an und öffnet deine Daten wie gewohnt. Danach bittet Examance dich, **einen Passkey für die neue Adresse zu erstellen**, bevor es weitergeht. Firefox kann den alten Passkey nicht verwenden: Melde dich dort mit Passwort und Authenticator-Code an.
4. **Lesezeichen und installierte App erneuern.** Einstellungen, die nur der Browser speichert (etwa das Design), stellst du einmal neu ein.
5. Später entfernst du die mit „Alte Adresse“ markierten Passkeys unter [Anmeldung und Sicherheit](#security-page) und den alten Eintrag im Passwort-Manager.
