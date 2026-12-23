#!/usr/bin/env bash
# Signs the Android app, with nothing beside the key but Google's own tools.
#
#   scripts/sign-android.sh sign <key.pk8> <unsigned.apk> <signed.apk>
#   scripts/sign-android.sh change <old.pk8> <new.pk8>
#
# `change` gives the app a new key. The old one vouches for it, in
# android/lineage, so that phones take the next version as an update. After
# that only the new key can sign what they accept.
set -euo pipefail
tools="$ANDROID_HOME/build-tools/36.1.0"
certificate=android/certificate.pem lineage=android/lineage
public() { openssl pkey -inform DER -in "$1" -pubout; }
fits() { cmp -s <(public "$1") <(openssl x509 -in "$2" -noout -pubkey); }
case "$1" in
  sign)
    key=$2
    fits "$key" "$certificate" || { echo "::error::This isn't the key that signs the app people have. Android would refuse the update."; exit 1; }
    "$tools/zipalign" -c -P 16 4 "$3"
    if [ -f "$lineage" ]; then
      # Android 9 and later understand a change of key, so older ones are left out.
      how=(--lineage "$lineage" --rotation-min-sdk-version 28 --min-sdk-version 28 --v2-signing-enabled false)
    else
      how=(--min-sdk-version 26 --v2-signing-enabled true)
    fi
    "$tools/apksigner" sign --key "$key" --cert "$certificate" --v1-signing-enabled false --v3-signing-enabled true "${how[@]}" --out "$4" "$3"
    ;;
  change)
    old=$2 new=$3 work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    earlier=(); [ ! -f "$lineage" ] || earlier=(--in "$lineage")
    fits "$old" "$certificate" || { echo "::error::The first key isn't the one that signs the app now."; exit 1; }
    openssl pkey -inform DER -in "$new" -out "$work/new.pem"
    openssl req -new -x509 -key "$work/new.pem" -sha256 -days 18263 -subj "/CN=Talon Wallet" -out "$work/certificate.pem"
    "$tools/apksigner" rotate "${earlier[@]}" --out "$work/lineage" --old-signer --key "$old" --cert "$certificate" --new-signer --key "$new" --cert "$work/certificate.pem"
    mv "$work/lineage" "$lineage"; mv "$work/certificate.pem" "$certificate"
    "$tools/apksigner" lineage --in "$lineage" --print-certs -v
    ;;
  *) echo "sign or change"; exit 1 ;;
esac
