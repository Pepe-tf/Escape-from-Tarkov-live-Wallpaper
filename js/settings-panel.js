// On-screen display settings, opened by clicking the logo in the bottom
// right corner: clock format, seconds, style, size, date style and position.
// Choices are saved to localStorage so they survive restarts. The 12/24h and
// seconds options drive the same WallpaperSettings flags as the Wallpaper
// Engine properties; whichever was changed last wins.
(function () {
    "use strict";

    const STORAGE_KEY = "displayPrefs";
    const DEFAULTS = {
        use24h: "24",
        showSeconds: "on",
        clockStyle: "logo",
        clockSize: "normal",
        dateFormat: "full",
        clockPosition: "center",
    };

    let prefs = Object.assign({}, DEFAULTS);

    function loadPrefs() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (saved && typeof saved === "object") {
                for (const key of Object.keys(DEFAULTS)) {
                    if (typeof saved[key] === "string") prefs[key] = saved[key];
                }
            }
        } catch (e) {
            // localStorage may be unavailable; defaults stay in place
        }
    }

    function savePrefs() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
        } catch (e) {
            // best effort only
        }
    }

    function applyPrefs() {
        const settings = window.WallpaperSettings || {};
        settings.use24hClock = prefs.use24h === "24";
        settings.showSeconds = prefs.showSeconds === "on";
        settings.dateFormat = prefs.dateFormat;
        settings.clockSize = prefs.clockSize;
        settings.clockStyle = prefs.clockStyle;
        settings.clockPosition = prefs.clockPosition;

        const display = document.querySelector(".status-display");
        if (display) {
            display.classList.toggle("size-small", prefs.clockSize === "small");
            display.classList.toggle("size-large", prefs.clockSize === "large");
            // In a menu scene the clock takes that menu's logo look unless
            // Classic is picked (props.js draws it there).
            display.classList.toggle("style-classic", prefs.clockStyle === "classic");
        }
        const background = document.querySelector(".page-background");
        if (background) {
            background.classList.toggle("pos-top", prefs.clockPosition === "top");
            background.classList.toggle("pos-bottom", prefs.clockPosition === "bottom");
        }
        const dateEl = document.getElementById("current-date");
        if (dateEl) dateEl.hidden = prefs.dateFormat === "off";
    }

    function refreshButtons(panel) {
        for (const group of panel.querySelectorAll(".settings-options")) {
            const pref = group.getAttribute("data-pref");
            // Scene rows (data-scene-pref) belong to scene.js.
            if (!pref || !(pref in prefs)) continue;
            for (const button of group.querySelectorAll("button")) {
                button.classList.toggle("active", button.getAttribute("data-value") === prefs[pref]);
            }
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        const panel = document.getElementById("settings-panel");
        const toggle = document.getElementById("settings-toggle");
        if (!panel || !toggle) return;

        loadPrefs();
        applyPrefs();
        refreshButtons(panel);

        toggle.addEventListener("click", function (e) {
            e.stopPropagation();
            panel.hidden = !panel.hidden;
        });

        // Clicking anywhere else closes the panel.
        document.addEventListener("click", function (e) {
            if (!panel.hidden && !panel.contains(e.target)) panel.hidden = true;
        });

        panel.addEventListener("click", function (e) {
            const button = e.target.closest("button[data-value]");
            if (!button) return;
            const group = button.closest("[data-pref]");
            const pref = group && group.getAttribute("data-pref");
            if (!pref || !(pref in prefs)) return;

            prefs[pref] = button.getAttribute("data-value");
            savePrefs();
            applyPrefs();
            refreshButtons(panel);
            // Let the clock (and anything else) pick up the change right away.
            window.dispatchEvent(new CustomEvent("wallpaper:properties"));
        });

        // If Wallpaper Engine changes the clock options from its own panel,
        // mirror that back into the buttons so they do not go stale.
        window.addEventListener("wallpaper:properties", function () {
            const settings = window.WallpaperSettings || {};
            prefs.use24h = settings.use24hClock === false ? "12" : "24";
            prefs.showSeconds = settings.showSeconds === false ? "off" : "on";
            refreshButtons(panel);
        });
    });
})();
