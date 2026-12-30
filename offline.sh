#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .build/Go
cd Offline
go test ./editor
GOOS=js GOARCH=wasm go build -trimpath -buildvcs=false -ldflags='-s -w' -o ../.build/editor.wasm ./editor
python3 bundle.py
go test ./launcher
for arch in arm64 amd64; do
  GOOS=darwin GOARCH="$arch" CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags='-s -w' -o "../.build/Go/$arch" ./launcher
done
cd ..
lipo -create .build/Go/arm64 .build/Go/amd64 -output "双击打开拼片"
chmod 755 "双击打开拼片"
codesign --force --sign - --identifier local.pinpian.offline --options runtime "双击打开拼片"
codesign --verify --strict --all-architectures "双击打开拼片"
mkdir -p ".build/Go/拼片-Go免安装版"
cp -p 双击打开拼片 拼片-Go离线版.html Offline/使用说明.txt LICENSE .build/Go/拼片-Go免安装版/
ditto -c -k --keepParent --norsrc --noextattr .build/Go/拼片-Go免安装版 拼片-Go免安装版.zip
