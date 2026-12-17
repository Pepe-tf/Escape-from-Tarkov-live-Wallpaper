// Background music player: shuffled EFT soundtrack.
// Volume model: audio.volume = volume (slider) * fade (pause, music on/off,
// start) * mute (speaker icon) * duck (lowered while another app plays sound
// in Wallpaper Engine). Each one is a fader that glides to its target over a
// set time, so the music never cuts in or out.
(function () {
    "use strict";

    const musicFiles = [
        "music/Betrayal.ogg",
        "music/Countdown.ogg",
        "music/Dark Horizon.ogg",
        "music/Denial.ogg",
        "music/Desolated.ogg",
        "music/Echoes.ogg",
        "music/Eclipse.ogg",
        "music/Exfiltration.ogg",
        "music/geneburn - Edge of Darkness (Escape from Tarkov Soundtrack).ogg",
        "music/geneburn - Factory (unreleased Escape from Tarkov Soundtrack).ogg",
        "music/Geneburn Comprehend.ogg",
        "music/Hostile Illusion.ogg",
        "music/Intermezzo.ogg",
        "music/Left Behind.ogg",
        "music/Prepare for Escape.ogg",
        "music/Rules of Engagement.ogg",
        "music/The Blood We Spill.ogg",
    ];

    const TRACK_GAP_MS = 3000;
    const DEFAULT_VOLUME = 0.05;
    // Fraction of user volume while another app plays sound (Spotify, YouTube,
    // a browser, a game...): 0 = fully muted until the other audio stops.
    const DEFAULT_DUCK_VOLUME = 0;
    // Fade times in seconds for a full fade; a fade that starts part way takes
    // part of the time. Fades in are gentler than fades out.
    const FADE_TIMES = {
        mute: { out: 1.2, in: 1.8 }, // speaker icon
        fade: { out: 1.8, in: 3 }, // pause (fullscreen app), music on/off, start
        duck: { out: 1.2, in: 3 }, // another app plays sound
        volume: { out: 0.3, in: 0.3 }, // slider and Wallpaper Engine volume glide
    };
    const TICK_MS = 20;

    // Ducking detection. "sys" is Wallpaper Engine's system spectrum average
    // (0..1), "own" the average linear magnitude of our music from the
    // analyser. Both are amplitudes, so their ratio stays the same whether the
    // music is in a loud or a quiet passage.
    const DUCK_RATIO = 1.9; // sys/own this far over the baseline = another app
    const CLEAR_RATIO = 1.4; // under this, the system sounds like our music alone
    const DUCK_CONFIRM_MS = 1000; // other audio must last this long (skips notification sounds)
    const DUCK_GAP_MS = 250; // short dips (gaps between words) don't restart that count
    const RELEASE_QUIET_MS = 8000; // the other app must be quiet this long before the music returns
    const PROBE_GRACE_MS = 300; // after our fade-out, let the system level settle
    const PROBE_MS = 400; // then listen this long to tell a real app from our own music
    const PROBE_TIMEOUT_MS = 4000; // stop waiting for our own fade-out after this
    const SYS_LOUD = 0.03; // clear sound while our music is silent
    const SYS_QUIET = 0.012; // below this the system is effectively silent
    // Own level that counts as no music. A muted element reads exactly 0;
    // music at full volume averages around 1e-4 and at 1% around 1e-6.
    const OWN_SILENT = 1e-9;
    const LEVEL_SMOOTHING = 0.35; // per-frame smoothing of both levels
    const OWN_SETTLE_MS = 500; // ignore the first moments of a track for the baseline
    const BASELINE_WARMUP_FRAMES = 30; // ~1s of our music before ratio ducking starts
    const MAX_BASELINE_RAISE = 3; // cap on false-alarm corrections
    const RAISE_DECAY_S = 60; // false-alarm corrections fade out over about a minute
    const NO_DATA_MS = 2000; // no audio data for this long: give up and play

    let playlist = [];
    let trackIndex = 0;
    let lastPlayedTrack = null;
    let userVolume = DEFAULT_VOLUME;
    let muted = false;
    let nextTrackTimer = null;

    // --- faders ----------------------------------------------------------
    // A fader's position runs 0..1 along a loudness taper (gain = pos^3, about
    // -18 dB at half way, like a mixing desk fader), eased at both ends. The
    // ear hears the fade as even all the way: a fade in doesn't jump up in
    // its first moments and a fade out doesn't hang at the end. Positions are
    // worked out from the clock, so a slow or throttled timer only makes the
    // steps coarser, never the fade longer.
    const taper = (pos) => pos * pos * pos;
    const untaper = (gain) => Math.cbrt(Math.min(1, Math.max(0, gain)));

    function makeFader(name, gain) {
        const pos = untaper(gain);
        return { name, pos, from: pos, to: pos, start: 0, dur: 0 };
    }

    const faders = {
        volume: makeFader("volume", DEFAULT_VOLUME),
        fade: makeFader("fade", 0), // silent until the first track starts
        mute: makeFader("mute", 1),
        duck: makeFader("duck", 1),
    };

    let onFadersMoved = null; // set once the audio element exists

    // Glide a fader to a gain. Asking again for the target it is already
    // heading to changes nothing, so this is safe to call every frame.
    function fadeTo(fader, gain) {
        const to = untaper(gain);
        if (fader.to === to) return;
        const times = FADE_TIMES[fader.name];
        const seconds = to < fader.pos ? times.out : times.in;
        fader.from = fader.pos;
        fader.to = to;
        fader.start = performance.now();
        fader.dur = seconds * Math.abs(to - fader.pos);
        if (onFadersMoved) onFadersMoved();
    }

    // Set a fader at once, without a fade.
    function jumpTo(fader, gain) {
        fader.pos = fader.from = fader.to = untaper(gain);
        fader.dur = 0;
        if (onFadersMoved) onFadersMoved();
    }

    // Move a fader along its fade; true while it is still moving.
    function stepFader(fader, now) {
        if (fader.pos === fader.to) return false;
        const t = fader.dur > 0 ? Math.min(1, (now - fader.start) / 1000 / fader.dur) : 1;
        if (t >= 1) {
            fader.pos = fader.to;
            return false;
        }
        const eased = t * t * (3 - 2 * t);
        fader.pos = fader.from + (fader.to - fader.from) * eased;
        return true;
    }

    const log = (msg) => window.DebugLogger && window.DebugLogger.log(msg);
    const logError = (msg) => window.DebugLogger && window.DebugLogger.error(msg);

    function shuffleArray(array) {
        const shuffled = [...array];
        for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        return shuffled;
    }

    function buildPlaylist() {
        playlist = shuffleArray(musicFiles);
        // Avoid playing the same track twice in a row across reshuffles.
        if (playlist.length > 1 && playlist[0] === lastPlayedTrack) {
            const swap = 1 + Math.floor(Math.random() * (playlist.length - 1));
            [playlist[0], playlist[swap]] = [playlist[swap], playlist[0]];
        }
        trackIndex = 0;
        log(`Playlist shuffled: ${playlist.length} tracks`);
    }

    function trackDisplayName(path) {
        return path.replace(/^music\//, "").replace(/\.ogg$/, "");
    }

    function duckVolumeSetting() {
        const settings = window.WallpaperSettings || {};
        return typeof settings.duckVolume === "number" ? settings.duckVolume : DEFAULT_DUCK_VOLUME;
    }

    // Register the audio listener right away while the script runs (it is
    // loaded at the end of <body>): Wallpaper Engine can miss a listener that
    // is registered later from a load event. Frames are handed to the ducking
    // logic once it has been set up.
    let audioFrameHandler = null;
    const hasAudioListener = typeof window.wallpaperRegisterAudioListener === "function";
    if (hasAudioListener) {
        window.wallpaperRegisterAudioListener(function (samples) {
            if (audioFrameHandler) audioFrameHandler(samples);
        });
    }

    document.addEventListener("DOMContentLoaded", function () {
        const audio = document.getElementById("background-music");
        const nowPlaying = document.getElementById("now-playing");
        const volumeIcon = document.getElementById("volume-icon");
        const volumeSlider = document.getElementById("volume-slider");
        const volumePercent = document.getElementById("volume-percent");

        if (!audio) {
            logError("Audio element not found");
            return;
        }

        // --- volume handling -------------------------------------------------

        function applyVolume() {
            let gain = 1;
            for (const key in faders) gain *= taper(faders[key].pos);
            audio.volume = Math.min(1, Math.max(0, gain));
        }

        // The ticker runs only while a fader moves. It also pauses the music
        // once a fade out to silence has finished.
        let ticker = null;
        function tick() {
            const now = performance.now();
            let moving = false;
            for (const key in faders) {
                if (stepFader(faders[key], now)) moving = true;
            }
            applyVolume();
            if (faders.fade.to === 0 && faders.fade.pos === 0 && !audio.paused) {
                audio.pause();
                log("Fade out complete, music paused");
            }
            if (!moving && ticker) {
                clearInterval(ticker);
                ticker = null;
            }
        }
        onFadersMoved = function () {
            applyVolume();
            if (!ticker) ticker = setInterval(tick, TICK_MS);
        };

        function store(key, value) {
            try {
                localStorage.setItem(key, value);
            } catch (e) {
                // localStorage may be unavailable in Wallpaper Engine
            }
        }

        function read(key) {
            try {
                return localStorage.getItem(key);
            } catch (e) {
                return null;
            }
        }

        function updateVolumeUi() {
            const percent = Math.round(userVolume * 100);
            if (volumeSlider) volumeSlider.value = percent;
            if (volumePercent) volumePercent.textContent = percent + "%";
            if (volumeIcon) volumeIcon.classList.toggle("muted", muted || userVolume === 0);
        }

        // glide: fade to the new volume (slider, Wallpaper Engine); otherwise
        // set it at once (startup, before any sound).
        let lastAudibleVolume = DEFAULT_VOLUME; // what the speaker icon brings back from 0%
        function setUserVolume(volume, persist, glide) {
            userVolume = Math.min(1, Math.max(0, volume));
            if (userVolume > 0) lastAudibleVolume = userVolume;
            if (glide) fadeTo(faders.volume, userVolume);
            else jumpTo(faders.volume, userVolume);
            updateVolumeUi();
            if (persist) store("audioVolume", String(userVolume));
        }

        function setMuted(on, instant) {
            muted = !!on;
            if (instant) jumpTo(faders.mute, muted ? 0 : 1);
            else fadeTo(faders.mute, muted ? 0 : 1);
            updateVolumeUi();
            store("audioMuted", muted ? "1" : "0");
            log(muted ? "Muted: fading out" : "Unmuted: fading in");
        }

        // A volume set in Wallpaper Engine is applied when it changes, so the
        // on-screen slider keeps its setting across restarts and other
        // property changes, the way the background prefs work in scene.js.
        let weVolumeSeen = parseFloat(read("audioVolumeWeSeen"));
        function applyWallpaperEngineVolume(glide) {
            const volume = (window.WallpaperSettings || {}).musicVolume;
            if (typeof volume !== "number" || volume === weVolumeSeen) return;
            weVolumeSeen = volume;
            store("audioVolumeWeSeen", String(volume));
            setUserVolume(volume, true, glide);
        }

        const savedVolume = parseFloat(read("audioVolume"));
        setUserVolume(Number.isFinite(savedVolume) ? savedVolume : DEFAULT_VOLUME, false, false);
        // Wallpaper Engine may deliver user properties before DOMContentLoaded.
        applyWallpaperEngineVolume(false);
        setMuted(read("audioMuted") === "1", true);

        // --- playback --------------------------------------------------------

        function playCurrentTrack() {
            const settings = window.WallpaperSettings || {};
            if (settings.musicEnabled === false || settings.paused) return;

            if (trackIndex >= playlist.length) buildPlaylist();
            const track = playlist[trackIndex];
            lastPlayedTrack = track;

            const name = trackDisplayName(track);
            if (nowPlaying) nowPlaying.textContent = `Now Playing | ${name}`;
            log(`Playing ${trackIndex + 1}/${playlist.length}: ${name}`);

            // encodeURI keeps spaces/parentheses safe for CEF's file loader.
            audio.src = encodeURI(track);
            audio.load();
            audio.play().catch(function (e) {
                logError(`Play failed: ${e.message}`);
                // Autoplay can be blocked in a plain browser; retry shortly,
                // unless the music was paused or turned off meanwhile.
                setTimeout(function () {
                    if (faders.fade.to === 0) return;
                    audio.play().catch((err) => logError(`Retry failed: ${err.message}`));
                }, 500);
            });
            // The first track fades in from silence; later tracks follow on
            // at full level (this changes nothing then).
            fadeTo(faders.fade, 1);
        }

        // Start or continue the music and fade it in. Called on resume and
        // when the music is turned back on; a fade out still under way turns
        // around from where it is.
        function resumeMusic(reason) {
            if (audio.paused) {
                if (audio.src) {
                    audio.play().catch((e) => logError(`Resume failed: ${e.message}`));
                    if (nowPlaying && lastPlayedTrack) {
                        nowPlaying.textContent = `Now Playing | ${trackDisplayName(lastPlayedTrack)}`;
                    }
                } else {
                    playCurrentTrack();
                }
            }
            if (faders.fade.to !== 1) log(`${reason}: fading in`);
            fadeTo(faders.fade, 1);
        }

        function stopMusic(reason) {
            if (faders.fade.to !== 0) log(`${reason}: fading out`);
            fadeTo(faders.fade, 0); // the ticker pauses the element once silent
        }

        function scheduleNextTrack(delay) {
            if (nextTrackTimer) clearTimeout(nextTrackTimer);
            nextTrackTimer = setTimeout(function () {
                nextTrackTimer = null;
                trackIndex++;
                playCurrentTrack();
            }, delay);
        }

        audio.addEventListener("ended", function () {
            log(`Track ended, next in ${TRACK_GAP_MS / 1000}s`);
            scheduleNextTrack(TRACK_GAP_MS);
        });

        // A broken/missing file must not kill the playlist: skip it.
        audio.addEventListener("error", function () {
            logError(`Could not play "${audio.src}", skipping`);
            scheduleNextTrack(1000);
        });

        buildPlaylist();
        setTimeout(function () {
            if (!audio.src) playCurrentTrack(); // a properties event may have started it already
        }, 500);

        // Introspection hook for debugging (harmless in production).
        window.__musicState = function () {
            const state = { userVolume, muted, volume: audio.volume, paused: audio.paused };
            for (const key in faders) state[key] = { gain: taper(faders[key].pos), target: taper(faders[key].to) };
            return state;
        };

        // --- UI controls -----------------------------------------------------

        if (volumeIcon) {
            volumeIcon.addEventListener("click", function () {
                if (muted || userVolume === 0) {
                    if (userVolume === 0) setUserVolume(lastAudibleVolume, true, true);
                    setMuted(false);
                } else {
                    setMuted(true);
                }
            });
        }

        if (volumeSlider) {
            volumeSlider.addEventListener("input", function (e) {
                if (muted) setMuted(false);
                setUserVolume(e.target.value / 100, true, true);
            });
        }

        // --- Wallpaper Engine pause/resume ------------------------------------

        window.addEventListener("wallpaper:paused", function () {
            const settings = window.WallpaperSettings || {};
            if (settings.paused) {
                stopMusic("Paused");
            } else if (settings.musicEnabled !== false) {
                resumeMusic("Resumed");
            }
        });

        window.addEventListener("wallpaper:properties", function () {
            const settings = window.WallpaperSettings || {};

            applyWallpaperEngineVolume(true);

            if (settings.musicDucking === false) fadeTo(faders.duck, 1);

            if (settings.musicEnabled === false) {
                stopMusic("Music off");
                if (nowPlaying) nowPlaying.textContent = "Music off";
            } else if (!settings.paused) {
                resumeMusic("Music on");
            }
        });

        // --- Ducking: mute the music while another app plays sound ------------
        // Wallpaper Engine feeds us the system audio spectrum, which includes
        // our own music. An analyser on our audio element measures what we
        // contribute, so sys/own stays near a baseline ratio while our music is
        // the only sound; a ratio well above it means another app is playing.
        //
        // Every duck fades the music all the way out first and then listens:
        // with our music silent, anything the system still plays belongs to
        // another app. If the system went quiet together with us, the "other
        // app" was a loud passage of our own music, so we come straight back
        // and allow for it. Otherwise the music stays down until the other app
        // has been quiet for RELEASE_QUIET_MS, long enough to ride out the
        // pauses in a video or podcast, and the baseline is never learned while
        // something else might be playing. The wallpaper also starts this way,
        // listening before the music fades in, so a video that is already
        // playing is caught too. Only active inside Wallpaper Engine.
        (function setupDucking() {
            if (!hasAudioListener) return;

            let analyser = null;
            let bins = null;
            try {
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const source = audioCtx.createMediaElementSource(audio);
                analyser = audioCtx.createAnalyser();
                analyser.fftSize = 128;
                // Unsmoothed, so the level drops to zero the moment we fade out;
                // the listener smooths both levels the same way instead.
                analyser.smoothingTimeConstant = 0;
                source.connect(analyser);
                analyser.connect(audioCtx.destination);
                bins = new Float32Array(analyser.frequencyBinCount);
                const keepAlive = function () {
                    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
                };
                audioCtx.onstatechange = keepAlive;
                setInterval(keepAlive, 2000);
                keepAlive();
            } catch (e) {
                analyser = null;
                logError(`Audio analyser unavailable: ${e.message}`);
            }

            if (!analyser) {
                // Without a measure of our own music every sound would look
                // like another app, so ducking stays off.
                logError("Ducking disabled: no audio analyser");
                return;
            }

            let baseline = 0; // sys/own ratio while our music plays alone
            let baselineFrames = 0;
            let raise = 1; // false-alarm correction on top of the baseline, decays to 1
            let sysLevel = 0; // smoothed levels
            let ownLevel = 0;
            let ownSince = 0; // when our music last became audible
            let loudSince = 0; // when the other audio started (not ducked yet)
            let lastLoudAt = 0;
            let peakRatio = 0;
            let excessEndedEarly = false; // the extra sound stopped before our fade-out finished
            // idle: music up. waiting: fading out. probing: listening with our
            // music silent. confirmed: another app is playing.
            // Start out muted and listening, so a video that is already
            // playing when the wallpaper loads is caught before the music
            // fades in.
            let phase = "waiting";
            let phaseSince = performance.now();
            let probeLoudFrames = 0;
            let duckedByRatio = false;
            let triggerRatio = 0;
            let quietSince = 0;
            let lastFrame = 0;
            let lastDataAt = phaseSince; // for the no-data fail-safe
            let startingUp = true;
            if ((window.WallpaperSettings || {}).musicDucking !== false) {
                jumpTo(faders.duck, 0);
            } else {
                phase = "idle";
            }

            const isWarm = () => baselineFrames >= BASELINE_WARMUP_FRAMES;

            function learnBaseline(ratio) {
                if (!isWarm()) {
                    baselineFrames++;
                    baseline += (ratio - baseline) / baselineFrames;
                } else if (ratio < baseline * raise * CLEAR_RATIO) {
                    // Only frames that sound like our music alone, so another
                    // app's audio can't drag the baseline up. Readings far
                    // below it (timing jitter at track starts) count less.
                    const rate = ratio > baseline / CLEAR_RATIO ? 0.005 : 0.0005;
                    baseline += (ratio - baseline) * rate;
                }
            }

            function setPhase(next, now) {
                phase = next;
                phaseSince = now;
                probeLoudFrames = 0;
                loudSince = 0;
                quietSince = 0;
            }

            function duck(now, byRatio, ratio) {
                // Always fade all the way out first so we can hear what else
                // is playing; a non-zero "lowered" level is applied once the
                // other app is confirmed.
                fadeTo(faders.duck, 0);
                duckedByRatio = byRatio;
                triggerRatio = ratio;
                excessEndedEarly = false;
                setPhase("waiting", now);
                log("Other audio detected: fading music out");
            }

            function unduck(now, message) {
                fadeTo(faders.duck, 1);
                setPhase("idle", now);
                log(message);
            }

            // Fail open: if Wallpaper Engine stops sending audio data (audio
            // recording turned off, device change), never leave the music
            // stuck muted.
            setInterval(function () {
                const settings = window.WallpaperSettings || {};
                if (phase === "idle" || settings.paused) return;
                const now = performance.now();
                if (now - lastDataAt > NO_DATA_MS) {
                    startingUp = false;
                    unduck(now, "No audio data from Wallpaper Engine: music on");
                }
            }, 500);
            // Data may pause along with the wallpaper; give it time to resume.
            window.addEventListener("wallpaper:paused", function () {
                lastDataAt = performance.now();
            });

            audioFrameHandler = function (samples) {
                const settings = window.WallpaperSettings || {};
                const now = performance.now();
                const dt = lastFrame ? Math.min(1, (now - lastFrame) / 1000) : 0;
                lastFrame = now;
                lastDataAt = now;
                raise = 1 + (raise - 1) * Math.exp(-dt / RAISE_DECAY_S);

                if (settings.musicDucking === false) {
                    fadeTo(faders.duck, 1);
                    if (phase !== "idle") setPhase("idle", now);
                    return;
                }
                if (settings.musicEnabled === false || settings.paused) {
                    // Nothing of ours is playing: keep the current state and
                    // restart any half-finished timing once we resume.
                    loudSince = 0;
                    quietSince = 0;
                    if (phase === "waiting" || phase === "probing") setPhase("waiting", now);
                    return;
                }

                let sysRaw = 0;
                for (let i = 0; i < samples.length; i++) sysRaw += samples[i];
                sysRaw /= samples.length || 1;

                // dB per bin -> linear magnitude, averaged (-Infinity = silence).
                analyser.getFloatFrequencyData(bins);
                let ownRaw = 0;
                for (let i = 0; i < bins.length; i++) {
                    if (bins[i] > -200) ownRaw += Math.pow(10, bins[i] / 20);
                }
                ownRaw /= bins.length;

                sysLevel += (sysRaw - sysLevel) * LEVEL_SMOOTHING;
                ownLevel += (ownRaw - ownLevel) * LEVEL_SMOOTHING;
                // Silence is judged on the raw reading, so it is instant.
                const ownSilent = ownRaw <= OWN_SILENT;
                if (ownSilent) {
                    ownSince = 0;
                    ownLevel = 0;
                } else if (!ownSince) {
                    ownSince = now;
                }
                const sys = sysLevel;
                const ratio = ownSilent || ownLevel <= OWN_SILENT ? 0 : sys / ownLevel;

                window.__duckDebug = { sys, own: ownLevel, ratio, baseline, raise, phase, duckTarget: taper(faders.duck.to) };

                if (phase === "idle") {
                    let otherApp;
                    if (ownSilent) {
                        // Our music is silent (track gap, not started yet,
                        // volume at zero): any clear sound is another app.
                        otherApp = sys > SYS_LOUD;
                    } else if (now - ownSince >= OWN_SETTLE_MS) {
                        learnBaseline(ratio);
                        otherApp = isWarm() && sys > SYS_QUIET && ratio > baseline * raise * DUCK_RATIO;
                    } else {
                        otherApp = false; // a track just started; levels still settling
                    }
                    if (otherApp) {
                        if (!loudSince) {
                            loudSince = now;
                            peakRatio = 0;
                        }
                        lastLoudAt = now;
                        peakRatio = Math.max(peakRatio, ratio);
                        if (now - loudSince >= DUCK_CONFIRM_MS) duck(now, peakRatio > 0, peakRatio);
                    } else if (loudSince && now - lastLoudAt > DUCK_GAP_MS) {
                        loudSince = 0;
                    }
                    return;
                }

                if (phase === "waiting") {
                    // Our own music keeps its share of the system level all
                    // the way down; a separate sound that stops while we are
                    // still audible was something else, just brief.
                    if (!ownSilent && duckedByRatio && ratio < baseline * raise * CLEAR_RATIO) {
                        excessEndedEarly = true;
                    }
                    if (ownSilent) setPhase("probing", now);
                    else if (now - phaseSince > PROBE_TIMEOUT_MS) setPhase("confirmed", now);
                    return;
                }

                if (phase === "probing") {
                    const listened = now - phaseSince - PROBE_GRACE_MS;
                    if (listened < 0) return;
                    if (sys >= SYS_QUIET) probeLoudFrames++;
                    if (probeLoudFrames >= 2) {
                        setPhase("confirmed", now);
                        startingUp = false;
                        log("Other app playing: music waits until it has been quiet for a while");
                    } else if (listened >= PROBE_MS) {
                        if (startingUp) {
                            startingUp = false;
                            unduck(now, "Nothing else playing: music on");
                        } else if (duckedByRatio && !excessEndedEarly) {
                            // The system went quiet together with our music,
                            // so the trigger was a loud passage of our own:
                            // come back now and raise the bar for a while.
                            if (baseline > 0) {
                                const needed = (triggerRatio * 1.15) / (DUCK_RATIO * baseline);
                                raise = Math.min(MAX_BASELINE_RAISE, Math.max(raise, needed));
                            }
                            unduck(now, "False alarm (it was our own music): music back");
                        } else {
                            unduck(now, "Other sound was brief: music back");
                        }
                    }
                    return;
                }

                // Confirmed: another app is playing. Stay muted, or lowered if
                // that is set and the baseline is known (needed to judge the
                // system while our music is still audible).
                fadeTo(faders.duck, isWarm() ? duckVolumeSetting() : 0);
                const otherQuiet = ownSilent ? sys < SYS_QUIET : ratio < baseline * raise * CLEAR_RATIO;
                if (otherQuiet) {
                    if (!quietSince) quietSince = now;
                    if (now - quietSince >= RELEASE_QUIET_MS) unduck(now, "Other audio stopped: music back");
                } else {
                    quietSince = 0;
                }
            };

            log("Audio ducking active");
        })();
    });
})();
