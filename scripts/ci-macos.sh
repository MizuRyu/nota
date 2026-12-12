#!/usr/bin/env bash
set -euo pipefail

(
  cd NotaCore
  swift test
  swift build -c release --product nota-mcp
)
brew install xcodegen
cd App
xcodegen generate
os_build=$(sw_vers -buildVersion)
xcode_build=$(xcodebuild -version | awk '/Build version/ {print $3}')
# testBaselinePNGsDecodeAtExpectedSize always runs, including on macos-26.
# Remove the filters and require pixel comparison when the Actions runner matches
# both baseline builds. Verify on the runner with sw_vers -buildVersion and xcodebuild -version.
filters=()
if [[ "$os_build" != "26B123" || "$xcode_build" != "27B52" ]]; then
  echo "::notice::Skipping pixel comparison on macOS build $os_build / Xcode build $xcode_build (baseline 26B123 / 27B52)."
  filters+=("-skip-testing:NotaTests/UIVerificationTests/testWindowSnapshots")
fi
xcodebuild -project Nota.xcodeproj -scheme Nota-macOS -destination 'platform=macOS' \
  -derivedDataPath build "${filters[@]}" test CODE_SIGN_IDENTITY="-" CODE_SIGNING_ALLOWED=NO
