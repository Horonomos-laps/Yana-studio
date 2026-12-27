# Yana Studio trên nền Code-OSS

Thư mục này chỉ chứa phần Yana sửa đè lên VS Code (Code-OSS, MIT), không chứa
mã VS Code. Mã upstream được kéo về theo đúng commit trong `upstream.lock`.
Plan đầy đủ: [`.planning/yana-studio-vscode-base/PLAN.md`](https://github.com/Horonomos-laps/Yana-AI/blob/main/.planning/yana-studio-vscode-base/PLAN.md) trong repo Yana-AI.

## Thành phần

| Đường dẫn | Vai trò |
|---|---|
| `upstream.lock` | Tag, commit VS Code và bản Node cần dùng |
| `product.overrides.json` | Tên, bundle id, thư mục dữ liệu, gallery Open VSX |
| `patches/` | Patch tối thiểu lên mã upstream |
| `extensions/yana-theme/` | Theme Yana Dark, lấy màu từ thiết kế Autonomous Runtime Cockpit |
| `workbench/yanaWallpaper/` | Hình nền động phía sau giao diện, cài đặt ở Yana Settings > Wallpaper ([CREDITS.md](CREDITS.md)) |
| `scripts/prepare.sh` | Áp tất cả phần trên vào một checkout upstream (dùng `rsync` nếu có, không thì `scripts/sync-dir.mjs`) |
| `extensions/yana-agent/` | Tiện ích chính: chat, cài đặt, hiệu ứng, trình xem file, cập nhật, cầu nối |
| `extensions/yana-agent/features/edition.js` | Chỗ duy nhất quyết định khác biệt giữa bản macOS và bản Windows |
| `extensions/yana-agent/features/win-update.js`, `win-update-run.js` | Tự cập nhật bản Windows (phần kiểm tra, và phần nối vào VS Code) |
| `branding/yana.icns`, `branding/yana.ico` | Biểu tượng macOS và Windows |
| `../.github/workflows/yana-ide-windows.yml` | Dựng bản Windows trên `windows-2022` (chạy tay) |

## Kiến trúc: một mã nguồn, hai bản phát hành

```
yana-ide/  (một mã nguồn)
   │  scripts/prepare.sh: patches + branding + extensions lên Code-OSS đúng commit
   │
   ├─ macOS ── gulp vscode-darwin-arm64-min ──► Yana Studio.app
   │              yana-app/scripts/package.sh (Swift app + Studio bên trong)
   │              ──► Yana-<v>.dmg / .zip ──► release  app-v<v>
   │              cập nhật: Sparkle (chữ ký EdDSA) trong app Swift
   │
   └─ Windows ─ workflow yana-ide-windows.yml (windows-2022, chạy tay)
                  gulp vscode-win32-x64-min + yana-rt.exe (kiểm SHA-256)
                  ──► Yana-Studio-<v>-win-x64.zip ──► release  win-v<v>
                  cập nhật: features/win-update*.js (tải, kiểm tra, thay thư mục, mở lại)
```

- Hai bản dựng cùng lúc và mang **cùng số phiên bản**, nhưng mỗi bản một release riêng (`app-v` và `win-v`).
- Bản Windows **chỉ có IDE**, không có app Swift. Cầu nối `app-bridge.js` vẫn có trong IDE: trên Windows nó chỉ
  chờ một file yêu cầu không bao giờ đến, và việc cài runtime bằng script (`bash`, `brew`, `pipx`) bị chặn.
- Mọi khác biệt theo hệ điều hành đi qua `features/edition.js` (thư mục trạng thái, nơi tìm `yana-rt`, dòng release,
  có cài runtime bằng script được không). Hàm đó thuần, có test cho cả macOS, Linux và Windows.
- Bản Windows chưa ký số: Windows SmartScreen cảnh báo ở lần mở đầu tiên. Chỗ kiểm duy nhất trước khi tự cập nhật
  là SHA-256 do GitHub báo (và chữ ký Ed25519 nếu sản phẩm có `yanaUpdatePublicKey`).

## Chạy bản dev (macOS)

```bash
# 1. Lấy upstream đúng commit trong upstream.lock, đặt ngoài repo Yana
git clone --depth 1 --branch 1.151.1 https://github.com/microsoft/vscode.git ~/yana-ide-upstream/vscode

# 2. Dùng Node đúng major trong upstream.lock (24.x)
export PATH="$HOME/yana-ide-upstream/node/bin:$PATH"

# 3. Cài và áp phần Yana
cd ~/yana-ide-upstream/vscode && corepack pnpm install --frozen-lockfile   # từ 1.151 VS Code dùng pnpm, không còn npm ci
/path/to/Yana-studio/yana-ide/scripts/prepare.sh ~/yana-ide-upstream/vscode

# 4. Build và mở. Dùng compile-client, không dùng `npm run compile`:
#    lệnh đó còn build extension Copilot mà Yana đã tắt (removed-extensions.txt).
npm run compile-client
./scripts/code.sh
```

## Giới hạn đã biết

- Gallery là Open VSX. Extension độc quyền của Microsoft (Pylance, C# Dev Kit,
  Remote-SSH, Live Share) không dùng được, giống Cursor và Antigravity.
- Không dùng tên và logo "Visual Studio Code".
- Bản phát hành macOS được ký ad-hoc và chưa được Apple notarize. Bản Windows chưa có chữ ký số.
- Bản Windows chưa chạy thử trên máy Windows thật, và workflow chưa từng ra được file zip: đến ngày 2026-12-07 nó đã chạy hơn mười lần, mỗi lần dừng ở một bước dựng khác. Bộ cập nhật mới được test phần logic trên macOS.
- Bản Windows tạm dừng cho tới khi có máy Windows x64 thật để thử từng bước. Các bản sửa mới nhất của workflow nằm ở nhánh `fix/windows-crlf`; `main` chỉ có phần đầu (PR #87). Workflow này vẫn viết cho VS Code 1.141 (`npm ci`), chưa chuyển sang 1.151 (pnpm).
