/*
 * The time log (/api/times, todo 4.1): every time sight the device has taken, the watch's time, the time found and the
 * watch's error, and the watch's rate as the device fits it. The page draws what the device worked out.
 */

const NaviTimes = (function () {
    // Seconds as "+8 min 38 s", the watch ahead positive
    function seconds(s) {
        const sign = s < 0 ? "−" : "+";
        const a = Math.abs(s);
        return a < 60 ? sign + a.toFixed(1) + " s" :
            sign + Math.floor(a / 60) + " min " + (a % 60).toFixed(0) + " s";
    }

    // The errors against the time found, and the device's line through them where it gives a rate
    function plot(entries, rate) {
        const found = entries.filter(function (e) { return e.found; });

        if (!found.length) {
            return "";
        }

        const width = 720;
        const height = 300;
        const left = 70;
        const right = 20;
        const top = 20;
        const bottom = 40;
        const xs = found.map(function (e) { return e.foundJulianDate; });
        const ys = found.map(function (e) { return e.errorSeconds; });
        let x0 = Math.min.apply(null, xs);
        let x1 = Math.max.apply(null, xs);
        let y0 = Math.min.apply(null, ys.concat([0]));
        let y1 = Math.max.apply(null, ys.concat([0]));

        if (x1 - x0 < 1 / 24) {
            x0 -= 1 / 48;
            x1 += 1 / 48;
        }

        const ySpan = Math.max(y1 - y0, 10);
        y0 -= ySpan * 0.1;
        y1 += ySpan * 0.1;

        const px = function (x) { return left + (x - x0) / (x1 - x0) * (width - left - right); };
        const py = function (y) { return top + (y1 - y) / (y1 - y0) * (height - top - bottom); };
        const parts = ['<svg class="curve" viewBox="0 0 ' + width + " " + height + '" role="img" ' +
            'aria-label="The watch\'s error at each time sight">'];

        // Seconds across at a round step, the zero line stronger
        const ystep = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200, 1800, 3600].find(function (s) {
            return (y1 - y0) / s <= 8;
        }) || 7200;

        for (let y = Math.ceil(y0 / ystep) * ystep; y <= y1; y += ystep) {
            parts.push('<line class="' + (y === 0 ? "zero" : "grid") + '" x1="' + left + '" x2="' + (width - right) +
                '" y1="' + py(y).toFixed(1) + '" y2="' + py(y).toFixed(1) + '"/>');
            parts.push('<text class="axis" x="' + (left - 6) + '" y="' + (py(y) + 4).toFixed(1) +
                '" text-anchor="end">' + y + " s</text>");
        }

        // Time along: hours of UTC within two days, else dates at midnight
        const hours = (x1 - x0) * 24;
        const short = hours < 48;
        const step = short ? ([0.25, 0.5, 1, 2, 3, 6, 12].find(function (h) { return hours / h <= 8; }) || 12) / 24 :
            Math.max(1, Math.ceil((x1 - x0) / 8));
        // Julian dates begin at noon: midnight is at .5
        const first = Math.ceil((x0 - 0.5) / step) * step + 0.5;

        for (let d = first; d <= x1; d += step) {
            const iso = new Date((d - 2440587.5) * 86400000).toISOString();
            parts.push('<line class="grid" x1="' + px(d).toFixed(1) + '" x2="' + px(d).toFixed(1) + '" y1="' + top +
                '" y2="' + (height - bottom) + '"/>');
            parts.push('<text class="axis" x="' + px(d).toFixed(1) + '" y="' + (height - bottom + 18) +
                '" text-anchor="middle">' + (short ? iso.slice(11, 16) : iso.slice(5, 10)) + "</text>");
        }

        if (rate.rated) {
            const last = Math.max.apply(null, xs);
            const at = function (x) { return rate.errorAtLast + rate.secondsPerDay * (x - last); };
            parts.push('<line class="line" x1="' + px(x0).toFixed(1) + '" y1="' + py(at(x0)).toFixed(1) + '" x2="' +
                px(x1).toFixed(1) + '" y2="' + py(at(x1)).toFixed(1) + '"/>');
        }

        found.forEach(function (e) {
            parts.push('<circle class="used" cx="' + px(e.foundJulianDate).toFixed(1) + '" cy="' +
                py(e.errorSeconds).toFixed(1) + '" r="5"><title>' + e.body + ", " + e.foundTime + ": " +
                seconds(e.errorSeconds) + "</title></circle>");
        });

        parts.push("</svg>");
        return parts.join("");
    }

    function Model() {
        const self = this;
        self.log = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");

        self.summary = ko.pureComputed(function () {
            const log = self.log();

            if (!log) {
                return "";
            }

            if (!log.present || !log.entries.length) {
                return "No time sights yet: each lunar distance taken on the device is logged here.";
            }

            const r = log.rate;
            const found = log.entries.filter(function (e) { return e.found; }).length;
            const of = log.entries.length + " time sights, " + found + " of them giving a time.";

            if (r.points === 0) {
                return of + " None found a time: no error to show.";
            }

            if (!r.rated) {
                return of + " The watch " + seconds(r.errorAtLast) + " (by the mean of the sights). " +
                    "No rate yet: that takes sights an hour apart or more, better days.";
            }

            return of + " The watch " + (r.secondsPerDay >= 0 ? "gains " : "loses ") +
                Math.abs(r.secondsPerDay).toFixed(2) + " s a day, " + seconds(r.errorAtLast) +
                " at the last sight; from " + r.points + " sights over " + r.spanDays.toFixed(1) +
                " days, scattered " + r.rms.toFixed(1) + " s about the line.";
        });

        self.rows = ko.pureComputed(function () {
            const log = self.log();
            return log ? log.entries.map(function (e) {
                return {
                    line: e.line + 1,
                    body: e.body,
                    watch: e.watch,
                    found: e.found ? e.foundTime : e.outcome,
                    error: e.found ? seconds(e.errorSeconds) : "",
                    distance: e.measured.toFixed(2) + "°" + (e.farLimb ? ", far limb" : ", near limb"),
                    index: e.indexCorrectionMinutes.toFixed(1) + "'",
                    place: e.placeName + " " + e.latitude.toFixed(2) + ", " + e.longitude.toFixed(2),
                    rate: Math.abs(e.rateMinutesPerHour).toFixed(1) + "'/h",
                    position: "±" + e.positionSeconds.toFixed(0) + " s",
                    rowClass: e.found ? "" : "unread"
                };
            }) : [];
        });

        self.svg = ko.pureComputed(function () {
            const log = self.log();
            return log ? plot(log.entries, log.rate) : "";
        });

        self.load = function () {
            self.busy(true);
            self.status("Asking the device for its time log");

            fetch("/api/times").then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function (log) {
                self.log(log);
                self.status("");
            }).catch(function (problem) {
                self.status("The time log could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };
    }

    return { Model: Model, seconds: seconds };
})();
