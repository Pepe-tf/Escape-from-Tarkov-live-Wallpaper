// Planes passing high over the city every few minutes, seen only as their
// blinking navigation lights: steady red and green wingtips, a red beacon
// and a white tail strobe.
//
// The canvas uses mix-blend-mode: screen (see css/scene.css), so everything
// drawn here only adds light to the background. The timer counts unpaused
// time only, and the animation loop runs only while a plane is in the sky.
(function () {
    "use strict";

    const canvas = document.getElementById("sky-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const RED = [255, 70, 50];
    const GREEN = [90, 255, 120];
    const WHITE = [235, 240, 255];

    let width = 0;
    let height = 0;
    let rafId = null;
    let lastTime = 0;
    let planes = [];
    let untilPlane = 0;

    const rand = (min, max) => min + Math.random() * (max - min);
    const settings = () => window.WallpaperSettings || {};
    const unit = () => Math.max(0.5, height / 1080);
    const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

    // Soft white glow drawn behind each light.
    const GLOW = (function () {
        const c = document.createElement("canvas");
        c.width = c.height = 128;
        const g = c.getContext("2d");
        const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        gradient.addColorStop(0, rgba(WHITE, 1));
        gradient.addColorStop(0.25, rgba(WHITE, 0.45));
        gradient.addColorStop(0.6, rgba(WHITE, 0.12));
        gradient.addColorStop(1, rgba(WHITE, 0));
        g.fillStyle = gradient;
        g.fillRect(0, 0, 128, 128);
        return c;
    })();

    function resize() {
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = width;
        canvas.height = height;
    }

    function launchPlane() {
        const dir = Math.random() < 0.5 ? 1 : -1;
        const u = unit();
        planes.push({
            dir: dir,
            x: dir > 0 ? -60 * u : width + 60 * u,
            y: height * rand(0.06, 0.2),
            climb: rand(-4, 4) * u, // px/s, a slight slope across the screen
            speed: width / rand(40, 58),
            age: 0,
            scale: rand(0.8, 1.25),
        });
        startLoop();
    }

    function drawLight(x, y, rgb, radius, alpha) {
        ctx.globalAlpha = alpha * 0.55;
        const glow = radius * 5;
        ctx.drawImage(GLOW, x - glow, y - glow, glow * 2, glow * 2);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = rgba(rgb, 1);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    function drawPlane(p, dt) {
        p.age += dt;
        p.x += p.dir * p.speed * dt;
        p.y += p.climb * dt;
        const u = unit() * p.scale;
        const span = 9 * u;
        drawLight(p.x - span, p.y + 1 * u, RED, 1.1 * u, 0.75);
        drawLight(p.x + span, p.y + 1 * u, GREEN, 1.1 * u, 0.75);
        if (p.age % 1.1 < 0.14) drawLight(p.x, p.y - 1.2 * u, RED, 1.4 * u, 0.95);
        const strobe = p.age % 1.6;
        if (strobe < 0.05 || (strobe > 0.16 && strobe < 0.21)) {
            drawLight(p.x - p.dir * 7 * u, p.y, WHITE, 1.6 * u, 1);
        }
    }

    function frame(time) {
        rafId = null;
        const dt = Math.min((time - lastTime) / 1000, 0.1);
        lastTime = time;

        ctx.clearRect(0, 0, width, height);
        ctx.globalCompositeOperation = "lighter";
        for (const p of planes) drawPlane(p, dt);
        planes = planes.filter((p) => p.x > -100 && p.x < width + 100);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;

        if (planes.length && !settings().paused) {
            rafId = window.WallpaperFrame(frame);
        } else if (!planes.length) {
            ctx.clearRect(0, 0, width, height);
        }
    }

    function startLoop() {
        if (rafId !== null || settings().paused) return;
        lastTime = performance.now();
        rafId = window.WallpaperFrame(frame);
    }

    function enabled() {
        // Not over your own picture or video: it may not have a sky.
        const scene = settings().scene;
        return settings().skyEvents !== false && !(scene && scene.planes === false);
    }

    // One tick per second of unpaused time drives the timer.
    function tick() {
        if (settings().paused || !enabled()) return;
        untilPlane -= 1;
        if (untilPlane <= 0) {
            untilPlane = rand(180, 420);
            launchPlane();
        }
    }

    function update() {
        canvas.style.display = enabled() ? "" : "none";
        if (!enabled()) {
            planes = [];
            ctx.clearRect(0, 0, width, height);
            return;
        }
        if (!settings().paused && planes.length) startLoop();
    }

    // For testing from the console: __sky.plane()
    window.__sky = { plane: launchPlane };

    window.addEventListener("resize", resize);
    window.addEventListener("wallpaper:paused", update);
    window.addEventListener("wallpaper:properties", update);
    window.addEventListener("wallpaper:scene", update);

    document.addEventListener("DOMContentLoaded", function () {
        resize();
        untilPlane = rand(60, 160);
        update();
        setInterval(tick, 1000);
    });
})();
