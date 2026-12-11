#!/bin/zsh
# Builds dist/Furphy.dmg: a signed, notarised app anyone with a Mac can open.
#   mac/build.sh            build and sign
#   mac/build.sh notarise   also send it to Apple for approval and make the .dmg
set -e
cd "$(dirname "$0")/.."
# Your own Apple Developer ID and notarytool profile. mac/local.sh (not shared) can set them.
[ -f mac/local.sh ] && source mac/local.sh
identity="${FURPHY_SIGN_IDENTITY:-$(security find-identity -v -p codesigning | awk -F'"' '/Developer ID Application/{print $2; exit}')}"
profile="${FURPHY_NOTARY_PROFILE:-furphy-notary}"
version="1.5"
work=dist/build
app=$work/Furphy.app

rm -rf $work
mkdir -p $app/Contents/MacOS $app/Contents/Resources/engine

for arch in arm64 x86_64; do
  swiftc -O -swift-version 5 -target $arch-apple-macos13.5 mac/main.swift -o $work/Furphy-$arch
done
lipo -create $work/Furphy-arm64 $work/Furphy-x86_64 -output $app/Contents/MacOS/Furphy
lipo -create vendor/arm64/bin/node vendor/x64/bin/node -output $app/Contents/MacOS/node

cp engine.mjs server.mjs pricetest.mjs twins.mjs dashboard.html personas.json trackers.json $app/Contents/Resources/engine/
cp vendor/arm64/LICENSE $app/Contents/Resources/Node-LICENSE.txt

swiftc -swift-version 5 mac/icon.swift -o $work/makeicon
$work/makeicon $work/AppIcon.iconset
iconutil -c icns $work/AppIcon.iconset -o $app/Contents/Resources/AppIcon.icns

cat > $app/Contents/Info.plist <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Furphy</string>
  <key>CFBundleIdentifier</key><string>au.furphy.app</string>
  <key>CFBundleExecutable</key><string>Furphy</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.5</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST

sign() { codesign --force --options runtime --timestamp --sign "$identity" "$@"; }
xattr -cr $app
sign --entitlements mac/node.entitlements $app/Contents/MacOS/node
sign $app
codesign --verify --strict $app
echo "Built and signed $app"

[ "$1" = "notarise" ] || exit 0
approve() { xcrun notarytool submit "$1" --keychain-profile "$profile" --wait | tee $work/notary.txt; grep -q "status: Accepted" $work/notary.txt; }
ditto -c -k --keepParent $app $work/Furphy.zip
approve $work/Furphy.zip
xcrun stapler staple $app

mkdir $work/dmg
ditto $app $work/dmg/Furphy.app
ln -s /Applications $work/dmg/Applications
rm -f dist/Furphy.dmg
hdiutil create -quiet -volname Furphy -srcfolder $work/dmg -format UDZO dist/Furphy.dmg
codesign --force --timestamp --sign "$identity" dist/Furphy.dmg
approve dist/Furphy.dmg
xcrun stapler staple dist/Furphy.dmg
echo "Ready to share: $PWD/dist/Furphy.dmg"
