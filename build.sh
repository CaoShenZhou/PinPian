#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="拼片.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" .build/App.iconset
swiftc -swift-version 5 -target "$(uname -m)-apple-macosx13.0" -O -whole-module-optimization Sources/*.swift -o .build/PinPian
cp Info.plist "$app/Contents/"
mv -f .build/PinPian "$app/Contents/MacOS/"
if [[ ! -f .build/App.icns || Tools/Icon.swift -nt .build/App.icns ]]; then
    swiftc Tools/Icon.swift -o .build/Icon
    .build/Icon
    iconutil -c icns .build/App.iconset -o .build/App.icns
fi
cp .build/App.icns "$app/Contents/Resources/"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
