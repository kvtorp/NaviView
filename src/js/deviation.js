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

    // The curve and the observations drawn: compass heading along, deviation up, east above the line
    function plot(card) {
        const width = 720;
        const height = 260;
        const left = 48;
        const right = 12;
        const top = 12;
        const bottom = 28;
        const values = card.table.map(function (r) { return Math.abs(r.deviation); })
            .concat(card.log.map(function (o) { return Math.abs(o.deviation); }));
        const span = Math.max(1, Math.ceil(Math.max.apply(null, values.concat([0]))));
        const x = function (h) { return left + (width - left - right) * h / 360; };
        const y = function (d) { return top + (height - top - bottom) * (span - d) / (2 * span); };
        const parts = [];

        parts.push('<svg class="curve" viewBox="0 0 ' + width + " " + height + '" role="img" ' +
            'aria-label="The deviation curve by the compass heading">');

        for (let h = 0; h <= 360; h += 45) {
            parts.push('<line class="grid" x1="' + x(h) + '" y1="' + top + '" x2="' + x(h) + '" y2="' +
                (height - bottom) + '"/>');
            parts.push('<text class="axis" x="' + x(h) + '" y="' + (height - 8) + '" text-anchor="middle">' +
                heading(h) + "</text>");
        }

        for (let d = -span; d <= span; d += Math.max(1, Math.round(span / 4))) {
            parts.push('<line class="' + (d === 0 ? "zero" : "grid") + '" x1="' + left + '" y1="' + y(d) + '" x2="' +
                (width - right) + '" y2="' + y(d) + '"/>');
            parts.push('<text class="axis" x="' + (left - 6) + '" y="' + (y(d) + 4) + '" text-anchor="end">' +
                (d === 0 ? "0°" : Math.abs(d) + "°" + (d > 0 ? "E" : "W")) + "</text>");
        }

        // The curve through the table's points, closed round from 345 to 360 by the 000 row
        if (card.table.length) {
            const points = card.table.concat([{ compass: 360, deviation: card.table[0].deviation }])
                .map(function (r) { return x(r.compass).toFixed(1) + "," + y(r.deviation).toFixed(1); });
            parts.push('<polyline class="line" points="' + points.join(" ") + '"/>');
        }

        card.log.forEach(function (o) {
            parts.push('<circle class="' + (o.used ? "used" : "left-out") + '" cx="' + x(o.compass).toFixed(1) +
                '" cy="' + y(Math.max(-span, Math.min(span, o.deviation))).toFixed(1) + '" r="5"><title>' +
                heading(o.compass) + " compass, " + deviation(o.deviation) + (o.used ? "" : ", left out") +
                "</title></circle>");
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
