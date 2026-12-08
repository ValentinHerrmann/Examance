"""Turn .state/shots (capture.mjs, capture-year.mjs, capture-story.mjs) into docs/screenshots/pitch/, guide/ and story/ (JPEG, max 2400 px wide). capture.mjs clips each shot to its element, so this only renames and resizes; `assets.py guide` writes only the guide set, `assets.py story` only the story set."""
import sys
from pathlib import Path

import pymupdf
from PIL import Image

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


# Story deck and posters (capture-story.mjs): crop boxes in CSS px of the 1280 x 800 window (2x shots), chosen so app text prints at about its real size on a slide.
STORY_OUT = HERE.parent / "screenshots/story"
STORY = {
    "library": ("library-full", (300, 140, 1260, 630)),
    "ai-exercise": ("ai-exercise-full", (30, 80, 1200, 480)),
    "grading": ("grading-full", (150, 40, 930, 640)),
    "grading-pass": ("grading-pass-full", (75, 0, 1265, 480)),
    "results": ("results-full", (248, 100, 816, 610)),
    "student": ("student-full", (25, 60, 635, 710)),
    "share": ("share-full", (862, 200, 1256, 720)),
    "home": ("home-full", (0, 60, 1280, 470)),
    "gradebook": ("gradebook-full", (20, 190, 1260, 745)),
    "rubric-ai": ("rubric-ai-full", (15, 30, 1265, 480)),
    "rubric-grading": ("rubric-grading-full", (0, 180, 1280, 600)),
    "seating": ("seating-full", (0, 0, 1280, 720)),
}
if sys.argv[1:] == ["story"]:
    STORY_OUT.mkdir(exist_ok=True)
    for name, (src, box) in STORY.items():
        im = Image.open(SHOTS / "story" / f"{src}.png").convert("RGB")
        im.crop(tuple(v * 2 for v in box)).save(STORY_OUT / f"{name}.jpg", quality=88, optimize=True, progressive=True)
    # The phone (Pixel 7, 2.625x): the note sheet over the class list, top part.
    phone = Image.open(SHOTS / "story" / "phone-note.png").convert("RGB")
    phone.crop((0, 0, phone.width, round(phone.width * 1.45))).save(STORY_OUT / "phone.jpg", quality=88, optimize=True)
    # The printed exam: page 1 of 10b's print file, sharper than any screenshot of the preview.
    pdf_clip(HERE / ".state/exam-10b.pdf", 0, pymupdf.Rect(20, 15, 575, 330), STORY_OUT / "exam-pdf.jpg", dpi=200)
    print("story", len(STORY) + 2)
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
    "30-home": "home",
    "31-gradebook": "gradebook",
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

# UI tour posters: captures from the 1280 px window (capture.mjs tour-*).
TOUR = {
    "t-exercise-editor": "tour-editor",
    "t-mc-editor": "tour-editor-mc",
    "t-exam-builder": "tour-exam-new",
    "t-exam-setup": "tour-exam-setup",
    "t-layout": "tour-layout",
    "t-grading": "tour-grading",
    "t-ai-review": "tour-ai-review",
    "t-mc-review": "tour-mc-review",
    "t-paper-entry": "tour-paper",
    "t-results": "tour-results",
    "t-share": "tour-share",
    "t-courses": "tour-courses",
    "t-variant-diff": "tour-variant-diff",
    "t-proposal": "tour-proposal",
    "t-home": "tour-home",
    "t-gradebook": "tour-gradebook",
    "t-rubric": "tour-rubric",
    "t-participation": "participation-phone",
}
(OUT / "tour").mkdir(exist_ok=True)
for name, src in TOUR.items():
    save(src, OUT / "tour" / f"{name}.jpg", quality=88)
# Score boxes: the top of the scanned page (through part a's grid) beside the score card's rows (without remark and pager), both clipped by capture.mjs "grading".
page, card = (Image.open(SHOTS / f"{n}.png").convert("RGB") for n in ("boxes-page", "boxes-card"))
page = page.crop((0, 0, page.width, round(page.height * 0.72)))
card = card.crop((0, 0, card.width, round(card.height * 0.80)))
card = card.resize((round(card.width * page.height / card.height), page.height))
boxes = Image.new("RGB", (page.width + 20 + card.width, page.height), (14, 15, 19))
boxes.paste(page, (0, 0))
boxes.paste(card, (page.width + 20, 0))
boxes.save(OUT / "tour" / "t-score-boxes.jpg", quality=88, optimize=True)
print("assets", len(SPEC) + 2 + len(TOUR) + 1)
