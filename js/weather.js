// Weather drawn over the background: rain, thunderstorm (rain plus sheet
// lightning that briefly lights up the whole background), snow, and ash with
// rising embers. The weather comes with the background (see scene.js), so
// the burning skyline gets ash and the dark storm skyline gets lightning.
//
// Rain is drawn in three depth layers with one stroke per layer, so a few
// hundred drops cost a handful of draw calls. Pauses with the wallpaper.
(function () {
    "use strict";

    const canvas = document.getElementById("weather-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    let width = 0;
    let height = 0;
    let mode = "none";
    let running = false;
    let rafId = null;
    let lastTime = 0;
    let particles = [];
    let embers = [];

    // Lightning state (storm only). Times in seconds of unpaused play.
    let clock = 0;
    let nextStrike = 0;
    let pulses = [];
    let flashLevel = 0;

    const rand = (min, max) => min + Math.random() * (max - min);
    const settings = () => window.WallpaperSettings || {};

    // Soft round sprite for snowflakes, and a warm one for embers.
    function makeSprite(size, stops) {
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const g = c.getContext("2d");
        const half = size / 2;
        const gradient = g.createRadialGradient(half, half, 0, half, half, half);
        for (const [offset, color] of stops) gradient.addColorStop(offset, color);
        g.fillStyle = gradient;
        g.fillRect(0, 0, size, size);
        return c;
    }
    const FLAKE = makeSprite(32, [
        [0, "rgba(255,255,255,1)"],
        [0.35, "rgba(240,246,255,0.75)"],
        [1, "rgba(230,240,255,0)"],
    ]);
    const EMBER = makeSprite(32, [
        [0, "rgba(255,240,200,1)"],
        [0.2, "rgba(255,170,80,0.9)"],
        [0.55, "rgba(255,90,30,0.25)"],
        [1, "rgba(255,60,20,0)"],
    ]);

    // Screen scale relative to 1080p so speeds and sizes look the same on
    // any resolution.
    const unit = () => Math.max(0.5, height / 1080);

    function intensity() {
        const value = settings().weatherIntensity;
        return typeof value === "number" ? value : 0.5;
    }

    function targetCount() {
        const area = (width * height) / (1920 * 1080);
        const k = 0.3 + 1.4 * intensity();
        switch (mode) {
            case "rain":
                return Math.round(520 * area * k);
            case "storm":
                return Math.round(760 * area * k);
            case "snow":
                return Math.round(260 * area * k);
            case "ash":
                return Math.round(170 * area * k);
            default:
                return 0;
        }
    }

    // How far a raindrop drifts sideways for each unit it falls (negative is
    // to the left). A background can set it (scene.js): "...And Survived" has
    // rain in its video, falling down and to the left, and the drops follow
    // it. Otherwise the rain leans a little left, the same way.
    function rainWind() {
        const w = settings().weatherWind;
        if (typeof w === "number") return w;
        return mode === "storm" ? -0.2 : -0.1;
    }

    // Where new drops start across the top: shifted upwind, so the rain
    // still covers the whole screen by the time it reaches the bottom.
    function rainStartX() {
        const drift = (rainWind() * height) / Math.max(1, width);
        return rand(Math.min(0, -drift) - 0.1, 1 + Math.max(0, -drift) + 0.1) * width;
    }

    function spawn(anywhere) {
        const z = Math.pow(Math.random(), 1.6); // more far drops than near ones
        const u = unit();
        const rainy = mode === "rain" || mode === "storm";
        const p = { x: rainy && !anywhere ? rainStartX() : rand(-0.1, 1.1) * width, y: anywhere ? rand(0, 1) * height : rand(-0.25, -0.02) * height, z: z };
        if (mode === "rain" || mode === "storm") {
            p.speed = (750 + 1350 * z) * u;
            p.len = (9 + 30 * z) * u;
        } else if (mode === "snow") {
            p.speed = (22 + 75 * z) * u;
            p.size = (1.4 + 4.8 * z) * u;
            p.sway = (8 + 26 * z) * u;
            p.phase = rand(0, Math.PI * 2);
            p.phaseSpeed = rand(0.4, 1.1);
        } else {
            // ash: slow, tumbling grey flakes
            p.speed = (14 + 40 * z) * u;
            p.size = (1.2 + 3.4 * z) * u;
            p.sway = (10 + 30 * z) * u;
            p.phase = rand(0, Math.PI * 2);
            p.phaseSpeed = rand(0.3, 0.9);
            p.spin = rand(-3, 3);
            p.angle = rand(0, Math.PI);
        }
        return p;
    }

    function spawnEmber(anywhere) {
        const u = unit();
        return {
            x: rand(0, 1) * width,
            y: anywhere ? rand(0.3, 1.05) * height : rand(0.95, 1.08) * height,
            vy: -rand(18, 55) * u,
            sway: rand(6, 22) * u,
            phase: rand(0, Math.PI * 2),
            size: rand(3, 9) * u,
            life: 0,
            maxLife: rand(6, 14),
            flicker: rand(4, 11),
        };
    }

    function syncCounts(reset) {
        if (reset) {
            particles = [];
            embers = [];
        }
        const target = targetCount();
        while (particles.length < target) particles.push(spawn(reset));
        if (particles.length > target) particles.length = target;
        const emberTarget = mode === "ash" ? Math.round(target / 7) : 0;
        while (embers.length < emberTarget) embers.push(spawnEmber(reset));
        if (embers.length > emberTarget) embers.length = emberTarget;
    }

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = width;
        canvas.height = height;
        syncCounts(true);
    }

    // ---- Lightning ------------------------------------------------------------

    function scheduleStrike(first) {
        nextStrike = clock + (first ? rand(3, 8) : rand(7, 22));
    }

    function strike() {
        // A strike is a few quick pulses: the leader, the main return stroke
        // and one or two re-strikes, then a short afterglow.
        let t = clock;
        const count = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < count; i++) {
            pulses.push({ start: t, peak: i === 1 ? rand(0.75, 1) : rand(0.3, 0.7), decay: rand(0.05, 0.12) });
            t += rand(0.07, 0.22);
        }
        pulses.push({ start: clock + 0.05, peak: 0.22, decay: 0.55 });
    }

    function updateLightning() {
        if (mode !== "storm") {
            pulses = [];
            flashLevel = 0;
            return;
        }
        if (clock >= nextStrike) {
            strike();
            scheduleStrike(false);
        }
        let level = 0;
        for (const p of pulses) {
            if (clock < p.start) continue;
            level = Math.max(level, p.peak * Math.exp(-(clock - p.start) / p.decay));
        }
        pulses = pulses.filter((p) => clock < p.start + p.decay * 8);
        flashLevel = level;
    }

    function applyFlashToBackground() {
        // Shared with the hanging tag (tag.js), which lights up too.
        window.SceneLight = window.SceneLight || {};
        window.SceneLight.flash = flashLevel;
        const layer = document.getElementById("bg-layer");
        if (!layer) return;
        const level = flashLevel;
        const filter = level > 0.01 ? `brightness(${(1 + level * 1.9).toFixed(3)}) contrast(${(1 + level * 0.12).toFixed(3)})` : "";
        if (layer.style.filter !== filter) layer.style.filter = filter;
    }

    // ---- Drawing --------------------------------------------------------------

    function drawRain(dt) {
        const wind = rainWind();
        const lit = 1 + flashLevel * 1.8;
        const layers = [
            { max: 0.35, alpha: 0.1, width: 0.7 },
            { max: 0.7, alpha: 0.17, width: 1 },
            { max: 1.01, alpha: 0.26, width: 1.4 },
        ];
        const k = 0.6 + 0.6 * intensity();
        let start = 0;
        for (const layerInfo of layers) {
            ctx.beginPath();
            for (const p of particles) {
                if (p.z < start || p.z >= layerInfo.max) continue;
                p.y += p.speed * dt;
                p.x += p.speed * wind * dt;
                // Gone below the screen, or blown past its downwind side (drops
                // start upwind, off the screen, and drift into view).
                const blownAway = wind < 0 ? p.x < -width * 0.4 : p.x > width * 1.4;
                if (p.y - p.len > height || blownAway) {
                    Object.assign(p, spawn(false), { z: p.z });
                    continue;
                }
                ctx.moveTo(p.x, p.y);
                ctx.lineTo(p.x - p.len * wind, p.y - p.len);
            }
            ctx.strokeStyle = `rgba(185, 200, 215, ${Math.min(1, layerInfo.alpha * k * lit)})`;
            ctx.lineWidth = layerInfo.width * unit();
            ctx.stroke();
            start = layerInfo.max;
        }
    }

    function drawSnow(dt) {
        for (const p of particles) {
            p.y += p.speed * dt;
            p.phase += p.phaseSpeed * dt;
            p.x += 12 * unit() * dt;
            if (p.y > height + 10) {
                Object.assign(p, spawn(false));
                continue;
            }
            const x = p.x + Math.sin(p.phase) * p.sway;
            ctx.globalAlpha = 0.3 + 0.55 * p.z;
            ctx.drawImage(FLAKE, x - p.size, p.y - p.size, p.size * 2, p.size * 2);
        }
        ctx.globalAlpha = 1;
    }

    function drawAsh(dt) {
        ctx.fillStyle = "rgb(120, 112, 104)";
        for (const p of particles) {
            p.y += p.speed * dt;
            p.phase += p.phaseSpeed * dt;
            p.angle += p.spin * dt;
            p.x += 9 * unit() * dt;
            if (p.y > height + 10) {
                Object.assign(p, spawn(false));
                continue;
            }
            const x = p.x + Math.sin(p.phase) * p.sway;
            // Tumbling flake: a thin quad that narrows as it turns edge-on.
            const w = p.size * (0.35 + 0.65 * Math.abs(Math.cos(p.angle)));
            ctx.globalAlpha = 0.25 + 0.5 * p.z;
            ctx.setTransform(1, 0, 0, 1, x, p.y);
            ctx.rotate(p.angle * 0.5);
            ctx.fillRect(-w / 2, -p.size * 0.35, w, p.size * 0.7);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        ctx.globalCompositeOperation = "lighter";
        for (const e of embers) {
            e.life += dt;
            e.phase += dt * 1.3;
            e.y += e.vy * dt;
            e.x += Math.sin(e.phase) * e.sway * dt;
            if (e.life > e.maxLife || e.y < -20) {
                Object.assign(e, spawnEmber(false));
                continue;
            }
            const fadeIn = Math.min(1, e.life / 0.8);
            const fadeOut = Math.min(1, (e.maxLife - e.life) / 2);
            const flicker = 0.65 + 0.35 * Math.sin(e.life * e.flicker);
            ctx.globalAlpha = Math.max(0, 0.85 * fadeIn * fadeOut * flicker);
            ctx.drawImage(EMBER, e.x - e.size, e.y - e.size, e.size * 2, e.size * 2);
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
    }

    function frame(time) {
        rafId = null;
        if (!running) return;
        const dt = Math.min((time - lastTime) / 1000, 0.1);
        lastTime = time;
        clock += dt;

        ctx.clearRect(0, 0, width, height);
        updateLightning();
        applyFlashToBackground();

        if (mode === "rain" || mode === "storm") drawRain(dt);
        else if (mode === "snow") drawSnow(dt);
        else if (mode === "ash") drawAsh(dt);

        if (flashLevel > 0.01) {
            // Light washing over the whole view, on top of the rain.
            ctx.fillStyle = `rgba(205, 218, 240, ${(flashLevel * 0.12).toFixed(3)})`;
            ctx.fillRect(0, 0, width, height);
        }

        rafId = window.WallpaperFrame(frame);
    }

    function update() {
        const s = settings();
        const nextMode = s.activeWeather || "none";
        if (nextMode !== mode) {
            mode = nextMode;
            syncCounts(true);
            if (mode === "storm") scheduleStrike(true);
        } else {
            syncCounts(false);
        }
        if (mode !== "storm") {
            flashLevel = 0;
            applyFlashToBackground();
        }

        const shouldRun = mode !== "none" && !s.paused;
        canvas.style.display = mode === "none" ? "none" : "";
        if (shouldRun && !running) {
            running = true;
            lastTime = performance.now();
            if (rafId === null) rafId = window.WallpaperFrame(frame);
        } else if (!shouldRun && running) {
            running = false;
        }
        if (mode === "none") ctx.clearRect(0, 0, width, height);
    }

    // For testing from the console: __weather.strike()
    window.__weather = {
        strike: function () {
            if (mode === "storm") strike();
        },
    };

    window.addEventListener("resize", resize);
    window.addEventListener("wallpaper:paused", update);
    window.addEventListener("wallpaper:properties", update);
    window.addEventListener("wallpaper:scene", update);

    document.addEventListener("DOMContentLoaded", function () {
        resize();
        update();
    });
})();
