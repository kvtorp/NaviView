/*
 * The planisphere, large (/api/sky, todo 4.4): the sky the device places with its own planisphere's code, drawn as the
 * device draws it, the zenith at the centre and the horizon the outer circle, north up and east to the left as the
 * sky is seen overhead, altitude falling off evenly to the horizon. The plan's time and place, or now at the origin;
 * the time stepped and the place changed here, the device placing the bodies again each time. A body marked goes into
 * the plan or out of it as Enter does on the device's planisphere: the plan's own sky changes the plan, another sky
 * a bodies-only plan, as the device's given skies do, after a question if a plan for a time and place would go.
 */

const NaviSky = (function () {
    const SIZE = 900;
    const CENTRE = SIZE / 2;
    const RADIUS = SIZE / 2 - 40;
    const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

    // Altitude and azimuth, degrees, to the drawing: north up, east left
    function point(altitude, azimuth) {
        const r = (90 - altitude) / 90 * RADIUS;
        const a = azimuth * Math.PI / 180;
        return [CENTRE - r * Math.sin(a), CENTRE - r * Math.cos(a)];
    }

    function f(value) {
        return value.toFixed(1);
    }

    function draw(sky, marked, names) {
        const parts = ['<svg class="curve sky" viewBox="0 0 ' + SIZE + " " + SIZE + '" role="img" ' +
            'aria-label="The sky overhead">'];

        // Below 5 degrees the sights are poor: a band, as on the device
        parts.push('<circle class="low" cx="' + CENTRE + '" cy="' + CENTRE + '" r="' + RADIUS + '"/>');
        parts.push('<circle class="sky-disc" cx="' + CENTRE + '" cy="' + CENTRE + '" r="' + f(85 / 90 * RADIUS) + '"/>');

        [15, 30, 45, 60, 75].forEach(function (altitude) {
            const r = (90 - altitude) / 90 * RADIUS;
            parts.push('<circle class="' + (altitude === 45 ? "zero" : "grid") + '" cx="' + CENTRE + '" cy="' +
                CENTRE + '" r="' + f(r) + '"/>');
            parts.push('<text class="axis" x="' + (CENTRE + 3) + '" y="' + f(CENTRE - r - 3) + '">' + altitude +
                "°</text>");
        });

        parts.push('<circle class="zero" cx="' + CENTRE + '" cy="' + CENTRE + '" r="' + RADIUS + '"/>');

        for (let azimuth = 0; azimuth < 360; azimuth += 45) {
            const inner = point(75, azimuth);
            const outer = point(0, azimuth);
            const label = point(-5, azimuth);
            parts.push('<line class="grid" x1="' + f(inner[0]) + '" y1="' + f(inner[1]) + '" x2="' + f(outer[0]) +
                '" y2="' + f(outer[1]) + '"/>');
            parts.push('<text class="axis compass" x="' + f(label[0]) + '" y="' + f(label[1] + 6) +
                '" text-anchor="middle">' + COMPASS[azimuth / 45] + "</text>");
        }

        sky.asterisms.forEach(function (p) {
            const a = point(p[0], p[1]);
            const b = point(p[2], p[3]);
            parts.push('<line class="asterism" x1="' + f(a[0]) + '" y1="' + f(a[1]) + '" x2="' + f(b[0]) + '" y2="' +
                f(b[1]) + '"/>');
        });

        sky.bodies.forEach(function (b) {
            const p = point(b.altitude, b.azimuth);
            const kind = b.kind + (b.planned ? " planned" : "") + (marked === b.body ? " marked" : "");
            const title = "<title>" + b.name + ": " + b.altitude.toFixed(1) + "° at " + b.azimuth.toFixed(1) +
                "°</title>";
            const data = ' data-body="' + b.body + '"';

            if (b.kind === "star") {
                const arm = b.planned ? 7 : 4;
                parts.push('<g class="body ' + kind + '"' + data + '><path d="M' + f(p[0] - arm) + " " + f(p[1]) + "H" +
                    f(p[0] + arm) + "M" + f(p[0]) + " " + f(p[1] - arm) + "V" + f(p[1] + arm) + '"/>' +
                    '<circle class="hit" cx="' + f(p[0]) + '" cy="' + f(p[1]) + '" r="10"/>' + title + "</g>");
            } else if (b.kind === "planet") {
                parts.push('<g class="body ' + kind + '"' + data + '><rect x="' + f(p[0] - 5) + '" y="' + f(p[1] - 5) +
                    '" width="10" height="10"/>' + title + "</g>");
            } else {
                parts.push('<g class="body ' + kind + '"' + data + '><circle cx="' + f(p[0]) + '" cy="' + f(p[1]) +
                    '" r="9"/>' + title + "</g>");
            }

            if (names || b.kind !== "star" || b.planned || marked === b.body) {
                parts.push('<text class="name' + (b.planned ? " planned" : "") + '" x="' + f(p[0] + 9) + '" y="' +
                    f(p[1] - 7) + '">' + b.name + "</text>");
            }

            if (marked === b.body) {
                parts.push('<circle class="outline" cx="' + f(p[0]) + '" cy="' + f(p[1]) + '" r="15"/>');
            }
        });

        parts.push("</svg>");
        return parts.join("");
    }

    function Model() {
        const self = this;
        self.sky = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.marked = ko.observable(null);
        self.names = ko.observable(true);
        self.latitude = ko.observable("");
        self.longitude = ko.observable("");
        // What was asked last: a Julian date, a place, or nothing for the plan's
        let askedTime = null;
        let askedPlace = null;
        // The plan's own sky, as first read: not stepped nor moved
        let own = true;
        // Told when the plan changes, as the Plan view
        self.changed = null;

        self.svg = ko.pureComputed(function () {
            const sky = self.sky();
            return sky ? draw(sky, self.marked(), self.names()) : "";
        });

        self.situation = ko.pureComputed(function () {
            const sky = self.sky();

            if (!sky) {
                return "";
            }

            const s = sky.situation;
            return "The sky at " + s.time + " UTC, from " + NaviVoyage.latitude(s.latitude) + " " +
                NaviVoyage.longitude(s.longitude) + " (" + s.place.toLowerCase() + "), " +
                (s.from === "plan" ? "the plan's time and place" : s.from === "asked" ? "as asked here" : s.from) +
                "; " + sky.bodies.length + " bodies above the sea horizon for a height of eye of " +
                sky.heightOfEye.toFixed(1) + " m.";
        });

        self.markedBody = ko.pureComputed(function () {
            const sky = self.sky();
            const body = self.marked();
            const b = sky ? sky.bodies.find(function (x) { return x.body === body; }) : null;
            return b ? b.name + ", " + (b.kind === "star" ? "a star" : b.kind === "planet" ? "a planet" : "the " +
                b.kind.charAt(0).toUpperCase() + b.kind.slice(1)) + ": the sextant reads " + b.altitude.toFixed(1) +
                "°, at " + b.azimuth.toFixed(1) + "° true" + (b.planned ? "; in the plan." : ".") : "";
        });

        self.list = ko.pureComputed(function () {
            const sky = self.sky();
            return sky ? sky.bodies.slice().sort(function (a, b) { return a.azimuth - b.azimuth; }).map(function (b) {
                return {
                    body: b.body, name: b.name, altitude: b.altitude.toFixed(1) + "°",
                    azimuth: b.azimuth.toFixed(1) + "°", planned: b.planned ? "in the plan" : "",
                    rowClass: b.planned ? "planned-row" : ""
                };
            }) : [];
        });

        function ask() {
            const parts = [];

            if (askedTime !== null) {
                parts.push("jd=" + askedTime.toFixed(6));
            }

            if (askedPlace !== null) {
                parts.push("lat=" + askedPlace[0] + "&lon=" + askedPlace[1]);
            }

            self.busy(true);
            self.status("The device is placing the bodies");

            return fetch("/api/sky" + (parts.length ? "?" + parts.join("&") : "")).then(function (response) {
                if (!response.ok) {
                    return response.text().then(function (text) { throw new Error(text || response.status); });
                }
                return response.json();
            }).then(function (sky) {
                self.sky(sky);
                askedTime = sky.situation.julianDate;
                self.status("");
            }).catch(function (problem) {
                self.status("The sky could not be placed: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        }

        self.load = function () {
            askedTime = null;
            askedPlace = null;
            own = true;
            return ask();
        };

        self.markedPlanned = ko.pureComputed(function () {
            const sky = self.sky();
            const b = sky ? sky.bodies.find(function (x) { return x.body === self.marked(); }) : null;
            return b ? b.planned : false;
        });

        // The marked body into the plan or out of it, by the device; the sky read again to show it
        self.toggle = function () {
            const body = self.marked();
            const sky = self.sky();

            if (body === null || !sky) {
                return;
            }

            let query = "do=toggle&body=" + body;

            if (!own) {
                query += "&jd=" + sky.situation.julianDate.toFixed(6) + "&lat=" + sky.situation.latitude.toFixed(5) +
                    "&lon=" + sky.situation.longitude.toFixed(5);
            }

            self.busy(true);
            self.status("The device is changing the plan");

            NaviPlan.post(query).then(function (answer) {
                if (answer.question === undefined) {
                    return answer;
                }

                return window.confirm(answer.question) ? NaviPlan.post(query + "&replace=1") : null;
            }).then(function (plan) {
                self.busy(false);

                if (plan === null) {
                    self.status("The plan kept as it was");
                    return;
                }

                if (self.changed) {
                    self.changed();
                }

                return own ? self.load() : ask();
            }).catch(function (problem) {
                self.busy(false);
                self.status("The plan was not changed: " + problem.message);
            });
        };

        // Steps of the time, minutes
        self.step = function (minutes) {
            return function () {
                if (self.sky()) {
                    askedTime = self.sky().situation.julianDate + minutes / 1440;
                    own = false;
                    ask();
                }
            };
        };

        self.place = function () {
            const lat = parseFloat(self.latitude());
            const lon = parseFloat(self.longitude());

            if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
                self.status("A latitude from −90 to 90 and a longitude from −180 to 180, degrees, east and north " +
                    "positive");
                return;
            }

            askedPlace = [lat, lon];
            own = false;
            ask();
        };

        self.clicked = function (model, event) {
            const group = event.target.closest ? event.target.closest("[data-body]") : null;
            self.marked(group ? parseInt(group.getAttribute("data-body"), 10) : null);
            return true;
        };

        self.mark = function (row) {
            self.marked(row.body);
        };
    }

    return { Model: Model };
})();
