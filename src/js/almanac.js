/*
 * The almanac (/api/day, /api/almanac; the user, 2026-12-28): the day at the origin, as Time > Day has it, its events
 * and its light, each event's time to set now and plan the sights at; and a body's GHA, declination and right
 * ascension now, with where it stands from the origin, or on each hour of a date to work a sight by hand.
 */

const NaviAlmanac = (function () {
    // Degrees as the sextant and the almanac write them: 23°26.4′
    function dm(degrees) {
        const size = Math.abs(degrees);
        let whole = Math.floor(size);
        let minutes = Math.round((size - whole) * 600) / 10;

        if (minutes >= 60) {
            whole += 1;
            minutes -= 60;
        }

        return (degrees < 0 ? "−" : "") + whole + "°" + minutes.toFixed(1).padStart(4, "0") + "′";
    }

    const LIGHT_TITLES = {
        night: "Night", astronomical: "Astronomical twilight", nautical: "Nautical twilight",
        civil: "Civil twilight", day: "Day"
    };

    // The events, in the order of a day, with what each tells
    const EVENTS = [
        ["astronomicalDawn", "Astronomical twilight begins", "light"],
        ["nauticalDawn", "Nautical twilight begins", "light"],
        ["civilDawn", "Civil twilight begins", "light"],
        ["sunrise", "Sunrise", "azimuth"],
        ["noon", "Noon", "altitude"],
        ["sunset", "Sunset", "azimuth"],
        ["civilDusk", "Civil twilight ends", "light"],
        ["nauticalDusk", "Nautical twilight ends", "light"],
        ["astronomicalDusk", "Astronomical twilight ends", "light"],
        ["moonrise", "Moonrise", "azimuth"],
        ["moonNoon", "Moon's meridian passage", "altitude"],
        ["moonset", "Moonset", "azimuth"]
    ];

    function addDays(date, days) {
        const d = new Date(date + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function Model() {
        const self = this;
        self.busy = ko.observable(false);
        self.status = ko.observable("");

        self.day = ko.observable(null);
        self.dayDate = ko.observable("");

        self.bodies = ko.observableArray([]);
        self.body = ko.observable(null);
        self.bodyDate = ko.observable("");
        self.almanac = ko.observable(null);
        // The hours of a date shown, or the body now
        self.hourly = ko.observable(false);

        // Each event of the day: its time, UTC, a date beside it where it falls on another, and what it tells
        self.events = ko.pureComputed(function () {
            const day = self.day();

            if (!day) {
                return [];
            }

            return EVENTS.map(function (e) {
                const event = day.events[e[0]];
                const found = event.state === "found";
                let detail = "";

                if (found && e[2] === "azimuth") {
                    detail = "Azimuth " + String(Math.round(event.azimuth) % 360).padStart(3, "0") + "°";
                } else if (found && e[2] === "altitude") {
                    detail = event.altitude === null ? "Below the horizon" :
                        "Sextant altitude " + dm(event.altitude) + ", eye " + day.heightOfEye.toFixed(1) + " m";
                }

                return {
                    key: e[0], title: e[1], found: found, date: event.date, time: found ? event.time.slice(0, 5) +
                        (event.date !== day.date ? " (" + event.date + ")" : "") :
                        event.state === "above" ? "Above all day" : event.state === "below" ? "Below all day" :
                        "None this day",
                    detail: detail, clock: event.time
                };
            });
        });

        self.moonText = ko.pureComputed(function () {
            const day = self.day();
            return day ? "Moon " + Math.round(day.moonLit * 100) + "% lit, " + (day.moonWaxing ? "waxing" : "waning") : "";
        });

        // The day's light as stretches of the line, each its share of the day; the events marked over it
        self.lightBands = ko.pureComputed(function () {
            const day = self.day();

            if (!day) {
                return [];
            }

            const span = day.end - day.start;
            const states = day.timeline.filter(function (t) { return t.what === "light" || t.what === "midnight"; });
            const bands = [];

            states.forEach(function (t, n) {
                const next = n + 1 < states.length ? states[n + 1].julianDate : day.end;
                const width = (next - t.julianDate) / span * 100;

                if (width > 0) {
                    bands.push({ light: t.light, width: width.toFixed(3) + "%", title: LIGHT_TITLES[t.light] +
                        " from " + t.time.slice(0, 5) });
                }
            });

            return bands;
        });

        self.lightMarks = ko.pureComputed(function () {
            const day = self.day();

            if (!day) {
                return [];
            }

            const span = day.end - day.start;
            const names = { sunrise: "Sunrise", noon: "Noon", sunset: "Sunset", moonrise: "Moonrise",
                moonNoon: "Moon passage", moonset: "Moonset" };
            return day.timeline.filter(function (t) { return names[t.what]; }).map(function (t) {
                return { left: ((t.julianDate - day.start) / span * 100).toFixed(3) + "%",
                    moon: t.what.indexOf("moon") === 0, title: names[t.what] + " " + t.time.slice(0, 5) };
            });
        });

        self.hours = ko.pureComputed(function () {
            const almanac = self.almanac();
            return almanac ? almanac.hours : [];
        });

        self.where = ko.pureComputed(function () {
            const a = self.almanac();

            if (!a) {
                return "";
            }

            if (!a.placed) {
                return "No origin set";
            }

            return a.observable ? "Azimuth " + a.azimuth.toFixed(1) + "°, sextant altitude " + dm(a.sextantAltitude) +
                ", eye " + a.heightOfEye.toFixed(1) + " m" : "Below the horizon at the origin";
        });

        function failed(problem) {
            self.status(problem.message);
        }

        function done() {
            self.busy(false);
        }

        function readDay(query) {
            self.busy(true);
            return NaviWaypoints.readJson("/api/day" + query).then(function (day) {
                self.day(day);
                self.dayDate(day.date);
                self.status("");
            }).catch(failed).then(done);
        }

        self.load = function () {
            readDay("");

            if (!self.bodies().length) {
                NaviWaypoints.readJson("/api/bodies").then(function (bodies) {
                    self.bodies(bodies);

                    if (self.body() === null && bodies.length) {
                        self.body(bodies[0].body);
                    }
                }).catch(failed);
            }
        };

        self.showDay = function () {
            readDay(self.dayDate() ? "?date=" + self.dayDate() : "");
        };

        self.stepDay = function (days) {
            return function () {
                if (self.day()) {
                    readDay("?date=" + addDays(self.day().date, days));
                }
            };
        };

        // Now set to an event's time, to the minute, and the sights planned then at the origin, as 1 on the device's
        // day does
        self.planAt = function (event) {
            const minute = event.clock.slice(0, 5);
            self.busy(true);
            NaviWaypoints.post("/api/state", "set=now&date=" + event.date + "&time=" + encodeURIComponent(minute + ":00"))
                .then(function () {
                    return NaviWaypoints.post("/api/plan", "do=new&when=now");
                }).then(function () {
                    self.status("Now " + event.date + " " + minute + " UTC, the plan made for then at the origin: see Plan");
                }).catch(failed).then(done);
        };

        function showBody(query, hourly) {
            self.busy(true);
            NaviWaypoints.readJson("/api/almanac?body=" + self.body() + query).then(function (almanac) {
                self.almanac(almanac);
                self.hourly(hourly);
                self.status("");
            }).catch(failed).then(done);
        }

        // The body at the device's time, from the origin, as Almanac > a body on the device
        self.showNow = function () {
            showBody("", false);
        };

        // Its GHA and declination on each hour of the date, or of today by the device's time
        self.showHours = function () {
            showBody(self.bodyDate() ? "&date=" + self.bodyDate() + "&time=00:00:00" : "", true);
        };
    }

    return { Model: Model, dm: dm };
})();
