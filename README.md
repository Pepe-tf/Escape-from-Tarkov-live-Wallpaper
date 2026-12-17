# Escape from Tarkov - Live Wallpaper (Clock & Soundtrack)

A Wallpaper Engine wallpaper that puts the Escape from Tarkov main menu on your desktop. A live clock stands where the game's logo does, the game's own menu backgrounds play behind it with their 3D props hanging in front, and Geneburn's soundtrack plays shuffled in the background. The music mutes while another app plays sound and fades out when a fullscreen app opens.

**[Subscribe on the Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3856275445)**

![To Fall in the Darkness, with its dog tag and the clock in that menu's logo style](preview-wide.jpg)

## Backgrounds

There are 13: the Tarkov night skyline, which is the default, and 12 of the game's main menus. Eight are the game's animated menu videos: the four ending skylines, the Server Room, Halloween 2026, Unheard and Cyberpunk. Factory, Woods, Labs and Miami are the older 3D menus, with a painted panorama around the camera. The picture above is To Fall in the Darkness, and these are the other 12:

![The other 12 backgrounds](screenshots/backgrounds.jpg)

You can also put a picture or video of your own behind the clock, from Wallpaper Engine's properties (see [Your own picture or video](#your-own-picture-or-video)).

## Features

### Menu scenes

- Each game background is drawn inside its menu scene from the game files, with the prop the game hangs in front of it: the ending's dog tag on its ball chain, the Lightkeeper's amulet, the drone, the radio, the bloodied Labs keycard, Factory's light bulb, the Woods pine branch, the Labs security camera and Miami's fox mask
- The props play the game's own animation clips, lit by the scene's lamps, with its lens flares and dust. The Labs camera turns to watch your mouse pointer
- Weather comes with the background: rain, a thunderstorm whose lightning lights up the scene and its props, or ash with embers rising over the burning city
- The camera slides a little as the mouse moves, as in the game's menu, and the nearer props move further
- Switching fades through black and shows the background's name. The background can change on its own every 1 to 60 minutes, or Random picks a new one every 12 hours

### Clock

- Time and date in the game's Bender font, 12 or 24-hour, with or without seconds
- In each game menu the clock takes the look of that menu's EFT logo, lit by the scene. Classic uses the metal lettering in every menu
- Three sizes, a full, short, numeric or hidden date, and three positions, all set from the on-screen panel

### Music

- 17 tracks from Geneburn's Escape from Tarkov soundtrack, shuffled, with a short pause between tracks
- Mutes while another app plays sound (Spotify, YouTube, Discord, a game) and comes back about 8 seconds after that app goes quiet
- Fades out when a fullscreen app pauses the wallpaper and fades back in on the desktop. Clicking the speaker icon fades it out and back in too

### Look

- The props use EFT's own prop and glass shaders, ported to WebGL from the game's shader files, and the picture goes through the menu camera's color fringe, film grain and bloom
- Night vision view, and lens effects with the menu camera's vignette and grain plus the game's noise clip
- Drifting smoke and dust, and planes crossing high overhead now and then
- On the night skyline, red warning lights on the tower antennas flash like real aviation obstruction lighting
- Scheme color re-tints the whole scene, with Dark, Midnight and Light themes
- Any screen shape and size: ultrawide, 16:10, 4:3 and portrait, from 720p to 4K
- Fully offline: every file is bundled, and nothing is loaded from the network

## On-screen controls

- Hover over the speaker icon in the bottom-left corner for the volume slider. Click the icon to fade the music out to mute, and click it again to fade the music back in. The wallpaper remembers the mute and the slider's volume when it restarts. Changing Music volume in Wallpaper Engine moves the slider too
- Click the logo in the bottom-right corner for the settings panel:
  - Scene: background (pick one from the list, or Random), planes on or off, the menu prop on or off, and normal or night vision view
  - Display: 12/24-hour clock, seconds, clock style (each menu's logo look, or Classic), clock size (S/M/L), date style (full, short, numeric or hidden) and clock position (top, middle or low)

  Choices are saved and survive restarts. If you later change the same option in Wallpaper Engine's properties, that change wins.

Clicks and the mouse movement effects need mouse input enabled for the wallpaper in Wallpaper Engine.

## Installing

Subscribe on the [Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3856275445) and pick the wallpaper in Wallpaper Engine.

To run it from this repository instead:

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
| Background | Tarkov at night |
| Your picture (JPG, PNG, WebP or GIF), shown when Background is "Your own picture or video" | none |
| Your video (WebM or OGV, plays muted on a loop), shown when Background is "Your own picture or video" | none |
| Change background every N minutes (0 = off, not used with Random) | 0 |
| Weather intensity | 50% |
| Planes passing over | on |
| Menu props from the game (dog tag, amulet, drone, radio, keycard, bulb, branch, camera, mask) | on |
| Move with the mouse (parallax) | on |
| View (Normal / Night vision) | Normal |
| Lens effects (film grain and vignette) | on |
| Enable music | on |
| Music volume | 5% |
| Mute music when other apps play sound | on |
| Music volume while other apps play sound | 0% (mute) |
| 24-hour clock | on |
| Show seconds | on |
| Smoke effect | on |
| Smoke intensity | 50% |
| Building warning lights (night skyline only) | on |
| Show debug log | off |

### Your own picture or video

Set Background to "Your own picture or video", then choose a file under "Your picture" or "Your video" right below it. The file shows as soon as you pick it. If both are set, the one you picked last is used. It joins the background list as "Your background", so the on-screen list, the timed change and Random can pick it too. It has no weather, planes, warning lights or menu prop, and the clock looks as it does over the night skyline. Clearing the file switches to the other one if it's set, or back to the night skyline.

Wallpaper Engine's file picker takes .jpg, .jpeg, .png, .bmp, .gif, .svg and .webp pictures and .webm, .ogg and .ogv videos. The file stays where it is on your PC, so moving or deleting it leaves a dark background until you choose it again.

## Details

### Backgrounds and weather

- Random, at the top of the background list, picks a background at random and swaps it for a different one every 12 hours. The 12 hours run on the clock, so restarting the wallpaper or waking the PC doesn't reset them, and picking Random again shuffles right away
- Weather comes with the background: rain on ...And Survived and the Cyberpunk loop, a thunderstorm over the dark skyline, ash with embers rising over the burning city, and clear skies elsewhere. The rain leans left as it falls. On ...And Survived, whose video already has rain in it, it falls at that rain's own angle, about 28 degrees from upright. In a thunderstorm, lightning brightens the background picture in quick flashes. Only the intensity can be changed

### Menu scenes

- The game's menu scenes, in 3D. Each ending skyline has its dog tag hanging on the ball chain in the upper-right corner, Unheard has the Lightkeeper's amulet, Cyberpunk the drone, the Server Room the radio on its cord, and Halloween the bloodied Labs keycard. Models, textures, lights and camera all come from the game's menu scenes, and the props play the game's own animation clips: the chain hangs and settles, the drone flies its path with spinning rotors and pulsing lights, the radio's cord sways while its screen cycles and its lights flicker, and the keycard turns on its lanyard. The amulet and the drone also drift in a slow wobble, using the settings the game gives them, and they and Factory's bulb roll a little when the mouse moves sideways
- The panorama menus have their own props: Factory's light bulb hanging from its cord, the pine branch in Woods, the Labs security camera, and Miami's fox mask in front of a city that slowly turns. The Labs camera turns to watch the mouse pointer, as it does in the game's menu, but only partly: it stays within the limits saved with it in the scene (8 degrees to the right, 18 to the left and 7 up or down) and turns no faster than its saved speed of 14 degrees a second, so it trails behind the pointer. Its lens pulls back while it turns. The pine branch sways with the game's own clip. Its twig rotations are applied in the axis order the clip was saved with, which differs from Unity's usual one, so the branch droops the way it does in the menu. The Woods scene file also has a New Year ornament on the branch, which the game's menu doesn't show, so the wallpaper leaves it off too
- The background video plays at the brightness each scene gives it: Unheard at half, Cyberpunk at about 60%, the rest at full. For the endings and the Server Room it plays on the big box it plays on in the game. Unheard and Cyberpunk play theirs on a curved screen made of four panels with a clip each. The menu camera faces the fourth panel, so the wallpaper uses that clip and plays it full screen behind the prop. Those two also add the game's noise clip over the video in blue, as the game does
- Each scene's extras: the blurred foreground layer of the ending skylines, the Unheard cult signs, lens flares on the lamps at the strength each scene gives them (the Unheard amulet's is too weak to show, as in the game), and the dust in the Server Room with the game's count, color and sizes
- The props use EFT's own prop shader and light model, ported to WebGL from the game's shader files, including the spotlights' cones. Reflections come from an environment map built for each scene from its ambient colors and its lamps, so a prop reflects the light it hangs in
- The menu camera's post effects, ported from its shaders: the color fringe toward the edges (chromatic aberration) and the FilmicNoise grain with the game's PrismGrain texture

### Clock

- The clock takes the look of each menu's own EFT logo. Its letters are filled with the colors of that menu's logo texture (the ESCAPE FROM line for the date, TARKOV for the time) and worn at the edges like the logo's lettering, so it's khaki with soldier silhouettes in Factory, brown in the Darkness ending, bloodied in Halloween, glowing blue-white in the Server Room, slanted yellow in Cyberpunk and lime with a pink rim in Miami. It's drawn with the logo's material and facing, lit as the logo is at its spot in the scene, so it's bright under Factory's bulb and dim in the Labs and Unheard menus. Pick Classic in the settings for the page's metal lettering, unlit, in every menu

### Mouse movement and screen shapes

- Mouse movement, set up the way the game's menu scenes are. Every menu scene puts the same physics settings on its camera, and they slide it sideways by up to 0.1 scene units as the mouse goes from the middle of the screen to an edge. It never tilts or moves up and down. The props hang in the scene, not on the camera, so they move against the background, and the nearer ones move further. The Labs backdrop stands about 100 units away, twenty times further than the other panoramas, so the slide barely moves it there; the security camera in front moves instead. In a menu scene the clock is drawn into the scene where the game's EFT logo stands. It slides with the camera the way the logo does (about 30 pixels each way at 1080p in most menus, 9 in the ending skylines and 3 in the Server Room and Halloween menus, whose logos stand much further back), and props nearer the camera, such as the Woods branch or the Unheard amulet, hang in front of it. Like the logo, it also gets the menu camera's color fringe and grain. Over the night skyline the page draws the clock as before, and it moves with the skyline's own parallax. The glow behind it stays put. The Cyberpunk drone is the one exception to the game's framing: it flies far enough to the right that its arms would leave the screen, so the wallpaper frames it a little wider to keep the whole drone in view (only its rotor tips reach the edge)
- Any screen shape and size. A screen wider than 16:9 sees more at the sides. A narrower one, such as 16:10, 4:3 or a portrait screen, keeps the game's view as wide and sees more above and below, as far as the panorama goes; past that it crops the left side. The Woods branch, the Labs camera and Miami's mask keep their spot near the top-right corner on every shape, as the game's screen anchor keeps them. The wallpaper draws at the screen's full resolution, from 720p to 4K and beyond

### Music

- Music fades in when the wallpaper starts. It fades out when a fullscreen app opens or the music is switched off, and fades back in when the app closes or the music is switched on. The fades follow a loudness curve, so they sound even from start to finish
- Music fully mutes while another app plays sound (Spotify or another music player, YouTube in a browser, a game) and comes back once it has been quiet for a while. Needs Audio Recording enabled in Wallpaper Engine's General settings; a slider can change mute to partial lowering

### Warning lights

- Red aviation warning lights on the tower antennas, timed like real obstruction lighting: the beacons on one building flash together at about 30 flashes per minute, lower side lights burn steady, and separate buildings are out of sync. Rendered under the smoke so they glow through the haze

## Performance

The wallpaper keeps to the FPS limit in Wallpaper Engine (Settings > Performance). Its effects are timed by the clock rather than by frames, so a lower limit makes the movement less smooth, but nothing slows down. On a test machine at 1080p, the menu scenes take about 8% of one CPU core at 30 FPS, against 14% at 144 FPS. The background video goes to the GPU only when it has a new frame, and only the menu scene on screen stays in memory. Going back to a scene loads it again.

The download is about 53 MB: 32 MB of music, 13 MB of menu scenes and 7 MB of background videos. The music is Opus at 64 kbps, and the scene textures are AVIF.

## Background files

The night skyline is built in. Factory, Woods, Labs and Miami are 3D scenes with no video file; `update-backgrounds.py` adds them from its `GAME_SCENES` list. The other backgrounds are videos in `backgrounds/`, each with a small `.json` file that sets its display name, its weather, which part of the picture to keep when the screen crops it, and which menu prop it shows.

The files imported from the game (`backgrounds/`, `props/` and `effects/`) are not in this GitHub repository. If you clone it, create them from your own Escape from Tarkov install with the two commands under "Re-importing from the game" and "Menu props" below.

### Re-importing from the game

The game menu backgrounds were imported from an Escape from Tarkov install with `update-backgrounds.py`. To refresh them after a game update (a new season or event usually brings a new one), point the script at the game folder, the one that contains `EscapeFromTarkov.exe`:

```
python update-backgrounds.py --import-game "E:\Battlestate Games\EscapeFromTarkov"
```

The script reads the videos from `EscapeFromTarkov_Data\StreamingAssets\Video\EnvironmentUIBg`, crops the unused strip off the square ending videos, removes the audio and re-encodes them as WebM. Wallpaper Engine's browser can't play every H.264 file, so WebM is the safe format. Since the menu backgrounds are mostly still paintings with slow movement, all 8 come to about 7 MB. The script also copies the game's film grain clip to `effects/noise.webm`. It needs ffmpeg on PATH or the `imageio-ffmpeg` Python package. A video the script doesn't know yet gets skipped; add it to the `GAME_BACKGROUNDS` list at the top of the script.

### Adding your own

1. Drop a video (.webm or .mp4) or a picture (.jpg, .png or .webp) into `backgrounds/`. Keep file names to plain ASCII characters. Backgrounds are listed in file name order, so a number prefix like `15-` puts it at the end.
2. Optionally, add a `.json` file with the same name:
   ```json
   {"name": "Reserve at dawn", "weather": "snow", "focus": "50% 40%", "prop": "for-humanity"}
   ```
   `weather` is one of `none`, `rain`, `storm`, `snow` or `ash`. An optional `wind` sets how far the rain drifts sideways for each unit it falls (negative is to the left; it leans a little left when left out), so it can follow rain that's already in the video. `focus` is the CSS position of the part of the picture to keep in view. `prop` is one of the menu scenes in `props/scenes.js` (`for-humanity`, `and-survived`, `in-the-darkness`, `didnt-escape`, `unheard`, `cyberpunk`, `server-room` or `halloween-2026`); leave it out for no prop. A background with a `prop` is drawn inside that menu scene, so the picture is laid on the scene's video screen. The import also writes `uv` for the ending videos: the part of the game's video the file keeps, as left, bottom, right, top (0 to 1), so a cropped video still lines up with its screen.
3. Run `python update-backgrounds.py`. It updates `js/backgrounds.js` and the Background list in `project.json`.
4. Reload the wallpaper.

To remove a background, delete its files and run the script again.

For a single picture or video there's no need to touch the project: choose it in Wallpaper Engine's properties instead (see [Your own picture or video](#your-own-picture-or-video)).

## Menu props

The props come from the game's menu scenes. In the game, each menu background is a small 3D scene: the background video plays on a box or a curved screen, and in front of it hangs a prop lit by the scene's own lights. `import-menu-props.py` reads those scenes from the game files and writes two kinds of file:

- `props/<scene>.js`, one per scene. It holds the scene's visible objects with their meshes, materials and textures (the textures stored inside the file), its lights, the props' animation clips, the lens flares, the dust and the swing settings. It also holds the screen the video plays on, with the brightness the scene gives the video and the color of its noise layer.
- `props/scenes.js`. It holds each scene's camera and ambient light, the menu camera's post effect values, and the film grain texture.

`js/props.js` plays the animations and draws each scene with WebGL from the scene's own camera: the background video on its screen, then the props, then the menu camera's post effects. The surface shading follows EFT's prop shader (`p0/Reflective/Bumped Specular SMap`) and the menu's deferred light shader, both ported from the game's compiled shader files. The game's menu logo is in the scene files but stays hidden, since the clock sits in that spot. The clock's look is worked out from that logo when the scene loads: its texture is split into the ESCAPE FROM and TARKOV lines, and each line's lettering is spread into the gaps between the letters to make a solid fill. The Cyberpunk slant and the Miami rim are the two things the texture can't carry, so they're set by hand.

Reflections use the cubemaps stored in the scene files, so the metal reflects the same light it does in the game, and rougher surfaces see a blurrier version of it. A material without a cubemap reflects an environment the wallpaper builds from the scene's ambient colors and lamps instead. The Woods branch is lit by its three lamps and its material's own cubemap, and nothing else. The level's lighting was never baked, so its ambient light is zero and it has no sky for the game's reflection pass to add. The menu shows the needles a duller grey-green and the twigs a warmer tan than they draw in, so the branch gets a color grade fitted to a screenshot of the menu.

Materials on Unity's Standard shader add their emission color. Factory's filament is far brighter than white in the game's HDR picture, so it shows white hot, and the menu camera's bloom, ported as well, spreads it into a warm glow. The bloom is scaled to match the menu, because the scene stores its strength but not its filter. The bulb's glass uses EFT's glass shader, also ported from the game: it has no color of its own and only adds its reflection of the factory and a highlight from the bulb's own light, both strongest along the rim. Lamp flares get a wide soft halo where there is no bloom.

Drawn from the scene files alone, some props come out brighter or darker than the game's menu shows them. `js/props.js` sets each scene's prop brightness, and for a few scenes a slight tint, to match screenshots of the menu. The background is left as it is, except in Labs: the game's menu shows that room much softer and darker than its panorama textures, so the wallpaper blurs and dims it to match. That also hides the corners of the box the room is painted on.

Some browsers won't let WebGL read a video when the page is opened from a file. The wallpaper then keeps the video as a page element. On a flat screen it lays the video over the spot where the game plays it, using a CSS `matrix3d` transform; a curved screen shows it full screen, as it does in WebGL.

The game's swing, Labs camera and Miami mask behavior is compiled code, so it isn't copied. The wallpaper works from the settings saved in the scenes instead: the swing objects' wobble, and the Labs camera's turning limits, speed and lens positions. Those settings are stored without field names, so their meaning is worked out from the values and the parts they move. The Labs camera looks at the pointer's spot one scene unit in front of you, a distance the scene doesn't store. Miami's scene holds three masks (a bird, a rabbit and a fox) and the game picks one; the import uses the fox. The camera's mouse movement is compiled code too. The wallpaper reads it from the physics settings saved on the menu camera: the mouse's sideways position, times 0.1, is how far the camera slides. The bulb, amulet and drone use the roll the same settings give them for the mouse's sideways speed.

A few things in the menu scenes are left out:

- The menu's "Shading" layer, a dark full-screen tint the game fades in behind its other screens
- Shadows from the Server Room's flickering spotlight
- The radio's sounds, which would play over the soundtrack
- The game's multi-part lens flares and lens dirt. Each lamp gets a single soft glow in its light's color instead
- The menu camera's bloom on lit surfaces and backgrounds. Only light the props give off themselves blooms, such as Factory's filament and the Labs camera's red lamp
- The menu camera's motion blur, which only shows when the game's camera moves fast

To re-import the scenes after a game update, install the Python packages the script needs and point it at the game folder:

```
pip install UnityPy Pillow texture2ddecoder
python import-menu-props.py "E:\Battlestate Games\EscapeFromTarkov"
```

The script packs each scene to keep it small. Textures are saved as AVIF, which needs Pillow 11.2 or newer. Mesh positions and texture coordinates are stored as 16-bit steps between each mesh's lowest and highest values, and tangents at 8 bits; normals, bone data and triangle indices stay exact. The arrays are then deflated, and `js/props.js` unpacks them with the browser's `DecompressionStream` when a scene loads. The New Year ornament on the Woods branch is left out, since the menu shows the bare branch. `python import-menu-props.py --repack` packs scene files that are already in `props/` the same way, without the game.

The scenes it reads are listed in `SCENES` at the top of the script, each with the game's level file it lives in. A new menu background in a game update comes with a new level file; add it there.

## Adding more music

The wallpaper ships with 17 tracks. To add more (the official Escape from Tarkov soundtrack by Geneburn is on Spotify, Apple Music, YouTube Music and Bandcamp, where bought tracks can be downloaded):

1. Drop the audio files (.ogg, .mp3, .flac, .wav or .m4a) into the `music/` folder. Keep file names to plain ASCII characters. The bundled tracks are Opus at 64 kbps, about 0.5 MB a minute; .flac and .wav files are several times bigger.
2. Run `python update-playlist.py` in the project folder.
3. Reload the wallpaper.

## Project layout

| Path | Purpose |
| --- | --- |
| `index.html` | Page structure: clock, canvases, overlays, volume control, settings panel |
| `project.json` | Wallpaper Engine project definition and user properties |
| `css/styles.css` | Main styling, with the Bender font and the clock's metal texture embedded |
| `css/scene.css` | Background layer, weather, plane and prop canvases, night vision, lens, title card, background list |
| `js/wallpaper.js` | Wallpaper Engine integration: user properties and pause state |
| `js/main.js` | Clock and date |
| `js/theme.js` | Scheme color tinting and the Dark/Midnight/Light themes |
| `js/settings-panel.js` | On-screen display settings |
| `js/backgrounds.js` | List of backgrounds, generated by `update-backgrounds.py` |
| `js/scene.js` | Switching backgrounds, auto change, scene settings, mouse movement, night vision and lens |
| `js/weather.js` | Rain, thunderstorm and lightning, snow, ash and embers |
| `js/sky.js` | Planes passing over |
| `js/props.js` | Draws the game's menu scenes in 3D with their animations, lights, flares and dust, and lays the background video on its screen |
| `js/lights.js` | Blinking warning lights on the towers |
| `js/smoke.js` | Smoke and dust particles |
| `js/music-player.js` | Playlist, fades, and muting while other apps play sound |
| `js/debug-logger.js` | On-screen debug log (off by default) |
| `backgrounds/` | Background videos and their settings files |
| `effects/` | The game's film grain clip |
| `props/` | The game's menu scenes, one file per background, and their camera settings, generated by `import-menu-props.py` |
| `music/` | Soundtrack files |
| `preview.jpg` | Wallpaper Engine and Workshop icon |
| `preview-wide.jpg`, `screenshots/` | Pictures for this README |
| `image/` | Logo and the night skyline photo |
| `update-playlist.py` | Regenerates the playlist from the `music/` folder |
| `update-backgrounds.py` | Imports the menu backgrounds from the game and regenerates the background list |
| `import-menu-props.py` | Imports the menu scenes from the game |
