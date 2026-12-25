#!/usr/bin/env bash
# Sites in an emulated phone's Chrome ask for a wallet, and Talon's app answers.
#
#   PAYER_FILE=... RPC_URL=http://localhost:8899 android/connect.sh test.apk tester.apk    (from android/test-apk.sh)
#
# Expects Talon on http://localhost:3000 of this machine, and its Solana on port 8899. Chrome checks that a
# site vouches for an app by asking Google, which can't see this one: here Chrome is told that it does.
CHROME_FLAGS="--disable-digital-asset-link-verification-for-url=http://localhost:3000"
source "$(dirname "$0")/phone.sh"
for port in 3000 4581 4582 8899; do again adb reverse "tcp:$port" "tcp:$port" > /dev/null; done
for file in "$@"; do again adb install -r "$file"; done; echo "Installed: $(version)"
site=/tmp/site; npm install --no-save --prefix $site esbuild@0.25.12 @solana-mobile/mobile-wallet-adapter-protocol@3.0.3 @solana-mobile/wallet-standard-mobile@0.7.2 > /dev/null 2>&1
cp android/site.js $site/; (cd $site && npx esbuild site.js --bundle --format=iife --outfile=bundle.js --log-level=warning)
adb logcat -c; adb logcat -b events -c || true
visit() { adb shell am start -a android.intent.action.VIEW -d http://localhost:3000 com.android.chrome > /dev/null; }
visit; adb forward tcp:9222 localabstract:chrome_devtools_remote > /dev/null
for _ in $(seq 60); do curl -sf -m 5 http://localhost:9222/json/version > /dev/null && break; sleep 2; done
code=0; node android/connect.mjs $site || code=$?
if [ $code != 0 ] || [ -n "${LOG_LINES:-}" ]; then
  adb logcat -d | grep -E "Talon|MobileWalletAdapter|AndroidRuntime|FATAL|OriginVerif|PostMessage|ActivityTaskManager: |BackgroundActivity|talon" | grep -v "PackageManager\|dex2oat\|AlphabeticalAppsList\|WindowManagerShell\|AppWidget\|LauncherApps\|PackageUpdated" | cut -c1-260 | tail -n "${LOG_LINES:-60}"
  adb logcat -b events -d | grep -E "wm_(create|finish|on_|resume|pause|stop|destroy|set_resumed|task|restart|focused|new_intent|add_to)" | grep -i "talon\|chrome\|wm_task" | cut -c1-200 | tail -n "${LOG_LINES:-60}"
fi
exit $code
