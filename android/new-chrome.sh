#!/usr/bin/env bash
# Takes the Chrome of a newer emulated phone, to put over the old one of the phone that the tests use:
# new/TrichromeLibrary.apk and new/Chrome.apk. The newer phone itself keeps falling over here, so nothing is tried on it.
export PHONE="android-37.2;google_apis" FILES_ONLY=yes
source "$(dirname "$0")/phone.sh"
mkdir -p new
for part in TrichromeLibrary Chrome; do timeout 120 adb pull "/product/app/$part/$part.apk.gz" new/; done
gunzip -f new/*.gz; ls -la new
adb emu kill || true
for _ in $(seq 30); do pgrep -f qemu-system > /dev/null || break; sleep 1; done
pkill -f qemu-system || true
