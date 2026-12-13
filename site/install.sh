#!/bin/sh
# Installs the latest Allemni into /Applications and opens it.
#
#   curl -fsSL https://mahmoudilyan.github.io/allemni/install.sh | sh
#
# Why a script: a DMG downloaded in a browser is marked "from the internet", and macOS blocks apps that
# Apple has not notarized (Allemni has no Apple Developer ID yet). Files curl downloads carry no such mark.
#
# What it does, and nothing else:
#   1. downloads allemni-update.json and Allemni-arm64.zip from the latest GitHub release;
#   2. checks the zip's size and SHA-256 against that manifest, and the app's bundle id and code seal;
#   3. quits a running Allemni, swaps the new app into /Applications (~/Applications if that is not writable),
#      and opens it.
# Your data in ~/Library/Application Support is left alone. Once installed, Allemni updates itself and checks
# each update's Ed25519 signature. Source: https://github.com/mahmoudilyan/allemni/blob/main/site/install.sh
set -eu

BASE="https://github.com/mahmoudilyan/allemni/releases/latest/download"
BUNDLE_ID="app.allemni.desktop"

fail() { printf 'Allemni: %s\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "this installs the Mac app."
[ "$(uname -m)" = "arm64" ] || fail "Allemni needs a Mac with Apple Silicon (M1 or later)."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

curl -fsSL "$BASE/allemni-update.json" -o "$tmp/update.json" || fail "couldn't reach GitHub. Check your connection."
version="$(plutil -extract version raw -o - "$tmp/update.json")"
size="$(plutil -extract size raw -o - "$tmp/update.json")"
sha="$(plutil -extract sha256 raw -o - "$tmp/update.json")"

printf 'Downloading Allemni %s…\n' "$version"
curl -fL --progress-bar "$BASE/Allemni-arm64.zip" -o "$tmp/Allemni.zip" || fail "the download failed. Try again."
[ "$(stat -f %z "$tmp/Allemni.zip")" = "$size" ] || fail "the download is incomplete. Try again."
[ "$(shasum -a 256 "$tmp/Allemni.zip" | cut -d ' ' -f 1)" = "$sha" ] || fail "the download doesn't match the release. Nothing was installed."

ditto -x -k "$tmp/Allemni.zip" "$tmp/unpacked"
new="$tmp/unpacked/Allemni.app"
[ "$(plutil -extract CFBundleIdentifier raw -o - "$new/Contents/Info.plist")" = "$BUNDLE_ID" ] || fail "that isn't Allemni. Nothing was installed."
codesign --verify --deep --strict "$new" 2>/dev/null || fail "the app's seal is broken. Nothing was installed."

dest="/Applications"
if [ ! -w "$dest" ] || { [ -e "$dest/Allemni.app" ] && [ ! -w "$dest/Allemni.app" ]; }; then
  dest="$HOME/Applications"
  mkdir -p "$dest"
fi
app="$dest/Allemni.app"

if pgrep -xq Allemni; then
  printf 'Quitting Allemni…\n'
  osascript -e 'quit app id "app.allemni.desktop"' >/dev/null 2>&1 || true
  i=0
  while pgrep -xq Allemni && [ "$i" -lt 50 ]; do sleep 0.2; i=$((i + 1)); done
  pgrep -xq Allemni && fail "Allemni is still open. Quit it and run this again."
fi

# Copy beside the old app, then swap with two renames, so a failure leaves the old one working.
rm -rf "$app.installing" "$app.previous"
ditto "$new" "$app.installing"
xattr -dr com.apple.quarantine "$app.installing" 2>/dev/null || true
if [ -e "$app" ]; then mv "$app" "$app.previous"; fi
if mv "$app.installing" "$app"; then
  rm -rf "$app.previous"
else
  [ -e "$app.previous" ] && mv "$app.previous" "$app"
  fail "couldn't move Allemni into $dest."
fi

printf 'Allemni %s is in %s. Opening it…\n' "$version" "$dest"
open "$app"
