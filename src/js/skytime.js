/*
 * Time from the sky (/api/lunar, /api/eclipses; the user, 2026-12-28): the lunar plan, the pairs worth a distance now
 * at the origin put into it and taken out as Time > Lunar plan does; and the eclipses of Jupiter's moons, as Time >
 * Jupiter's moons lists them, each with the moons either side of the planet.
 */

const NaviSkyTime = (function () {
    // A map's places, east to west, four either side: a moon, the one eclipsed, or none, a blank
    function moons(places) {
        return places.split("").map(function (c) { return c === "X" ? "◉" : c === "." ? "•" : " "; }).join(" ");
    }

    function Model() {
        const self = this;
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.lunar = ko.observable(null);
        self.eclipses = ko.observableArray([]);
        self.eclipseDate = ko.observable("");

        self.pairs = ko.pureComputed(function () {
            const lunar = self.lunar();
            return lunar ? lunar.pairs : [];
        });

        self.planned = ko.pureComputed(function () {
            const lunar = self.lunar();
            return lunar && lunar.plan.exists ? lunar.plan.pairs : [];
        });

        self.planText = ko.pureComputed(function () {
            const lunar = self.lunar();

            if (!lunar) {
                return "";
            }

            const plan = lunar.plan;
            return plan.exists ? "The plan: " + plan.date + " " + plan.time.slice(0, 5) + " UTC at " +
                NaviWaypoints.position(plan.latitude, plan.longitude) : "No lunar plan";
        });

        self.nowText = ko.pureComputed(function () {
            const lunar = self.lunar();
            return lunar ? lunar.date + " " + lunar.time.slice(0, 5) + " UTC at the origin, " +
                NaviWaypoints.position(lunar.latitude, lunar.longitude) : "";
        });

        self.eclipseRows = ko.pureComputed(function () {
            return self.eclipses().map(function (e) {
                return {
                    when: e.date + " " + e.time, moon: e.moon, what: e.reappears ? "comes back" : "goes out",
                    map: moons(e.east) + "  ♃  " + moons(e.west), julianDate: e.julianDate
                };
            });
        });

        function failed(problem) {
            self.status(problem.message);
        }

        function done() {
            self.busy(false);
        }

        self.loadLunar = function () {
            self.busy(true);
            NaviWaypoints.readJson("/api/lunar").then(function (lunar) {
                self.lunar(lunar);
                self.status(lunar.why);
            }).catch(function (problem) {
                self.lunar(null);
                failed(problem);
            }).then(done);
        };

        self.toggle = function (pair) {
            self.busy(true);
            NaviWaypoints.post("/api/lunar", "do=" + (pair.planned ? "remove" : "add") + "&body=" + pair.body)
                .then(function (lunar) {
                    self.lunar(lunar);
                    self.status(pair.name + (pair.planned ? " taken out of the plan" : " put in the plan"));
                }).catch(failed).then(done);
        };

        function readEclipses(query) {
            self.busy(true);
            NaviWaypoints.readJson("/api/eclipses?count=20" + query).then(function (list) {
                if (list.length) {
                    self.eclipses(list);
                }

                self.status(list.length ? "" : "No eclipses known there");
            }).catch(failed).then(done);
        }

        self.loadEclipses = function () {
            readEclipses(self.eclipseDate() ? "&date=" + self.eclipseDate() : "");
        };

        self.earlier = function () {
            const list = self.eclipses();

            if (list.length) {
                readEclipses("&before=" + list[0].julianDate);
            }
        };

        self.later = function () {
            const list = self.eclipses();

            if (list.length) {
                readEclipses("&after=" + list[list.length - 1].julianDate);
            }
        };

        self.load = function () {
            self.loadLunar();
            readEclipses("");
        };
    }

    return { Model: Model };
})();
