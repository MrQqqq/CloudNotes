#!/bin/bash
# Compile from source with the SDK installed on this Mac, without a developer account.
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin ]]; then
    echo '请在 Mac 上使用本地 Xcode 工具运行。' >&2
    exit 1
fi
if [[ ! -s Generated/Web/index.html || ! -s Generated/Icons/CloudNotes.icns ]]; then
    echo '缺少离线资源，请在上级目录执行 npm ci 和 npm run build:apple。' >&2
    exit 1
fi
mode="${1:-all}"

case "$mode" in
    mac|ios|all) ;;
    *) echo '使用方式为 bash build.command [mac|ios|all]' >&2; exit 2 ;;
esac
mkdir -p Build
dest="$(mktemp -d "$PWD/Build/Local-XXXXXX")"
sources=(Sources/Browser.m Sources/Transport.m)
common=(-O2 -Wall -fobjc-arc -fblocks -framework Foundation -framework WebKit)
check_sign() {
    /usr/bin/plutil -lint "$1/Info.plist"
    /usr/bin/codesign --force --sign - --timestamp=none "$2"
    /usr/bin/codesign --verify --strict --verbose=2 "$2"
    echo "已生成 $2"
}
if [[ "$mode" != ios ]]; then
    app="$dest/Mac/CloudNotes.app"
    root="$app/Contents"
    sdk="$(xcrun --sdk macosx --show-sdk-path)"
    mkdir -p "$root/MacOS" "$root/Resources"
    cp Resources/Mac-Info.plist "$root/Info.plist"
    cp Generated/Icons/CloudNotes.icns "$root/Resources/"
    cp -R Generated/Web "$root/Resources/Web"
    xcrun --sdk macosx clang -isysroot "$sdk" -mmacosx-version-min=13.0 -arch arm64 -arch x86_64 \
      -DCN_MAC=1 "${common[@]}" -framework AppKit "${sources[@]}" Sources/Mac.m -o "$root/MacOS/CloudNotes"
    check_sign "$root" "$app"
fi
if [[ "$mode" != mac ]]; then
    app="$dest/iOS/CloudNotes.app"
    sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
    mkdir -p "$app"
    cp Resources/iOS-Info.plist "$app/Info.plist"
    cp Generated/Icons/*.png "$app/"
    cp -R Generated/Web "$app/Web"
    arch="$(uname -m)"
    if [[ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" == 1 ]]; then arch=arm64; fi
    xcrun --sdk iphonesimulator clang -isysroot "$sdk" -target "$arch-apple-ios16.0-simulator" \
      -DCN_MAC=0 "${common[@]}" -framework UIKit "${sources[@]}" Sources/iOS.m -o "$app/CloudNotes"
    check_sign "$app" "$app"
    cp install-simulator.command "$dest/iOS/"
    chmod +x "$dest/iOS/install-simulator.command"
fi
echo "构建完成，文件保存在 $dest"
