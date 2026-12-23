#!/usr/bin/env bash
# Stamps VERSION and RELEASE_NOTES.md for a release (docs/deployment.md, section 2); HEAD must be the released commit.
# Usage: publish-release.sh release          commit on top of HEAD, force-pushed to `release`: exactly the code the backend image is built from.
#        publish-release.sh default <branch> the same two files on the current tip of <branch>, which may have moved on since.
# Env: VERSION, RELEASE_NOTES (text of the notes), RETRY_SECONDS (wait between pushes, default 10). Safe to run again.
set -euo pipefail

stamp() {
  local dir=$1
  printf '%s\n' "$VERSION" > "$dir/VERSION" &&
    printf '%s\n' "$RELEASE_NOTES" > "$dir/RELEASE_NOTES.md" &&
    git -C "$dir" add VERSION RELEASE_NOTES.md
}

# Without [skip ci], or Cloudflare Pages skips the production build.
publish_release() {
  stamp .
  git commit --allow-empty -m "chore: release $VERSION"
  "$(dirname "$0")/retry.sh" 5 git push origin HEAD:refs/heads/release --force
}

# One attempt in its own worktree, so HEAD stays the published commit.
stamp_branch() {
  local branch=$1 tree=$2
  # Chained with &&: `set -e` does not act inside the caller's `if`.
  git -C "$tree" fetch --quiet origin "refs/heads/$branch" &&
    git -C "$tree" checkout --quiet --force --detach FETCH_HEAD &&
    stamp "$tree" || return 1
  # A repeated run finds its files already there.
  if git -C "$tree" diff --cached --quiet; then echo "$branch already carries $VERSION."; return 0; fi
  # [skip ci]: the two files need no CI run.
  git -C "$tree" commit --quiet -m "chore: release $VERSION [skip ci]" && git -C "$tree" push origin "HEAD:refs/heads/$branch"
}

publish_default() {
  local branch=$1 tree
  tree=$(mktemp -d)
  git worktree add --quiet --detach "$tree/w"
  for i in 1 2 3 4 5 6; do
    if stamp_branch "$branch" "$tree/w"; then git worktree remove --force "$tree/w"; return 0; fi
    echo "Attempt $i: $branch moved on or GitHub did not answer; trying again on its new tip." >&2
    sleep "${RETRY_SECONDS:-10}"
  done
  echo "ERROR: could not record $VERSION on $branch; re-run the failed job." >&2
  return 1
}

case "${1:-}" in
  release) publish_release ;;
  default) publish_default "${2:?branch missing}" ;;
  *) echo "usage: publish-release.sh release | default <branch>" >&2; exit 2 ;;
esac
