#!/usr/bin/env bash
# For android/connect.sh, into the folder it is started from:
#   test.apk    the app as it is here, but for a Talon on this machine (http://localhost:3000)
#   tester.apk  another app, which asks for a wallet
# Signed with a key made for the occasion. Needs nothing secret.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -r "$here" "$work/android"
sed -i 's#https://quantum-wallet-green.vercel.app#http://localhost:3000#g' "$work/android/src/main/res/values/strings.xml"
keytool -genkeypair -keystore "$work/test.jks" -storepass testing -keypass testing -alias test -keyalg RSA -dname CN=test > /dev/null 2>&1
tools="$ANDROID_HOME/build-tools/36.1.0"
for made in android:test android/tester:tester; do
  gradle -p "$work/${made%:*}" --no-daemon --console=plain -q assembleRelease
  "$tools/zipalign" -f -p 4 "$work/${made%:*}"/build/outputs/apk/release/*-unsigned.apk "$work/aligned.apk"
  "$tools/apksigner" sign --ks "$work/test.jks" --ks-pass pass:testing --out "${made#*:}.apk" "$work/aligned.apk"
  ls -la "${made#*:}.apk"
done
