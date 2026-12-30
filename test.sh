#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .build
swiftc -swift-version 5 -target "$(uname -m)-apple-macosx15.0" Sources/Media.swift Tests/Smoke.swift -o .build/smoke
.build/smoke
