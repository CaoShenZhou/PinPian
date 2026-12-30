#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
dir=.build/Standalone
mkdir -p "$dir"
cp Info.plist "$dir/Info.plist"
plutil -replace CFBundleExecutable -string "拼片" "$dir/Info.plist"
plutil -replace CFBundleIdentifier -string local.robin.PinPian.Portable "$dir/Info.plist"
plutil -remove CFBundleIconFile "$dir/Info.plist"
plutil -remove CFBundleDocumentTypes "$dir/Info.plist"
for arch in arm64 x86_64; do
    swiftc -swift-version 5 -D PORTABLE -target "$arch-apple-macosx13.0" -O -whole-module-optimization Sources/*.swift \
        -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$dir/Info.plist" -o "$dir/PinPian-$arch"
done
lipo -create "$dir/PinPian-arm64" "$dir/PinPian-x86_64" -output "$dir/拼片"
chmod 755 "$dir/拼片"
codesign --force --sign - --identifier local.robin.PinPian.Portable --options runtime "$dir/拼片"
codesign --verify --strict --all-architectures --verbose=2 "$dir/拼片"
lipo -archs "$dir/拼片"
cp -p "$dir/拼片" "拼片"
ditto -c -k --norsrc --noextattr "拼片" "拼片-双击运行版.zip"
