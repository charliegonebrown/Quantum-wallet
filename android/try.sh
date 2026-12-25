#!/usr/bin/env bash
# Installs the app on an emulated phone, opens it, and prints small pictures of what is on the screen.
# With a second file, installs that first: the new one must then go in as its update.
# A third must be refused after that.
source "$(dirname "$0")/phone.sh"
apk=$1 before=${2:-} never=${3:-}
if [ -n "$before" ]; then
  adb install "$before"; echo "Before: $(version)"
  adb shell am start -W -n $app/com.google.androidbrowserhelper.trusted.LauncherActivity | grep -m1 Status | tr -d '\r'; sleep 8
fi
adb install -r "$apk"
echo "Installed: $(version)"
if [ -n "$before" ]; then
  echo "ok    Android: it goes in as an update of the one people have"
fi
if [ -n "$never" ]; then
  if adb install -r "$never" > never.txt 2>&1; then echo "FAILED: $never went in"; false; fi
  echo "ok    Android: $never is refused  ($(grep -ao 'INSTALL_[A-Z_]*' never.txt | head -n 1))"
fi
adb shell input keyevent KEYCODE_HOME; sleep 5; shot 0-home
adb logcat -c
adb shell am start -W -n $app/com.google.androidbrowserhelper.trusted.LauncherActivity | tr -d '\r'
for n in 1 2 3 4 5 6; do shot "1-opening-$n"; done
sleep 15; shot 2-open
adb shell dumpsys activity activities | grep -E "topResumedActivity" | head -1 | tr -d '\r'
if adb logcat -d | grep -q "FATAL EXCEPTION"; then adb logcat -d | grep -E "AndroidRuntime" | head -30; echo "The app stopped."; false; fi
adb shell dumpsys shortcut | grep -A12 "io.github.charliegonebrown.talon" | grep -E "shortLabel|ShortcutInfo" | cut -c1-160 | head || true
adb logcat -d | grep -E "TWALauncher|OriginVerif|DigitalAsset|TwaLauncher|AndroidRuntime|FATAL" | tail -20 || true
# The page inside, driven like any other: is it full screen, and does the wallet work there?
adb forward tcp:9222 localabstract:chrome_devtools_remote > /dev/null
npm install --no-save --prefix /tmp/pw playwright-core@1.63.0 > /dev/null 2>&1
cp android/try.mjs /tmp/pw/try.mjs && node /tmp/pw/try.mjs
sleep 4; shot 9-after
