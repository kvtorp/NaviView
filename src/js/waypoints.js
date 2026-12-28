/*
 * Origin, destination and the waypoints (/api/places, /api/waypoints, /api/collections, /api/collection; the user,
 * 2026-12-28): the places set from a position typed, the fix, a waypoint or a place of a collection, or cleared; the
 * navigator's waypoints added, changed and deleted; the collections browsed and searched. Every place with a link to
 * Google Maps, which needs the internet. Each change is made by the device, which answers with what then is.
 */

const NaviWaypoints = (function () {
    function post(path, query) {
        return fetch(path + "?" + query, { method: "POST" }).then(function (response) {
            if (!response.ok) {
                return response.text().then(function (text) { throw new Error(text || response.status); });
            }
            return response.json();
        });
    }

    function readJson(path) {
        return fetch(path).then(function (response) {
            if (!response.ok) {
                return response.text().then(function (text) {
                    throw new Error(text || "the device answered " + response.status);
                });
            }
            return response.json();
        });
    }

    // The collections by the device's short labels
    const TITLES = { Light: "Lights", Aid: "Navigational aids", Harb: "Harbours" };

    function pad(number, width) {
        return String(number).padStart(width, "0");
    }

    // Degrees and minutes as the chart writes them: 36°08.40′N 005°21.00′W
    function angle(value, width, positive, negative) {
        const size = Math.abs(value);
        let degrees = Math.floor(size);
        let minutes = Math.round((size - degrees) * 6000) / 100;

        if (minutes >= 60) {
            degrees += 1;
            minutes -= 60;
        }

        return pad(degrees, width) + "°" + minutes.toFixed(2).padStart(5, "0") + "′" + (value < 0 ? negative : positive);
    }

    function position(latitude, longitude) {
        return angle(latitude, 2, "N", "S") + " " + angle(longitude, 3, "E", "W");
    }

    function mapLink(latitude, longitude) {
        return "https://www.google.com/maps/search/?api=1&query=" + latitude.toFixed(6) + "," + longitude.toFixed(6);
    }

    /*
     * A latitude or longitude as typed: -5.35, 5.35W, "5 21 W", "5°21.0′W", "36 08.4 N"; degrees, south and west
     * negative; NaN if not one
     */
    function parseAngle(text) {
        let typed = String(text).trim().toUpperCase().replace(/[°'′"″]/g, " ").replace(",", ".");
        let sign = 1;
        const hemisphere = /([NSEW])$/.exec(typed);

        if (hemisphere) {
            sign = hemisphere[1] === "S" || hemisphere[1] === "W" ? -1 : 1;
            typed = typed.slice(0, -1).trim();
        }

        if (typed.startsWith("-")) {
            sign = -sign;
            typed = typed.slice(1).trim();
        }

        const parts = typed.split(/\s+/).map(Number);

        if (!typed || parts.length > 3 || parts.some(function (p) { return !isFinite(p) || p < 0; }) ||
            (parts.length > 1 && parts[1] >= 60) || (parts.length > 2 && parts[2] >= 60)) {
            return NaN;
        }

        return sign * (parts[0] + (parts[1] || 0) / 60 + (parts[2] || 0) / 3600);
    }

    function decorate(place) {
        place.position = position(place.latitude, place.longitude);
        place.map = mapLink(place.latitude, place.longitude);
        return place;
    }

    function Model() {
        const self = this;
        self.busy = ko.observable(false);
        self.status = ko.observable("");

        self.places = ko.observable(null);
        self.placeWhich = ko.observable("origin");
        self.placeLatitude = ko.observable("");
        self.placeLongitude = ko.observable("");

        self.waypoints = ko.observableArray([]);
        self.filter = ko.observable("");
        self.editing = ko.observable(null);
        self.name = ko.observable("");
        self.latitude = ko.observable("");
        self.longitude = ko.observable("");
        self.saveName = ko.observable("");

        self.collections = ko.observableArray([]);
        self.collectionNumber = ko.observable(null);
        self.find = ko.observable("");
        self.found = ko.observable(null);
        self.collectionNumber.subscribe(function () { self.found(null); });

        // Origin, destination and fix, each with its position and link, or not set
        self.placeRows = ko.pureComputed(function () {
            const places = self.places();

            if (!places) {
                return [];
            }

            return [["origin", "Origin"], ["destination", "Destination"], ["fix", "Fix"]].map(function (pair) {
                const place = places[pair[0]];
                const set = place.provenance !== "none";
                return {
                    key: pair[0], title: pair[1], set: set,
                    position: set ? position(place.latitude, place.longitude) : "Not set",
                    provenance: place.provenance === "calculated" ? "calculated" : "",
                    description: place.description, map: set ? mapLink(place.latitude, place.longitude) : ""
                };
            });
        });

        self.shown = ko.pureComputed(function () {
            const typed = self.filter().trim().toLowerCase();
            return self.waypoints().filter(function (w) {
                return !typed || w.name.toLowerCase().indexOf(typed) >= 0 ||
                    w.description.toLowerCase().indexOf(typed) >= 0 || ("wp" + w.number) === typed;
            });
        });

        self.collection = ko.pureComputed(function () {
            const number = self.collectionNumber();
            return self.collections().filter(function (c) { return c.c === number; })[0] || null;
        });

        self.foundPlaces = ko.pureComputed(function () {
            const found = self.found();
            return found ? found.places.map(decorate) : [];
        });

        self.pageText = ko.pureComputed(function () {
            const found = self.found();

            if (!found || found.searched) {
                return found ? found.places.length + " found" : "";
            }

            return found.places.length ? (found.from + 1) + " to " + (found.from + found.places.length) + " of " +
                found.count : "None";
        });

        function failed(problem) {
            self.status(problem.message);
        }

        function done() {
            self.busy(false);
        }

        function showWaypoints(list) {
            self.waypoints(list.map(decorate));
        }

        self.load = function () {
            self.busy(true);
            Promise.all([readJson("/api/places"), readJson("/api/waypoints"), readJson("/api/collections")])
                .then(function (answers) {
                    self.places(answers[0]);
                    showWaypoints(answers[1]);
                    self.collections(answers[2].filter(function (c) { return c.present; }).map(function (c) {
                        c.title = TITLES[c.label] || c.label;
                        return c;
                    }));

                    if (self.collectionNumber() === null && self.collections().length) {
                        self.collectionNumber(self.collections()[0].c);
                    }

                    self.status("");
                }).catch(function (problem) {
                    self.status("Could not be read: " + problem.message);
                }).then(done);
        };

        function changePlace(query, said) {
            self.busy(true);
            return post("/api/places", query).then(function (places) {
                self.places(places);
                self.status(said);
            }).catch(failed).then(done);
        }

        self.setPlace = function () {
            const latitude = parseAngle(self.placeLatitude());
            const longitude = parseAngle(self.placeLongitude());

            if (isNaN(latitude) || isNaN(longitude)) {
                self.status("A latitude and a longitude, as 36 08.4 N and 5 21.0 W");
                return;
            }

            changePlace("which=" + self.placeWhich() + "&from=typed&lat=" + latitude + "&lon=" + longitude,
                "Set");
        };

        self.fromFix = function (which) {
            return function () {
                changePlace("which=" + which + "&from=fix", "Set from the fix");
            };
        };

        self.clearPlace = function (row) {
            if (window.confirm("Clear the " + row.key + "?")) {
                changePlace("which=" + row.key + "&from=clear", "Cleared");
            }
        };

        self.waypointTo = function (which) {
            return function (waypoint) {
                changePlace("which=" + which + "&from=waypoint&number=" + waypoint.number,
                    "The " + which + " set to " + waypoint.name);
            };
        };

        self.collectionTo = function (which) {
            return function (place) {
                changePlace("which=" + which + "&from=collection&c=" + self.collectionNumber() + "&slot=" + place.slot,
                    "The " + which + " set to " + place.name);
            };
        };

        function changeWaypoints(query, said) {
            self.busy(true);
            return post("/api/waypoints", query).then(function (list) {
                showWaypoints(list);
                self.status(said);
                return true;
            }).catch(function (problem) {
                failed(problem);
                return false;
            }).then(function (ok) {
                done();
                return ok;
            });
        }

        self.edit = function (waypoint) {
            self.editing(waypoint);
            self.name(waypoint.name);
            self.latitude(angle(waypoint.latitude, 2, "N", "S"));
            self.longitude(angle(waypoint.longitude, 3, "E", "W"));
        };

        self.cancelEdit = function () {
            self.editing(null);
            self.name("");
            self.latitude("");
            self.longitude("");
        };

        self.keep = function () {
            const latitude = parseAngle(self.latitude());
            const longitude = parseAngle(self.longitude());

            if (isNaN(latitude) || isNaN(longitude)) {
                self.status("A latitude and a longitude, as 36 08.4 N and 5 21.0 W");
                return;
            }

            const editing = self.editing();
            const query = (editing ? "do=change&number=" + editing.number : "do=add") + "&name=" +
                encodeURIComponent(self.name()) + "&lat=" + latitude + "&lon=" + longitude;
            changeWaypoints(query, editing ? "Changed" : "Added").then(function (ok) {
                if (ok) {
                    self.cancelEdit();
                }
            });
        };

        self.remove = function (waypoint) {
            if (window.confirm("Delete WP" + waypoint.number + " " + waypoint.name + "?")) {
                changeWaypoints("do=delete&number=" + waypoint.number, "Deleted");
            }
        };

        self.save = function (from) {
            return function () {
                if (!self.saveName().trim()) {
                    self.status("A name for the waypoint");
                    return;
                }

                changeWaypoints("do=save&from=" + from + "&name=" + encodeURIComponent(self.saveName()), "Saved")
                    .then(function (ok) {
                        if (ok) {
                            self.saveName("");
                        }
                    });
            };
        };

        self.copy = function (place) {
            changeWaypoints("do=copy&c=" + self.collectionNumber() + "&slot=" + place.slot,
                place.name + " copied to the waypoints");
        };

        function readCollection(query, searched) {
            self.busy(true);
            return readJson("/api/collection?c=" + self.collectionNumber() + "&" + query).then(function (found) {
                found.searched = searched;
                self.found(found);
                self.status("");
            }).catch(failed).then(done);
        }

        self.search = function () {
            if (self.find().trim()) {
                readCollection("find=" + encodeURIComponent(self.find().trim()), true);
            } else {
                readCollection("from=0&count=200", false);
            }
        };

        self.page = function (step) {
            return function () {
                const found = self.found();
                const from = Math.max(0, Math.min(found.count - 1, found.from + step));
                readCollection("from=" + from + "&count=200", false);
            };
        };

        self.canPage = function (step) {
            const found = self.found();
            return !!found && !found.searched && (step < 0 ? found.from > 0 : found.from + found.places.length <
                found.count);
        };
    }

    return { Model: Model, position: position, mapLink: mapLink, parseAngle: parseAngle, readJson: readJson,
        post: post, decorate: decorate };
})();
