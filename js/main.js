// Clock and date display.
(function () {
    "use strict";

    const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const MONTHS = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];

    const pad = (n) => String(n).padStart(2, "0");

    function updateDateTime() {
        const settings = window.WallpaperSettings || {};
        const now = new Date();

        let hours = now.getHours();
        let suffix = "";
        if (settings.use24hClock === false) {
            suffix = hours >= 12 ? " PM" : " AM";
            hours = hours % 12 || 12;
        }

        let timeString = `${pad(hours)}:${pad(now.getMinutes())}`;
        if (settings.showSeconds !== false) {
            timeString += `:${pad(now.getSeconds())}`;
        }
        timeString += suffix;

        let dateString;
        switch (settings.dateFormat) {
            case "short":
                dateString = `${DAYS[now.getDay()].slice(0, 3)}, ${pad(now.getDate())} ${MONTHS[now.getMonth()].slice(0, 3)} ${now.getFullYear()}`;
                break;
            case "numeric":
                dateString = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
                break;
            case "off":
                dateString = "";
                break;
            default:
                dateString = `${DAYS[now.getDay()]}, ${pad(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
        }

        const timeElement = document.getElementById("current-time");
        if (timeElement && timeElement.textContent !== timeString) {
            timeElement.textContent = timeString;
        }

        const dateElement = document.getElementById("current-date");
        if (dateElement && dateElement.textContent !== dateString) {
            dateElement.textContent = dateString;
        }
    }

    document.addEventListener("DOMContentLoaded", function () {
        updateDateTime();
        // 250ms keeps the displayed second accurate without drifting;
        // DOM is only touched when the text actually changes.
        setInterval(updateDateTime, 250);
        window.addEventListener("wallpaper:properties", updateDateTime);
    });
})();
