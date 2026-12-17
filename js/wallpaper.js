// Wallpaper Engine integration: user properties + playback pause state.
// Everything else reads window.WallpaperSettings and listens for the
// "wallpaper:properties" / "wallpaper:paused" events on window.
(function () {
    "use strict";

    const settings = {
        theme: "dark",
        accentColor: [132, 177, 216], // #84b1d8, the wallpaper's base accent
        musicEnabled: true,
        musicVolume: null, // null = use saved/default volume, 0..1 once set by WE
        musicDucking: true,
        duckVolume: 0, // fraction of user volume while another app plays sound; 0 = mute
        use24hClock: true,
        showSeconds: true,
        dateFormat: "full", // full | short | numeric | off
        clockSize: "normal", // small | normal | large
        clockPosition: "center", // top | center | bottom
        smokeEnabled: true,
        smokeIntensity: 0.5, // 0..1
        cityLights: true,
        // Scene. background / skyEvents / menuProps / viewMode can also be set
        // from the on-screen panel, so scene.js owns them (it reads the raw
        // Wallpaper Engine values from the event detail).
        background: "city", // the background on screen: "city" (the night skyline) or an id from js/backgrounds.js
        randomBackground: false, // "Random" is chosen: a random background, changed every 12 hours
        bgCycleMinutes: 0, // 0 = keep the chosen background
        weatherIntensity: 0.5, // 0..1
        skyEvents: true, // planes passing over, as blinking lights
        viewMode: "normal", // normal | nvg
        lensEffects: true, // film grain and vignette
        menuProps: true, // the game's menu prop in front of the background
        parallax: true, // the view pans a little with the mouse
        scene: null, // the background object on screen, set by scene.js
        activeWeather: "none", // the weather the background on screen brings, set by scene.js
        showDebug: false,
        paused: false,
        fps: 0, // Wallpaper Engine's frame rate limit; 0 = none (a plain browser)
    };

    window.WallpaperSettings = settings;

    // One animation loop for the whole page, held to Wallpaper Engine's frame
    // rate limit. Wallpaper Engine leaves that limit to web wallpapers, so
    // without it every canvas here would redraw at the monitor's refresh rate
    // (144 times a second on a 144 Hz screen). Use it like
    // requestAnimationFrame: callbacks queued before a frame all run in it,
    // so the canvases stay in step.
    const frameQueue = [];
    let frameRequested = false;
    let frameDue = 0;
    function requestTick() {
        frameRequested = true;
        requestAnimationFrame(tick);
    }
    function tick(now) {
        frameRequested = false;
        if (!frameQueue.length) return;
        const fps = settings.fps;
        if (fps > 0) {
            const step = 1000 / fps;
            if (now < frameDue - 1) {
                // Not this frame's turn yet: sleep until just before it.
                frameRequested = true;
                setTimeout(requestTick, Math.max(0, frameDue - now - 8));
                return;
            }
            frameDue = now - frameDue > step ? now + step : frameDue + step;
        }
        const jobs = frameQueue.splice(0);
        for (const job of jobs) {
            try {
                job(now);
            } catch (e) {
                console.error(e);
            }
        }
    }
    window.WallpaperFrame = function (callback) {
        frameQueue.push(callback);
        if (!frameRequested) requestTick();
        return frameQueue.length; // non-null, like a requestAnimationFrame id
    };

    function emit(name, detail) {
        window.dispatchEvent(new CustomEvent(name, { detail: detail }));
    }

    function applyDebugVisibility() {
        const container = document.getElementById("debug-container");
        if (container) container.hidden = !settings.showDebug;
    }

    window.wallpaperPropertyListener = {
        // Wallpaper Engine's own settings: the frame rate limit it would
        // give any other wallpaper (Settings > Performance > FPS).
        applyGeneralProperties: function (props) {
            if (props && props.fps !== undefined) settings.fps = Math.max(0, Number(props.fps) || 0);
        },

        applyUserProperties: function (props) {
            if (props.theme && props.theme.value) settings.theme = String(props.theme.value);
            if (props.schemecolor && typeof props.schemecolor.value === "string") {
                // Wallpaper Engine sends colors as "r g b" floats in 0..1.
                const parts = props.schemecolor.value.split(" ").map(parseFloat);
                if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
                    settings.accentColor = parts.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 255));
                }
            }
            if (props.musicenabled) settings.musicEnabled = !!props.musicenabled.value;
            if (props.musicvolume) settings.musicVolume = Math.min(100, Math.max(0, props.musicvolume.value)) / 100;
            if (props.musicducking) settings.musicDucking = !!props.musicducking.value;
            if (props.duckvolume) settings.duckVolume = Math.min(100, Math.max(0, props.duckvolume.value)) / 100;
            if (props.use24hclock) settings.use24hClock = !!props.use24hclock.value;
            if (props.showseconds) settings.showSeconds = !!props.showseconds.value;
            if (props.smokeenabled) settings.smokeEnabled = !!props.smokeenabled.value;
            if (props.smokeintensity)
                settings.smokeIntensity = Math.min(100, Math.max(0, props.smokeintensity.value)) / 100;
            if (props.citylights) settings.cityLights = !!props.citylights.value;
            if (props.bgcycle) settings.bgCycleMinutes = Math.min(600, Math.max(0, Number(props.bgcycle.value) || 0));
            if (props.weatherintensity)
                settings.weatherIntensity = Math.min(100, Math.max(0, props.weatherintensity.value)) / 100;
            if (props.lenseffects) settings.lensEffects = !!props.lenseffects.value;
            if (props.parallax) settings.parallax = !!props.parallax.value;
            if (props.showdebug) {
                settings.showDebug = !!props.showdebug.value;
                applyDebugVisibility();
            }
            // Pass the raw properties along: scene.js needs to know which
            // scene options Wallpaper Engine actually sent.
            emit("wallpaper:properties", props);
        },

        // Wallpaper Engine calls this when the wallpaper is paused/resumed
        // (e.g. a fullscreen app opens or closes).
        setPaused: function (isPaused) {
            settings.paused = !!isPaused;
            emit("wallpaper:paused");
        },
    };

    // Fallback for plain browsers: treat tab visibility like WE pause.
    document.addEventListener("visibilitychange", function () {
        settings.paused = document.hidden;
        emit("wallpaper:paused");
    });

    document.addEventListener("DOMContentLoaded", applyDebugVisibility);
})();
