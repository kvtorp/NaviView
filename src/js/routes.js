/*
 * The routes (/api/routes; the user, 2026-12-28; NaviPuter's info/routes.md): each with its points and legs, the great
 * circle and the rhumb line; made and deleted; a point put in, a waypoint, a position typed or a copy of the origin or
 * destination; taken out; a leg split along its great circle; followed from a point, the next leg travelled, no longer
 * followed. Each change is made by the device, which answers with every route as it then is.
 */

const NaviRoutes = (function () {
    function course(degrees) {
        return (Math.round(degrees * 10) / 10 % 360).toFixed(1).padStart(5, "0") + "°T";
    }

    function Model() {
        const self = this;
        self.routes = ko.observableArray([]);
        self.waypoints = ko.observableArray([]);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.selectedSlot = ko.observable(null);
        self.newName = ko.observable("");
        self.after = ko.observable("last");
        self.kind = ko.observable("waypoint");
        self.waypointName = ko.observable("");
        self.latitude = ko.observable("");
        self.longitude = ko.observable("");
        NaviWaypoints.splitPairs(self.latitude, self.longitude);
        self.longest = ko.observable("100");

        self.selected = ko.pureComputed(function () {
            const slot = self.selectedSlot();
            return self.routes().filter(function (r) { return r.slot === slot; })[0] || null;
        });

        // The selected route's points, with their legs to the next
        self.points = ko.pureComputed(function () {
            const route = self.selected();

            if (!route) {
                return [];
            }

            return route.points.map(function (point, n) {
                const leg = point.leg;
                return {
                    slot: point.slot, order: n + 1, name: point.found ? point.name : "WP" + point.number + " missing",
                    description: point.description, routeOnly: point.routeOnly,
                    position: point.found ? NaviWaypoints.position(point.latitude, point.longitude) : "",
                    map: point.found ? NaviWaypoints.mapLink(point.latitude, point.longitude) : "",
                    heading: route.active && route.heading === point.slot,
                    rhumb: leg ? course(leg.rhumbCourse) + ", " + leg.rhumbDistance.toFixed(1) + " nm" : "",
                    greatCircle: leg ? course(leg.initialCourse) + ", " + leg.greatCircle.toFixed(1) + " nm" : "",
                    hasLeg: !!leg
                };
            });
        });

        self.afterChoices = ko.pureComputed(function () {
            const choices = [{ value: "first", text: "First" }];
            self.points().forEach(function (point) {
                choices.push({ value: String(point.slot), text: "After " + point.order + ", " + point.name });
            });
            return choices;
        });

        self.summary = function (route) {
            const total = route.points.reduce(function (sum, point) {
                return sum + (point.leg ? point.leg.rhumbDistance : 0);
            }, 0);
            return route.count + " points, " + total.toFixed(1) + " nm by rhumb lines" + (route.active ? ", followed" :
                "");
        };

        function show(routes) {
            self.routes(routes);

            if (self.selectedSlot() !== null && !self.selected()) {
                self.selectedSlot(null);
            }
        }

        function change(query, said) {
            self.busy(true);
            return NaviWaypoints.post("/api/routes", query).then(function (routes) {
                show(routes);
                self.status(said);
                return true;
            }).catch(function (problem) {
                self.status(problem.message);
                return false;
            }).then(function (ok) {
                self.busy(false);
                return ok;
            });
        }

        self.load = function () {
            self.busy(true);
            Promise.all([NaviWaypoints.readJson("/api/routes"), NaviWaypoints.readJson("/api/waypoints")])
                .then(function (answers) {
                    show(answers[0]);
                    self.waypoints(answers[1]);
                    self.status("");
                }).catch(function (problem) {
                    self.status("Could not be read: " + problem.message);
                }).then(function () {
                    self.busy(false);
                });
        };

        self.select = function (route) {
            self.selectedSlot(route.slot);
            self.after("last");
        };

        self.make = function () {
            const name = self.newName().trim();
            const before = self.routes().map(function (r) { return r.slot; });

            if (!name) {
                self.status("A name for the route");
                return;
            }

            change("do=new&name=" + encodeURIComponent(name), "Made").then(function (ok) {
                const made = ok && self.routes().filter(function (r) { return before.indexOf(r.slot) < 0; })[0];

                if (made) {
                    self.newName("");
                    self.select(made);
                }
            });
        };

        self.removeRoute = function () {
            const route = self.selected();

            if (route && window.confirm("Delete R" + route.number + " " + route.name + " and its own points?")) {
                change("do=delete&route=" + route.slot, "Deleted");
            }
        };

        self.add = function () {
            const route = self.selected();
            const points = route.points;
            const chosen = self.after();
            const after = chosen === "first" ? "none" : chosen === "last" ?
                (points.length ? String(points[points.length - 1].slot) : "none") : chosen;
            let what = "";

            if (self.kind() === "waypoint") {
                const typed = self.waypointName().trim().toLowerCase();
                const waypoint = self.waypoints().filter(function (w) {
                    return w.name.toLowerCase() === typed || ("wp" + w.number) === typed;
                })[0];

                if (!waypoint) {
                    self.status("No waypoint of that name");
                    return;
                }

                what = "&number=" + waypoint.number;
            } else if (self.kind() === "position") {
                const latitude = NaviWaypoints.parseAngle(self.latitude());
                const longitude = NaviWaypoints.parseAngle(self.longitude());

                if (isNaN(latitude) || isNaN(longitude)) {
                    self.status("A latitude and a longitude, as 36 08.4 N and 5 21.0 W");
                    return;
                }

                what = "&lat=" + latitude + "&lon=" + longitude;
            } else {
                what = "&place=" + self.kind();
            }

            change("do=add&route=" + route.slot + "&after=" + after + what, "Put in").then(function (ok) {
                if (ok) {
                    self.waypointName("");
                    self.latitude("");
                    self.longitude("");
                }
            });
        };

        self.removePoint = function (point) {
            if (window.confirm("Take point " + point.order + ", " + point.name + ", out of the route?")) {
                change("do=remove&point=" + point.slot, "Taken out");
            }
        };

        self.split = function (point) {
            const longest = Number(self.longest());

            if (!isFinite(longest) || longest < 10) {
                self.status("Parts of 10 nm or more");
                return;
            }

            change("do=split&point=" + point.slot + "&longest=" + longest, "Split");
        };

        self.follow = function (point) {
            change("do=follow&route=" + self.selected().slot + "&point=" + point.slot,
                "Followed: the origin and destination set to the leg");
        };

        self.next = function () {
            change("do=next", "The next leg");
        };

        self.stop = function () {
            change("do=stop", "No longer followed");
        };
    }

    return { Model: Model };
})();
