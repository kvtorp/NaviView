/*
 * The device's log (todo 4.1): the file the device logs to when Device > Maintenance > Logging is SD,
 * /sd/navi/log.txt, as it is; the errors marked, and shown alone on request. Read from the end: the latest matters.
 */

const NaviDeviceLog = (function () {
    const LOG_PATH = "/sd/navi/log.txt";
    // The most lines shown, the latest: a voyage's log runs long
    const MOST_LINES = 3000;

    function Model(files) {
        const self = this;
        self.lines = ko.observableArray([]);
        self.errorsOnly = ko.observable(false);
        // The screen's lines, which the log mirrors, left out unless asked for
        self.withScreen = ko.observable(false);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.total = ko.observable(0);

        self.present = ko.pureComputed(function () {
            return files().some(function (f) { return f.path === LOG_PATH; });
        });

        self.shown = ko.pureComputed(function () {
            const only = self.errorsOnly();
            const screen = self.withScreen();
            return self.lines().filter(function (l) { return (!only || l.error) && (screen || !l.screen); });
        });

        self.summary = ko.pureComputed(function () {
            const total = self.total();

            if (!total) {
                return "";
            }

            const errors = self.lines().filter(function (l) { return l.error; }).length;
            return total + " lines in " + LOG_PATH + (total > MOST_LINES ? ", the latest " + MOST_LINES + " shown" : "") +
                "; " + errors + " errors among them.";
        });

        // Where the log goes, as Device > Settings > Logging chooses: the card's file, Serial, or nowhere
        self.state = ko.observable(null);
        self.destination = ko.observable("");

        self.goes = ko.pureComputed(function () {
            const s = self.state();

            if (!s) {
                return "";
            }

            const kb = (s.size / 1024).toFixed(s.size < 10240 ? 1 : 0);
            return "The device logs to " + s.goes + (s.goes !== s.chosen ? " (" + s.chosen + " chosen, not to be had)" :
                "") + "; the file on the card " + (s.present ? "holds " + kb + " KB." : "is not there.");
        });

        function logState(answer) {
            self.state(answer);
            self.destination(answer.chosen.toLowerCase());
        }

        function askLog(query) {
            return fetch("/api/log" + (query ? "?" + query : ""), query ? { method: "POST" } : {}).then(function (r) {
                if (!r.ok) {
                    return r.text().then(function (text) { throw new Error(text || r.status); });
                }
                return r.json();
            }).then(logState);
        }

        // The radio clicked, by its own value: the click comes before checked has set the observable
        self.choose = function (model, event) {
            askLog("destination=" + event.target.value).then(function () {
                self.status("The device logs to " + self.state().goes + " from now on");
            }).catch(function (problem) {
                self.status("Not changed: " + problem.message);
            });
            return true;
        };

        self.clear = function () {
            const s = self.state();

            if (!window.confirm("Clear the device's log on the card" + (s && s.present ? ", " +
                (s.size / 1024).toFixed(0) + " KB" : "") + "?")) {
                return;
            }

            askLog("do=clear").then(function () {
                self.lines([]);
                self.total(0);
                self.status("The log cleared");
            }).catch(function (problem) {
                self.status("Not cleared: " + problem.message);
            });
        };

        self.load = function () {
            self.busy(true);
            self.status("Reading the device's log");
            askLog("").catch(function () {});

            fetch("/files" + LOG_PATH).then(function (response) {
                if (response.status === 404) {
                    throw new Error("there is none: logging to SD, above or on the device, makes one");
                }
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.text();
            }).then(function (text) {
                const all = text.replace(/\r/g, "").split("\n").filter(function (l) { return l.length; });
                self.total(all.length);
                self.lines(all.slice(-MOST_LINES).map(function (l) {
                    return { text: l, error: /^ER\d{4}/.test(l), boot: /^STATUS Started/.test(l),
                        screen: /^SCREEN/.test(l) };
                }));
                self.status("");
            }).catch(function (problem) {
                self.status("The log could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };
    }

    return { Model: Model };
})();
