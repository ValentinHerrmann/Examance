"""Spreadsheet (TSV) for a paper-graded class: the course list's names and IDs with normally spread points. Usage: mkpaper.py <out.tsv> [class key, default 9c]"""
import json
import random
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATE = HERE / ".state"


def state_path(arg: str) -> Path:
    """*arg* resolved; refused unless it lies in the demo's .state directory, the only place this script reads or writes."""
    p = Path(arg).resolve()
    if not p.is_relative_to(STATE):
        raise SystemExit(f"{arg} lies outside {STATE}")
    return p


KEY = sys.argv[2] if len(sys.argv) > 2 else "9c"
cfg = json.loads((HERE / "data/classes.json").read_text())[KEY]
# The class's course list (data/students.json, as seed-courses.mjs imports it); last year's 9b is today's 10b.
roster = json.loads((HERE / "data/students.json").read_text())[cfg.get("roster", KEY)]
r = random.Random(cfg["seed"])
dist = statistics.NormalDist(cfg["mean"], cfg["sd"])
pcts = [min(98, max(18, dist.inv_cdf((i + 0.5) / cfg["size"]))) for i in range(cfg["size"])]
# Seeded on purpose so the demo images are reproducible; never used for anything secret.
r.shuffle(pcts)  # NOSONAR(S2245)
rows = ["Name\tID\tAufgabe 1\tAufgabe 2"]
for i in range(cfg["size"]):
    f = pcts[i] / 100
    a = max(0, min(4, round((4 * f + r.uniform(-0.6, 0.6)) * 2) / 2))
    b = max(0, min(4, round((8 * f - a) * 2) / 2))
    rows.append(f"{roster[i]['name']}\t{roster[i]['id']}\t{a:g}\t{b:g}".replace(".", ","))
state_path(sys.argv[1]).write_text("\n".join(rows) + "\n")
print("rows", len(rows) - 1)
