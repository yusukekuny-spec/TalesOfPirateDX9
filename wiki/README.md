# Game wiki

Everything in the game's own files as one linked wiki: items, creatures, NPCs, quests, skills, maps, recipes, chests, the
item mall, pets, mounts, ships, and guides and calculators for the rules in between. It opens straight from the disk, needs
no server and no internet, and changes none of the game's files.

## Start

You need Linux and [Node.js](https://nodejs.org/) 20.19, or 22.12 or newer. On Arch Linux: `sudo pacman -S nodejs npm`.

Double-click `start.sh`. If the file manager asks, choose *Run*. The first time it installs its packages and reads the game
files, which takes two to three minutes and about 300 MB; then the wiki opens in the browser and the window closes. Later starts
take a moment. When the game files change, the next start reads them again.

Once it is built, `site/index.html` can be opened directly, or bookmarked. In a terminal, `./start.sh --no-open` only builds.

The built wiki contains the game's art. It is meant for your own machine.

## Use

- **Search** (press `/`) finds everything by name or ID.
- **Tables** sort by a click on a heading and have filters above them. *Compare* on an item's page puts up to five side by side.
- **Maps** zoom with the wheel and move by dragging. *Show on map* on a creature's page shows only that creature.
- **Walk in 3D** on a map shows it as the game does, with everybody who stands there. Drag or `W A S D` to move, right-drag or
  `Q E` to turn, wheel or `R F` to get closer. Double-click goes to a place, a click on somebody tells who it is, and *View* sets how
  far you see.
- **3D previews** turn by dragging and zoom with the wheel; the buttons below change the character and the movement.
- **Calculators** cover experience and hunting, drop chances and forging costs.
- **Your own** favourites, notes and finished quests stay in the browser. *My wiki* saves them to a file and loads them again.
- **Gaps in the game files** lists what is broken or missing in the files: lost icons, scripts, items and quests.

## Where it all comes from

`build/` reads the tables and runs the server's Lua scripts in a stand-in for the C++ server (`build/world.lua`), so that shops,
conversations, quests, spawns and chests are what the server really sets up. Chances of chests are counted from the script
itself, or measured over many openings where it cannot be worked out; the page then says so. Where the client's tables differ
from the server's, the server's values are used. Models are converted by the simulator's converters (`../simulator/convert`)
and shown by its viewer (`../simulator/src/viewer`).

Texts that are still in Chinese in the files are shown in Chinese. In the game they show as gibberish.

| Folder | Holds |
| --- | --- |
| `app/` | The page (Preact) and the 3D viewer (three.js) |
| `build/` | Reads the game files and writes `site/` |
| `site/` | The finished wiki (not in Git) |
| `tests/` | `npm test`: opens every page and link, checks the data, the sums, the 3D previews and the walk in 3D |

`node build.mjs data`, `models` or `page` builds one part only.
