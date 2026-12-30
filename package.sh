#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
release=.build/Release
app="$release/拼片.app"
version=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" Info.plist)
disk="拼片-${version}-通用版.dmg"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" .build/App.iconset
if [[ ! -x .build/packaging/bin/dmgbuild ]]; then
    python3 -m venv .build/packaging
    .build/packaging/bin/python3 -m pip install --disable-pip-version-check 'dmgbuild==1.6.5'
fi

for arch in arm64 x86_64; do
    bin="$release/PinPian-$arch"
    if [[ ! -f "$bin" ]] || [[ -n "$(find Sources -name '*.swift' -newer "$bin" -print -quit)" ]]; then
        swiftc -swift-version 5 -target "$arch-apple-macosx13.0" -O -whole-module-optimization Sources/*.swift -o "$bin"
    fi
done
lipo -create "$release/PinPian-arm64" "$release/PinPian-x86_64" -output "$app/Contents/MacOS/PinPian"
cp Info.plist "$app/Contents/"
swiftc Tools/Icon.swift -o .build/Icon
.build/Icon
iconutil -c icns .build/App.iconset -o .build/App.icns
cp .build/App.icns "$app/Contents/Resources/"
codesign --force --sign - --options runtime "$app"
codesign --verify --strict --all-architectures "$app"
swiftc Tools/Install.swift -o .build/Install
.build/Install
.build/packaging/bin/dmgbuild -s Tools/DiskLayout.py "拼片 $version" "$release/$disk"
hdiutil verify "$release/$disk"
mount_dir=$(mktemp -d "$PWD/.build/check.XXXXXX")
hdiutil attach -nobrowse -readonly -mountpoint "$mount_dir" "$release/$disk"
trap 'hdiutil detach "$mount_dir"; rmdir "$mount_dir"' EXIT
test "$(readlink "$mount_dir/Applications")" = /Applications
test -f "$mount_dir/.DS_Store"
test -s "$mount_dir/.background.tiff"
cmp Tools/安装说明.txt "$mount_dir/安装说明.txt"
codesign --verify --strict --all-architectures --verbose=2 "$mount_dir/拼片.app"
for arch in arm64 x86_64; do lipo "$mount_dir/拼片.app/Contents/MacOS/PinPian" -verify_arch "$arch"; done
cmp "$app/Contents/MacOS/PinPian" "$mount_dir/拼片.app/Contents/MacOS/PinPian"
cp "$release/$disk" "$disk"
shasum -a 256 "$disk"
