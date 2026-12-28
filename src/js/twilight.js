/*
 * The twilight sky, the planisausage (/api/twilight; the user, 2026-12-28; NaviPuter info/twilight-sky.md): the chart
 * of a sunset or a sunrise for anyone in twilight on a date, as Plan > Twilight Sky draws it, large. The device places
 * every point in the chart's degrees; the page draws them at its scale. Back and on by sunrises and sunsets in turn, as
 * - and = on the device.
 */

const NaviTwilight = (function () {
    const REACH = 85;
    // A line of the Moon's day across from one part to another, degrees: as on the device's screen, 16 px at 54 px
    // for the reach
    const LONGEST_JUMP = 16 * 85 / 54;
    // The Sun's glow, as the device's: by the distance from the Sun, brightest at the edge, 5°50′ from it, to none
    // 30° out
    const GLOW_EDGE = 5 + 50 / 60;
    const GLOW_REACH = 30;
    const TO_ZENITH = 90 + 50 / 60;

    function addDays(date, days) {
        const d = new Date(date + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function glowColour(fromSun) {
        const t = Math.max(0, Math.min(1, (GLOW_REACH - fromSun) / (GLOW_REACH - GLOW_EDGE)));
        return "rgb(" + Math.round(150 * t) + "," + Math.round(85 * t * t) + "," + Math.round(20 * t * t * t) + ")";
    }

    /*
     * The glow's stops: in the block from the chart's edge on the Sun's side to where the glow ends, by the height; in
     * a cap out from the Sun's point beyond the edge, TO_ZENITH from the end's centre, by the distance from it there,
     * as near the distance from the Sun as matters for a background
     */
    function glowStops(radial) {
        const stops = [];

        for (let n = 0; n <= 8; n++) {
            const fromSun = GLOW_EDGE + (GLOW_REACH - GLOW_EDGE) * n / 8;
            const offset = radial ? fromSun / GLOW_REACH : n / 8;
            stops.push({ offset: (offset * 100).toFixed(1) + "%", colour: glowColour(fromSun) });
        }

        return stops;
    }

    function Model() {
        const self = this;
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.chart = ko.observable(null);
        self.date = ko.observable("");
        self.names = ko.observable(true);
        self.figures = ko.observable(true);
        self.glow = glowStops(false);
        self.radialGlow = glowStops(true);
        self.glowReach = GLOW_REACH;

        self.title = ko.pureComputed(function () {
            const chart = self.chart();
            return chart ? chart.date + " " + (chart.rising ? "sunrise" : "sunset") : "";
        });

        // The page's y down: the chart's up
        function at(point) {
            return { x: point.x, y: -point.y };
        }

        // The Sun's side: down at sunset, up at sunrise
        self.sunSide = ko.pureComputed(function () {
            const chart = self.chart();
            return chart && chart.rising ? -1 : 1;
        });

        // The glow in the block, a band from the edge on the Sun's side to where it ends
        self.glowBand = ko.pureComputed(function () {
            const side = self.sunSide();
            const inner = TO_ZENITH - GLOW_REACH;
            return { y: side > 0 ? inner : -REACH, height: REACH - inner, x1: 0, y1: side > 0 ? 1 : 0, x2: 0,
                y2: side > 0 ? 0 : 1 };
        });

        self.glowCentreY = ko.pureComputed(function () {
            return self.sunSide() * TO_ZENITH;
        });

        self.ticks = ko.pureComputed(function () {
            const chart = self.chart();
            return chart ? chart.ticks.map(function (t) {
                return { x: t.x, long: t.latitude === 0, label: t.latitude === 0 ? "0" :
                    Math.abs(t.latitude) + (t.latitude < 0 ? "S" : "N") };
            }) : [];
        });

        self.ends = ko.pureComputed(function () {
            const chart = self.chart();

            if (!chart) {
                return [];
            }

            function latitude(value) {
                return Math.abs(value).toFixed(1) + "°" + (value < 0 ? "S" : "N");
            }

            return [{ x: -180, label: "Southern end " + latitude(chart.southEnd) },
                { x: 0, label: "Northern end " + latitude(chart.northEnd) }];
        });

        self.bodies = ko.pureComputed(function () {
            const chart = self.chart();
            return chart ? chart.bodies.map(function (b) {
                const p = at(b);
                return { name: b.name, star: b.kind === "star", planned: b.planned, x: p.x, y: p.y,
                    title: b.name + (b.planned ? ", in the plan" : "") };
            }) : [];
        });

        self.pieces = ko.pureComputed(function () {
            const chart = self.chart();
            return chart ? chart.pieces.map(function (p) {
                return { x1: p[1], y1: -p[2], x2: p[3], y2: -p[4], name: chart.asterismNames[p[0]] || "" };
            }) : [];
        });

        // Each figure's name at the middle of the ends of its pieces, as the device walks them
        self.figureNames = ko.pureComputed(function () {
            const chart = self.chart();

            if (!chart) {
                return [];
            }

            const sums = {};
            chart.pieces.forEach(function (p) {
                const s = sums[p[0]] || (sums[p[0]] = { x: 0, y: 0, n: 0 });
                s.x += p[1] + p[3];
                s.y += p[2] + p[4];
                s.n += 2;
            });

            return Object.keys(sums).map(function (k) {
                const s = sums[k];
                return { name: chart.asterismNames[k] || "", x: s.x / s.n, y: -s.y / s.n };
            });
        });

        // The Moon's day: a line through its hours, broken where it leaves the chart or jumps from one part to another
        self.moonPaths = ko.pureComputed(function () {
            const chart = self.chart();
            const paths = [];
            let current = [];

            (chart ? chart.moon : []).forEach(function (m, hour) {
                const last = hour > 0 ? chart.moon[hour - 1] : null;
                const joined = m && last && (m.part === last.part ||
                    (Math.abs(m.x - last.x) <= LONGEST_JUMP && Math.abs(m.y - last.y) <= LONGEST_JUMP));

                if (!joined && current.length) {
                    paths.push(current.join(" "));
                    current = [];
                }

                if (m) {
                    current.push(m.x.toFixed(2) + "," + (-m.y).toFixed(2));
                }
            });

            if (current.length) {
                paths.push(current.join(" "));
            }

            return paths;
        });

        self.moonMarks = ko.pureComputed(function () {
            const chart = self.chart();
            return (chart ? chart.moon : []).map(function (m, hour) {
                return m && hour % 6 === 0 ? { x: m.x, y: -m.y, first: hour === 0, label: hour === 0 ? "0h" : "" } : null;
            }).filter(function (m) { return m; });
        });

        function read(date, rising) {
            self.busy(true);
            const query = [];

            if (date) {
                query.push("date=" + date);
            }

            if (rising) {
                query.push("rising=1");
            }

            return NaviWaypoints.readJson("/api/twilight" + (query.length ? "?" + query.join("&") : ""))
                .then(function (chart) {
                    self.chart(chart);
                    self.date(chart.date);
                    self.status("");
                }).catch(function (problem) {
                    self.status(problem.message);
                }).then(function () {
                    self.busy(false);
                });
        }

        self.load = function () {
            read("", false);
        };

        self.sunset = function () {
            read(self.date(), false);
        };

        self.sunrise = function () {
            read(self.date(), true);
        };

        // On from a sunset to the next date's sunrise, back from a sunrise to the date before's sunset, as the device
        self.step = function (on) {
            return function () {
                const chart = self.chart();

                if (!chart) {
                    return;
                }

                const newDate = on === !chart.rising;
                read(newDate ? addDays(chart.date, on ? 1 : -1) : chart.date, !chart.rising);
            };
        };
    }

    return { Model: Model };
})();
