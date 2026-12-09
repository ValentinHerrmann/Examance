"""Turn .state/shots (capture.mjs, capture-year.mjs, capture-story.mjs) into docs/screenshots/pitch/, guide/ and story/ (JPEG, max 2400 px wide). capture.mjs clips each shot to its element, so this only renames and resizes; `assets.py guide` writes only the guide set, `assets.py story` only the story set, `assets.py promo` the whole windows for the promotional posters."""
import shutil
import sys
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
SHOTS = HERE / ".state/shots"
OUT = HERE.parent / "screenshots/pitch"
GUIDE_OUT = HERE.parent / "screenshots/guide"


def save(src: str, dest: Path, quality: int = 86) -> None:
    im = Image.open(SHOTS / f"{src}.png").convert("RGB")
    if im.width > 2400:
        im = im.resize((2400, round(im.height * 2400 / im.width)), Image.LANCZOS)
    im.save(dest, quality=quality, optimize=True, progressive=True)


def pdf_clip(pdf: Path, page: int, rect, dest: Path, dpi: int = 220) -> None:
    pm = pymupdf.open(pdf)[page].get_pixmap(dpi=dpi, clip=rect)
    Image.frombytes("RGB", (pm.width, pm.height), pm.samples).save(dest, quality=84, optimize=True)


# Story deck and posters (capture-story.mjs, plus three capture.mjs shots): crop boxes in CSS px of the 2x shots, chosen so app text prints at about its real size on a slide.
STORY_OUT = HERE.parent / "screenshots/story"
STORY = {
    "library": ("story/library-full", (300, 140, 1260, 630)),
    "ai-exercise": ("story/ai-exercise-full", (30, 80, 1200, 480)),
    "grading": ("story/grading-full", (150, 40, 930, 640)),
    "grading-pass": ("story/grading-pass-full", (75, 0, 1265, 480)),
    "results": ("story/results-full", (248, 100, 816, 610)),
    "student": ("story/student-full", (25, 60, 635, 710)),
    "share": ("story/share-full", (862, 200, 1256, 720)),
    "home": ("story/home-full", (0, 60, 1280, 470)),
    "gradebook": ("story/gradebook-full", (20, 190, 1260, 745)),
    "rubric-ai": ("story/rubric-ai-full", (15, 30, 1265, 480)),
    "rubric-grading": ("story/rubric-grading-full", (0, 180, 1280, 600)),
    "seating": ("story/seating-full", (0, 0, 1280, 720)),
    "latex-editor": ("story/latex-editor-full", (30, 88, 632, 540)),
    # Element shots of capture.mjs (2x as well): a colleague's proposal, an objection answered, the exam's students with their time extensions.
    "sharing": ("proposal", (12, 10, 1165, 612)),
    "objection": ("objection-reply", (12, 10, 1165, 290)),
    "extensions": ("exam-students", (232, 150, 1580, 690)),
}
# Subject building blocks in action (capture-story.mjs snippets): the chip as captured, and the drawing it inserted, cut from the exact-PDF preview page.
SNIPPETS = ["math", "cs", "phys", "chem", "bio", "lang"]
SNIPPET_PAGE = (650, 225, 1125, 650)  # CSS px of the preview page below the corner marks, left of the score box
SNIPPET_TITLE_RIGHT = 738  # CSS px where the run-in title "(1) Beispiel" ends


def snippet_tile(key):
    shutil.copy(SHOTS / "story" / f"snippet-{key}-chip.png", STORY_OUT / f"snippet-{key}-chip.png")
    full = Image.open(SHOTS / "story" / f"snippet-{key}-full.png").convert("RGB")
    k = full.width / 1280
    page = full.crop(tuple(round(v * k) for v in SNIPPET_PAGE))
    px = page.load()
    for y in range(page.height):  # the editor caret mirrored onto the page is light blue; the snippets print black only
        for x in range(page.width):
            r, g, b = px[x, y]
            if b > r + 40:
                px[x, y] = (255, 255, 255)
    ink = page.point(lambda v: 255 if v < 200 else 0).convert("L")
    ink.paste(0, (0, 0, round((SNIPPET_TITLE_RIGHT - SNIPPET_PAGE[0]) * k), page.height))
    x0, y0, x1, y1 = ink.getbbox()
    pad = round(12 * k)
    page.crop((max(x0 - pad, 0), max(y0 - pad, 0), x1 + pad, y1 + pad)).save(STORY_OUT / f"snippet-{key}.png", optimize=True)


