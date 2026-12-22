# ClanGen Save Editor

Edit the cats in a [ClanGen](https://clangen.io) save from your browser: https://snowstar38.github.io/Clangen-save-editor/

Open `clan_cats.json` from your Clan's folder, make changes, then download the file and replace the original. Close ClanGen and back up the folder first. Saves are never uploaded.

It supports ClanGen 0.13.4 and the development version. Only the fields you change are written, along with matching links on other cats, such as mates and mentors.

## Updating for a new ClanGen version

`game-data.js` is generated from the game's own files. Point the script at one or more ClanGen source folders, oldest first:

    python tools/build_data.py "0.13.4=path/to/release" "Development=path/to/development"

Option names and descriptions come from ClanGen, whose code is under the Mozilla Public License 2.0.
