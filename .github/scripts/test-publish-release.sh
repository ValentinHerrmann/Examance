#!/usr/bin/env bash
# Regression tests for publish-release.sh with local repositories: `release` holds the released commit, the default branch only gets the two files.
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/publish-release.sh"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export VERSION=1.4.0 RELEASE_NOTES='## Notes' RETRY_SECONDS=0

fails=0
check() {
  local name=$1 got=$2 want=$3
  if [[ "$got" == "$want" ]]; then echo "ok: $name"; else echo "FAIL: $name (got '$got', want '$want')"; fails=$((fails + 1)); fi
}
on() {
  local branch=$1 file=$2
  git -C "$WORK/origin.git" show "$branch:$file"
}
merge_pr() {
  local text=$1
  git -C "$WORK/dev" pull --quiet origin main
  echo "$text" > "$WORK/dev/app"
  git -C "$WORK/dev" commit --quiet -am "$text" && git -C "$WORK/dev" push --quiet origin main
}

git init --quiet --bare -b main "$WORK/origin.git"
git clone --quiet "$WORK/origin.git" "$WORK/dev" 2>/dev/null
(cd "$WORK/dev" && git checkout --quiet -B main && echo released > app && echo 1.3.0 > VERSION && git add . && git commit --quiet -m one && git push --quiet origin main)
RELEASED=$(git -C "$WORK/dev" rev-parse HEAD)
job() { cd "$WORK"; rm -rf "$WORK/job"; git clone --quiet "$WORK/origin.git" "$WORK/job"; cd "$WORK/job"; git checkout --quiet --detach "$RELEASED"; }

# Another PR is merged while the image builds.
job
merge_pr later
"$SCRIPT" release >/dev/null 2>&1
check "release holds the released code" "$(on release app)" released
check "release starts at the released commit" "$(git rev-parse HEAD~1)" "$RELEASED"
check "release carries the version" "$(on release VERSION)" 1.4.0
check "release is built (no skip mark)" "$(git -C "$WORK/origin.git" log -1 --format=%s release)" "chore: release 1.4.0"
PUBLISHED=$(git rev-parse HEAD)

# And another one between fetch and push: the first push is refused.
cat > "$WORK/origin.git/hooks/pre-receive" <<X2
#!/bin/sh
[ -e "$WORK/refused" ] && exit 0
touch "$WORK/refused"; exit 1
X2
chmod +x "$WORK/origin.git/hooks/pre-receive"
"$SCRIPT" default main >/dev/null 2>&1
check "the first push was refused" "$([[ -e "$WORK/refused" ]] && echo yes)" yes
check "main keeps the later code" "$(on main app)" later
check "main carries the version" "$(on main VERSION)" 1.4.0
check "main carries the notes" "$(on main RELEASE_NOTES.md)" "## Notes"
check "HEAD stays the published commit" "$(git rev-parse HEAD)" "$PUBLISHED"

# "Re-run failed jobs": a fresh checkout of the same commit, main further on.
merge_pr newest
TIP=$(git -C "$WORK/origin.git" rev-parse main)
job
"$SCRIPT" release >/dev/null 2>&1
"$SCRIPT" default main >/dev/null 2>&1
check "a re-run publishes the released code" "$(on release app)" released
check "a re-run adds nothing to main" "$(git -C "$WORK/origin.git" rev-parse main)" "$TIP"

# A push that never works fails the job.
printf '#!/bin/sh\nexit 1\n' > "$WORK/origin.git/hooks/pre-receive"
VERSION=1.5.0
rc=0
"$SCRIPT" default main >/dev/null 2>&1 || rc=$?
check "a refused branch ends with an error" "$rc" 1

exit $((fails > 0))
