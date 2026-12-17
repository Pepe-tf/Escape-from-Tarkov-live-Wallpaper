// Aviation obstruction lights on the skyline.
//
// Placement: pixel coordinates on the 1920x1080 background image, mapped
// through the same "cover, centered" transform the CSS background uses, so
// the lights stay glued to the buildings at any resolution.
//
// Timing follows real obstruction lighting (FAA L-864 style): the flashing
// beacons on one structure flash in unison at about 30 flashes per minute
// with an incandescent rise and decay, lower side lights (L-810 style) burn
// steady, and different buildings are deliberately out of sync.
//
// Drawn below the smoke canvas so the haze drifts over the lights.
(function () {
    "use strict";

    const canvas = document.getElementById("lights-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const IMAGE_W = 1920;
    const IMAGE_H = 1080;

    // period: flash cycle in seconds (2.0s = 30 flashes/min). phase: offset so
    // buildings never sync. Per light: x/y on the source image, size = core
    // radius in image pixels, glow = halo strength, mode = beacon | steady.
    const BUILDINGS = [
        {
            // left tall tower
            period: 2.0,
            phase: 0.0,
            lights: [
                { x: 651, y: 110, size: 2.1, glow: 0.75, mode: "beacon" },
                { x: 524, y: 137, size: 1.4, glow: 0.5, mode: "steady" },
                { x: 548, y: 124, size: 1.2, glow: 0.45, mode: "steady" },
            ],
        },
        {
            // central tower mast cluster
            period: 2.2,
            phase: 0.9,
            lights: [
                { x: 845, y: 528, size: 1.9, glow: 0.65, mode: "beacon" },
                { x: 823, y: 567, size: 1.3, glow: 0.45, mode: "steady" },
                { x: 913, y: 612, size: 1.3, glow: 0.45, mode: "steady" },
            ],
        },
        {
            // right tower: both top masts flash together, roof edge steady
            period: 1.9,
            phase: 1.5,
            lights: [
                { x: 1165, y: 387, size: 1.9, glow: 0.65, mode: "beacon" },
                { x: 1119, y: 398, size: 1.6, glow: 0.55, mode: "beacon" },
                { x: 1305, y: 502, size: 1.2, glow: 0.4, mode: "steady" },
            ],
        },
        {
            // low building bottom right: short structure, steady lights only
            period: 2.4,
            phase: 0.4,
            lights: [
                { x: 1400, y: 912, size: 1.1, glow: 0.35, mode: "steady" },
                { x: 1484, y: 936, size: 1.0, glow: 0.3, mode: "steady" },
            ],
        },
        {
            // foreground silhouette bottom left
            period: 2.5,
            phase: 1.8,
            lights: [{ x: 80, y: 1017, size: 2.4, glow: 0.8, mode: "beacon" }],
        },
    ];

    let width = 0;
    let height = 0;
    let running = false;
    let rafId = null;

    function smoothstep(x) {
        return x * x * (3 - 2 * x);
    }

    // Incandescent beacon envelope over one cycle: quick rise, short hold,
    // slower decay, then dark for the rest of the cycle. For a 2s cycle that
    // is roughly 0.2s up, 0.5s on, 0.6s down, 0.7s off.
    function beaconEnvelope(p) {
        const ATTACK = 0.1;
        const HOLD = 0.24;
        const DECAY = 0.3;
        if (p < ATTACK) return smoothstep(p / ATTACK);
        p -= ATTACK;
        if (p < HOLD) return 1;
        p -= HOLD;
        if (p < DECAY) return 1 - smoothstep(p / DECAY);
        return 0;
    }

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = width;
        canvas.height = height;
    }

    function drawLight(x, y, core, glow, intensity) {
        // Fog halo: wide, faint, slightly desaturated red so it reads as
        // light scattered through the haze rather than a sticker on top.
        const halo = core * (6 + 8 * glow);
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, halo);
        gradient.addColorStop(0, `rgba(255, 70, 55, ${0.32 * glow * intensity})`);
        gradient.addColorStop(0.35, `rgba(220, 60, 55, ${0.1 * glow * intensity})`);
        gradient.addColorStop(1, "rgba(180, 50, 60, 0)");
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(x, y, halo, 0, Math.PI * 2);
        ctx.fill();

        // Lamp core, dimmed by the same atmosphere.
        ctx.fillStyle = `rgba(255, 110, 90, ${0.85 * intensity})`;
        ctx.beginPath();
        ctx.arc(x, y, core, 0, Math.PI * 2);
        ctx.fill();

        // Tiny hot center at peak brightness only.
        if (intensity > 0.5) {
            ctx.fillStyle = `rgba(255, 190, 170, ${(intensity - 0.5) * 1.2})`;
            ctx.beginPath();
            ctx.arc(x, y, core * 0.45, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    function frame() {
        rafId = null;
        if (!running) return;

        ctx.clearRect(0, 0, width, height);

        // Same math as CSS "background: 50% / cover" on a 1920x1080 image.
        const scale = Math.max(width / IMAGE_W, height / IMAGE_H);
        const offsetX = (width - IMAGE_W * scale) / 2;
        const offsetY = (height - IMAGE_H * scale) / 2;

        const t = performance.now() / 1000;

        for (const building of BUILDINGS) {
            const cycle = ((t + building.phase) / building.period) % 1;
            const flash = beaconEnvelope(cycle);

            for (const light of building.lights) {
                const x = light.x * scale + offsetX;
                const y = light.y * scale + offsetY;
                if (x < -30 || x > width + 30 || y < -30 || y > height + 30) continue;

                let intensity;
                if (light.mode === "beacon") {
                    intensity = flash;
                } else {
                    // Steady side light: dimmer than a beacon peak, with a
                    // faint slow shimmer from the atmosphere.
                    intensity = 0.55 * (0.9 + 0.1 * Math.sin(t * 0.9 + light.x));
                }
                if (window.__lightsForceOn) intensity = 1;
                if (intensity < 0.02) continue;

                drawLight(x, y, light.size * scale, light.glow, intensity);
            }
        }

        rafId = window.WallpaperFrame(frame);
    }

    function updateRunning() {
        const settings = window.WallpaperSettings || {};
        // The light positions belong to the night skyline photo only.
        const sceneHasLights = !settings.scene || !!settings.scene.lights;
        const enabled = settings.cityLights !== false && sceneHasLights;
        const shouldRun = !settings.paused && enabled;
        canvas.style.display = enabled ? "" : "none";
        if (!enabled) ctx.clearRect(0, 0, width, height);
        if (shouldRun && !running) {
            running = true;
            if (rafId === null) rafId = window.WallpaperFrame(frame);
        } else if (!shouldRun && running) {
            running = false;
        }
    }

    window.addEventListener("resize", resize);
    window.addEventListener("wallpaper:paused", updateRunning);
    window.addEventListener("wallpaper:properties", updateRunning);
    window.addEventListener("wallpaper:scene", updateRunning);

    document.addEventListener("DOMContentLoaded", function () {
        resize();
        updateRunning();
    });
})();
