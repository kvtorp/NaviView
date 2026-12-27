/*
 * The voyage (/api/voyage, todo 4.2): the result log, every calculation in the order made, its position and spread,
 * on a chart and in a table; a result's sights on request, with the almanac's values to redo it by hand (GHA,
 * declination). The device works it all out; the page projects the positions onto the screen.
 */

const NaviVoyage = (function () {
    // Degrees as 18°55.0'S
    function angle(value, positive, negative, width) {
        const a = Math.abs(value);
        let whole = Math.floor(a);
        let minutes = (a - whole) * 60;

        if (minutes >= 59.95) {
            whole += 1;
            minutes = 0;
        }

        return String(whole).padStart(width, "0") + "°" + minutes.toFixed(1).padStart(4, "0") + "'" +
            (value < 0 ? negative : positive);
    }

    function latitude(value) {
        return angle(value, "N", "S", 2);
    }

    function longitude(value) {
        return angle(value, "E", "W", 3);
    }

    // Mercator's y of a latitude, in degrees of longitude
    function mercator(lat) {
        const phi = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
        return Math.log(Math.tan(Math.PI / 4 + phi / 2)) * 180 / Math.PI;
    }

    // A graticule line's label: whole degrees at a step of a degree or more, else degrees and minutes
    function gridLabel(value, step, positive, negative) {
        if (step < 1) {
            return angle(value, positive, negative, 0).replace(/^0+(?=\d)/, "");
        }

        return Math.round(Math.abs(value)) + "°" + (value < 0 ? negative : value > 0 ? positive : "");
    }

    // A round step of degrees for the graticule, some 4 to 8 lines across the span
    function graticuleStep(span) {
        const steps = [1 / 60, 2 / 60, 5 / 60, 10 / 60, 0.25, 0.5, 1, 2, 5, 10, 15, 30];
        return steps.find(function (s) { return span / s <= 8; }) || 30;
    }

    /*
     * The fixes on a Mercator chart fitted to them, north up: the track in the order calculated, each fix its number
     * and its CEP50 circle, the selected one marked
     */
    function chart(results, selected) {
        const placed = results.filter(function (r) { return r.placed; });

        if (!placed.length) {
            return "";
        }

        const width = 760;
        const height = 520;
        const margin = 40;
        const lons = placed.map(function (r) { return r.longitude; });
        const ys = placed.map(function (r) { return mercator(r.latitude); });
        let x0 = Math.min.apply(null, lons);
        let x1 = Math.max.apply(null, lons);
        let y0 = Math.min.apply(null, ys);
        let y1 = Math.max.apply(null, ys);
        // At least 10' across, and some room round the fixes
        const span = Math.max(x1 - x0, y1 - y0, 10 / 60) * 1.2;
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const scale = Math.min((width - 2 * margin) / span, (height - 2 * margin) / span);
        x0 = cx - (width / 2) / scale;
        x1 = cx + (width / 2) / scale;
        y0 = cy - (height / 2) / scale;
        y1 = cy + (height / 2) / scale;

        const px = function (lon) { return (lon - x0) * scale; };
        const py = function (lat) { return (y1 - mercator(lat)) * scale; };
        const parts = ['<svg class="curve chart" viewBox="0 0 ' + width + " " + height + '" role="img" ' +
            'aria-label="The fixes on a chart">'];

        // The graticule, labelled at the edges
        const step = graticuleStep(span);
        const latLow = Math.max(-85, Math.floor(inverse(y0) / step) * step);
        const latHigh = Math.min(85, inverse(y1));

        for (let lon = Math.ceil(x0 / step) * step; lon <= x1; lon += step) {
            parts.push('<line class="grid" x1="' + px(lon).toFixed(1) + '" x2="' + px(lon).toFixed(1) +
                '" y1="0" y2="' + height + '"/>');
            parts.push('<text class="axis" x="' + (px(lon) + 3).toFixed(1) + '" y="' + (height - 6) + '">' +
                gridLabel(((lon + 540) % 360) - 180, step, "E", "W") + "</text>");
        }

        for (let lat = latLow; lat <= latHigh; lat += step) {
            if (lat < inverse(y0)) {
                continue;
            }

            parts.push('<line class="grid" x1="0" x2="' + width + '" y1="' + py(lat).toFixed(1) + '" y2="' +
                py(lat).toFixed(1) + '"/>');
            parts.push('<text class="axis" x="4" y="' + (py(lat) - 3).toFixed(1) + '">' + gridLabel(lat, step, "N", "S") +
                "</text>");
        }

        // The track, then each fix: its CEP50 as a circle, a nautical mile a minute of latitude
        parts.push('<polyline class="line track" points="' + placed.map(function (r) {
            return px(r.longitude).toFixed(1) + "," + py(r.latitude).toFixed(1);
        }).join(" ") + '"/>');

        // Fixes in the same place on the chart share one label: "3, 4"
        const labels = {};

        placed.forEach(function (r) {
            const key = Math.round(px(r.longitude) / 6) + "," + Math.round(py(r.latitude) / 6);
            labels[key] = labels[key] || { x: px(r.longitude), y: py(r.latitude), numbers: [] };
            labels[key].numbers.push(r.index + 1);
        });

        placed.forEach(function (r) {
            const x = px(r.longitude);
            const y = py(r.latitude);
            const radius = (mercator(r.latitude + r.cep50 / 60) - mercator(r.latitude)) * scale;
            const chosen = selected === r.index;

            if (radius > 2) {
                parts.push('<circle class="spread" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' +
                    radius.toFixed(1) + '"/>');
            }

            parts.push('<circle class="' + (chosen ? "left-out" : "used") + '" cx="' + x.toFixed(1) + '" cy="' +
                y.toFixed(1) + '" r="' + (chosen ? 7 : 5) + '"><title>' + (r.index + 1) + ": " + r.fixTime + ", " +
                latitude(r.latitude) + " " + longitude(r.longitude) + "</title></circle>");
        });

        Object.keys(labels).forEach(function (key) {
            const l = labels[key];
            const numbers = l.numbers.length > 4 ? l.numbers.slice(0, 3).join(", ") + " … " +
                l.numbers[l.numbers.length - 1] : l.numbers.join(", ");
            parts.push('<text class="axis" x="' + (l.x + 9).toFixed(1) + '" y="' + (l.y - 7).toFixed(1) + '">' + numbers +
                "</text>");
        });

        parts.push("</svg>");
        return parts.join("");
    }

    // Mercator's y back to a latitude
    function inverse(y) {
        return (2 * Math.atan(Math.exp(y * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI;
    }

    // The results asked for at once: the latest first, earlier ones on request
    const PAGE = 200;

    function Model() {
        const self = this;
        self.voyage = ko.observable(null);
        self.selected = ko.observable(null);
        self.sights = ko.observableArray([]);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.fixesOnly = ko.observable(true);

        self.summary = ko.pureComputed(function () {
            const v = self.voyage();

            if (!v) {
                return "";
            }

            if (!v.present || !v.count) {
                return "No results yet: every calculation on the device is logged here.";
            }

            const fixes = v.results.filter(function (r) { return r.placed; }).length;
            const shown = v.from > 0 ? "; the latest " + v.results.length + " shown, " + fixes + " of them fixes" :
                ", " + fixes + " of them fixes";
            return v.count + " calculations in the result log" + shown + "; history copy " + v.place + ".";
        });

        self.rows = ko.pureComputed(function () {
            const v = self.voyage();
            const only = self.fixesOnly();
            return v ? v.results.filter(function (r) { return !only || r.placed; }).map(function (r) {
                return {
                    index: r.index,
                    number: r.index + 1,
                    time: r.fixTime || r.earliest || "",
                    outcome: r.outcome + (r.shape ? ", " + r.shape : "") + (r.legendary ? ", legendary" : ""),
                    position: r.placed ? latitude(r.latitude) + " " + longitude(r.longitude) : "",
                    cep: r.placed ? r.cep50.toFixed(1) + " / " + r.cep75.toFixed(1) + " nm" : "",
                    sights: r.used + " of " + r.sights,
                    run: r.runSpeed > 0 ? r.runCourse.toFixed(0) + "° " + r.runSpeed.toFixed(1) + " kn" : "",
                    rowClass: r.placed ? "" : "unread"
                };
            }) : [];
        });

        self.svg = ko.pureComputed(function () {
            const v = self.voyage();
            return v ? chart(v.results, self.selected()) : "";
        });

        function ask(query) {
            return fetch("/api/voyage?" + query).then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            });
        }

        // The latest PAGE results first: a voyage's log runs long, and the device reads each by its index
        self.load = function () {
            self.busy(true);
            self.status("Asking the device for its result log");

            ask("last=" + PAGE).then(function (voyage) {
                self.voyage(voyage);
                self.status("");
            }).catch(function (problem) {
                self.status("The result log could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };

        self.earlier = ko.pureComputed(function () {
            const v = self.voyage();
            return v && v.from > 0 ? Math.min(PAGE, v.from) : 0;
        });

        // The page before the ones shown, put in front of them
        self.loadEarlier = function () {
            const v = self.voyage();
            const from = Math.max(0, v.from - PAGE);
            self.busy(true);
            self.status("Asking the device for results " + (from + 1) + " to " + v.from);

            ask("from=" + from + "&count=" + (v.from - from)).then(function (page) {
                const now = self.voyage();
                self.voyage(Object.assign({}, now, { from: page.from, results: page.results.concat(now.results) }));
                self.status("");
            }).catch(function (problem) {
                self.status("The earlier results could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };

        /*
         * The result log cleared, every copy (the user, 2026-12-27): guarded more than by a question, as it is the
         * voyage's record. The device shows a code on its own screen, which is typed here; one try, two minutes
         */
        self.clear = function () {
            const v = self.voyage();

            if (!window.confirm("Clear the result log, every copy of it on the card and in the flash" +
                (v && v.count ? ", " + v.count + " calculations" : "") + "? The device will show a code to type here.")) {
                return;
            }

            self.busy(true);
            fetch("/api/results?do=ask", { method: "POST" }).then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function () {
                const code = window.prompt("The code on the device's screen, six digits; within two minutes:");

                if (code === null) {
                    self.status("The result log kept: no code typed (the device's code runs out by itself)");
                    return null;
                }

                return fetch("/api/results?do=clear&code=" + encodeURIComponent(code.replace(/\s/g, "")),
                    { method: "POST" }).then(function (response) {
                    if (!response.ok) {
                        return response.text().then(function (text) { throw new Error(text || response.status); });
                    }
                    self.status("The result log cleared");
                    self.selected(null);
                    self.sights([]);
                    return ask("last=" + PAGE).then(function (voyage) { self.voyage(voyage); });
                });
            }).catch(function (problem) {
                self.status("The result log was not cleared: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };

        // One result's sights, as they were at its calculation
        self.show = function (row) {
            self.selected(row.index);
            self.sights([]);
            self.status("Asking the device for the sights of result " + row.number);

            fetch("/api/voyage?result=" + row.index).then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function (answer) {
                self.sights((answer.sights || []).map(function (s) {
                    return {
                        number: s.number,
                        body: s.body,
                        time: s.time,
                        sextant: s.sextant.toFixed(3) + "°",
                        ho: s.observedAltitude.toFixed(3) + "°",
                        zn: s.azimuth.toFixed(1) + "°",
                        gha: s.greenwichHourAngle.toFixed(3) + "°",
                        dec: s.declination.toFixed(3) + "°",
                        residual: s.residual.toFixed(1) + " nm",
                        state: s.state,
                        rowClass: s.state === "used" ? "" : "bad"
                    };
                }));
                self.status("");
            }).catch(function (problem) {
                self.status("The sights could not be read: " + problem.message);
            });
        };
    }

    return { Model: Model, latitude: latitude, longitude: longitude };
})();
