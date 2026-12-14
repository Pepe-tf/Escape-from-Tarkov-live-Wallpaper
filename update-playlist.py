"""Regenerate the playlist in js/music-player.js from the music/ folder.

Drop any audio files (.ogg, .mp3, .flac, .wav, .m4a) into music/ and run:

    python update-playlist.py

The wallpaper will pick them up on its next reload. File names should stick
to plain ASCII characters for Wallpaper Engine / Workshop portability; the
script warns about any that do not.
"""

import os
import re
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
MUSIC_DIR = os.path.join(ROOT, "music")
PLAYER_JS = os.path.join(ROOT, "js", "music-player.js")
EXTENSIONS = (".ogg", ".mp3", ".flac", ".wav", ".m4a")


def main():
    tracks = sorted(
        (f for f in os.listdir(MUSIC_DIR) if f.lower().endswith(EXTENSIONS)),
        key=str.lower,
    )
    if not tracks:
        sys.exit("No audio files found in music/")

    for name in tracks:
        if any(ord(c) > 127 for c in name):
            print(f"WARNING: non-ASCII characters in '{name}' - consider renaming for portability")
        if '"' in name or "\\" in name:
            sys.exit(f"Cannot handle quote/backslash in file name: {name}")

    entries = "\n".join(f'        "music/{name}",' for name in tracks)
    array = f"const musicFiles = [\n{entries}\n    ];"

    with open(PLAYER_JS, encoding="utf-8") as f:
        source = f.read()

    updated, count = re.subn(r"const musicFiles = \[[^\]]*\];", array, source, count=1)
    if count != 1:
        sys.exit("Could not find the musicFiles array in js/music-player.js")

    with open(PLAYER_JS, "w", encoding="utf-8", newline="\n") as f:
        f.write(updated)

    print(f"Playlist updated: {len(tracks)} tracks")
    for name in tracks:
        print(f"  {name}")


if __name__ == "__main__":
    main()
