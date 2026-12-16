#!/usr/bin/env bash
# Copyright (c) Freelens Authors. All rights reserved.
# Licensed under MIT License. See LICENSE in root directory for more information.
#
# Notarizes signed DMGs with notarytool and staples the ticket to each, so
# that Gatekeeper accepts the disk image itself, offline too. The app inside
# was notarized and stapled by build/notarize.cjs.
#
#   notarize-dmg.sh <file.dmg>...
#
# Credentials as for build/notarize.cjs: APPLE_API_KEY (path of the .p8),
# APPLE_API_KEY_ID, APPLE_API_ISSUER; or APPLEID, APPLEIDPASS, APPLETEAMID.

set -euo pipefail

if [[ -n ${APPLE_API_KEY:-} && -n ${APPLE_API_KEY_ID:-} && -n ${APPLE_API_ISSUER:-} ]]; then
  auth=(--key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER")
elif [[ -n ${APPLEID:-} && -n ${APPLEIDPASS:-} && -n ${APPLETEAMID:-} ]]; then
  auth=(--apple-id "$APPLEID" --password "$APPLEIDPASS" --team-id "$APPLETEAMID")
else
  echo "No notarization credentials in the environment" >&2
  exit 1
fi

for dmg in "$@"; do
  codesign --verify --strict "$dmg"
  echo "Notarizing $dmg"
  result=$(xcrun notarytool submit "$dmg" "${auth[@]}" --wait --timeout 1h --output-format json)
  echo "$result"
  status=$(plutil -extract status raw - <<<"$result")
  if [[ $status != Accepted ]]; then
    id=$(plutil -extract id raw - <<<"$result")
    xcrun notarytool log "$id" "${auth[@]}" || true
    echo "Notarization of $dmg ended with status $status" >&2
    exit 1
  fi
  xcrun stapler staple "$dmg"
  xcrun stapler validate "$dmg"
done
