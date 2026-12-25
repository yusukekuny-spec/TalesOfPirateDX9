#!/usr/bin/env bash
# Starts the character simulator: installs, converts the game files and builds the page when needed.
# Usage: ./start.sh [port]     (PORT=5180 by default)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

port="${1:-${PORT:-5180}}"
if ! [[ "$port" =~ ^[0-9]+$ ]] || ((port < 1 || port > 65535)); then
  echo "\"$port\" is not a port number. Usage: ./start.sh [port]" >&2
  exit 1
fi

if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "Node.js 20.19 or newer (with npm) is needed: https://nodejs.org/" >&2
  exit 1
fi
if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) || (a === 20 && b >= 19) ? 0 : 1)'; then
  echo "Node.js $(node -v) is too old: version 20.19, or 22.12 or newer, is needed (https://nodejs.org/)." >&2
  exit 1
fi

for folder in ../Client ../server; do
  if [[ ! -d "$folder" ]]; then
    echo "The folder $folder is missing. Keep the simulator folder inside the game's repository." >&2
    exit 1
  fi
done

# npm writes this file last, so it is older than the lock file only when packages have changed.
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo "Installing packages..."
  npm ci --no-audit --no-fund
  touch node_modules/.package-lock.json
fi

echo "Checking the converted game files (the first time takes a minute or two)..."
npm run --silent convert

echo "Building the page..."
npm run --silent build -- --logLevel error

echo
echo "The simulator runs at http://localhost:$port/   (Ctrl+C stops it)"
exec node_modules/.bin/vite preview --host localhost --port "$port" --strictPort --logLevel error
