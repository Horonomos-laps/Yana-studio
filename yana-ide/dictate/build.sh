#!/usr/bin/env bash
# Build Yana Dictate.app. Dùng: build.sh <thư mục đích>
set -euo pipefail
IFS=$'\n\t'

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
app="${1:?usage: build.sh <output-dir>}/Yana Dictate.app"
mkdir -p "$app/Contents/MacOS"
cp "$here/Info.plist" "$app/Contents/Info.plist"
swiftc -O "$here/main.swift" -o "$app/Contents/MacOS/YanaDictate"
codesign --force --sign - "$app"
echo "$app"
