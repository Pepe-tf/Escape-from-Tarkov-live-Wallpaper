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
        showDebug: false,
        paused: false,
    };

    window.WallpaperSettings = settings;

    function emit(name) {
        window.dispatchEvent(new CustomEvent(name));
    }

    function applyDebugVisibility() {
        const container = document.getElementById("debug-container");
        if (container) container.hidden = !settings.showDebug;
    }

    window.wallpaperPropertyListener = {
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
            if (props.showdebug) {
                settings.showDebug = !!props.showdebug.value;
                applyDebugVisibility();
            }
            emit("wallpaper:properties");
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
