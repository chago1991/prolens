#!/usr/bin/env bash
# Copyright (c) Freelens Authors. All rights reserved.
# Licensed under MIT License. See LICENSE in root directory for more information.
#
# Validates a macOS build of ProLens: signature, notarization, the DMG, a
# clean install into a temporary Applications folder, and the first launch.
#
#   validate-macos.sh <ProLens.dmg | ProLens.app>
#
# EXPECT_SIGNING=developer-id|adhoc   (default adhoc)
# EXPECT_NOTARIZATION=true|false      (default false)

source "$(dirname "$0")/lib.sh"

target=${1:?usage: validate-macos.sh <dmg|app>}
expect_signing=${EXPECT_SIGNING:-adhoc}
expect_notarization=${EXPECT_NOTARIZATION:-false}
work=$(mktemp -d)
mount=""

cleanup() {
  [[ -n $mount ]] && hdiutil detach "$mount" -quiet -force 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

if [[ $target == *.dmg ]]; then
  sha256_check "$target"

  if hdiutil verify -quiet "$target"; then pass "DMG image is intact"; else fail "DMG image is corrupt"; fi

  if [[ $expect_signing == developer-id ]]; then
    if codesign --verify --strict "$target" 2>/dev/null; then pass "DMG is signed"; else fail "DMG is not signed"; fi
  fi
  if [[ $expect_notarization == true ]]; then
    if xcrun stapler validate -q "$target"; then pass "DMG has a stapled ticket"; else fail "DMG has no stapled notarization ticket"; fi
    if spctl --assess --type open --context context:primary-signature "$target" 2>/dev/null; then
      pass "Gatekeeper accepts the DMG"
    else
      fail "Gatekeeper rejects the DMG"
    fi
  fi

  mount="$work/mount"
  mkdir -p "$mount"
  hdiutil attach "$target" -nobrowse -readonly -noautoopen -mountpoint "$mount" -quiet
  source_app=$(find "$mount" -maxdepth 1 -name '*.app' | head -n 1)
  [[ -n $source_app ]] || {
    fail "DMG holds no application"
    finish
  }
  [[ -L $mount/Applications ]] && pass "DMG links to /Applications" || note "DMG has no /Applications link"
else
  source_app=$target
fi

# A clean install: copy the bundle as Finder does, quarantine included when
# Gatekeeper is expected to accept it.
app="$work/Applications/$(basename "$source_app")"
mkdir -p "$work/Applications"
ditto "$source_app" "$app"
pass "installed $(basename "$app") into a clean folder"

if codesign --verify --deep --strict "$app" 2>"$work/codesign.err"; then
  pass "code signature of the app and every nested binary is valid"
else
  fail "code signature is invalid: $(cat "$work/codesign.err")"
fi

info=$(codesign -dv --verbose=4 "$app" 2>&1 || true)
if [[ $info =~ flags=0x[0-9a-f]+\([^\)]*runtime ]]; then pass "hardened runtime is on"; else fail "hardened runtime is off"; fi

case $expect_signing in
  developer-id)
    if [[ $info == *"Authority=Developer ID Application:"* ]]; then
      pass "signed with a Developer ID Application certificate"
    else
      fail "not signed with a Developer ID Application certificate"
    fi
    [[ $info == *"Timestamp="* ]] && pass "signature has a secure timestamp" || fail "signature has no secure timestamp"
    ;;
  *)
    [[ $info == *"Signature=adhoc"* ]] && pass "ad-hoc signed" || fail "neither ad-hoc nor Developer ID signed"
    ;;
esac

# Every Mach-O file inside the bundle, the bundled tools included, must be signed.
unsigned=0
while IFS= read -r -d '' f; do
  if file -b "$f" | grep -q 'Mach-O'; then
    codesign --verify --strict "$f" 2>/dev/null || {
      echo "  unsigned: ${f#"$app"/}" >&2
      unsigned=$((unsigned + 1))
    }
  fi
done < <(find "$app/Contents" -type f -perm -u+x -print0)
[[ $unsigned -eq 0 ]] && pass "every nested executable is signed" || fail "$unsigned nested executable(s) are not signed"

if [[ $expect_notarization == true ]]; then
  if xcrun stapler validate -q "$app"; then pass "app has a stapled ticket"; else fail "app has no stapled notarization ticket"; fi
  if spctl --assess --type execute "$app" 2>/dev/null; then pass "Gatekeeper accepts the app"; else fail "Gatekeeper rejects the app"; fi
else
  note "notarization not expected: Gatekeeper will ask the user to allow the app"
fi

plist="$app/Contents/Info.plist"
for key in CFBundleIdentifier CFBundleShortVersionString CFBundleExecutable; do
  value=$(/usr/libexec/PlistBuddy -c "Print :$key" "$plist" 2>/dev/null || true)
  [[ -n $value ]] && pass "Info.plist $key=$value" || fail "Info.plist has no $key"
done

exe=$(/usr/libexec/PlistBuddy -c "Print :CFBundleExecutable" "$plist")
launch_check "ProLens" "$app/Contents/MacOS/$exe"

rm -rf "$app"
[[ ! -e $app ]] && pass "uninstall removes the app" || fail "app could not be removed"

finish
