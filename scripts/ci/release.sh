#!/usr/bin/env bash
# Publishes the APK as a GitHub release and keeps only the 15 newest releases.
set -euo pipefail
repo="$GITHUB_REPOSITORY"
notes="$RUNNER_TEMP/notes.md"
if [ "$SIGNED" = true ]; then
  tag="v$APP_VERSION"; title="GPS Buddy $APP_VERSION"; kind=(--latest=false)
  link="https://github.com/$repo/releases/latest/download/GPS-Buddy.apk"
  : > "$notes"
else
  tag="test-$APP_VERSION"; title="TEST BUILD, do not keep data in it ($APP_VERSION)"; kind=(--prerelease)
  link="https://github.com/$repo/releases/download/$tag/GPS-Buddy.apk"
  printf '**TEST BUILD, do not keep data in it.** It is signed with a temporary key, so later versions cannot update it.\n\n' > "$notes"
fi
cat docs/RELEASE_NOTES.md >> "$notes"

if gh release view "$tag" --repo "$repo" > /dev/null 2>&1; then
  gh release upload "$tag" out/GPS-Buddy.apk out/GPS-Buddy.apk.sha256 --clobber --repo "$repo"
else
  gh release create "$tag" out/GPS-Buddy.apk out/GPS-Buddy.apk.sha256 --repo "$repo" \
    --target "$GITHUB_SHA" --title "$title" --notes-file "$notes" "${kind[@]}"
fi

# Builds can finish out of order, so "latest" always goes to the highest version, not the last one to finish.
newest=$(gh release list --repo "$repo" --limit 100 --json tagName --jq '.[].tagName' | grep -E '^v[0-9.]+$' | sort -V | tail -1 || true)
[ -z "$newest" ] || gh release edit "$newest" --repo "$repo" --latest

gh release list --repo "$repo" --limit 100 --json tagName,createdAt --jq 'sort_by(.createdAt) | reverse | .[15:] | .[].tagName' |
while read -r old; do
  [ "$old" = "$newest" ] || gh release delete "$old" --repo "$repo" --yes --cleanup-tag
done
echo "link=$link" >> "$GITHUB_OUTPUT"
echo "Published $tag"
