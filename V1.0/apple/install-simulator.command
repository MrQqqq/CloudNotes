#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="$PWD/CloudNotes.app"
if [[ ! -f "$app/Info.plist" ]]; then
    echo '请在解压后的 iOS 模拟器包内运行此脚本。' >&2
    exit 1
fi
platform=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleSupportedPlatforms:0' "$app/Info.plist")
identifier=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
[[ "$platform" == iPhoneSimulator && "$identifier" == app.cloudnotes.personal ]] || exit 1
/usr/bin/codesign --verify --strict --verbose=2 "$app"
xcrun --find simctl >/dev/null
open -a Simulator
# Choose only an already booted iOS device. Never erase or reset simulator data.
for attempt in {1..60}; do
    devices="$(xcrun simctl list devices booted | awk '/^-- /{ios=($2=="iOS")} ios && /\(Booted\)/{print $(NF-1)}' | tr -d '()')"
    if [[ -n "$devices" ]]; then break; fi
    sleep 1
done
if [[ -z "$devices" ]]; then
    echo '请先在 Xcode 中安装 iOS 16 或更高版本的模拟器运行时，并启动一台 iPhone 或 iPad。' >&2
    exit 1
fi
if [[ "$(echo "$devices" | wc -l)" -ne 1 ]]; then
    echo '检测到多个模拟器，请只保留要安装的那台 iPhone 或 iPad 处于启动状态。' >&2
    exit 1
fi
xcrun simctl bootstatus "$devices" -b
xcrun simctl install "$devices" "$app"
xcrun simctl launch "$devices" "$identifier"
echo 'CloudNotes 已安装到模拟器。'
