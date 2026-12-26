#!/usr/bin/env bash
# Opens the game wiki: installs packages and reads the game files when needed, then shows the page in the browser.
# Double-click it in a file manager, or run it in a terminal:
#   ./start.sh [--no-open]
# Once built, site/index.html can also be opened directly; no server is needed.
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
    text="No terminal program was found. Open a terminal in the wiki folder and run ./start.sh"
    echo "$text" >&2
    if command -v notify-send >/dev/null; then notify-send "Game wiki" "$text"; fi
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
if [[ "${1:-}" == --no-open ]]; then browser=false; fi
desktop || browser=false

show() {
  if $browser && command -v xdg-open >/dev/null; then
    echo "Opening the wiki in the browser."
    setsid xdg-open "$PWD/site/index.html" >/dev/null 2>&1 9<&- &
    sleep 1
  else
    echo "Open this file in a browser: $PWD/site/index.html"
  fi
}

for folder in ../Client ../server ../sources ../simulator; do
  [[ -d "$folder" ]] || fail "The folder $folder is missing. Keep the wiki folder inside the game's repository."
done

# Is a finished step older than something that it was made from?
outdated() {
  local stamp="$1"
  shift
  [[ ! -f "$stamp" || -n "$(find "$@" -newer "$stamp" -type f -print -quit)" ]]
}
made_from_data=(build build.mjs package-lock.json ../simulator/convert ../simulator/src/data.ts ../simulator/src/pack.ts ../simulator/src/formats ../server/GameServer/resource ../Client)
build=()
if outdated site/.data "${made_from_data[@]}"; then
  build=(all)
elif outdated site/.page app build.mjs package-lock.json ../simulator/src; then
  build=(page)
fi
if ((${#build[@]} == 0)); then
  show
  exit 0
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

# Two double-clicks must not install and build at the same time.
if command -v flock >/dev/null; then
  exec 9<"$self"
  flock -n 9 || fail "The wiki is already being built in another window. It opens in the browser when it is ready."
fi

# npm writes this file last, so it is older than the lock file only when packages have changed.
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo "Installing packages..."
  npm ci --no-audit --no-fund
  touch node_modules/.package-lock.json
fi

if [[ "${build[0]}" == all ]]; then
  echo "Reading the game files. This takes two to three minutes and happens again only when they change."
  node build.mjs
else
  node build.mjs page
fi
show
