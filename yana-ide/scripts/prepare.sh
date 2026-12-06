#!/usr/bin/env bash
# Áp phần riêng của Yana Studio lên một bản checkout VS Code đúng commit trong upstream.lock.
# Dùng: tools/yana-ide/scripts/prepare.sh <đường dẫn checkout vscode>
# Chạy lại nhiều lần được: mỗi lần khôi phục các file upstream mà script này sửa rồi áp lại.
set -euo pipefail

IDE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VSCODE_DIR="${1:?usage: prepare.sh <vscode checkout>}"
VSCODE_DIR="$(cd "$VSCODE_DIR" && pwd)"

# Make DEST a copy of SRC: rsync where it exists (macOS, Linux), the Node stand-in where it does not (Windows runners).
# Usage: sync_dir SRC DEST [--exclude NAME]
sync_dir() {
	if command -v rsync >/dev/null 2>&1; then
		rsync -a --delete "${@:3}" "$1" "$2"
	else
		node "$IDE_DIR/scripts/sync-dir.mjs" "$@"
	fi
}

# Windows runners may hand over CRLF files: a carriage return must never become part of a name or a commit.
expected_commit="$(grep '^commit=' "$IDE_DIR/upstream.lock" | cut -d= -f2 | tr -d '\r')"
actual_commit="$(git -C "$VSCODE_DIR" rev-parse HEAD)"
if [[ "$actual_commit" != "$expected_commit" ]]; then
	echo "[yana-ide] upstream commit $actual_commit khác lock $expected_commit" >&2
	exit 1
fi

# Extension upstream không nạp trong Yana Studio (gắn với dịch vụ Microsoft).
# Không xoá thư mục: chỉ đổi tên package.json để bộ quét extension bỏ qua.
removed_extensions=()
while IFS= read -r name; do
	name="${name%$'\r'}"
	[[ -n "$name" ]] && removed_extensions+=("$name")
done < "$IDE_DIR/removed-extensions.txt"

# Khôi phục đúng những file upstream mà patch, product.json và danh sách trên đụng tới.
ICON_FILE="resources/darwin/code.icns"
WIN_ICON_FILE="resources/win32/code.ico"
touched_files=("product.json" "$ICON_FILE" "$WIN_ICON_FILE")
WATERMARK_DIR="src/vs/workbench/browser/parts/editor/media"
for variant in dark light hcDark hcLight; do
	touched_files+=("$WATERMARK_DIR/letterpress-$variant.svg")
done
for name in "${removed_extensions[@]}"; do
	touched_files+=("extensions/$name/package.json")
done
for patch in "$IDE_DIR"/patches/*.patch; do
	while IFS= read -r file; do
		touched_files+=("$file")
	done < <(git -C "$VSCODE_DIR" apply --numstat "$patch" | cut -f3)
done
for name in "${removed_extensions[@]}"; do
	disabled="$VSCODE_DIR/extensions/$name/package.json.yana-disabled"
	[[ -f "$disabled" ]] && mv "$disabled" "$VSCODE_DIR/extensions/$name/package.json"
done
git -C "$VSCODE_DIR" checkout -- "${touched_files[@]}"

# Ngoài các file vừa khôi phục, checkout phải sạch (trừ extension của mình và đồ build).
unexpected="$(git -C "$VSCODE_DIR" status --porcelain --untracked-files=no)"
if [[ -n "$unexpected" ]]; then
	echo "[yana-ide] checkout upstream có thay đổi lạ, dừng lại:" >&2
	echo "$unexpected" >&2
	exit 1
fi

for patch in "$IDE_DIR"/patches/*.patch; do
	git -C "$VSCODE_DIR" apply "$patch"
	echo "[yana-ide] applied $(basename "$patch")"
done

for name in "${removed_extensions[@]}"; do
	mv "$VSCODE_DIR/extensions/$name/package.json" "$VSCODE_DIR/extensions/$name/package.json.yana-disabled"
	echo "[yana-ide] disabled extension $name"
done

# Hình mờ giữa vùng editor khi chưa mở file: thay logo VS Code bằng thỏ Yana (branding/letterpress-*.svg).
for variant in dark light hcDark hcLight; do
	cp "$IDE_DIR/branding/letterpress-$variant.svg" "$VSCODE_DIR/$WATERMARK_DIR/letterpress-$variant.svg"
done
echo "[yana-ide] replaced editor watermark"

# Icon app macOS: thay icon VS Code bằng thỏ Yana (branding/yana.icns, sinh từ scripts/make-icon.swift).
cp "$IDE_DIR/branding/yana.icns" "$VSCODE_DIR/$ICON_FILE"
# Windows icon (the Windows build reads this one; on macOS it is simply not used).
cp "$IDE_DIR/branding/yana.ico" "$VSCODE_DIR/$WIN_ICON_FILE"
echo "[yana-ide] replaced app icons"

# Mã workbench riêng của Yana (toàn file mới, nên chép vào thay vì viết thành patch).
for part in "$IDE_DIR"/workbench/*/; do
	name="$(basename "$part")"
	mkdir -p "$VSCODE_DIR/src/vs/workbench/contrib/$name"
	sync_dir "$part" "$VSCODE_DIR/src/vs/workbench/contrib/$name/"
	echo "[yana-ide] copied workbench part $name"
done

node "$IDE_DIR/scripts/merge-product.mjs" "$VSCODE_DIR/product.json" "$IDE_DIR/product.overrides.json"

# App phụ đọc chính tả (macOS): build vào extension trước khi chép, vì bin/ không nằm trong git.
if [[ "$(uname -s)" == "Darwin" ]]; then
	bash "$IDE_DIR/dictate/build.sh" "$IDE_DIR/extensions/yana-agent/bin" >/dev/null
	echo "[yana-ide] built dictation helper"
fi

for ext in "$IDE_DIR"/extensions/*/; do
	name="$(basename "$ext")"
	mkdir -p "$VSCODE_DIR/extensions/$name"
	# --delete: file đã xoá ở bản gốc cũng phải biến mất khỏi bản build. .claude/ là trạng thái hook cục bộ, không thuộc extension.
	sync_dir "$ext" "$VSCODE_DIR/extensions/$name/" --exclude '.claude/'
	echo "[yana-ide] copied extension $name"
done

echo "[yana-ide] prepare done for $expected_commit"
