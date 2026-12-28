/*
 * The passage's calculations (/api/calculate; the user, 2026-12-28): the rhumb line's course and distance from the
 * origin to the destination, the destination from the origin, the course and the distance, the course offset, and the
 * great circle with its rhumb legs. The device calculates and keeps what its own page keeps; the origin, the
 * destination and the passage are shown as they then are (/api/places, /api/state).
 */

const NaviCalculate = (function () {
    function hours(value) {
        const minutes = Math.round(value * 60);
        return Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
    }

    function Model() {
        const self = this;
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.places = ko.observable(null);
        self.state = ko.observable(null);
        self.offsetNm = ko.observable("");
        self.offsetSide = ko.observable("starboard");
        self.result = ko.observable(null);
        self.circle = ko.observable(null);

        function place(key, title) {
            const places = self.places();
            const value = places && places[key];
            const set = !!value && value.provenance !== "none";
            return {
                title: title,
                shown: set ? NaviWaypoints.position(value.latitude, value.longitude) : "Not set",
                description: set ? value.description : "",
                provenance: set && value.provenance === "calculated" ? "calculated" : "",
                map: set ? NaviWaypoints.mapLink(value.latitude, value.longitude) : "", set: set
            };
        }

        function value(key, title, shown) {
            const state = self.state();
            const entry = state && state[key];
            const set = !!entry && entry.provenance !== "none";
            return {
                title: title, shown: set ? shown(entry) : "Not set", description: "",
                provenance: set && entry.provenance === "calculated" ? "calculated" : "", map: "", set: false
            };
        }

        // The values the calculations take and give
        self.rows = ko.pureComputed(function () {
            if (!self.places() || !self.state()) {
                return [];
            }

            return [place("origin", "Origin"), place("destination", "Destination"),
                value("course", "Course", function (e) { return e.text; }),
                value("distance", "Distance", function (e) { return e.value.toFixed(1) + " nm"; }),
                value("speed", "Speed", function (e) { return e.value.toFixed(1) + " kn"; }),
                value("duration", "Duration", function (e) { return hours(e.value); })];
        });

        self.circleSummary = ko.pureComputed(function () {
            const circle = self.circle();

            if (!circle) {
                return [];
            }

            const vertex = circle.vertex;
            const lines = [
                ["Great circle", circle.distance.toFixed(1) + " nm, " + circle.initialText + " to " + circle.finalText],
                ["Rhumb line", circle.rhumbDistance.toFixed(1) + " nm, " + circle.rhumbText],
                ["Rhumb legs", (circle.points.length - 1) + ", " + circle.points.slice(0, -1).reduce(function (sum, p) {
                    return sum + p.distance;
                }, 0).toFixed(1) + " nm"]
            ];
            lines.push(["Vertex", !vertex.known ? "None: along a meridian or the equator" :
                NaviWaypoints.position(vertex.latitude, vertex.longitude) +
                (vertex.onLeg ? ", " + vertex.distance.toFixed(1) + " nm on" : ", past the end")]);
            return lines;
        });

        self.circlePoints = ko.pureComputed(function () {
            const circle = self.circle();
            return circle ? circle.points.map(function (p, n) {
                return {
                    number: n + 1, position: NaviWaypoints.position(p.latitude, p.longitude),
                    map: NaviWaypoints.mapLink(p.latitude, p.longitude),
                    leg: n < circle.points.length - 1 ? p.courseText + " " + p.distance.toFixed(1) + " nm" : "Destination"
                };
            }) : [];
        });

        function done() {
            self.busy(false);
        }

        function reread() {
            return Promise.all([NaviWaypoints.readJson("/api/places"), NaviWaypoints.readJson("/api/state")])
                .then(function (answers) {
                    self.places(answers[0]);
                    self.state(answers[1]);
                });
        }

        self.load = function () {
            self.busy(true);
            reread().then(function () {
                self.status("");
            }).catch(function (problem) {
                self.status("Could not be read: " + problem.message);
            }).then(done);
        };

        function calculate(query, shown) {
            self.busy(true);
            self.result(null);
            self.circle(null);
            return NaviWaypoints.post("/api/calculate", query).then(function (answer) {
                self.result(shown(answer));
                self.status("");
                return reread();
            }).catch(function (problem) {
                self.status(problem.message);
            }).then(done);
        }

        self.distance = function () {
            calculate("do=distance", function (a) {
                const lines = [["Course", a.courseText], ["Distance", a.distance.toFixed(1) + " nm"]];

                if (a.duration !== null) {
                    lines.push(["Time", hours(a.duration)]);
                }

                if (a.speed !== null) {
                    lines.push(["Speed", a.speed.toFixed(1) + " kn"]);
                }

                return lines.concat(a.saved ? [] : [["", "Not saved"]]);
            });
        };

        self.destination = function () {
            calculate("do=destination", function (a) {
                return [["Destination", NaviWaypoints.position(a.latitude, a.longitude)]]
                    .concat(a.saved ? [] : [["", "Not saved"]]);
            });
        };

        self.offset = function () {
            const nm = Number(String(self.offsetNm()).trim().replace(",", "."));

            if (!(nm > 0)) {
                self.status("A distance to pass the destination by, nm");
                return;
            }

            calculate("do=offset&nm=" + nm + "&side=" + self.offsetSide(), function (a) {
                if (a.within) {
                    return [["Already within", nm.toFixed(1) + " nm of the destination"],
                        ["Distance", a.distance.toFixed(1) + " nm"], ["", "Course cleared"]];
                }

                return [["Base course", a.baseText], ["Offset", a.offset.toFixed(1) + "°"], ["New course", a.courseText],
                    ["", "Destination cleared"]].concat(a.saved ? [] : [["", "Not saved"]]);
            });
        };

        self.greatCircle = function () {
            self.busy(true);
            self.result(null);
            NaviWaypoints.readJson("/api/calculate?do=greatcircle").then(function (circle) {
                self.circle(circle);
                self.status("");
            }).catch(function (problem) {
                self.status(problem.message);
            }).then(done);
        };
    }

    return { Model: Model };
})();
