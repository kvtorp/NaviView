/*
 * The deviation card (NaviPuter's todo 4.3): every number as the device works it out, from /api/deviation, its own
 * code fitting the curve of Archibald Smith to the compass log; the page only draws and prints it. The table by the
 * compass heading at 15 degrees, as a deviation card has it, the table to steer by, the curve with the observations
 * behind it, and the fit.
 */

const NaviDeviation = (function () {
    const TERM_NAMES = ["A", "B", "C", "D", "E"];
    const TERM_MEANINGS = ["constant", "semicircular, fore and aft", "semicircular, athwartships",
        "quadrantal", "quadrantal"];

    // 045°, the way a compass card reads
    function heading(degrees) {
        const whole = Math.round(degrees) % 360;
        return String(whole).padStart(3, "0") + "°";
    }

    // 2.3°E, 1.0°W, as the navigator writes deviation
    function deviation(degrees) {
        const tenths = Math.round(Math.abs(degrees) * 10) / 10;
        return tenths === 0 ? "0.0°" : tenths.toFixed(1) + "°" + (degrees > 0 ? "E" : "W");
    }

    // A Julian date as a UTC date and time; none for 0, the time not set
    function utc(julianDate) {
        if (!julianDate) {
            return "";
        }
        const date = new Date((julianDate - 2440587.5) * 86400000);
        return date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
    }

    /*
     * The curve and the observations drawn round the compass: the compass heading as the bearing from the centre,
     * north up and clockwise, as the card in the binnacle; the zero circle the reference, east deviation outside it,
     * west inside, a ring at every few degrees
     */
    function plot(card) {
        const size = 520;
        const centre = size / 2;
        const zero = 150;
        // Scaled to the curve and the observations in it: one left out, as a misread, is drawn at the edge
        const values = card.table.map(function (r) { return Math.abs(r.deviation); })
            .concat(card.log.filter(function (o) { return o.used; }).map(function (o) { return Math.abs(o.deviation); }));
        const span = Math.max(1, Math.ceil(Math.max.apply(null, values.concat([0]))));
        const step = span <= 4 ? 1 : span <= 10 ? 2 : 5;
        const top = Math.ceil(span / step) * step;
        const scale = 90 / top;
        const at = function (compass, dev) {
            const r = zero + scale * Math.max(-top, Math.min(top, dev));
            const a = compass * Math.PI / 180;
            return [centre + r * Math.sin(a), centre - r * Math.cos(a)];
        };
        const fixed = function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); };
        const parts = [];

        parts.push('<svg class="curve polar" viewBox="0 0 ' + size + " " + size + '" role="img" ' +
            'aria-label="The deviation curve round the compass: east outside the zero circle, west inside">');

        for (let d = -top; d <= top; d += step) {
            parts.push('<circle class="' + (d === 0 ? "zero" : "grid") + '" cx="' + centre + '" cy="' + centre +
                '" r="' + (zero + scale * d).toFixed(1) + '"/>');
            const label = at(15, d);
            parts.push('<text class="axis ring" x="' + (label[0] + 4) + '" y="' + (label[1] - 3) + '">' +
                (d === 0 ? "0°" : Math.abs(d) + "°" + (d > 0 ? "E" : "W")) + "</text>");
        }

        for (let h = 0; h < 360; h += 30) {
            const inner = at(h, -top);
            const outer = at(h, top);
            const name = at(h, top + 14 / scale);
            parts.push('<line class="grid" x1="' + inner[0].toFixed(1) + '" y1="' + inner[1].toFixed(1) + '" x2="' +
                outer[0].toFixed(1) + '" y2="' + outer[1].toFixed(1) + '"/>');
            parts.push('<text class="axis" x="' + name[0].toFixed(1) + '" y="' + (name[1] + 4).toFixed(1) +
                '" text-anchor="middle">' + heading(h) + "</text>");
        }

        // The curve through the table's points, closed round
        if (card.table.length) {
            const points = card.table.map(function (r) { return fixed(at(r.compass, r.deviation)); });
            parts.push('<polygon class="line" points="' + points.join(" ") + '"/>');
        }

        card.log.forEach(function (o) {
            const p = at(o.compass, o.deviation);
            parts.push('<circle class="' + (o.used ? "used" : "left-out") + '" cx="' + p[0].toFixed(1) + '" cy="' +
                p[1].toFixed(1) + '" r="5"><title>' + heading(o.compass) + " compass, " + deviation(o.deviation) +
                (o.used ? "" : ", left out") + "</title></circle>");
        });

        parts.push("</svg>");
        return parts.join("");
    }

    function Model(fromDevice) {
        const self = this;
        self.card = ko.observable(null);
        self.status = ko.observable(fromDevice ? "" : "The deviation card is worked out by the device: open this " +
            "page from the device's web view");
        self.busy = ko.observable(false);
        self.fromDevice = fromDevice;

        self.fit = ko.pureComputed(function () {
            const c = self.card();

            if (!c || !c.curve) {
                return "";
            }

            const k = c.curve;
            const terms = TERM_NAMES.slice(0, k.terms).join(" ");
            return k.terms + " terms (" + terms + ") from " + k.observations + " observations; " + (k.checked ?
                "residuals rms " + k.rms.toFixed(2) + "°, the largest " + k.largest.toFixed(2) + "°" :
                "unchecked: no more observations than terms");
        });

        self.terms = ko.pureComputed(function () {
            const c = self.card();
            return c && c.curve ? TERM_NAMES.map(function (name, i) {
                return { name: name, meaning: TERM_MEANINGS[i], value: i < c.curve.terms ?
                    (c.curve.coefficients[i] >= 0 ? "+" : "") + c.curve.coefficients[i].toFixed(2) + "°" : "not fitted" };
            }) : [];
        });

        self.made = ko.pureComputed(function () {
            const c = self.card();
            return c ? "Device " + c.device + (c.now ? ", the device's time " + utc(c.now) : ", the time not set") : "";
        });

        self.table = ko.pureComputed(function () {
            const c = self.card();
            return c ? c.table.map(function (r) {
                return { compass: heading(r.compass), deviation: deviation(r.deviation), magnetic: heading(r.magnetic) };
            }) : [];
        });

        self.steer = ko.pureComputed(function () {
            const c = self.card();
            return c ? c.steer.map(function (r) {
                return { magnetic: heading(r.magnetic), compass: heading(r.compass), deviation: deviation(r.deviation) };
            }) : [];
        });

        self.observations = ko.pureComputed(function () {
            const c = self.card();
            return c ? c.log.map(function (o) {
                return { slot: o.slot, what: o.kind === "body" ? o.body + " dead ahead" : "card entry",
                    when: utc(o.julianDate), compass: heading(o.compass), deviation: deviation(o.deviation),
                    residual: o.residual === null ? "" : (o.residual >= 0 ? "+" : "") + o.residual.toFixed(2) + "°",
                    used: o.used ? "in the curve" : "left out", usedClass: o.used ? "" : "unread" };
            }) : [];
        });

        self.curveSvg = ko.pureComputed(function () {
            const c = self.card();
            return c && (c.table.length || c.log.length) ? plot(c) : "";
        });

        self.load = function () {
            if (!fromDevice) {
                return;
            }

            self.busy(true);
            self.status("Asking the device");

            fetch("/api/deviation").then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function (card) {
                self.card(card);
                self.status(!card.logRead ? "The compass log could not be read" : !card.curve ?
                    "No curve: the compass log has no observation in use" : "");
            }).catch(function (problem) {
                self.status("The deviation card could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };

        self.print = function () {
            window.print();
        };
    }

    return { Model: Model, heading: heading, deviation: deviation };
})();
