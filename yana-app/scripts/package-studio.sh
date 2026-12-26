#!/usr/bin/env bash
# Packs Yana Studio alone (the IDE without Yana.app) as Yana-Studio-<version>-mac-arm64.dmg and .zip in dist/.
# Usage: STUDIO_APP=/path/to/Yana\ Studio.app scripts/package-studio.sh <version>   after scripts/package.sh <version>
# Publish it on its own release, ide-v<version>, never on app-v<version> and never marked "latest": Yana.app takes
# the first .dmg/.zip of an app-v release, and its update feed is read from the latest release.
# This edition tells people about a new ide-v release (yana-agent/features/updates.js); it does not replace itself.
set -euo pipefail
IFS=$'\n\t'

here="$(cd "$(dirname "$0")/.." && pwd)"
plist_buddy=/usr/libexec/PlistBuddy
version="${1:-}"
studio="${STUDIO_APP:-}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
	echo "usage: STUDIO_APP=... package-studio.sh 1.2.3" >&2
	exit 2
fi
if [[ ! -f "$studio/Contents/Info.plist" || ! -d "$studio/Contents/MacOS" ]]; then
	echo "STUDIO_APP is not an app bundle: $studio" >&2
	exit 2
fi

cd "$here"
yana_app="$(swift build -c release --show-bin-path)/YanaApp"
[[ -x "$yana_app" ]] || { echo "build first: scripts/package.sh $version" >&2; exit 2; }

dist="$here/dist"
name="Yana-Studio-$version-mac-arm64"
work="$(mktemp -d)"
stage="$work/stage"
app="$stage/Yana Studio.app"
mkdir -p "$dist" "$stage/.background" "$work/icon.iconset"
ditto "$studio" "$app"

# The dark icon with the code badge, the same one the Studio inside Yana.app gets.
"$yana_app" --icon "$work/studio.png" studio >/dev/null
for size in 16 32 128 256 512; do
	sips -z "$size" "$size" "$work/studio.png" --out "$work/icon.iconset/icon_${size}x${size}.png" >/dev/null
	sips -z "$((size * 2))" "$((size * 2))" "$work/studio.png" --out "$work/icon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
icon="$("$plist_buddy" -c 'Print :CFBundleIconFile' "$app/Contents/Info.plist")"
iconutil -c icns "$work/icon.iconset" -o "$app/Contents/Resources/${icon%.icns}.icns"

plutil -replace yanaStudioVersion -string "$version" "$app/Contents/Resources/app/product.json"
"$plist_buddy" -c "Set :CFBundleShortVersionString $version" "$app/Contents/Info.plist"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"

rm -f "$dist/$name.zip" "$dist/$name.dmg"
ditto -c -k --keepParent "$app" "$dist/$name.zip"
if [[ -n "${SKIP_DMG:-}" ]]; then
	echo "built $dist/$name.zip"
	exit 0
fi

ln -s /Applications "$stage/Applications"
"$yana_app" --dmg-background "$work/bg@2x.png" >/dev/null
sips -z 460 640 "$work/bg@2x.png" --out "$work/bg.png" >/dev/null
tiffutil -cathidpicheck "$work/bg.png" "$work/bg@2x.png" -out "$stage/.background/background.tiff" >/dev/null

volname="Yana Studio $version"
hdiutil create -quiet -volname "$volname" -srcfolder "$stage" -format UDRW -fs HFS+ "$work/rw.dmg"
hdiutil attach -quiet -noautoopen "$work/rw.dmg"
osascript <<EOF
tell application "Finder"
	tell disk "$volname"
		open
		set current view of container window to icon view
		set toolbar visible of container window to false
		set statusbar visible of container window to false
		set bounds of container window to {200, 120, 840, 602}
		set opts to the icon view options of container window
		set arrangement of opts to not arranged
		set icon size of opts to 112
		set text size of opts to 13
		set background picture of opts to file ".background:background.tiff"
		set position of item "Yana Studio.app" of container window to {160, 200}
		set position of item "Applications" of container window to {480, 200}
		close
		open
		update without registering applications
		delay 1
		close
	end tell
end tell
EOF
sync
hdiutil detach -quiet "/Volumes/$volname"
hdiutil convert -quiet "$work/rw.dmg" -format UDZO -o "$dist/$name.dmg"

shasum -a 256 "$dist/$name.zip" "$dist/$name.dmg"
echo "built $name"
