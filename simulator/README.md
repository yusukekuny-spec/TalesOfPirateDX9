# Character simulator

Build a character from the game's own files and see it in 3D: class, level and stat points, equipment, gems, skills and
damage. It runs in the browser and uses the assets in `../Client` and the tables and scripts in `../server`. Neither folder
is changed.

## Start

You need Linux and [Node.js](https://nodejs.org/) 20.19, or 22.12 or newer.

**With a double-click:** double-click `start.sh`. If the file manager asks, choose *Run* or *Run in Terminal*. A terminal window
opens, and the browser follows when the page is ready. Keep the window open while you use the simulator; closing it stops
the simulator. After an update, double-click `start.sh` again and reload the page.

The file manager of GNOME (Ubuntu, Fedora and others) always opens scripts in a text editor. There, right-click `start.sh`
and choose *Run as a Program*. If that choice is missing, turn on *Executable as Program* in the file's *Properties*.

**In a terminal:**

```sh
./start.sh          # or ./start.sh 8080 for another port, ./start.sh --no-open to leave the browser alone
```

The first start installs the packages and converts the game files, which takes a minute or two and about 500 MB; later starts
take seconds.

The converted files contain the game's art. The simulator is meant to run on your own machine; do not put it on a public
site unless you hold the rights to that art.

## Use

- **Character:** pick one of the four characters, a class it may take, the level (1 to 80) and hair, and spend the stat points.
  The stat sheet follows every change.
- **Equipment:** pick a slot, then search or filter the items. Items that cannot be worn say why. The quality of an item sets
  where its random stats fall between the lowest and the highest roll.
- **Fashion:** wear a full outfit, or put together single pieces, weapon looks and an aura, over your equipment. Outfits can be
  narrowed to what the server's shop sells, with the price in crystals. *Fashion shown* above the character hides or shows it.
  Fashion adds no stats, as on the server. Old boss gear that only counts under fashion follows that rule too.
- **Enhancements:** add sockets, put in gems and raise their levels. Each step shows its stat gain and its chance of success.
  The weapon glows as it does in the game.
- **Skills:** learn skills by the class, level, prerequisite and point rules. Passive skills and active buffs count in the
  stat sheet. Attack skills play on the model.
- **Damage:** pick a monster to see the lowest, highest and average damage, from 2,000 runs of the server's formula.
- **Builds:** save builds in this browser, compare two of them, or copy a link that holds the whole build. A link opens only
  where the simulator is running.

Drag to turn the character and scroll to zoom.

## Where the numbers come from

The page runs the server's Lua scripts unchanged. `src/engine/host.lua` stands in for the C++ side of the server. Item, skill
and class tables come from `../server`; where the client's tables differ, the server's values are used.

## Limits

- Left out: pets and fairies, mounts, ships, maps, quests, trading and multiplayer.
- The server has apparel fusion switched off, so fashion is worn over equipment and cannot be fused with it. The success bonus
  of forging fruit is not offered.
- Aura Effect #27 and #36 use effects that the client does not have, so they cannot be shown.
- The Bow of Dawn has a pink background because its model file in the client never makes that colour transparent.
- Some items have no usable model in the client, or none for one of the characters. They keep their stats and are marked as
  having no preview. [coverage/README.md](coverage/README.md) lists what was converted and what is missing.
- Only the first rebirth is offered, because the server's script has the second and third switched off. Phyllis becomes a
  Voyager only by rebirth, as the class quest refuses her.
- The skill Numb is broken in the server's files and cannot be learned. Class skills without a skill book in the item table
  cannot be learned either, and skills used from a ship cannot be played.
- Break Armor has no movement for Phyllis in the client, so she uses a normal attack.
- Items get rolls of up to 50% from monsters and quests and up to 90% from special boxes, so 100% is a theoretical best.
- When a character's lowest attack is not below its highest, the server uses the highest minus 100 as the lowest. The
  simulator does the same.
- Damage per second is the average damage divided by the cooldown.

## Development

```sh
npm run convert     # convert the game files again (-- --force starts from nothing, -- --coverage also rewrites coverage/)
npm run dev         # page with live reload; restart it after converting
npm test            # rules, formulas and share links
npm run build && npm run test:e2e    # the page in a browser, every class and every slot
```

The browser tests need Chromium once: `npx playwright install chromium`.

`tests/golden/lua51.json` holds the answers that Lua 5.1, the server's version, gives for a set of builds; the tests check that the
page gives the same. After a change to `host.lua`, the scripts or the tables, record them again. This needs Python with `lupa`:

```sh
GOLDEN_CALLS=/tmp/calls.json npx vitest run tests/golden
python3 tests/golden/lua51.py /tmp/calls.json tests/golden/lua51.json
```

| Folder | Holds |
| --- | --- |
| `convert/` | Reads the game's files and writes `public/game/` |
| `src/engine/` | Rules, formulas and the Lua host |
| `src/viewer/` | Models, movements, effects and skills in 3D |
| `src/ui/` | The page |