def snippet_sheet():
    """The six tiles as one image for the user guide: chip, arrow, and the drawing on a white card, on the palette surface."""
    cw, ch, card_h, gap = 760, 470, 330, 30
    sheet = Image.new("RGB", (3 * cw + 4 * gap, 2 * ch + 3 * gap), (22, 25, 29))  # the palette surface behind the captured chips
    draw = ImageDraw.Draw(sheet)
    for i, key in enumerate(SNIPPETS):
        x0, y0 = gap + (i % 3) * (cw + gap), gap + (i // 3) * (ch + gap)
        chip = Image.open(STORY_OUT / f"snippet-{key}-chip.png").convert("RGB")
        sheet.paste(chip, (x0 + (cw - chip.width) // 2, y0))
        ax, ay = x0 + cw // 2, y0 + chip.height + 14
        draw.polygon([(ax - 14, ay), (ax + 14, ay), (ax, ay + 22)], fill=(127, 177, 220))
        top = ay + 40
        draw.rounded_rectangle((x0, top, x0 + cw, top + card_h), radius=18, fill=(255, 255, 255))
        out = Image.open(STORY_OUT / f"snippet-{key}.png").convert("RGB")
        out.thumbnail((cw - 40, card_h - 40), Image.LANCZOS)
        sheet.paste(out, (x0 + (cw - out.width) // 2, top + (card_h - out.height) // 2))
    sheet.save(GUIDE_OUT / "snippets.jpg", quality=88, optimize=True)


if sys.argv[1:] == ["story"]:
    STORY_OUT.mkdir(exist_ok=True)
    for name, (src, box) in STORY.items():
        im = Image.open(SHOTS / f"{src}.png").convert("RGB")
        im.crop(tuple(v * 2 for v in box)).save(STORY_OUT / f"{name}.jpg", quality=88, optimize=True, progressive=True)
    # The phone (Pixel 7, 2.625x): the note sheet over the class list, top part.
    phone = Image.open(SHOTS / "story" / "phone-note.png").convert("RGB")
    phone.crop((0, 0, phone.width, round(phone.width * 1.45))).save(STORY_OUT / "phone.jpg", quality=88, optimize=True)
    # The printed exam: page 1 of 10b's print file, sharper than any screenshot of the preview.
    pdf_clip(HERE / ".state/exam-10b.pdf", 0, pymupdf.Rect(20, 15, 575, 330), STORY_OUT / "exam-pdf.jpg", dpi=200)
    for key in SNIPPETS:
        snippet_tile(key)
    snippet_sheet()
    print("story", len(STORY) + 2, "snippets", len(SNIPPETS))
    sys.exit()

# Promotional posters: whole windows and phone screens for the CSS device frames, no crop.
PROMO_OUT = HERE.parent / "screenshots/promo"
PROMO = ["ai-exercise", "exam-pdf", "grading", "grading-pass", "student", "gradebook", "phone-seat", "phone-seat-note"]
if sys.argv[1:] == ["promo"]:
    PROMO_OUT.mkdir(exist_ok=True)
    for name in PROMO:
        im = Image.open(SHOTS / "story" / f"{name if name.startswith('phone-') else name + '-full'}.png").convert("RGB")
        if im.width > 2000:
            im = im.resize((2000, round(im.height * 2000 / im.width)), Image.LANCZOS)
        im.save(PROMO_OUT / f"{name}.jpg", quality=84, optimize=True, progressive=True)
    print("promo", len(PROMO))
    sys.exit()


# User-guide details (capture.mjs guide-*), referenced from docs/user/ and docs/de/user/.
GUIDE = {
    "exercise-score": "guide-score",
    "exercise-ai-prompt": "guide-ai-prompt",
    "exercise-compile-error": "guide-compile-error",
    "exam-exercises": "guide-exam-exercises",
    "exam-export": "guide-exam-export",
    "workspace-backup": "guide-backup",
    "help-dialog": "guide-help",
    "settings-storage": "guide-settings-storage",
    "settings-mc-detection": "guide-settings-mc",
    "settings-latex-packages": "guide-settings-packages",
    "settings-security": "guide-security",
    "grading-parts": "guide-grading-parts",
    "results-borderline": "guide-borderline",
    "admin-maintenance": "admin-maintenance",
}
GUIDE_OUT.mkdir(exist_ok=True)
for name, src in GUIDE.items():
    save(src, GUIDE_OUT / f"{name}.jpg")
# The MC correction line straight from the compiled exam: page 1 from the MC group's heading to its first question.
def mc_top() -> float:
    """Top of the MC group's block on page 1 (the block may start with its score box "/ 4")."""
    blocks = pymupdf.open(HERE / ".state/exam-10b.pdf")[0].get_text("blocks")
    return next(b[1] for b in blocks if any(line.startswith("(1)") for line in b[4].split("\n")))


top = mc_top()
pdf_clip(HERE / ".state/exam-10b.pdf", 0, pymupdf.Rect(25, top - 4, 570, top + 58), GUIDE_OUT / "exam-mc-hint.jpg")
if sys.argv[1:] == ["guide"]:
    print("guide", len(GUIDE) + 1)
    sys.exit()

SPEC = {
    "01-dashboard": "dashboard",
    "02-library": "library",
    "03-exercise-editor": "editor",
    "03b-mc-editor": "editor-mc",
    "04-exam-builder": "exam-new",
    "04b-exam-setup": "exam-setup",
    "04c-exam-layout": "layout",
    "04d-exam-print": "print",
    "04e-exam-overview": "exam-overview",
    "05-scan-import": "scan",
    "06-grading": "grading",
    "06b-grading-by-exercise": "grading-start",
    "06c-grading-pass": "grading-pass",
    "06d-ai-review": "ai-review",
    "07-mc-review": "mc-review",
    "08-results": "results",
    "08b-paper-entry": "paper",
    "08c-share-results": "share",
    "08d-student-result": "student-result",
    "08g-student-objection": "student-objection",
    "08e-objections": "objections",
    "08f-objection-reply": "objection-reply",
    "09-analytics": "analytics",
    "09b-variant-comparison": "analytics-variants",
    "12-signin-second-factor": "onboarding-2fa",
    "13-storage-choice": "onboarding-storage",
    "14-admin-accounts": "admin-accounts",
    "15-admin-approvals": "admin-approvals",
    "16-admin-domains": "admin-domains",
    "19-shared-library": "shared",
    "20-share-confirm": "share-confirm",
    "21-proposal-review": "proposal",
    "22-courses": "courses",
    "23-course-roster": "course",
    "24-course-rollover": "rollover",
    "25-exam-students": "exam-students",
    "26-examtimer": "timer",
    "27-trash": "trash",
    "28-settings-agents": "agents",
    "29-agent-access": "agent-token",
    # School year (capture-year.mjs).
    "32-grade-import": "grade-import",
    "33-grade-scheme": "grade-scheme",
    "34-rubric-editor": "rubric-editor",
    "35-presentation-plan": "presentation-plan",
    "36-rubric-grading": "rubric-grading",
    "37-presentation-results": "presentation-results",
    "38-participation-phone": "participation-phone",
    "39-participation-note": "note-sheet",
    "40-participation-list": "participation-list",
    "41-seating-plan": "seating-plan",
    "42-scan-merge": "scan-merge",
    "43-scan-tilt": "scan-tilt",
    "44-exam-font-size": "exam-font-size",
    "45-stamp-preview": "stamp-preview",
}
for name, src in SPEC.items():
    save(src, OUT / f"{name}.jpg")

# 17: page 1 of a scanned booklet (MC group with correction line, parts a/b); 18: the MC block of the showcase booklet (withdrawn and re-chosen cross).
scan = HERE / ".state/scan-10b.pdf"
pm = pymupdf.open(scan)[12].get_pixmap(dpi=150)
Image.frombytes("RGB", (pm.width, pm.height), pm.samples).save(OUT / "17-scanned-sheet.jpg", quality=84, optimize=True)
show = HERE / ".state/scan-10b-showcase.pdf"
pdf_clip(show, 0, pymupdf.Rect(25, top - 4, 570, top + 256), OUT / "18-scanned-sheet-mc.jpg")

# The MC editor of the info deck (capture.mjs mc-editor, 1280 px window).
save("mc-editor", OUT / "mc-editor.jpg", quality=88)
print("assets", len(SPEC) + 3)
