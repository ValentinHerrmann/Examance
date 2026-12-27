"""Tests of the local SonarCloud stand-in: `python3 -m unittest discover -s scripts` (no packages needed)."""
import ast
import io
import json
import textwrap
import unittest
from contextlib import redirect_stdout
from unittest import mock

import changed_lines
import sonar_rules

DIFF = "+++ b/a/x.py\n@@ -5 +5 @@\n"


def kept(findings: str, diff: str = DIFF) -> list[str]:
    stdin = io.StringIO(f"{diff}{changed_lines.UNTRACKED}\n{changed_lines.FINDINGS}\n{findings}")
    out = io.StringIO()
    with mock.patch("sys.stdin", stdin), redirect_stdout(out):
        changed_lines.main("a/")
    return out.getvalue().splitlines()


def shell_lines(script: str) -> list[int]:
    return [first for first, _, _ in sonar_rules.positional_parameters(textwrap.dedent(script))]


class ChangedLines(unittest.TestCase):
    def test_a_finding_for_a_range_counts_when_any_line_of_it_changed(self) -> None:
        self.assertEqual(kept("x.py:2-9: S3776 f"), ["x.py:2-9: S3776 f"])
        self.assertEqual(kept("x.py:6-9: S3776 f"), [])
        self.assertEqual(kept("x.py:4:1: other\nx.py:5:1: other"), ["x.py:5:1: other"])

    def test_only_the_complexity_rule_of_eslint_covers_the_whole_function(self) -> None:
        messages = [{"ruleId": rule, "line": 2, "endLine": 9, "column": 1, "message": "m"} for rule in (changed_lines.WHOLE_FUNCTION, "other")]
        lines = changed_lines.as_lines(json.dumps([{"filePath": "x.ts", "messages": messages}]))
        self.assertEqual([line.split(" ")[0] for line in lines], ["x.ts:2-9:1:", "x.ts:2:1:"])


class Rules(unittest.TestCase):
    def test_nested_conditionals(self) -> None:
        tree = ast.parse("a = 1 if x else 2\nb = 1 if x else 2 if y else 3\nc = [1 if x else 2 for x in (y if z else w)]")
        self.assertEqual([first for first, _, _ in sonar_rules.nested_conditionals(tree)], [2])

    def test_positional_parameters_in_functions(self) -> None:
        self.assertEqual(shell_lines("""\
            stamp() {
              printf '%s' "$VERSION" > "$1/VERSION" &&
                git -C "$1" add VERSION
            }
            check() {
              if [[ "$2" == "$3" ]]; then echo "ok: $1"; fi
            }
            one() { git show "$1:$2"; }
            """), [2, 3, 6, 8])

    def test_positional_parameters_that_are_fine(self) -> None:
        self.assertEqual(shell_lines("""\
            named() {
              local file="$1" tree=$2
              other=$1; echo "$1"
              awk '{ print $1 }' "$file"  # $1 is the name
            }
            QUOTED='
              inner() { run "$1"; };'
            run "$1"
            """), [])


if __name__ == "__main__":
    unittest.main()
