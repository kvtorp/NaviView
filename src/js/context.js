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

    function Model() {
        const self = this;
        self.now = ko.observable(null);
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
