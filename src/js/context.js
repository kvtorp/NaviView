/*
 * Now and the origin, in sight on every view (the user, 2026-12-28): most of what the device works out is for now at
 * the origin, and many changes set one or the other. Both are read from the device (/api/state, /api/places) when the
 * page opens, after every change the page posts, and each minute with the battery (/api/vitals).
 */

const NaviContext = (function () {
    const listeners = [];
    const original = window.fetch.bind(window);
    let pending = null;

    // A change posted to the device may have set now or the origin: read both again once it is answered
    window.fetch = function (resource, options) {
        const answer = original(resource, options);

        if (options && options.method === "POST") {
            answer.then(function (response) {
                if (response.ok) {
                    reread();
                }
            }).catch(function () {});
        }

        return answer;
    };

    function reread() {
        window.clearTimeout(pending);
        pending = window.setTimeout(function () {
            listeners.forEach(function (listener) { listener(); });
        }, 150);
    }

    function readJson(path) {
        return original(path).then(function (response) {
            return response.ok ? response.json() : null;
        });
    }

    const models = [];

    // A time in a text, as the device writes them: the date and the time of day, to the minute or the second
    function timeIn(text) {
        const found = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?/.exec(String(text || ""));
        return found ? { date: found[1], time: found[2] + (found[3] || ":00") } : null;
    }

    function setNow(element) {
        const date = element.dataset.date;
        const time = element.dataset.time;
        element.disabled = true;
        original("/api/state?set=now&date=" + date + "&time=" + encodeURIComponent(time), { method: "POST" })
            .then(function (response) {
            return response.ok ? "" : response.text().then(function (text) { return text || "The device answered " +
                response.status; });
        }).catch(function () {
            return "The device did not answer";
        }).then(function (problem) {
            element.disabled = false;
            models.forEach(function (model) { model.problem(problem ? "Now not set to " + date + " " + time + ": " +
                problem : ""); });
            reread();
        });
    }

    /*
     * A small clock beside a time: now set to it on the device. Hidden when the text holds no time. Its own click, so
     * that a row that opens on a click does not open as well
     */
    ko.bindingHandlers.setsNow = {
        init: function (element) {
            element.type = "button";
            element.className = "set-now";
            element.innerHTML = '<svg viewBox="-8 -8 16 16" width="16" height="16"><circle r="6.5"></circle>' +
                '<path d="M 0 -4.2 V 0 L 3 2"></path></svg>';
            element.addEventListener("click", function (event) {
                event.stopPropagation();
                setNow(element);
            });
        },
        update: function (element, valueAccessor) {
            const at = timeIn(ko.unwrap(valueAccessor()));
            element.style.display = at ? "" : "none";

            if (at) {
                element.dataset.date = at.date;
                element.dataset.time = at.time;
                element.title = "Set now to " + at.date + " " + at.time + " UTC";
            }
        }
    };

    function Model() {
        const self = this;
        models.push(self);
        self.now = ko.observable(null);
        self.problem = ko.observable("");
        self.origin = ko.observable(null);
        self.battery = ko.observable("");
        // Told when now or the origin is no longer what it was
        self.changed = null;

        self.nowText = ko.pureComputed(function () {
            const now = self.now();
            return !now ? "" : now.set ? now.date + " " + now.time + " UTC" : "Not set";
        });

        self.originText = ko.pureComputed(function () {
            const origin = self.origin();
            return !origin ? "" : origin.provenance === "none" ? "Not set" :
                NaviWaypoints.position(origin.latitude, origin.longitude);
        });

        self.originNote = ko.pureComputed(function () {
            const origin = self.origin();

            if (!origin || origin.provenance === "none") {
                return "";
            }

            return [origin.description, origin.provenance === "set" ? "" : origin.provenance]
                .filter(function (t) { return t; }).join(", ");
        });

        self.originMap = ko.pureComputed(function () {
            const origin = self.origin();
            return origin && origin.provenance !== "none" ? NaviWaypoints.mapLink(origin.latitude, origin.longitude) : "";
        });

        function key() {
            return JSON.stringify([self.now(), self.origin()]);
        }

        self.read = function () {
            const before = key();
            return Promise.all([readJson("/api/state"), readJson("/api/places")]).then(function (answers) {
                self.now(answers[0] ? answers[0].now : null);
                self.origin(answers[1] ? answers[1].origin : null);

                if (before !== key() && before !== JSON.stringify([null, null]) && self.changed) {
                    self.changed();
                }
            }).catch(function () {});
        };

        self.readBattery = function () {
            readJson("/api/vitals").then(function (vitals) {
                self.battery(vitals && vitals.batteryLevel >= 0 ? vitals.batteryLevel + "%" : "");
            }).catch(function () {
                self.battery("");
            });
        };

        listeners.push(self.read);
        self.read();
        self.readBattery();
        window.setInterval(function () {
            self.read();
            self.readBattery();
        }, 60000);
    }

    return { Model: Model };
})();
