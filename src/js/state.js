/*
 * The device's state (/api/state; the user, 2026-12-27): now, the passage's values, the settings and the own variation,
 * seen and set. Each change is made by the device, with its own ranges, and answered with every value as it then is.
 */

const NaviState = (function () {
    function post(query) {
        return fetch("/api/state?" + query, { method: "POST" }).then(function (response) {
            if (!response.ok) {
                return response.text().then(function (text) { throw new Error(text || response.status); });
            }
            return response.json();
        });
    }

    function number(text) {
        const value = Number(String(text).trim().replace(",", "."));
        return String(text).trim() !== "" && isFinite(value) ? value : NaN;
    }

    // A sextant reading as typed: "359 58.5", "359°58.5'", "0 1.5" or "359.975"; degrees, NaN if not one
    function reading(text) {
        const parts = String(text).replace(/[°'′]/g, " ").trim().split(/\s+/);

        if (parts.length === 1) {
            return number(parts[0]);
        }

        const degrees = number(parts[0]);
        const minutes = number(parts[1]);
        return parts.length === 2 && minutes >= 0 && minutes < 60 ? degrees + minutes / 60 : NaN;
    }

    function provenanceWord(provenance) {
        return provenance === "set" ? "set" : provenance === "calculated" ? "calculated" : "";
    }

    // The index correction, minutes of arc, as the device describes it
    function indexText(minutes) {
        const size = Math.abs(minutes);

        if (size < 0.05) {
            return "No index error";
        }

        return "Reads " + size.toFixed(1) + "′ " + (minutes < 0 ? "high, taken off" : "low, added to") +
            " every reading";
    }

    function Model() {
        const self = this;
        self.state = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");

        self.date = ko.observable("");
        self.time = ko.observable("");
        self.typed = {
            course: ko.observable(""), speed: ko.observable(""), distance: ko.observable(""),
            duration: ko.observable(""), heightOfEye: ko.observable(""), shapeRatio: ko.observable(""),
            index: ko.observable("")
        };
        self.planView = ko.observable("");
        self.night = ko.observable(false);
        self.headings = ko.observable("");
        self.own = {
            variation: ko.observable(""), year: ko.observable(""), change: ko.observable(""),
            latitude: ko.observable(""), longitude: ko.observable(""), radius: ko.observable("")
        };

        // Each passage value: its name, unit, value as it is and whether it can be cleared
        self.passage = ko.pureComputed(function () {
            const state = self.state();

            if (!state) {
                return [];
            }

            const letter = state.course.letter;
            function row(key, title, unit, digits) {
                const value = state[key];
                const set = value.provenance !== "none";
                return {
                    key: key, title: title, unit: unit,
                    shown: set ? (key === "course" ? value.text : value.value.toFixed(digits) + " " + unit) : "Not set",
                    provenance: provenanceWord(value.provenance), set: set
                };
            }

            return [row("course", "Course" + (letter ? ", °" + letter : ", °"), "°", 1),
                row("speed", "Speed, kn", "kn", 1), row("distance", "Distance, nm", "nm", 1),
                row("duration", "Duration, h", "h", 2)];
        });

        self.vitals = ko.observable(null);

        // The device's vitals, as Device > Maintenance > Vitals shows them, with the heap, the time on and the signal
        self.vitalsRows = ko.pureComputed(function () {
            const v = self.vitals();

            if (!v) {
                return [];
            }

            const up = Math.floor(v.uptime / 60);
            return [
                ["Battery", v.batteryMillivolts < 0 ? "Not measured yet" :
                    (v.batteryMillivolts / 1000).toFixed(2) + " V, " + v.batteryLevel + "%"],
                ["Flash free", (v.flashFree / 1e6).toFixed(2) + " of " + (v.flashTotal / 1e6).toFixed(2) + " MB"],
                ["Card free", v.card ? (v.cardFree / 1e9).toFixed(2) + " of " + (v.cardTotal / 1e9).toFixed(2) + " GB" :
                    "No card"],
                ["Planets, flash", v.flashYears], ["Planets, card", v.cardYears],
                ["Memory free", (v.heapFree / 1024).toFixed(1) + " KB, largest block " +
                    (v.heapLargest / 1024).toFixed(1) + " KB"],
                ["On for", Math.floor(up / 60) + " h " + String(up % 60).padStart(2, "0") + " min"],
                ["WiFi signal", v.signal + " dBm"]
            ];
        });

        self.indexShown = ko.pureComputed(function () {
            return self.state() ? indexText(self.state().indexCorrection) : "";
        });

        self.ownShown = ko.pureComputed(function () {
            const state = self.state();

            if (!state) {
                return "";
            }

            const own = state.variation.own;
            return own.set ? own.variation.toFixed(1) + "° " + (own.variation >= 0 ? "E" : "W") + " in " + own.year +
                ", " + own.change.toFixed(1) + "′ a year, within " + own.radius.toFixed(1) + " nm of " +
                own.latitude.toFixed(4) + ", " + own.longitude.toFixed(4) : "Automatic: the model's";
        });

        function show(state) {
            self.state(state);
            self.date(state.now.set ? state.now.date : "");
            self.time(state.now.set ? state.now.time : "");
            self.planView(state.planView);
            self.night(state.night);
            self.headings(state.headings);
            Object.keys(self.typed).forEach(function (key) { self.typed[key](""); });

            const own = state.variation.own;
            self.own.variation(own.set ? String(own.variation) : "");
            self.own.year(own.set ? String(own.year) : state.now.set ? state.now.date.slice(0, 4) : "");
            self.own.change(own.set ? String(own.change) : "0");
            self.own.latitude(own.set ? String(own.latitude) : state.origin.set ? String(state.origin.latitude) : "");
            self.own.longitude(own.set ? String(own.longitude) : state.origin.set ? String(state.origin.longitude) : "");
            self.own.radius(own.set ? String(own.radius) : "5");
        }

        function change(query, done) {
            self.busy(true);
            self.status("");
            return post(query).then(function (state) {
                show(state);
                self.status(done);
            }).catch(function (problem) {
                self.status(problem.message);
            }).then(function () {
                self.busy(false);
            });
        }

        self.load = function () {
            self.busy(true);
            fetch("/api/state").then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function (state) {
                show(state);
                self.status("");
                return fetch("/api/vitals").then(function (response) {
                    return response.ok ? response.json() : null;
                }).then(function (vitals) {
                    self.vitals(vitals);
                });
            }).catch(function (problem) {
                self.status("Could not be read: " + problem.message);
            }).then(function () {
                self.busy(false);
            });
        };

        self.setNow = function () {
            change("set=now&date=" + encodeURIComponent(self.date()) + "&time=" + encodeURIComponent(self.time()),
                "Now set");
        };

        // A value typed, by its key
        self.setValue = function (key) {
            return function () {
                const value = number(self.typed[key]());

                if (isNaN(value)) {
                    self.status("Not a number");
                    return;
                }

                change("set=" + key + "&value=" + value, "Set");
            };
        };

        self.clear = function (key, title) {
            return function () {
                if (window.confirm("Clear " + title + "?")) {
                    change("clear=" + key, "Cleared");
                }
            };
        };

        self.setIndex = function () {
            const degrees = reading(self.typed.index());

            if (isNaN(degrees)) {
                self.status("A reading as 359 58.5 or 0 1.5: degrees and minutes");
                return;
            }

            change("set=index&reading=" + (degrees < 0 ? degrees + 360 : degrees), "Index error set");
        };

        self.choose = function (name, value) {
            change("set=" + name + "&value=" + value, "Set");
            return true;
        };

        self.choosePlanView = function (model, event) {
            return self.choose("planView", event.target.value);
        };

        self.chooseHeadings = function (model, event) {
            return self.choose("headings", event.target.value);
        };

        self.chooseNight = function (model, event) {
            return self.choose("night", event.target.checked ? "1" : "0");
        };

        self.setOwn = function () {
            const names = ["variation", "year", "change", "latitude", "longitude", "radius"];
            const values = names.map(function (name) { return number(self.own[name]()); });

            if (values.some(isNaN)) {
                self.status("Every field of the own variation, as numbers");
                return;
            }

            change("set=variation&" + names.map(function (name, n) { return name + "=" + values[n]; }).join("&"),
                "Own variation set");
        };

        self.automatic = function () {
            if (window.confirm("Variation automatic, the model's, everywhere?")) {
                change("clear=variation", "Variation automatic");
            }
        };
    }

    return { Model: Model, reading: reading };
})();
