"""Writes the UI poster (examance-ui.md, 4 pages) and the UI deck (../pitches/examance-ui.md) from one caption list.
Poster images sit in justified rows or two columns; the split and order per page are searched so they fill the page."""
import functools
import itertools
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
P = "../screenshots/pitch/"
URL = "examance.de"
S = {
    "library": ("02-library.jpg", "Aufgabenbibliothek", "Nach Klasse, Fach und Thema filtern; Varianten und Versionen je Aufgabe", "einmal schreiben, immer wieder nutzen"),
    "editor": ("tour/t-exercise-editor.jpg", "LaTeX-Aufgabeneditor", "Bausteine per Klick, PDF-Vorschau; \\BE ist ein Punkt, \\hBE ein halber, \\qBE ein viertel", "Punktzahl rechnet sich selbst"),
    "mc": ("tour/t-mc-editor.jpg", "Multiple Choice", "Optionen eintippen, richtige anhaken, Punktabzug wählen", "Kreuze werden später automatisch gelesen"),
    "builder": ("tour/t-exam-builder.jpg", "Prüfung anlegen", "Kurs wählen, Arbeitszeit eintragen – Titel, Klasse und Fach ergeben sich, die Aufgaben folgen im nächsten Schritt", "in Minuten statt Stunden"),
    "layout": ("tour/t-layout.jpg", "Layout", "Vorlage wählen, Scanhilfen, Aufkleber oder personalisierte Hefte; die Skizze zeigt, was wo steht", "eine Seite für alles, was gedruckt wird"),
    "setup": ("tour/t-exam-setup.jpg", "Fertige Klausur", "Prüfung und Erwartungshorizont; jeder Haken zeigt, welcher Teil welchen Punkt bringt", "sofort druckbar, auch für Papierkorrektur"),
    "variantdiff": ("tour/t-variant-diff.jpg", "Varianten vergleichen", "Gruppe A und B nebeneinander, Unterschiede markiert", "nur die Zahlen ändern sich, der Aufbau bleibt"),
    "proposal": ("tour/t-proposal.jpg", "Teilen & Vorschläge", "Kollegium schlägt Änderungen vor, die Autorin entscheidet", "gemeinsamer Aufgabenpool der Fachschaft"),
    "shared": ("19-shared-library.jpg", "Geteilte Aufgaben", "Aufgaben aus dem Kollegium in die eigene Bibliothek übernehmen", "nur Aufgabentexte, nie Schülerdaten"),
    "grading": ("tour/t-grading.jpg", "Anonym korrigieren", "QR-Aufkleber statt Name; Stempel ergeben die Punkte", "fair, ohne Halo-Effekt"),
    "boxes": ("tour/t-score-boxes.jpg", "Punktekästchen füllen sich selbst", "Examance trägt die Punkte je Aufgabe und Teilaufgabe in die gedruckten Kästchen und die Tabelle am Ende ein", "kein Zusammenzählen von Hand"),
    "mcreview": ("tour/t-mc-review.jpg", "MC-Erkennung", "A richtig, D zurückgenommen und neu gekreuzt: 0,5 von 2 Punkten", "Sie entscheiden im Zweifel"),
    "paper": ("tour/t-paper-entry.jpg", "Papierkorrektur", "Punkte tippen oder aus Excel einfügen", "Auswertung auch ohne Scanner"),
    "results": ("tour/t-results.jpg", "Ergebnisse", "Notenspiegel, Schnitt, Grenzfälle", "fertig, sobald die Punkte da sind"),
    "variant": ("09b-variant-comparison.jpg", "Variantenvergleich", "Gruppe B 24 Prozentpunkte schwächer", "unfaire Varianten fallen auf"),
    "pass": ("06c-grading-pass.jpg", "Nach Aufgaben korrigieren", "Eine Aufgabe bei allen Schülern nacheinander, nur der Ausschnitt der Antwort, daneben die Musterlösung", "gleicher Maßstab für alle"),
    "ai": ("tour/t-ai-review.jpg", "KI-Vorschläge prüfen", "Ein lokaler KI-Agent setzt orange Haken und schlägt Punkte mit Begründung vor; Sie bestätigen oder ändern", "die Bewertung bleibt Ihre"),
    "print": ("04d-exam-print.jpg", "Drucken", "Druckplan mit Prüfungsexemplaren, QR-Aufklebern und Vorschau", "abhaken, was schon gedruckt ist"),
    "courses": ("tour/t-courses.jpg", "Kurse", "Mebis-Liste importieren, Zeitzuschlag und A3-Großdruck je Schüler; die Prüfung übernimmt alles aus dem Kurs", "einmal eintragen, über Jahre nutzen"),
    "rollover": ("24-course-rollover.jpg", "Ins nächste Schuljahr", "Aus der 10a wird die 11a: Schüler, Reihenfolge und Zuschläge wandern mit", "keine neue Liste im September"),
    "timer": ("26-examtimer.jpg", "Examtimer", "Arbeitszeit und Zeitzuschläge in Minuten an den Examtimer für den Beamer", "jeder sieht seine eigene Restzeit"),
    "share": ("tour/t-share.jpg", "An die Schüler senden", "Zettel zum Austeilen, E-Mail, Artemis oder Mebis-Rückmeldedateien; Gültigkeit und Schutz wählen Sie", "niemand sieht eine fremde Arbeit"),
    "student": ("08d-student-result.jpg", "Was der Schüler sieht", "Die korrigierte Arbeit neben der Musterlösung, im Browser entschlüsselt", "ohne Konto, ohne App"),
    "objection": ("08f-objection-reply.jpg", "Einsprüche", "Der Schüler schreibt zu einer Aufgabe, Sie antworten in der Korrekturansicht und passen die Punkte an", "die Arbeit aktualisiert sich unter demselben Link"),
    "home": ("tour/t-home.jpg", "Startseite", "Offene Aufgaben, Ihre Kurse mit noch fehlenden Noten und die neuesten Prüfungen", "morgens sehen, was ansteht"),
    "gradebook": ("tour/t-gradebook.jpg", "Notenbuch", "Schulaufgaben, Abfragen und Prüfungen je Kurs, gewichtet nach Kategorien und Halbjahren; die Schnitte rechnen sich selbst", "Prüfungen zählen automatisch mit"),
    "import": ("32-grade-import.jpg", "Noten importieren", "Liste einfügen, CSV oder Mebis-Bewertungstabelle wählen, Art je Spalte festlegen, Vorschau prüfen", "keine Note zweimal tippen"),
    "rubric": ("34-rubric-editor.jpg", "Bewertungsbögen", "Kriterien mit Stufen und Faktor oder einer Note je Kriterium; gemeinsam für die Gruppe oder je Person", "gleiche Maßstäbe für Referate und Projekte"),
    "plan": ("35-presentation-plan.jpg", "Referate planen", "Gruppen nach Liste bilden, Datum und Thema eintragen, Plan drucken", "der Termin steht, bevor die Gruppe fragt"),
    "rubricgrade": ("tour/t-rubric.jpg", "Am Tag bewerten", "Inhalt einmal für die Gruppe, den Vortrag für jede Person; die Note ergibt sich aus den Stufen", "direkt nach dem Vortrag fertig"),
    "participation": ("tour/t-participation.jpg", "Mitarbeit am Handy", "Ein Tipp auf den Namen, ein Tipp auf ++ bis --; daraus wird ein Notenvorschlag", "im Unterricht, nicht abends aus dem Gedächtnis"),
    "scheme": ("33-grade-scheme.jpg", "Bewertungsschema", "Vorlage wählen (etwa Bayern Sek I), Kategorien gewichten, Halbjahre festlegen", "der Kurs rechnet, wie Ihre Schule rechnet"),
    "plist": ("40-participation-list.jpg", "Mitarbeit", "Einträge je Stunde, daraus ein Notenvorschlag; übernehmen einzeln oder für alle", "die Note bleibt Ihre Entscheidung"),
    "seating": ("41-seating-plan.jpg", "Sitzplan", "Tische setzen, Schüler auf ihre Plätze tippen; Einträge direkt am Platz", "die Klasse so, wie sie sitzt"),
    "tilt": ("43-scan-tilt.jpg", "Schiefe Scans", "Examance erkennt schiefe Seiten und zeigt die gerade ausgerichtete Vorschau; gedreht wird nur, was Sie anhaken", "der Scan selbst bleibt unverändert"),
    "merge": ("42-scan-merge.jpg", "Scans zusammenführen", "Seiten ohne Aufkleber dem richtigen Schüler zuordnen oder mit seinem Scan zusammenführen", "keine Seite geht verloren"),
    "fontsize": ("44-exam-font-size.jpg", "Schriftgröße", "Die ganze Prüfung in 10, 11 oder 12 pt, etwa für den Nachteilsausgleich", "größer, ohne die Aufgaben anzufassen"),
}


