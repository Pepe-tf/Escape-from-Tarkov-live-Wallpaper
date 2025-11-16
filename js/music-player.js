// Music Player for Background Music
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
    "music/Geneburn Comprehend.ogg",
    "music/geneburn — Factory (unreleased Escape from Tarkov Soundtrack).ogg",
    "music/Hostile Illusion.ogg",
    "music/Intermezzo.ogg",
    "music/Left Behind.ogg",
    "music/Prepare for Escape.ogg",
    "music/Rules of Engagement.ogg",
    "music/The Blood We Spill.ogg",
];

let currentTrackIndex = -1;
let shuffledPlaylist = [];

// Shuffle array function
function shuffleArray(array) {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

// Initialize playlist
function initPlaylist() {
    shuffledPlaylist = shuffleArray(musicFiles);
    currentTrackIndex = 0;
    console.log("Playlist initialized with", shuffledPlaylist.length, "tracks");
    if (window.DebugLogger) DebugLogger.log(`Playlist: ${shuffledPlaylist.length} tracks`);
}

// Play next track
function playNextTrack() {
    const audio = document.getElementById("background-music");
    const bottomText = document.getElementById("bottom-left-text");

    if (currentTrackIndex >= shuffledPlaylist.length) {
        // Re-shuffle when playlist ends
        console.log("Playlist finished, reshuffling...");
        initPlaylist();
    }

    const currentTrack = shuffledPlaylist[currentTrackIndex];
    console.log(`Playing track ${currentTrackIndex + 1}/${shuffledPlaylist.length}: ${currentTrack}`);
    if (window.DebugLogger) DebugLogger.log(`Playing: ${currentTrack.replace("music/", "").replace(".ogg", "")}`);

    // Extract song name from path
    const songName = currentTrack.replace("music/", "").replace(".ogg", "");

    // Update bottom text
    if (bottomText) {
        bottomText.textContent = `Now Playing | ${songName}`;
    }

    // Create absolute URL for Wallpaper Engine
    audio.src = currentTrack;
    if (window.DebugLogger) DebugLogger.log(`Source: ${currentTrack}`);

    // For Wallpaper Engine, we need to load first then play
    audio.load();
    audio.play().catch((e) => {
        console.error("Audio play failed:", e);
        if (window.DebugLogger) DebugLogger.error(`Play failed: ${e.message}`);
        // Try playing after a short delay for Wallpaper Engine
        setTimeout(() => {
            audio.play().catch((err) => {
                console.error("Retry play failed:", err);
                if (window.DebugLogger) DebugLogger.error(`Retry failed: ${err.message}`);
            });
        }, 100);
    });
    currentTrackIndex++;
}

// Fade audio volume
function fadeVolume(audio, targetVolume, duration) {
    const startVolume = audio.volume;
    const volumeDiff = targetVolume - startVolume;
    const steps = 50;
    const stepDuration = duration / steps;
    let currentStep = 0;

    const fadeInterval = setInterval(() => {
        currentStep++;
        audio.volume = startVolume + volumeDiff * (currentStep / steps);

        if (currentStep >= steps) {
            audio.volume = targetVolume;
            clearInterval(fadeInterval);
            if (targetVolume === 0) {
                audio.pause();
            }
        }
    }, stepDuration);

    return fadeInterval;
}

// Initialize when page loads
document.addEventListener("DOMContentLoaded", function () {
    console.log("Music player initializing for Wallpaper Engine...");
    if (window.DebugLogger) DebugLogger.log("Music player init...");
    const audio = document.getElementById("background-music");

    if (!audio) {
        console.error("Audio element not found!");
        if (window.DebugLogger) DebugLogger.error("Audio element not found!");
        return;
    }

    // Load saved volume or use default (Wallpaper Engine may not support localStorage)
    let savedVolume;
    try {
        savedVolume = localStorage.getItem("audioVolume");
    } catch (e) {
        savedVolume = null;
    }
    const initialVolume = savedVolume ? parseFloat(savedVolume) : 0.3;
    audio.volume = initialVolume;
    if (window.DebugLogger) DebugLogger.log(`Volume: ${Math.round(initialVolume * 100)}%`);

    // Wallpaper Engine needs autoplay to be set
    audio.autoplay = false;
    audio.preload = "auto";

    initPlaylist();

    // Small delay before first play for Wallpaper Engine
    setTimeout(() => {
        playNextTrack();
    }, 500);

    // Play next track when current one ends with 3 second delay
    audio.addEventListener("ended", function () {
        if (window.DebugLogger) DebugLogger.log("Track ended, waiting 3s...");
        setTimeout(() => {
            playNextTrack();
        }, 3000);
    });

    // Volume controls
    const volumeIcon = document.getElementById("volume-icon");
    const volumeSlider = document.getElementById("volume-slider");
    const volumePercent = document.getElementById("volume-percent");
    let lastVolume = initialVolume;

    // Set initial slider value
    if (volumeSlider) {
        volumeSlider.value = initialVolume * 100;
    }
    if (volumePercent) {
        volumePercent.textContent = Math.round(initialVolume * 100) + "%";
    }

    // Icon click to toggle mute
    if (volumeIcon) {
        volumeIcon.addEventListener("click", function () {
            if (audio.muted) {
                audio.muted = false;
                volumeIcon.classList.remove("muted");
                audio.volume = lastVolume;
                volumeSlider.value = lastVolume * 100;
                if (volumePercent) {
                    volumePercent.textContent = Math.round(lastVolume * 100) + "%";
                }
            } else {
                audio.muted = true;
                volumeIcon.classList.add("muted");
                lastVolume = audio.volume;
            }
        });
    }

    // Slider to adjust volume
    if (volumeSlider) {
        volumeSlider.addEventListener("input", function (e) {
            const volume = e.target.value / 100;
            audio.volume = volume;
            lastVolume = volume;

            // Try to save to localStorage (may not work in Wallpaper Engine)
            try {
                localStorage.setItem("audioVolume", volume);
            } catch (e) {
                // Silent fail for Wallpaper Engine
            }

            if (volumePercent) {
                volumePercent.textContent = Math.round(volume * 100) + "%";
            }

            if (volume === 0) {
                audio.muted = true;
                volumeIcon.classList.add("muted");
            } else {
                audio.muted = false;
                volumeIcon.classList.remove("muted");
            }
        });
    }

    // Wallpaper Engine visibility change detection
    let savedVolumeBeforeFade = audio.volume;
    let fadeInterval = null;

    // Listen for visibility changes (fullscreen apps)
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) {
            // Wallpaper hidden (fullscreen app opened) - fade out
            if (window.DebugLogger) DebugLogger.log("Fading out (app opened)");
            savedVolumeBeforeFade = audio.volume;
            if (fadeInterval) clearInterval(fadeInterval);
            fadeInterval = fadeVolume(audio, 0, 1000); // 1 second fade out
        } else {
            // Wallpaper visible again - fade in
            if (window.DebugLogger) DebugLogger.log("Fading in (app closed)");
            if (audio.paused) {
                audio.play().catch((e) => console.error("Resume play failed:", e));
            }
            if (fadeInterval) clearInterval(fadeInterval);
            fadeInterval = fadeVolume(audio, savedVolumeBeforeFade, 1000); // 1 second fade in
        }
    });

    // Additional Wallpaper Engine specific event
    window.addEventListener("wallpaperPlaybackChanged", function (event) {
        if (event.isPaused) {
            if (window.DebugLogger) DebugLogger.log("WE: Fading out");
            savedVolumeBeforeFade = audio.volume;
            if (fadeInterval) clearInterval(fadeInterval);
            fadeInterval = fadeVolume(audio, 0, 1000);
        } else {
            if (window.DebugLogger) DebugLogger.log("WE: Fading in");
            if (audio.paused) {
                audio.play().catch((e) => console.error("Resume play failed:", e));
            }
            if (fadeInterval) clearInterval(fadeInterval);
            fadeInterval = fadeVolume(audio, savedVolumeBeforeFade, 1000);
        }
    });
});
