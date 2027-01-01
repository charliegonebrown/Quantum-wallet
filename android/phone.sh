#!/usr/bin/env bash
# Starts an emulated phone with Chrome, ready to use. For the scripts beside it, which read it in with `source`.
# CHROME_FLAGS: more of Chrome's own switches. CHROME: files of a newer Chrome, to put over the phone's own.
# PHONE: another Android, by the name that its SDK has for it. FILES_ONLY: someone wants a file off it, and won't use it.
set -euo pipefail
trap 'echo "--- stopped at line $LINENO"; tail -n 15 emulator.log | cut -c1-200 2>/dev/null; df -h / | tail -1' ERR
image="system-images;${PHONE:-android-36;google_apis};x86_64"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules > /dev/null
sudo udevadm control --reload-rules; sudo udevadm trigger --name-match=kvm
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
# Libraries the emulator loads even with sound and windows off.
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nDPkg::Lock::Timeout "300";\n' | sudo tee /etc/apt/apt.conf.d/99-patient > /dev/null
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list; sudo apt-get update -qq
sudo apt-get install -y -qq libpulse0 libnss3 libxkbfile1 libxcb-cursor0 libx11-xcb1 > /dev/null
(yes || true) | sdkmanager --licenses > /dev/null 2>&1 || true
# Google's servers break off a download now and then.
for try in 1 2 3 4; do sdkmanager --install emulator platform-tools "$image" > sdk.log 2>&1 && break; tail -n 3 sdk.log; [ $try -lt 4 ]; sleep 20; done
export ANDROID_AVD_HOME="$HOME/.android/avd"; mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd -n phone -k "$image" -d pixel_7 --force | tail -2
emulator -version | head -1; emulator -accel-check || true; emulator -list-avds; df -h / | tail -1
# Newer ones fill the space that they get by default.
sed -i '/^disk.dataPartition.size/d' "$ANDROID_AVD_HOME/phone.avd/config.ini"; echo "disk.dataPartition.size=10G" >> "$ANDROID_AVD_HOME/phone.avd/config.ini"
emulator -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu "${PHONE_GPU:-swiftshader_indirect}" -memory "${PHONE_MEMORY:-4096}" > emulator.log 2>&1 &
sleep 12
for _ in $(seq 60); do adb devices | grep -q "emulator-.*device$" && break; pgrep -f "qemu-system" > /dev/null || { echo "The emulator is not running."; false; }; sleep 5; done
[ -z "${FILES_ONLY:-}" ] || return 0
timeout 420 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
# A new phone is busy with itself at first, and some start over once. Until it has opened its own storage, no app does.
steady=0; for _ in $(seq 120); do if [ "$(adb shell getprop sys.user.0.ce_available 2> /dev/null | tr -d '\r')" = true ] && adb shell pm path android > /dev/null 2>&1; then steady=$((steady + 1)); else steady=0; fi; [ $steady -ge 6 ] && break; sleep 2; done
adb shell 'settings put global window_animation_scale 1; settings put system screen_off_timeout 1800000; input keyevent 82' || true
sleep 15
shot() { python3 android/shot.py "$1"; }
python3 -c "import PIL" 2>/dev/null || pip install --quiet pillow
again() { for _ in 1 2 3 4 5; do "$@" && return; sleep 5; done; false; }
for file in ${CHROME:-}; do again adb install -r "$file"; done
echo "Chrome: $(adb shell dumpsys package com.android.chrome | grep -m1 versionName | tr -d '\r ')"
# Chrome's own first-run screens would be in the way: they belong to a new phone, not to Talon.
again adb shell am set-debug-app --persistent com.android.chrome
again adb shell "echo 'chrome --disable-fre --no-first-run --no-default-browser-check ${CHROME_FLAGS:-}' > /data/local/tmp/chrome-command-line"
app=io.github.charliegonebrown.talon
version() { adb shell dumpsys package $app | grep -m1 versionName | tr -d '\r ' | cut -d= -f2; }
