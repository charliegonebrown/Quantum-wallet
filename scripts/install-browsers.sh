#!/usr/bin/env bash
# The browsers the app is tested in, on GitHub's Ubuntu: Chrome's engine, and Safari's.
set -euo pipefail
npm install --no-save --package-lock=false playwright@1.63.0
# The runner's Microsoft package list sometimes refuses downloads; the browsers need nothing from it.
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list
printf 'Acquire::Retries "3";\nAcquire::http::Timeout "20";\nDPkg::Lock::Timeout "120";\n' | sudo tee /etc/apt/apt.conf.d/99-patient > /dev/null
# Package servers sometimes crawl, or start well and crawl later. It takes about a minute, so after five the next one gets its turn.
for server in azure.archive.ubuntu.com archive.ubuntu.com mirrors.edge.kernel.org azure.archive.ubuntu.com; do
  curl -fsS -o /dev/null --max-time 12 --speed-limit 300000 --speed-time 4 "http://$server/ubuntu/dists/noble/main/binary-amd64/Packages.gz" || { echo "$server is slow"; continue; }
  echo "Packages from $server"
  echo "http://$server/ubuntu/" | sudo tee /etc/apt/apt-mirrors.txt > /dev/null
  timeout -k 10 300 npx playwright install --with-deps chromium webkit && exit 0
  echo "$server didn't finish in time"
  sudo pkill -x apt-get || true; sleep 3; sudo dpkg --configure -a || true
done
echo "::error::No package server finished in time"
exit 1
