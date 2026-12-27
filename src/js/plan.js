/*
 * The plan (/api/plan, todo 4.4): shown, and changed with the device's own options (the user, 2026-12-27): a new plan
 * for now at the origin, for another time and place, or of bodies only; a body added by name or taken out; the plan
 * cleared. Each change is made by the device, which answers with the plan as it then is; the page only asks.
 */

const NaviPlan = (function () {
    // A change asked of the device: the plan as it then is, a question to put to the navigator, or why not
    function post(query) {
        return fetch("/api/plan?" + query, { method: "POST" }).then(function (response) {
            if (!response.ok) {
                return response.text().then(function (text) { throw new Error(text || response.status); });
            }
            return response.json();
        });
    }

    function readJson(path) {
        return fetch(path).then(function (response) {
            if (!response.ok) {
                throw new Error("the device answered " + response.status);
            }
            return response.json();
        });
    }

    function Model() {
        const self = this;
        self.plan = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.bodies = ko.observableArray([]);
        self.waypoints = ko.observableArray([]);
        self.bodyName = ko.observable("");
        self.when = ko.observable("now");
        self.date = ko.observable("");
        self.time = ko.observable("");
        self.place = ko.observable("origin");
        self.waypointName = ko.observable("");
        // Told when the plan changes, as the sky, which shows which bodies it holds
        self.changed = null;

        function show(plan) {
            self.plan(plan);

            if (!self.date() && plan.now && plan.now.indexOf("0000") !== 0) {
                self.date(plan.now.slice(0, 10));
                self.time(plan.now.slice(11, 16));
            }
        }

        function change(query, done) {
            self.busy(true);
            self.status("The device is changing the plan");
            return post(query).then(function (plan) {
                show(plan);
                self.status(done || "");

                if (self.changed) {
                    self.changed();
                }
            }).catch(function (problem) {
                self.status("The plan was not changed: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        }

        self.load = function () {
            self.busy(true);
            self.status("Reading the plan");
            return Promise.all([readJson("/api/plan"), readJson("/api/bodies"), readJson("/api/waypoints")])
                .then(function (answers) {
                    show(answers[0]);
                    self.bodies(answers[1]);
                    self.waypoints(answers[2]);
                    self.status("");
                }).catch(function (problem) {
                    self.status("The plan could not be read: " + problem.message);
                }).finally(function () {
                    self.busy(false);
                });
        };

        self.situation = ko.pureComputed(function () {
            const plan = self.plan();

            if (!plan) {
                return "";
            }

            if (!plan.exists) {
                return "No plan.";
            }

            if (!plan.known) {
                return "Bodies only: a plan without a time and place.";
            }

            return "For " + plan.time.slice(0, 16) + " UTC at " + plan.placeName + ", " +
                NaviVoyage.latitude(plan.latitude) + " " + NaviVoyage.longitude(plan.longitude) +
                "; each body where the sextant will read it, for a height of eye of " + plan.heightOfEye.toFixed(1) +
                " m.";
        });

        self.rows = ko.pureComputed(function () {
            const plan = self.plan();
            return plan ? plan.bodies.map(function (b, n) {
                return {
                    body: b.body, order: n + 1, name: b.name,
                    altitude: b.placed ? b.altitude.toFixed(1) + "°" : "", azimuth: b.placed ? b.azimuth.toFixed(1) + "°" : "",
                    below: b.placed && b.altitude < 0 ? "below the horizon" : ""
                };
            }) : [];
        });

        // The places a plan can be made at, each with whether it is set
        self.places = ko.pureComputed(function () {
            const plan = self.plan();
            const set = function (key) { return plan && plan.places[key].set; };
            return [
                { key: "origin", text: "Origin" + (set("origin") ? "" : " (not set)") },
                { key: "destination", text: "Destination" + (set("destination") ? "" : " (not set)") },
                { key: "fix", text: "Fix" + (set("fix") ? "" : " (not set)") },
                { key: "waypoint", text: "A waypoint" }
            ];
        });

        function byName(list, name) {
            const wanted = name.trim().toLowerCase();
            return list.find(function (x) { return x.name.toLowerCase() === wanted; }) ||
                list.find(function (x) { return x.name.toLowerCase().indexOf(wanted) === 0; });
        }

        self.add = function () {
            const plan = self.plan();
            const body = self.bodyName().trim() ? byName(self.bodies(), self.bodyName()) : null;

            if (!body) {
                self.status("No body of that name");
                return;
            }

            if (!plan || !plan.exists) {
                self.status("No plan: make one first");
                return;
            }

            change("do=add&body=" + body.body, body.name + " added").then(function () {
                self.bodyName("");
            });
        };

        self.remove = function (row) {
            change("do=remove&body=" + row.body, row.name + " taken out");
        };

        self.make = function () {
            const plan = self.plan();
            let query = "do=new&when=" + self.when();

            if (self.when() === "then") {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(self.date()) || !/^\d{1,2}:\d{2}(:\d{2})?$/.test(self.time())) {
                    self.status("A date, and a time as 18:30, UTC; past midnight as 25:10 for the day after");
                    return;
                }

                query += "&date=" + self.date() + "&time=" + self.time() + "&place=" + self.place();

                if (self.place() === "waypoint") {
                    const waypoint = self.waypointName().trim() ? byName(self.waypoints(), self.waypointName()) : null;

                    if (!waypoint) {
                        self.status("No waypoint of that name");
                        return;
                    }

                    query += "&waypoint=" + waypoint.number;
                }
            }

            // A new plan replaces the old: asked here, where a click is quicker than the device's wizard
            if (plan && plan.exists && plan.bodies.length > 0 &&
                !window.confirm("Replace the plan, " + plan.bodies.length + " " +
                    (plan.bodies.length === 1 ? "body" : "bodies") + "?")) {
                return;
            }

            change(query, "A new plan");
        };

        self.clear = function () {
            const plan = self.plan();
            const count = plan ? plan.bodies.length : 0;

            if (!window.confirm("Clear the plan, " + count + " " + (count === 1 ? "body" : "bodies") + "?")) {
                return;
            }

            change("do=clear", "The plan cleared");
        };
    }

    return { Model: Model, post: post };
})();
