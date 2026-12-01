#!/usr/bin/env bash
# Puts the Android APK of an EAS build on the GitHub release of the current version, as
# Solar-Android.apk (run by .github/workflows/mobile.yml, from the repository's root).
#
# BUILD_ID: the EAS build; NEW_BUILD: "true" when this run started it. An APK already on the
# release from an earlier run is kept unless the build is new.
set -euo pipefail

ASSET=Solar-Android.apk
version=$(node scripts/version.mjs --print)
tag="v$version"

# The release is made by the Release workflow on the same push: a few seconds, but wait for it
for _ in $(seq 1 30); do
  gh release view "$tag" > /dev/null 2>&1 && break
  sleep 20
done
if ! gh release view "$tag" > /dev/null 2>&1; then
  echo "::error::No release $tag: the APK is on EAS only (build $BUILD_ID)"
  exit 1
fi
if [ "${NEW_BUILD:-}" != "true" ] && gh release view "$tag" --json assets -q '.assets[].name' | grep -qx "$ASSET"; then
  echo "$tag already has $ASSET, and no new build was needed."
  exit 0
fi

# An Android build takes 10 to 30 minutes on EAS
status=""
for _ in $(seq 1 90); do
  json=$(cd apps/mobile && eas build:view "$BUILD_ID" --json)
  status=$(jq -r '.status' <<< "$json")
  case "$status" in
    FINISHED) break ;;
    ERRORED|CANCELED) echo "::error::EAS build $BUILD_ID: $status"; exit 1 ;;
  esac
  sleep 60
done
if [ "$status" != "FINISHED" ]; then
  echo "::error::EAS build $BUILD_ID still $status after 90 minutes"
  exit 1
fi

url=$(jq -r '.artifacts.buildUrl // .artifacts.applicationArchiveUrl' <<< "$json")
curl -fsSL "$url" -o "$ASSET"
gh release upload "$tag" "$ASSET" --clobber
echo "### $ASSET ajouté à $tag" >> "$GITHUB_STEP_SUMMARY"
