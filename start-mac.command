#!/usr/bin/env bash
# Double-click (macOS: right-click → Open the first time) or run: bash start-mac-linux.sh
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org and run this again."
  (open https://nodejs.org 2>/dev/null || xdg-open https://nodejs.org 2>/dev/null) &
  exit 1
fi
echo "Installing (first run takes a minute)..."
npx --yes pnpm@10.18.0 install || exit 1
echo "Starting at http://localhost:3000 ..."
(sleep 6; open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null) &
npx --yes pnpm@10.18.0 dev
