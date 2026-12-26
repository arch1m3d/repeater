#!/usr/bin/env bash
# Builds the Windows program and packs the release into dist/.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's/^const version = "\(.*\)"$/\1/p' main.go)
name="repeater-$version-windows-x64"
rm -rf dist && mkdir -p "dist/$name"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -o "dist/$name/repeater.exe" .
cp LICENSE NOTICE.md PRIVACY.md CHANGELOG.md "dist/$name/"
cp docs/GUIDE.md "dist/$name/"
cp -r licenses "dist/$name/"
(cd dist && zip -qr "$name.zip" "$name")
(cd "dist/$name" && sha256sum repeater.exe) > dist/SHA256SUMS.txt
(cd dist && sha256sum "$name.zip") >> dist/SHA256SUMS.txt
rm -r "dist/$name"
cat dist/SHA256SUMS.txt
