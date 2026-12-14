// Atmospheric smoke / dust effect rendered on a 2D canvas.
// No external libraries, pauses itself when the wallpaper is paused.
(function () {
    "use strict";

    const canvas = document.getElementById("smoke-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    let width = 0;
    let height = 0;
    let running = false;
    let rafId = null;
    let lastTime = 0;

    // Soft radial sprite reused for every fog puff.
    const SPRITE_SIZE = 256;
    const sprite = document.createElement("canvas");
    sprite.width = SPRITE_SIZE;
    sprite.height = SPRITE_SIZE;
    {
        const sctx = sprite.getContext("2d");
        const half = SPRITE_SIZE / 2;
        const gradient = sctx.createRadialGradient(half, half, 0, half, half, half);
        gradient.addColorStop(0, "rgba(160, 180, 195, 0.35)");
        gradient.addColorStop(0.4, "rgba(150, 170, 185, 0.16)");
        gradient.addColorStop(1, "rgba(140, 160, 180, 0)");
        sctx.fillStyle = gradient;
        sctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    }

    const FOG_COUNT = 14;
    const DUST_COUNT = 50;
    const fog = [];
    const dust = [];

    const rand = (min, max) => min + Math.random() * (max - min);

    function makeFogPuff() {
        return {
            x: rand(-0.2, 1.2),
            y: rand(0.1, 1.1),
            radius: rand(220, 520),
            vx: rand(0.004, 0.014) * (Math.random() < 0.5 ? -1 : 1),
            vy: rand(-0.002, 0.002),
            alpha: rand(0.08, 0.22),
            phase: rand(0, Math.PI * 2),
            phaseSpeed: rand(0.05, 0.15),
        };
    }

    function makeDustSpeck() {
        return {
            x: Math.random(),
            y: Math.random(),
            size: rand(0.6, 2),
            vy: rand(-0.03, -0.008),
            sway: rand(0.002, 0.008),
            phase: rand(0, Math.PI * 2),
            phaseSpeed: rand(0.3, 0.9),
            alpha: rand(0.06, 0.2),
        };
    }

    for (let i = 0; i < FOG_COUNT; i++) fog.push(makeFogPuff());
    for (let i = 0; i < DUST_COUNT; i++) dust.push(makeDustSpeck());

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = width;
        canvas.height = height;
    }

    function frame(time) {
        rafId = null;
        const settings = window.WallpaperSettings || {};
        if (!running) return;

        const dt = Math.min((time - lastTime) / 1000, 0.1);
        lastTime = time;

        ctx.clearRect(0, 0, width, height);

        const intensity = typeof settings.smokeIntensity === "number" ? settings.smokeIntensity : 0.5;
        if (intensity > 0) {
            for (const p of fog) {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.phase += p.phaseSpeed * dt;

                // Wrap horizontally so puffs keep drifting through forever.
                const margin = p.radius / Math.max(width, 1);
                if (p.vx > 0 && p.x > 1 + margin) p.x = -margin;
                if (p.vx < 0 && p.x < -margin) p.x = 1 + margin;

                const pulse = 0.75 + 0.25 * Math.sin(p.phase);
                ctx.globalAlpha = p.alpha * pulse * intensity;
                ctx.drawImage(
                    sprite,
                    p.x * width - p.radius,
                    p.y * height - p.radius,
                    p.radius * 2,
                    p.radius * 2,
                );
            }

            ctx.fillStyle = "#aebfca";
            for (const d of dust) {
                d.y += d.vy * dt;
                d.phase += d.phaseSpeed * dt;
                if (d.y < -0.02) {
                    d.y = 1.02;
                    d.x = Math.random();
                }
                const x = (d.x + Math.sin(d.phase) * d.sway) * width;
                ctx.globalAlpha = d.alpha * (0.6 + 0.4 * Math.sin(d.phase * 1.7)) * intensity;
                ctx.beginPath();
                ctx.arc(x, d.y * height, d.size, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        rafId = requestAnimationFrame(frame);
    }

    function updateRunning() {
        const settings = window.WallpaperSettings || {};
        const shouldRun = !settings.paused && settings.smokeEnabled !== false;
        canvas.style.display = settings.smokeEnabled === false ? "none" : "";
        if (shouldRun && !running) {
            running = true;
            lastTime = performance.now();
            if (rafId === null) rafId = requestAnimationFrame(frame);
        } else if (!shouldRun && running) {
            running = false;
        }
    }

    window.addEventListener("resize", resize);
    window.addEventListener("wallpaper:paused", updateRunning);
    window.addEventListener("wallpaper:properties", updateRunning);

    document.addEventListener("DOMContentLoaded", function () {
        resize();
        updateRunning();
    });
})();
