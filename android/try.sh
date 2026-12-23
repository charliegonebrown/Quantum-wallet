#!/usr/bin/env bash
# Installs the app on an emulated phone, opens it, and prints small pictures of what is on the screen.
# With a second file, installs that first: the new one must then go in as its update.
# A third must be refused after that.
set -euo pipefail
trap 'echo "--- stopped at line $LINENO"; tail -n 15 emulator.log | cut -c1-200 2>/dev/null; df -h / | tail -1' ERR
apk=$1 before=${2:-} never=${3:-} image="system-images;android-36;google_apis;x86_64"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
# Libraries the emulator loads even with sound and windows off.
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nDPkg::Lock::Timeout "300";\n' | sudo tee /etc/apt/apt.conf.d/99-patient > /dev/null
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list; sudo apt-get update -qq
sudo apt-get install -y -qq libpulse0 libnss3 libxkbfile1 libxcb-cursor0 libx11-xcb1 > /dev/null
(yes || true) | sdkmanager --licenses > /dev/null 2>&1 || true
sdkmanager --install emulator platform-tools "$image" > /dev/null 2>&1
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd -n phone -k "$image" -d pixel_7 --force | tail -2
emulator -version | head -1; emulator -accel-check || true; emulator -list-avds; df -h / | tail -1
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 > emulator.log 2>&1 &
sleep 12
for _ in $(seq 60); do adb devices | grep -q "emulator-.*device$" && break; pgrep -f "qemu-system" > /dev/null || { echo "The emulator is not running."; false; }; sleep 5; done
timeout 420 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
adb shell 'settings put global window_animation_scale 1; settings put system screen_off_timeout 1800000; input keyevent 82' || true
sleep 15
shot() { adb exec-out screencap -p > "/tmp/$1.png"; python3 - "$1" <<'P'
import base64, io, sys
from PIL import Image
image = Image.open(f"/tmp/{sys.argv[1]}.png").convert("RGB"); image.thumbnail((420, 940))
out = io.BytesIO(); image.save(out, "JPEG", quality=55); print("SHOT", sys.argv[1], base64.b64encode(out.getvalue()).decode())
P
}
python3 -c "import PIL" 2>/dev/null || pip install --quiet pillow
echo "Chrome: $(adb shell dumpsys package com.android.chrome | grep -m1 versionName | tr -d '\r ')"
# Chrome's own first-run screens would be in the way: they belong to a new phone, not to Talon.
adb shell am set-debug-app --persistent com.android.chrome
adb shell "echo 'chrome --disable-fre --no-first-run --no-default-browser-check ${CHROME_FLAGS:-}' > /data/local/tmp/chrome-command-line"
app=io.github.charliegonebrown.talon
version() { adb shell dumpsys package $app | grep -m1 versionName | tr -d '\r ' | cut -d= -f2; }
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
