function updateDateTime() {
                const now = new Date();

                // Update time
                const hours24 = now.getHours();
                const hours = String(hours24).padStart(2, "0");
                const minutes = String(now.getMinutes()).padStart(2, "0");
                const seconds = String(now.getSeconds()).padStart(2, "0");
                const ampm = hours24 >= 12 ? "PM" : "AM";
                const timeString = `${hours}:${minutes} - ${ampm}`;

                const timeElement = document.getElementById("current-time");
                if (timeElement) {
                    timeElement.textContent = timeString;
                }

                // Update date
                const day = String(now.getDate()).padStart(2, "0");
                const daysOfWeek = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                const dayName = daysOfWeek[now.getDay()];
                const year = now.getFullYear();
                const dateString = `${day} ${dayName} ${year}`;

                const dateElement = document.getElementById("current-day");
                if (dateElement) {
                    dateElement.textContent = dateString;
                }
            }

            // Update date and time immediately when page loads
            updateDateTime();

            // Update date and time every second
            setInterval(updateDateTime, 1000);