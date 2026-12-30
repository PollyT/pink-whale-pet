#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/runtime/PinkWhalePet.app"
ARCH="$(uname -m)"

mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$ROOT/native/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT/native/Info.plist" "$ROOT/runtime/Info.plist"

swiftc \
  -O \
  -whole-module-optimization \
  -swift-version 5 \
  -target "${ARCH}-apple-macos13.0" \
  -module-cache-path /tmp/pink-whale-pet-module-cache \
  -framework Cocoa \
  -framework WebKit \
  "$ROOT/native/PinkWhalePet.swift" \
  -o "$APP/Contents/MacOS/PinkWhalePet"

codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "Built $APP"
