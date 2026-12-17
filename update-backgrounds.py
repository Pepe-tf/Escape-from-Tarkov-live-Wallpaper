"""Manage the wallpaper's selectable backgrounds.

The default background (the night skyline) is built into the wallpaper. Every
other background is a video or image in the backgrounds/ folder, listed in
js/backgrounds.js and in the "Background" option in project.json. This script
keeps those two lists in sync with the folder:

    python update-backgrounds.py

To (re)import the animated main menu backgrounds from your own Escape from
Tarkov install, pass the game folder (the one with EscapeFromTarkov.exe):

    python update-backgrounds.py --import-game "E:\\Battlestate Games\\EscapeFromTarkov"

Importing re-encodes the menu videos to WebM/VP9 (Wallpaper Engine's browser
does not play every H.264 file), crops the unused strip off the square ending
videos, drops their audio and writes a small .json next to each video with its
display name, default weather and crop focus. It also copies the game's film
grain clip to effects/noise.webm for the lens effect. Needs ffmpeg on PATH or
the imageio-ffmpeg Python package.

You can also drop your own .webm/.mp4/.jpg/.png/.webp files into backgrounds/
and run the script without arguments. An optional <name>.json next to a file
can set:

    {"name": "Display name", "weather": "rain", "wind": -0.2, "focus": "50% 40%", "prop": "for-humanity"}

weather is one of none, rain, storm, snow or ash, the weather shown with that
background; wind is how far the rain drifts sideways for each unit it falls
(negative is to the left, the default leans a little left), so it can follow
rain that is already in the video; focus is the CSS object-position used when the screen crops the
picture; prop is the game's menu prop shown in front of it, one of the scenes
that import-menu-props.py writes to props/scenes.js (for-humanity,
and-survived, in-the-darkness, didnt-escape, unheard, cyberpunk, server-room,
halloween-2026). Leave it out for no prop.
Files are listed in name order, so a numeric prefix ("07-...") sets the order.
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.abspath(__file__))
BG_DIR = os.path.join(ROOT, "backgrounds")
EFFECTS_DIR = os.path.join(ROOT, "effects")
MANIFEST_JS = os.path.join(ROOT, "js", "backgrounds.js")
PROJECT_JSON = os.path.join(ROOT, "project.json")

VIDEO_EXT = (".webm", ".mp4")
IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp")
WEATHER = ("none", "rain", "storm", "snow", "ash")

DEFAULT_OPTION = {"label": "Tarkov at night (default)", "value": "city"}
RANDOM_OPTION = {"label": "Random (changes every 12 hours)", "value": "random"}
# Your own picture or video, chosen in the customimage / customvideo file
# properties (see js/scene.js).
CUSTOM_OPTION = {"label": "Your own picture or video (choose the file below)", "value": "custom"}

# Menu backgrounds shipped with the game, relative to
# EscapeFromTarkov_Data/StreamingAssets/Video/EnvironmentUIBg.
# crop: ffmpeg crop applied before scaling. The four ending videos are square
# with a flat strip along the bottom that the game never shows.
ENDING_CROP = "2048:1832:0:0"
# The part of the game's video that is left after the crop, in the video's
# own coordinates (left, bottom, right, top), so the wallpaper can put it on
# the same spot of the menu scene's screen.
ENDING_UV = [0, round(216 / 2048, 5), 1, 1]
GAME_BACKGROUNDS = [
    {
        "src": "Endings/ForHumanity/MAIN_For Humanity_it2.webm",
        "out": "01-for-humanity",
        "prop": "for-humanity",
        "name": "For Humanity",
        "crop": ENDING_CROP,
        "uv": ENDING_UV,
        "width": 2048,
        "weather": "none",
        "focus": "50% 52%",
    },
    {
        "src": "Endings/AndSurvived/MAIN_...and survived_prod.webm",
        "out": "02-and-survived",
        "prop": "and-survived",
        "name": "...And Survived",
        "crop": ENDING_CROP,
        "uv": ENDING_UV,
        "width": 2048,
        "weather": "rain",
        # The video's own rain falls down and to the left, about 28 degrees
        # from upright; the wallpaper's rain falls the same way.
        "wind": -0.53,
        "focus": "50% 52%",
    },
    {
        "src": "Endings/FallInTheDarkness/MAIN_to fall in the darkness_it2.webm",
        "out": "03-to-fall-in-the-darkness",
        "prop": "in-the-darkness",
        "name": "To Fall in the Darkness",
        "crop": ENDING_CROP,
        "uv": ENDING_UV,
        "width": 2048,
        "weather": "ash",
        "focus": "50% 52%",
    },
    {
        "src": "Endings/DidntEscape/MAIN_You did not escape from yourself.webm",
        "out": "04-you-did-not-escape",
        "prop": "didnt-escape",
        "name": "You Did Not Escape from Yourself",
        "crop": ENDING_CROP,
        "uv": ENDING_UV,
        "width": 2048,
        "weather": "storm",
        "focus": "50% 52%",
    },
    {
        "src": "Season_BD/main_menu-server's_room(animate_exp).webm",
        "out": "05-server-room",
        "prop": "server-room",
        "name": "Server Room",
        "width": 2560,
        "weather": "none",
        "focus": "50% 50%",
    },
    {
        "src": "Halloween_2026/Halloween_2026_BG.webm",
        "out": "06-halloween-2026",
        "prop": "halloween-2026",
        "name": "Halloween 2026",
        "width": 2560,
        # Mostly film grain behind a blur: a little more compression looks
        # the same and saves about a fifth of the file.
        "crf": 36,
        "weather": "none",
        "focus": "50% 50%",
    },
    # The Unheard Edition and Cyberpunk loops are already blurred in the game,
    # so a lower resolution costs nothing visible and decodes much cheaper.
    # Each plays one clip per panel of a curved four-panel screen, and the
    # menu camera faces the fourth panel, so that clip is the one the game shows.
    {"src": "TUE/TUE_bg_4.mp4", "out": "07-unheard", "name": "Unheard", "width": 1280, "fps": 30, "weather": "none", "prop": "unheard"},
    {"src": "Cyberpunk/Cyberpunk_bg_4.mp4", "out": "08-cyberpunk", "name": "Cyberpunk", "width": 1280, "weather": "rain", "prop": "cyberpunk"},
]
# Not a background: the game's film grain overlay, used by the lens effect.
GAME_NOISE = "TUE/Noise.mp4"


def find_ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found: install it or run 'pip install imageio-ffmpeg'")


def encode(ffmpeg, src, dst, width, crop=None, fps=None, crf=33):
    filters = []
    if crop:
        filters.append(f"crop={crop}")
    filters.append(f"scale='min({width},iw)':-2:flags=lanczos")
    if fps:
        filters.append(f"fps={fps}")
    cmd = [
        ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
        "-i", src,
        "-an",
        "-vf", ",".join(filters),
        "-c:v", "libvpx-vp9", "-crf", str(crf), "-b:v", "0",
        "-row-mt", "1", "-deadline", "good", "-cpu-used", "3",
        "-pix_fmt", "yuv420p",
        dst,
    ]
    subprocess.run(cmd, check=True)


def import_game(game_dir):
    video_root = os.path.join(game_dir, "EscapeFromTarkov_Data", "StreamingAssets", "Video", "EnvironmentUIBg")
    if not os.path.isdir(video_root):
        sys.exit(f"Not an Escape from Tarkov folder (no {video_root})")
    ffmpeg = find_ffmpeg()
    os.makedirs(BG_DIR, exist_ok=True)
    os.makedirs(EFFECTS_DIR, exist_ok=True)

    jobs = []
    for bg in GAME_BACKGROUNDS:
        src = os.path.join(video_root, bg["src"])
        if not os.path.isfile(src):
            print(f"  skipped (not in this game version): {bg['src']}")
            continue
        jobs.append((bg, src))

    def run(job):
        bg, src = job
        dst = os.path.join(BG_DIR, bg["out"] + ".webm")
        encode(ffmpeg, src, dst, bg["width"], bg.get("crop"), bg.get("fps"), bg.get("crf", 33))
        sidecar = {"name": bg["name"], "weather": bg["weather"]}
        if bg.get("focus"):
            sidecar["focus"] = bg["focus"]
        if bg.get("prop"):
            sidecar["prop"] = bg["prop"]
        if bg.get("uv"):
            sidecar["uv"] = bg["uv"]
        if bg.get("wind") is not None:
            sidecar["wind"] = bg["wind"]
        with open(os.path.join(BG_DIR, bg["out"] + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(sidecar, f, indent=4)
            f.write("\n")
        return f"  {bg['out']}.webm  {os.path.getsize(dst) / 1e6:.1f} MB"

    print(f"Encoding {len(jobs)} menu backgrounds (this takes a few minutes)...")
    with ThreadPoolExecutor(max_workers=3) as pool:
        for line in pool.map(run, jobs):
            print(line)

    noise = os.path.join(video_root, GAME_NOISE)
    if os.path.isfile(noise):
        dst = os.path.join(EFFECTS_DIR, "noise.webm")
        encode(ffmpeg, noise, dst, 540, crf=36)
        print(f"  effects/noise.webm  {os.path.getsize(dst) / 1e6:.1f} MB")


# Menu backgrounds the game draws as a 3D scene with a painted panorama and
# no video. Their scenes come from import-menu-props.py; the renderer draws
# the whole scene, panorama included.
GAME_SCENES = [
    {"id": "09-factory", "name": "Factory", "type": "scene", "weather": "none", "focus": "50% 50%", "prop": "factory"},
    {"id": "10-woods", "name": "Woods", "type": "scene", "weather": "none", "focus": "50% 50%", "prop": "woods"},
    {"id": "11-labs", "name": "Labs", "type": "scene", "weather": "none", "focus": "50% 50%", "prop": "labs"},
    {"id": "12-miami", "name": "Miami", "type": "scene", "weather": "none", "focus": "50% 50%", "prop": "miami"},
]


def display_name(stem):
    name = re.sub(r"^\d+[-_ ]+", "", stem)
    name = re.sub(r"[-_]+", " ", name).strip()
    return name[:1].upper() + name[1:] if name else stem


def scan():
    if not os.path.isdir(BG_DIR):
        return []
    entries = []
    for file in sorted(os.listdir(BG_DIR), key=str.lower):
        stem, ext = os.path.splitext(file)
        ext = ext.lower()
        if ext not in VIDEO_EXT + IMAGE_EXT:
            continue
        if any(ord(c) > 127 for c in file) or '"' in file or "\\" in file:
            print(f"WARNING: skipped '{file}': use plain ASCII file names without quotes")
            continue
        meta = {}
        sidecar = os.path.join(BG_DIR, stem + ".json")
        if os.path.isfile(sidecar):
            try:
                with open(sidecar, encoding="utf-8") as f:
                    meta = json.load(f)
            except ValueError as e:
                print(f"WARNING: ignored {stem}.json: {e}")
        weather = meta.get("weather", "none")
        if weather not in WEATHER:
            print(f"WARNING: {stem}.json: unknown weather '{weather}', using none")
            weather = "none"
        entry = {
            "id": re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-") or "bg",
            "name": str(meta.get("name") or display_name(stem)),
            "file": "backgrounds/" + file,
            "type": "video" if ext in VIDEO_EXT else "image",
            "weather": weather,
            "focus": str(meta.get("focus") or "50% 50%"),
        }
        if meta.get("prop"):
            entry["prop"] = str(meta["prop"])
        if isinstance(meta.get("uv"), list) and len(meta["uv"]) == 4:
            entry["uv"] = [float(v) for v in meta["uv"]]
        if isinstance(meta.get("wind"), (int, float)):
            entry["wind"] = float(meta["wind"])
        if entry["id"] == "city" or any(e["id"] == entry["id"] for e in entries):
            entry["id"] += "-" + ext.lstrip(".")
        entries.append(entry)
    return entries


def write_manifest(entries):
    lines = [
        "// Generated by update-backgrounds.py from the files in backgrounds/.",
        "// Run that script again after adding or removing backgrounds; edits here",
        "// are overwritten. The default night skyline is built in and not listed.",
        "window.WallpaperBackgrounds = [",
    ]
    for e in entries:
        lines.append("    " + json.dumps(e, ensure_ascii=True) + ",")
    lines.append("];")
    with open(MANIFEST_JS, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")


# Wallpaper Engine writes project.json with tabs, CRLF, " : " and sorted keys.
# Writing it the same way keeps diffs small when the editor saves it again.
def we_json(value, depth=0):
    tab = "\t"
    if isinstance(value, dict):
        if not value:
            return "{}"
        items = []
        for key in sorted(value):
            v = value[key]
            rendered = we_json(v, depth + 1)
            if isinstance(v, (dict, list)) and not is_inline(v):
                items.append(f"{tab * (depth + 1)}{json.dumps(key)} : \r\n{tab * (depth + 1)}{rendered}")
            else:
                items.append(f"{tab * (depth + 1)}{json.dumps(key)} : {rendered}")
        return "{\r\n" + ",\r\n".join(items) + "\r\n" + tab * depth + "}"
    if isinstance(value, list):
        if is_inline(value):
            return "[ " + ", ".join(we_json(v) for v in value) + " ]" if value else "[]"
        items = [tab * (depth + 1) + we_json(v, depth + 1) for v in value]
        return "[\r\n" + ",\r\n".join(items) + "\r\n" + tab * depth + "]"
    return json.dumps(value, ensure_ascii=False)


def is_inline(value):
    return isinstance(value, list) and all(not isinstance(v, (dict, list)) for v in value)


def update_project(entries):
    with open(PROJECT_JSON, encoding="utf-8") as f:
        project = json.load(f)
    props = project["general"]["properties"]
    if "background" not in props:
        sys.exit("project.json has no 'background' property")
    options = [dict(DEFAULT_OPTION), dict(RANDOM_OPTION), dict(CUSTOM_OPTION)] + [{"label": e["name"], "value": e["id"]} for e in entries]
    props["background"]["options"] = options
    if props["background"].get("value") not in {o["value"] for o in options}:
        props["background"]["value"] = "city"
    with open(PROJECT_JSON, "w", encoding="utf-8", newline="") as f:
        f.write(we_json(project))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--import-game", metavar="GAME_DIR", help="Escape from Tarkov install folder to import the menu backgrounds from")
    args = parser.parse_args()

    if args.import_game:
        import_game(args.import_game)

    entries = scan() + [dict(e) for e in GAME_SCENES]
    write_manifest(entries)
    update_project(entries)
    print(f"Backgrounds updated: {len(entries)} plus the built-in default")
    for e in entries:
        print(f"  {e['name']}  ({e.get('file', '3D scene')}, weather: {e['weather']})")


if __name__ == "__main__":
    main()
