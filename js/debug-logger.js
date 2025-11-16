// Debug Logger for Wallpaper Engine debugging
const DebugLogger = {
    logs: [],
    maxLogs: 10,
    logId: 0,

    log: function (message) {
        const timestamp = new Date().toLocaleTimeString();
        const id = this.logId++;
        const logEntry = {
            id: id,
            text: `[${timestamp}] ${message}`,
            timestamp: Date.now(),
        };

        console.log(logEntry.text);
        this.logs.push(logEntry);

        // Keep only last maxLogs entries
        if (this.logs.length > this.maxLogs) {
            this.logs.shift();
        }

        this.updateDisplay();

        // Auto-fade after 10 seconds
        setTimeout(() => {
            this.fadeOutLog(id);
        }, 10000);
    },

    error: function (message) {
        this.log("ERROR: " + message);
    },

    fadeOutLog: function (logId) {
        const logIndex = this.logs.findIndex((log) => log.id === logId);
        if (logIndex !== -1) {
            this.logs.splice(logIndex, 1);
            this.updateDisplay();
        }
    },

    updateDisplay: function () {
        const debugElement = document.getElementById("debug-log");
        if (debugElement) {
            debugElement.innerHTML = this.logs
                .map((log) => {
                    const age = Date.now() - log.timestamp;
                    const opacity = age > 8000 ? Math.max(0, 1 - (age - 8000) / 2000) : 1;
                    return `<div style="opacity: ${opacity}; transition: opacity 0.5s;">${log.text}</div>`;
                })
                .join("");
        }
    },

    clear: function () {
        this.logs = [];
        this.updateDisplay();
    },
};

// Update opacities every 100ms for smooth fade
setInterval(() => {
    if (DebugLogger.logs.length > 0) {
        DebugLogger.updateDisplay();
    }
}, 100);

// Make it globally available
window.DebugLogger = DebugLogger;