W = 1123 - 2 * 28          # content width (section.tour padding)
GAP, ROWGAP, LINE = 16, 14, 18.5
MINW = {"grading": 440, "boxes": 440, "mcreview": 380}  # minimum widths (px) for images whose detail must stay legible
CRYPTO_ASPECT = 1.0       # the encryption card behaves like an image of this shape


@functools.cache
def aspect(k):
    if k == "crypto":
        return CRYPTO_ASPECT
    im = Image.open(HERE / P / S[k][0])
    return im.width / im.height


def caption_h(k, width):
    if k == "crypto":
        return 0
    _, t, d, a = S[k]
    chars = len(t) + len(d) + len(a) + 6
    return 6 + LINE * -(-int(chars * 1.15) // max(1, int(width / 7.0)))


@functools.cache
def _row_h(ks):
    h = (W - GAP * (len(ks) - 1)) / sum(aspect(k) for k in ks)
    return h + max(caption_h(k, h * aspect(k)) for k in ks) + ROWGAP


def row_h(ks):
    return _row_h(tuple(ks))


def crypto_fit(rows, total, avail):
    """Shape the encryption card takes in its row (narrowed until the row takes the leftover height) and whether its text fits that box."""
    for r in rows:
        if "crypto" in r and len(r) > 1:
            others = sum(aspect(k) for k in r if k != "crypto")
            gaps = W - GAP * (len(r) - 1)
            target = gaps / (others + CRYPTO_ASPECT) + (avail - total) - 4
            a = max(0.55, min(3.0, gaps / target - others))
            h = gaps / (others + a)
            return a, h >= 0.85 * block_h("crypto", h * a)  # block_h overestimates by ~15 % (the October poster fit at 481 px for an estimate of 563)
    return CRYPTO_ASPECT, True


def _split_rows(seq, cuts):
    rows, cur = [], [seq[0]]
    for k, c in zip(seq[1:], cuts, strict=True):
        if c:
            rows.append(cur)
            cur = [k]
        else:
            cur.append(k)
    rows.append(cur)
    return rows


def _widths(rows):
    """Rendered image width of every non-card item, row by row."""
    return [(W - GAP * (len(r) - 1)) / sum(aspect(k) for k in r) * aspect(k) for r in rows for k in r if k != "crypto"]


def _row_fits(rows, per_row):
    if any(len(r) > per_row for r in rows):
        return False
    return not any(w < MINW.get(k, 260) for w, k in zip(_widths(rows), [k for r in rows for k in r if k != "crypto"], strict=True))


def layout(items, avail, fixed_last=None, reorder=True, per_row=3):
    """Best order and row split: fill `avail` px without exceeding it, images at least 300 px wide; None when no split fits."""
    best = None
    pool = [k for k in items if k != fixed_last]
    for perm in (itertools.permutations(pool) if reorder else [pool]):
        seq = list(perm) + ([fixed_last] if fixed_last else [])
        for cuts in itertools.product([0, 1], repeat=len(seq) - 1):
            rows = _split_rows(seq, cuts)
            if not _row_fits(rows, per_row):
                continue
            total = sum(row_h(r) for r in rows)
            if total > avail or not crypto_fit(rows, total, avail)[1]:
                continue
            score = (avail - total) - 0.2 * min(min(_widths(rows)), 420)
            if best is None or score < best[0]:
                best = (score, rows, total)
    if best is None:
        return None
    rows, total = best[1], best[2]
    global CRYPTO_ASPECT
    # The card has no intrinsic shape: narrow it until its row takes the leftover height.
    CRYPTO_ASPECT = crypto_fit(rows, total, avail)[0]
    print(f"layout {[len(r) for r in rows]} fill {total:.0f}/{avail}, crypto {CRYPTO_ASPECT:.2f}")
    return rows


CGAP = 18



def block_h(k, w):
    """Height of one item in a column of width w (figure: image plus caption; card: text estimate)."""
    if k == "crypto":
        # heading line per item, then the wrapped description (14.5 px text, ~20 px per line)
        return 95 + sum(20 * (1 + -(-int(len(d) * 1.1) // max(8, int((w - 70) / 7.0)))) + 8 for t, d in PRIVACY)
    return w / aspect(k) + caption_h(k, w) + ROWGAP


def col_h(ks, w):
    return sum(block_h(k, w) for k in ks)


def col_width(ks, avail):
    """Widest column width whose items still fit `avail` (heights grow with width)."""
    lo, hi = 150.0, float(W)
    for _ in range(40):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if col_h(ks, mid) <= avail else (lo, mid)
    return lo


def masonry(items, avail):
    """Split items (in order of appearance) into two columns whose widths fill the page width."""
    best = None
    for mask in range(1, 2 ** len(items) - 1):
        a = [k for i, k in enumerate(items) if mask >> i & 1]
        b = [k for i, k in enumerate(items) if not mask >> i & 1]
        if items[0] not in a:
            continue
        wa, wb = col_width(a, avail), col_width(b, avail)
        if col_h(a, wa) > avail or col_h(b, wb) > avail:
            continue
        slack = W - CGAP - wa - wb
        if slack < 0:  # too few items to fill the height at full width: shrink both, leave space below
            f = (W - CGAP) / (wa + wb)
            wa, wb = wa * f, wb * f
            waste = avail - max(col_h(a, wa), col_h(b, wb))
        else:
            waste = slack * 1.5
        score = waste + 3 * max(0, 480 - min(wa, wb))  # fill the page, but keep both columns readable
        if best is None or score < best[0]:
            best = (score, a, b, wa, wb)
    _, a, b, wa, wb = best
    slack = W - CGAP - wa - wb
    print(f"masonry {a} | {b} widths {wa:.0f}+{wb:.0f}, slack {slack:.0f}")
    return a, b, wa, wb


def masonry_md(items, avail):
    a, b, wa, wb = masonry(items, avail)
    col = lambda ks, w: f'<div class="mcol" style="width:{w:.0f}px">' + "".join(crypto(col=True) if k == "crypto" else fig(k, col=True) for k in ks) + "</div>"  # noqa: E731
    return '<div class="mcols">' + col(a, wa) + col(b, wb) + "</div>\n"


def fig(k, col=False):
    f, t, d, a = S[k]
    style = "" if col else f' style="flex:{aspect(k):.3f} 1 0"'
    return (f'<figure{style}><img src="{P}{f}">'
            f'<figcaption><b>{t}</b> · {d} – <em>{a}</em></figcaption></figure>')


PRIVACY = [
    ("Ende-zu-Ende verschlüsselt", "Namen, Scans, Punkte, Noten und Anmerkungen verschlüsselt der Browser (AES-256-GCM), bevor sie gespeichert werden."),
    ("Schlüssel bleibt bei Ihnen", "Anmeldung mit Passkey oder zwei Faktoren; unverpackt verlässt der Schlüssel Ihr Gerät nie."),
    ("Server sieht keine Schülerdaten", "Lesbar sind nur Aufgaben, leere Bewertungsbögen, Klausurdaten und die pseudonyme Gesamtpunktzahl."),
    ("Anonym korrigieren", "Ein QR-Aufkleber ersetzt den Namen, Ihr Browser macht daraus ein Pseudonym je Klausur."),
    ("Sie wählen den Speicherort", "Ergebnisse verschlüsselt auf dem Schulserver oder nur in diesem Browser."),
    ("KI nur lokal", "Schülerdaten erhält ein Agent nur mit eigenem Zugang, in einem lokalen KI-Client."),
]


def crypto(col=False):
    style = "" if col else f' style="flex:{CRYPTO_ASPECT} 1 0"'
    items = "".join(f"<li><b>{t}</b> {d}</li>" for t, d in PRIVACY)
    return (f'<div class="card ok privacy"{style}><div class="algo">AES-256-GCM</div>'
            f'<ul>{items}</ul><p class="url">{URL}</p></div>')


def rows_md(rows):
    global CRYPTO_ASPECT
    md = "".join('<div class="jrow">' + "".join(crypto() if k == "crypto" else fig(k) for k in r) + "</div>\n" for r in rows)
    CRYPTO_ASPECT = 1.0
    return md


def page_md(items, avail):
    """Two columns or justified rows, whichever leaves less blank space on the page."""
    a, b, wa, wb = masonry(items, avail)
    mwaste = avail - max(col_h(a, wa), col_h(b, wb)) + max(0, W - CGAP - wa - wb) * 1.5
    rows = layout(items, avail)
    if rows is None:  # no row split fits (a tall phone shot): columns only
        return masonry_md(items, avail)
    rwaste = avail - sum(row_h(r) for r in rows)
    print(f"page: masonry waste {mwaste:.0f}, rows waste {rwaste:.0f}")
    return masonry_md(items, avail) if mwaste <= rwaste else rows_md(rows)


FM = f"""---
marp: true
theme: examance-poster
size: a3
paginate: false
header: '![](../screenshots/pitch/examance-logo.png) Examance <em>· {URL}</em>'
footer: 'Examance 0.10 (Beta) · Stand Dezember 2026 · Echte Oberfläche mit Demodaten, keine echten Schülerdaten'
---
"""
PART1 = ["library", "editor", "mc", "setup", "layout", "variantdiff", "proposal", "shared"]
PART2 = ["grading", "boxes", "mcreview", "ai", "results", "variant"]
PART3 = ["courses", "rollover", "timer", "print", "paper", "share", "student", "objection"]
PART4 = ["home", "gradebook", "scheme", "rubric", "plan", "rubricgrade", "plist", "seating"]
KICKED = 1538 - 180       # content bottom minus where the first row starts (measured in the PDF)
poster = (FM + '\n<!-- _class: tour -->\n\n<span class="kicker">Teil 1 · Erstellen</span>\n\n# Von der Aufgabe zur druckfertigen Klausur.\n\n'
          + page_md(PART1, KICKED - 16)  # the caption estimate runs short over eight captions in a column
          + '\n---\n\n<!-- _class: tour -->\n\n<span class="kicker">Teil 2 · Korrigieren und auswerten</span>\n\n# Anonym bewerten, fair vergleichen.\n\n'
          + rows_md(layout([*PART2, "crypto"], KICKED, "crypto"))
          + '\n---\n\n<!-- _class: tour -->\n\n<span class="kicker">Teil 3 · Kurse, Druck und Rückgabe</span>\n\n# Einmal eintragen, korrigiert zurückgeben.\n\n'
          + page_md(PART3, KICKED - 16)
          + '\n---\n\n<!-- _class: tour -->\n\n<span class="kicker">Teil 4 · Noten im Schuljahr</span>\n\n# Jede Note an einem Ort, das ganze Jahr.\n\n'
          + page_md(PART4, KICKED - 16))
(HERE / "examance-ui.md").write_text(poster)

DECK_FM = f"""---
marp: true
theme: examance
paginate: true
size: 16:9
header: '![](../screenshots/pitch/examance-logo.png) Examance <em>· {URL}</em>'
footer: 'Examance 0.10 (Beta) · Stand Dezember 2026 · Echte Oberfläche mit Demodaten, keine echten Schülerdaten'
---
"""


def shot_slide(k, part):
    f, t, d, a = S[k]
    return (f'\n---\n\n<!-- _class: shotslide -->\n\n<span class="kicker">{part}</span>\n\n## {t}\n\n'
            f'<figure><img src="{P}{f}"><figcaption>{d} – <em>{a}</em></figcaption></figure>\n')


def divider(n, title, lead):
    kicker = f"Teil {n}" if isinstance(n, int) else n
    return (f'\n---\n\n<!-- _class: statement -->\n\n<span class="kicker">{kicker}</span>\n\n# {title}\n\n'
            f'<p class="lead">{lead}</p>\n')


cards = "".join(f'<div class="card ok"><h3>{t}</h3><p class="small" style="margin:0">{d}</p></div>' for t, d in PRIVACY)
deck = (DECK_FM + f"""
<!-- _class: title -->
<!-- _paginate: false -->

<div class="cols center" style="grid-template-columns: 6fr 7fr">
<div>
<img class="logo" src="{P}examance-logo.png">
<span class="kicker">Rundgang durch die Oberfläche</span>

# Klausuren schreiben, setzen, fair bewerten.

<p class="lead">Aufgabenbibliothek, Kurse, Klausursatz, anonyme Korrektur und Rückgabe an die Schüler in einem – im Browser, mit verschlüsselten Schülerdaten.</p>
</div>
<figure class="shot"><img src="{P}{S['setup'][0]}"><figcaption>Fertige Klausur mit Erwartungshorizont</figcaption></figure>
</div>
"""
        + divider(1, "Von der Aufgabe zur druckfertigen Klausur.", "Aufgaben einmal schreiben, in Minuten zur Klausur zusammenstellen, mit dem Kollegium teilen.")
        + "".join(shot_slide(k, "Teil 1 · Erstellen") for k in ["library", "editor", "mc", "builder", "setup", "layout", "fontsize", "variantdiff", "proposal", "shared"])
        + divider("Kurse", "Einmal eintragen, jedes Jahr weiterverwenden.", "Klassenlisten aus Mebis oder Excel, Zeitzuschläge und Großdruck bleiben beim Schüler – über alle Prüfungen und Schuljahre.")
        + "".join(shot_slide(k, "Kurse") for k in ["courses", "rollover", "timer"])
        + divider(2, "Anonym bewerten, fair vergleichen.", "Auf Papier oder am Bildschirm korrigieren – beide Wege enden in derselben Auswertung.")
        + "".join(shot_slide(k, "Teil 2 · Korrigieren und auswerten") for k in ["print", "paper", "merge", "tilt", "grading", "boxes", "pass", "ai", "mcreview", "results", "variant"])
        + divider(3, "Korrigierte Arbeiten zurückgeben.", "Jeder Schüler bekommt seine Arbeit über einen eigenen verschlüsselten Link – mit Musterlösung und, wenn Sie wollen, mit Einspruch.")
        + "".join(shot_slide(k, "Teil 3 · Zurückgeben") for k in ["share", "student", "objection"])
        + divider(4, "Jede Note an einem Ort, das ganze Jahr.", "Notenbuch je Kurs, Referate mit Bewertungsbogen, Mitarbeit am Handy – verschlüsselt wie die Prüfungsergebnisse.")
        + "".join(shot_slide(k, "Teil 4 · Noten im Schuljahr") for k in ["home", "gradebook", "import", "scheme", "rubric", "plan", "rubricgrade", "participation", "plist", "seating"])
        + f"""
---

<!-- _class: center -->

<span class="kicker">Datenschutz</span>

# Schülerdaten sind nur mit Ihrem Schlüssel lesbar.

<div class="cols3" style="margin-top:10px">{cards}</div>

<p class="lead" style="margin-top:18px">Ausprobieren: <strong>{URL}</strong> · Details zu Technik und Datenschutz in der Informationspräsentation.</p>
""")
(HERE.parent / "pitches" / "examance-ui.md").write_text(deck)
