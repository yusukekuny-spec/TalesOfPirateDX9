#!/usr/bin/env bash
# Starts the character simulator: installs, converts the game files and builds the page when needed,
# then opens it in the browser. Double-click it in a file manager, or run it in a terminal:
#   ./start.sh [--no-open] [port]     (port 5180 by default, or the variable PORT)
set -euo pipefail

self="$(readlink -f "${BASH_SOURCE[0]}")"
cd "$(dirname "$self")"

# A desktop to show windows on?
desktop() { [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; }

# Run this script again in a terminal window. Returns 1 when no terminal program is found.
open_window() {
  local command
  if command -v xdg-terminal-exec >/dev/null; then exec xdg-terminal-exec "$self" --window "$@"; fi
  # The desktop's own terminals come first; each wants the command in its own way.
  for command in ptyxis kgx gnome-terminal konsole xfce4-terminal mate-terminal terminator tilix kitty alacritty foot wezterm xterm x-terminal-emulator; do
    command -v "$command" >/dev/null || continue
    case "$command" in
      ptyxis | kgx | gnome-terminal) exec "$command" -- "$self" --window "$@" ;;
      xfce4-terminal | mate-terminal | terminator) exec "$command" -x "$self" --window "$@" ;;
      kitty | foot) exec "$command" "$self" --window "$@" ;;
      wezterm) exec "$command" start -- "$self" --window "$@" ;;
      *) exec "$command" -e "$self" --window "$@" ;;
    esac
  done
  return 1
}

# Double-clicked: a file manager starts scripts without a terminal, so nothing could be read or stopped.
if [[ "${1:-}" != --window && ! -t 0 && ! -t 1 && ! -t 2 ]] && desktop; then
  if ! open_window "$@"; then
    text="No terminal program was found. Open a terminal in the simulator folder and run ./start.sh"
    echo "$text" >&2
    if command -v notify-send >/dev/null; then notify-send "Character simulator" "$text"; fi
    exit 1
  fi
fi

# A window that was opened for this script closes with it: keep it open so that an error can be read.
own_window=false
if [[ "${1:-}" == --window ]]; then
  own_window=true
  shift
elif [[ -t 0 && -t 1 ]]; then
  case "$(ps -o comm= -p "$PPID" 2>/dev/null || true)" in
    ptyxis* | kgx* | gnome-terminal* | konsole* | xfce4-terminal* | mate-terminal* | terminator* | tilix* | kitty* | alacritty* | foot* | wezterm* | xterm* | x-terminal*) own_window=true ;;
  esac
fi
finish() {
  local code=$?
  # 130 and 143: stopped on purpose, with Ctrl+C or from outside.
  if $own_window && ((code != 0 && code != 130 && code != 143)); then
    echo
    read -rp "Press Enter to close this window. " || true
  fi
}
trap finish EXIT
trap 'exit 130' INT

fail() {
  echo "$1" >&2
  exit 1
}

browser=true
if [[ "${1:-}" == --no-open ]]; then
  browser=false
  shift
fi
desktop || browser=false

chosen="${1:-${PORT:-}}"
port="${chosen:-5180}"
if ! [[ "$port" =~ ^[0-9]{1,5}$ ]] || ((10#$port < 1 || 10#$port > 65535)); then
  fail "\"$port\" is not a port number. Usage: ./start.sh [--no-open] [port]"
fi

node_fits() {
  command -v node >/dev/null && command -v npm >/dev/null &&
    node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) || (a === 20 && b >= 19) ? 0 : 1)'
}
if ! node_fits; then
  # Tools such as nvm add Node.js in the shell's own start files, which a double-click does not read.
  # setsid keeps that shell away from this window's keyboard.
  found="$(timeout 15 setsid -w "${SHELL:-/bin/bash}" -lic 'command env' </dev/null 2>/dev/null | sed -n 's/^PATH=//p' | tail -n 1 || true)"
  if [[ -n "$found" ]]; then export PATH="$found"; fi
  if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
    fail "Node.js 20.19, or 22.12 or newer, is needed (with npm): https://nodejs.org/"
  fi
  node_fits || fail "Node.js $(node -v) is too old: version 20.19, or 22.12 or newer, is needed (https://nodejs.org/)."
fi

for folder in ../Client ../server; do
  [[ -d "$folder" ]] || fail "The folder $folder is missing. Keep the simulator folder inside the game's repository."
done

# What answers on a port: "ours" (the simulator of this folder), "copy" (that of another folder), "other" (another program) or "free".
on_port() {
  node -e '
    const port = Number(process.argv[1]);
    const socket = require("node:net").connect({ port, host: "localhost" });
    const say = (text) => (console.log(text), process.exit());
    socket.on("error", () => say("free"));
    socket.on("connect", async () => {
      const page = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(3000) }).then((r) => r.text()).catch(() => "");
      let built = "";
      try { built = require("node:fs").readFileSync("dist/index.html", "utf8"); } catch {}
      say(!page.includes("Tales of Pirates character simulator") ? "other" : page === built ? "ours" : "copy");
    });' "$1"
}

# Has the simulator been updated since the page was built?
outdated() {
  [[ -n "$(find src convert index.html vite.config.ts package-lock.json -newer dist/index.html -print -quit)" ]]
}

# Double-clicked again while it runs: show the page that is there.
show_running() {
  if outdated; then
    # The running window serves whatever has been built last, so it can stay open.
    running=true
    return
  fi
  open_running
}
open_running() {
  echo "The simulator is already running at http://localhost:$port/"
  if $browser && command -v xdg-open >/dev/null; then setsid xdg-open "http://localhost:$port/" >/dev/null 2>&1 & sleep 1; fi
  exit 0
}

other_copy() { fail "The simulator of another folder already runs at http://localhost:$port/. Close its window first, or choose another port: ./start.sh 8080"; }

running=false
case "$(on_port "$port")" in
  ours) show_running ;;
  copy) other_copy ;;
  other)
    [[ -z "$chosen" ]] || fail "Another program uses port $port. Choose another one: ./start.sh 8080"
    while [[ "$(on_port "$port")" == other ]]; do port=$((port + 1)); done
    case "$(on_port "$port")" in
      ours) show_running ;;
      copy) other_copy ;;
    esac
    echo "Another program uses port 5180, so this time it is port $port. Builds saved under the other address do not show here."
    ;;
esac

# Two double-clicks must not install and convert at the same time.
if command -v flock >/dev/null; then
  exec 9<"$self"
  flock -n 9 || fail "The simulator is already being started in another window. It opens in the browser when it is ready."
fi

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
exec 9<&-

if $running; then
  echo "The simulator has been updated. Reload the page if it is still open."
  open_running
fi

echo
echo "The simulator runs at http://localhost:$port/"
echo "Keep this window open while you use it. Ctrl+C or closing the window stops it."
options=(--host localhost --port "$port" --strictPort --logLevel error)
if $browser; then options+=(--open); fi
node_modules/.bin/vite preview "${options[@]}"
