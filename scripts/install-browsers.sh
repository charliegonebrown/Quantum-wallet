#!/usr/bin/env bash
# The browsers the app is tested in, on GitHub's Ubuntu: Chrome's engine, and Safari's.
set -euo pipefail
npm install --no-save --package-lock=false playwright@1.63.0
# The runner's Microsoft package list sometimes refuses downloads; the browsers need nothing from it.
sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list
# Of the package servers, the first that isn't crawling.
for server in azure.archive.ubuntu.com archive.ubuntu.com mirrors.edge.kernel.org; do
  curl -fsS -o /dev/null --max-time 12 --speed-limit 300000 --speed-time 4 "http://$server/ubuntu/dists/noble/main/binary-amd64/Packages.gz" && break
done
echo "Packages from $server"
echo "http://$server/ubuntu/" | sudo tee /etc/apt/apt-mirrors.txt > /dev/null
printf 'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nDPkg::Lock::Timeout "300";\n' | sudo tee /etc/apt/apt.conf.d/99-patient > /dev/null
npx playwright install --with-deps chromium webkit || npx playwright install --with-deps chromium webkit
