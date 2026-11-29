#!/bin/bash
# 构建受控测试靶 v3：bash build.sh [输出目录，默认 /tmp/cua-parity]
# 产物 <输出目录>/CUA-Parity-Target.app（ad-hoc 签名，LSUIElement，无 Dock 图标）。
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-/tmp/cua-parity}"
APP="$OUT/CUA-Parity-Target.app"
mkdir -p "$APP/Contents/MacOS"
rm -f "$APP/Contents/MacOS/cua-parity-target"
swiftc -O -framework Cocoa -framework AppKit -swift-version 5 "$HERE/main.swift" -o "$APP/Contents/MacOS/cua-parity-target"
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleExecutable</key><string>cua-parity-target</string>
  <key>CFBundleIdentifier</key><string>com.cua.paritytarget</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>CUA-Parity-Target</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>LogApplication</string>
</dict>
</plist>
PLIST
codesign --force -s - "$APP" 2>&1 | tail -1
ls -la "$APP/Contents/MacOS/"
