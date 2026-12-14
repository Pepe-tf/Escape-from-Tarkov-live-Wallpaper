// Theme and scheme color support.
//
// The wallpaper's native look is the dark blue Tarkov palette built around
// #84b1d8 (hue ~207). The Wallpaper Engine scheme color re-tints the whole
// scene (background photo, clock, glow, smoke, logo) by rotating the hue and
// scaling the saturation relative to that base; the theme combo controls
// overall brightness. The warning lights stay red on their own canvas, like
// real beacons would. With the defaults (dark theme, base color) no filter
// is applied at all, so the stock look is untouched.
(function () {
    "use strict";

    const BASE_HUE = 208; // hue of #84b1d8
    const BASE_SAT = 0.39; // saturation of #84b1d8

    const THEME_BRIGHTNESS = {
        dark: 1,
        midnight: 0.65,
        light: 1.45,
    };

    function rgbToHueSat(r, g, b) {
        r /= 255;
        g /= 255;
        b /= 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const delta = max - min;
        let hue = 0;
        if (delta > 0) {
            if (max === r) hue = 60 * (((g - b) / delta) % 6);
            else if (max === g) hue = 60 * ((b - r) / delta + 2);
            else hue = 60 * ((r - g) / delta + 4);
        }
        if (hue < 0) hue += 360;
        const sat = max === 0 ? 0 : delta / max;
        return { hue: hue, sat: sat };
    }

    function applyTheme() {
        const settings = window.WallpaperSettings || {};
        const theme = settings.theme || "dark";
        const accent = settings.accentColor || [132, 177, 216];

        const brightness = THEME_BRIGHTNESS[theme] || 1;
        const hs = rgbToHueSat(accent[0], accent[1], accent[2]);
        let hueDelta = Math.round(hs.hue - BASE_HUE);
        // A near-grey pick means "desaturate", not "rotate to red" (hue 0).
        const satScale = Math.min(1.5, Math.max(0, hs.sat / BASE_SAT));
        if (hs.sat < 0.05) hueDelta = 0;

        const noTint = Math.abs(hueDelta) < 2 && Math.abs(satScale - 1) < 0.05;
        const filter =
            noTint && brightness === 1
                ? ""
                : `hue-rotate(${hueDelta}deg) saturate(${satScale.toFixed(2)}) brightness(${brightness})`;

        for (const selector of [".page-background", "#smoke-canvas", ".logo-container"]) {
            const el = document.querySelector(selector);
            if (el) el.style.filter = filter;
        }

        document.documentElement.style.colorScheme = theme === "light" ? "light" : "dark";
    }

    window.addEventListener("wallpaper:properties", applyTheme);
    document.addEventListener("DOMContentLoaded", applyTheme);
})();
