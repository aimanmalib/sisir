#!/usr/bin/env bash
# The GitHub release for the current version carries its CHANGELOG.md section, word for word.
#   bash scripts/release.sh          compare the release with the changelog; exit 1 and print the difference on drift
#   bash scripts/release.sh --apply  create the release on the existing tag (or rewrite its notes), then compare again
# The tag is v<package.json version> and must already be on GitHub (--verify-tag): this script never creates or moves
# tags. Title from config/repo.json releaseTitle. Needs the gh CLI, signed in with write access for --apply.
# Override the folder holding package.json, CHANGELOG.md and config/repo.json with RELEASE_ROOT (tests).
set -euo pipefail
ROOT=${RELEASE_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}

json() { node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]] ?? "")' "$ROOT/$1" "$2"; }
VERSION=$(json package.json version)
REPO=$(json config/repo.json repo)
TITLE=$(json config/repo.json releaseTitle)
TITLE=${TITLE//\{version\}/$VERSION}
TAG=v$VERSION
[ -n "$VERSION" ] && [ -n "$REPO" ] && [ -n "$TITLE" ] || { echo "release: version, repo or releaseTitle missing" >&2; exit 2; }

# The lines under "## [VERSION]" up to the next "## " heading, without link definitions ("[1.0.0]: https://…")
# or blank lines at either end.
notes=$(awk -v h="## [$VERSION]" 'index($0, h) == 1 { on = 1; next } on && /^## / { exit } on && !/^\[[^]]+\]: /' "$ROOT/CHANGELOG.md" \
  | sed -e '/./,$!d' | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')
[ -n "$notes" ] || { echo "release: CHANGELOG.md has no section for [$VERSION]" >&2; exit 2; }

file=$(mktemp)
trap 'rm -f "$file"' EXIT
printf '%s\n' "$notes" > "$file"

if [ "${1:-}" = "--apply" ]; then
  if gh release view "$TAG" --repo "$REPO" --json tagName >/dev/null 2>&1; then
    gh release edit "$TAG" --repo "$REPO" --title "$TITLE" --notes-file "$file" >/dev/null
  else
    gh release create "$TAG" --repo "$REPO" --verify-tag --title "$TITLE" --notes-file "$file" >/dev/null
  fi
fi

want=$(printf '%s\n%s\n' "$TITLE" "$notes")
have=$(gh release view "$TAG" --repo "$REPO" --json name,body --jq '.name, .body' 2>/dev/null | tr -d '\r' || true)
have=$(printf '%s\n' "$have" | sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}')
if [ "$want" = "$have" ]; then
  echo "release: GitHub $TAG matches CHANGELOG.md"
else
  echo "release: GitHub $TAG differs from CHANGELOG.md (- changelog, + GitHub)"
  diff <(echo "$want") <(echo "$have") || true
  exit 1
fi
