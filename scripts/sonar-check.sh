#!/usr/bin/env bash
# Local stand-in for SonarCloud on the files changed against origin/main (or $BASE): run it before every push.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base="${BASE:-origin/main}"
merge_base="$(git merge-base "$base" HEAD)"
# The base version of every changed file, for findings that are not new.
SONAR_BASE_DIR="$(mktemp -d)"
export SONAR_BASE_DIR
trap 'rm -rf "$SONAR_BASE_DIR"' EXIT
changed() {
  git diff --name-only --diff-filter=d "$merge_base" -- "$@"
  git ls-files --others --exclude-standard -- "$@"
  return 0
}
# Stdin: the diff, the untracked files, then the findings, so the filter opens no path itself.
only_changed() {
  local prefix="$1"
  local spec="${prefix:-.}"
  {
    git diff -U0 "$merge_base" -- "$spec"
    echo "@@SONAR-CHECK-UNTRACKED@@"
    git ls-files --others --exclude-standard -- "$spec"
    echo "@@SONAR-CHECK-FINDINGS@@"
    cat
  } | python3 scripts/changed_lines.py "$prefix"
  return $?
}
# Exit code 1 of ruff and ESLint means findings; anything above is a failure, which must not read as clean.
status=0

mapfile -t code < <(git diff --name-only --diff-filter=M "$merge_base" -- '*.py' '*.ts' '*.svelte')
if ((${#code[@]})); then git archive "$merge_base" -- "${code[@]}" | tar -x -C "$SONAR_BASE_DIR"; fi

mapfile -t py < <(changed 'backend/*.py' | sed 's#^backend/##' | sort -u)
if ((${#py[@]})); then
  # S7503 async without await, S5778 one call in pytest.raises, S9073 composite asserts, S* security.
  (cd backend && ruff check --preview --select RUF029,PT011,PT012,PT018,S,FAST002 --output-format concise "${py[@]}" || (($? == 1))) | only_changed backend/ || status=1
fi

mapfile -t tools < <(changed 'scripts/*.py' '.github/scripts/*.py' | sort -u)
if ((${#tools[@]})); then
  (ruff check --preview --select RUF029,S --output-format concise "${tools[@]}" || (($? == 1))) | only_changed "" || status=1
fi

# S3776 and S3358 in Python (not its tests), S7679 in shell scripts.
mapfile -t own < <(changed 'backend/app/*.py' 'scripts/*.py' '.github/scripts/*.py' '*.sh' | sort -u)
if ((${#own[@]})); then
  # The package comes as source only, so uv has to build it; the version is fixed.
  printf '%s\n' "${own[@]}" | uv run -q --no-project --with cognitive_complexity==1.3.0 python scripts/sonar_rules.py | only_changed "" || status=1 # NOSONAR
fi

# Only files the root TypeScript project covers (src, tests, e2e): the type-aware rules need it.
mapfile -t fe < <(changed 'frontend/src/*.ts' 'frontend/src/*.svelte' 'frontend/tests/*.ts' 'frontend/e2e/*.ts' | grep -v 'src/lib/api/schema.d.ts' | sed 's#^frontend/##' | sort -u)
if ((${#fe[@]})); then
  report="$SONAR_BASE_DIR/eslint.json"
  (cd frontend && { npx --no-install eslint --config eslint.sonar.config.js --format json "${fe[@]}" > "$report" || (($? == 1)); }) || status=1
  # npx also ends with 1 when ESLint is not installed: only a JSON report counts as a run.
  if [[ "$(head -c 1 "$report")" == "[" ]]; then
    only_changed frontend/ < "$report" || status=1
  else
    echo "sonar-check: ESLint did not run (npm install in frontend/?)." >&2
    status=1
  fi
fi

exit "$status"
