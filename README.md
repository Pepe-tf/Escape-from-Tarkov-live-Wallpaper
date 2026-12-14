# Escape from Tarkov - Live Wallpaper (Clock & Soundtrack)

A Wallpaper Engine web wallpaper styled after the Escape from Tarkov main menu: the in-game clock font over the Tarkov cityscape, drifting smoke and dust, red warning lights blinking on the tower antennas, and the Geneburn soundtrack shuffling in the background. The music gets out of the way on its own, fading when a fullscreen app opens and muting while another app plays sound.

![Preview](preview-wide.jpg)

## Features

- Clock and date rendered in the EFT "Bender" font with the in-game metal texture
- Dark theme by default, with a Midnight and a Light variant, and a scheme color picker that re-tints the whole scene (the red warning lights stay red, like the real thing)
- 17 tracks from the EFT soundtrack, shuffled, with a short pause between tracks
- Music fades out smoothly when a fullscreen app opens and fades back in when it closes
- Music fully mutes while another app plays sound (Spotify or another music player, YouTube in a browser, a game) and comes back once it has been quiet for a while. Needs Audio Recording enabled in Wallpaper Engine's General settings; a slider can change mute to partial lowering
- Animated smoke and dust drawn on a plain canvas
- Red aviation warning lights on the tower antennas, timed like real obstruction lighting: the beacons on one building flash together at about 30 flashes per minute, lower side lights burn steady, and separate buildings are out of sync. Rendered under the smoke so they glow through the haze
- Fully offline: the font, background and textures are embedded, and nothing is loaded from the network

## On-screen controls

- Hover over the speaker icon in the bottom-left corner for the volume slider; click it to mute
- Click the logo in the bottom-right corner for the display settings panel: 12/24-hour clock, seconds, clock size (S/M/L), date style (full, short, numeric or hidden) and clock position (top, middle or low). Choices are saved and survive restarts

Clicks require mouse input to be enabled for the wallpaper in Wallpaper Engine.

## Installing

1. Clone or download this repository.
2. In Wallpaper Engine, open the editor and use **Create Wallpaper → Use a template**, or copy the folder into `steamapps\common\wallpaper_engine\projects\myprojects\`.
3. Select the project (`project.json` points at `index.html`) and apply it.

You can also preview it in a normal browser by opening `index.html` through a local web server, for example `python -m http.server` in the project folder. Browsers may block audio autoplay until you interact with the page; Wallpaper Engine does not.

## Wallpaper settings

These can be changed in Wallpaper Engine under the wallpaper's properties:

| Setting | Default |
| --- | --- |
| Scheme color (re-tints the whole scene) | Tarkov blue |
| Theme (Dark / Midnight / Light) | Dark |
| Enable music | on |
| Music volume | 5% |
| Mute music when other apps play sound | on |
| Music volume while other apps play sound | 0% (mute) |
| 24-hour clock | on |
| Show seconds | on |
| Smoke effect | on |
| Smoke intensity | 50% |
| Building warning lights | on |
| Show debug log | off |

## Adding more music

The wallpaper ships with 17 tracks. To add more (the official Escape from Tarkov soundtrack by Geneburn is on Spotify, Apple Music, YouTube Music and Bandcamp, where bought tracks can be downloaded):

1. Drop the audio files (.ogg, .mp3, .flac, .wav or .m4a) into the `music/` folder. Keep file names to plain ASCII characters.
2. Run `python update-playlist.py` in the project folder.
3. Reload the wallpaper.

## Project layout

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure: clock, canvases, volume control, settings panel |
| `project.json` | Wallpaper Engine project definition and user properties |
| `css/styles.css` | All styling, with the Bender font and background images embedded |
| `js/wallpaper.js` | Wallpaper Engine integration: user properties and pause state |
| `js/main.js` | Clock and date |
| `js/theme.js` | Scheme color tinting and the Dark/Midnight/Light themes |
| `js/settings-panel.js` | On-screen display settings panel |
| `js/lights.js` | Blinking warning lights on the towers |
| `js/smoke.js` | Smoke and dust particles |
| `js/music-player.js` | Playlist, fades, and muting while other apps play sound |
| `js/debug-logger.js` | On-screen debug log (off by default) |
| `music/` | Soundtrack files |
| `image/` | Logo and a clean copy of the background photo |
| `update-playlist.py` | Regenerates the playlist from the `music/` folder |
