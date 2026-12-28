#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"
if [[ $(uname -s) != Darwin ]]; then
  echo "Build the macOS app on a Mac." >&2
  exit 1
fi
if [[ $# -gt 1 || ( $# -eq 1 && $1 != --no-reveal ) ]]; then
  echo "Usage: release-mac.sh [--no-reveal]" >&2
  exit 2
fi

export CARGO_TARGET_DIR="$PWD/src-tauri/target"
app="$CARGO_TARGET_DIR/release/bundle/macos/Domain Story Modeller.app"
npm run build -- --bundles app
test -x "$app/Contents/MacOS/domain-story-modeller"
test -s "$app/Contents/Resources/icon.icns"
for module in lua/dst.lua lua/dst/input.lua lua/dst/review.lua lua/dst/status.lua plugin/dst.lua; do
  cmp "nvim/$module" "$app/Contents/Resources/nvim/$module"
done
# Give unsigned local builds an ad hoc signature. Preserve configured signatures.
if ! codesign -d "$app" 2>/dev/null; then
  codesign --sign - "$app"
fi
codesign --verify --deep --strict "$app"
swift install-mac.swift "$app" /Applications
installed="/Applications/${app##*/}"
printf '\nBuilt %s\nInstalled %s\n' "$app" "$installed"
if [[ ${1:-} != --no-reveal ]]; then
  open -R "$installed"
fi
