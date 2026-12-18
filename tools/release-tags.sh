#!/usr/bin/env bash
# Legt für jede Version auf main ein GitHub-Release (inkl. Tag) an, falls es noch fehlt.
# Eine Version erkennt das Skript am Merge-Commit "Merge vX.Y.Z: <Titel>".
#
# Voraussetzung: gh CLI, angemeldet (gh auth login), Schreibrechte auf dem Repo.
# Aufruf:        tools/release-tags.sh            (Repo aus dem Git-Remote)
#                tools/release-tags.sh owner/repo
set -euo pipefail

REPO="${1:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
git fetch -q origin main

git log origin/main --first-parent --reverse --format='%H%x09%s' \
  | grep -E $'\tMerge v[0-9]+\\.[0-9]+\\.[0-9]+' \
  | while IFS=$'\t' read -r sha subject; do
      version="$(sed -E 's/^Merge (v[0-9]+\.[0-9]+\.[0-9]+).*/\1/' <<<"$subject")"
      title="$(sed -E 's/^Merge v[0-9]+\.[0-9]+\.[0-9]+:? ?//' <<<"$subject")"
      if gh api "repos/$REPO/releases/tags/$version" >/dev/null 2>&1; then
        echo "✓ $version existiert bereits"
        continue
      fi
      gh api "repos/$REPO/releases" \
        -f tag_name="$version" \
        -f target_commitish="$sha" \
        -f name="$version – $title" \
        -f body="Siehe [CHANGELOG.md](../blob/$version/CHANGELOG.md)." \
        -F prerelease=true \
        --jq '"+ " + .tag_name + "  " + .html_url'
    done
