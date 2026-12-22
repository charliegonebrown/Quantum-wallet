#!/usr/bin/env bash
# Installs the app on an emulated phone, opens it, and prints small pictures of what is on the screen.
set -euo pipefail
trap 'echo "--- stopped at line $LINENO"; tail -n 40 emulator.log 2>/dev/null; df -h / | tail -1' ERR
apk=$1 image="system-images;android-36;google_apis;x86_64"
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
adb install "$apk"
app=io.github.charliegonebrown.talon
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
for n in 1 2 3 4 5 6 7 8; do shot "a$n-opening"; done
sleep 12; shot b-open
adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -2
adb logcat -d | grep -iE "talon|digital.?asset|OriginVerif|TWA|trusted.?web" | tail -30 || true
