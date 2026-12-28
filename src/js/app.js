/*
 * NaviView's page: what the device knows, shown where its small screen cannot show it. The device works everything
 * out with its own code and answers in JSON; the page computes nothing the device can (the user, 2026-12-26). The
 * files: the list, the device's file check streamed file by file, a file's bytes or text on request.
 */

(function () {
    // Text the page shows as it is, such as the card's licences and the device's log
    const TEXT_FILE = /\.(txt|md|csv)$/;
    // The most of a text shown: a collection's CSV runs to megabytes
    const TEXT_SHOWN = 200000;

    function FileEntry(path, size) {
        const self = this;
        self.path = path;
        self.size = size;
        self.textual = TEXT_FILE.test(path);
        self.text = ko.observable("");
        // The device's file check's word on it, when a check has reached it: { label, verdict, reason }, the verdict
        // "checking" while the device reads it
        self.check = ko.observable(null);

        self.state = ko.pureComputed(function () {
            const c = self.check();
            return !c ? "" : c.verdict === "bad" ? "DAMAGED" : c.verdict;
        });

        self.stateClass = ko.pureComputed(function () {
            const c = self.check();
            return !c ? "unread" : c.verdict === "bad" ? "damaged" : c.verdict === "sound" ? "sound" :
                c.verdict === "checking" ? "checking" : "unread";
        });
    }

    // A response's body as lines of JSON as they come, each given to take
    function readLines(response, take) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let held = "";

        function next() {
            return reader.read().then(function (piece) {
                held += decoder.decode(piece.value || new Uint8Array(0), { stream: !piece.done });
                const lines = held.split("\n");
                held = piece.done ? "" : lines.pop();
                lines.filter(function (l) { return l.trim(); }).forEach(function (l) { take(JSON.parse(l)); });
                return piece.done ? null : next();
            });
        }

        return next();
    }

    function ViewModel() {
        const self = this;
        self.files = ko.observableArray([]);
        self.selected = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.night = ko.observable(localStorage.getItem("naviview-night") === "1");
        // The last check's reports in the order the device gave them, and its last line
        self.reports = ko.observableArray([]);
        self.checkDone = ko.observable(null);

        self.problems = ko.pureComputed(function () {
            return self.reports().filter(function (r) { return r.verdict === "bad"; });
        });

        self.summary = ko.pureComputed(function () {
            const d = self.checkDone();

            if (!d) {
                return self.files().length ? self.files().length + " files" : "";
            }

            return "The " + d.files + " files checked in " + Math.round(d.ms / 1000) + " s: " + d.sound + " sound" +
                (d.absent ? ", " + d.absent + " absent, as allowed" : "") + (d.bad ? ", " + d.bad + " DAMAGED" : "") +
                (d.marked ? ". Damaged copies are marked: repair them on the device, Device > Health > File repair" : "");
        });

        self.toggleNight = function () {
            self.night(!self.night());
            localStorage.setItem("naviview-night", self.night() ? "1" : "0");
        };

        self.select = function (entry) {
            self.selected(entry);
        };

        // The views: the files, the device's state, the voyage, the sky, the plan, the time log, the deviation card, the
        // device's log, the licences, the WiFi
        self.views = [{ key: "files", title: "Files" }, { key: "state", title: "State" }, { key: "waypoints", title: "Waypoints" }, { key: "routes", title: "Routes" }, { key: "calculate", title: "Calculate" }, { key: "almanac", title: "Almanac" }, { key: "voyage", title: "Voyage" }, { key: "sky", title: "Sky" }, { key: "twilight", title: "Twilight" },
            { key: "plan", title: "Plan" },
            { key: "times", title: "Time" }, { key: "deviation", title: "Deviation card" },
            { key: "log", title: "Device log" }, { key: "licences", title: "Licences" }, { key: "wifi", title: "WiFi" }];
        self.view = ko.observable("files");
        self.deviation = new NaviDeviation.Model();
        self.licences = new NaviLicences.Model(self.files);
        self.wifi = new NaviWifi.Model();
        self.times = new NaviTimes.Model();
        self.sky = new NaviSky.Model();
        self.plan = new NaviPlan.Model();
        self.state = new NaviState.Model();
        self.waypoints = new NaviWaypoints.Model();
        self.routes = new NaviRoutes.Model();
        self.calculate = new NaviCalculate.Model();
        self.almanac = new NaviAlmanac.Model();
        self.skyTime = new NaviSkyTime.Model();
        self.twilight = new NaviTwilight.Model();

        // Now, the origin and the battery, in sight on every view. When now or the origin changes, the sky read for the
        // old one is read again when next shown; the other views read theirs each time they are shown
        self.context = new NaviContext.Model();
        self.skyStale = false;
        self.context.changed = function () {
            self.skyStale = !!self.sky.sky();
        };
        self.goTo = function (key) {
            return function () {
                self.show(self.views.filter(function (v) { return v.key === key; })[0]);
            };
        };
        // A change in one shown in the other, once each has been read
        self.sky.changed = function () {
            if (self.plan.plan()) {
                self.plan.load();
            }
        };
        self.plan.changed = function () {
            if (self.sky.sky()) {
                self.sky.load();
            }
        };
        self.voyage = new NaviVoyage.Model();
        self.deviceLog = new NaviDeviceLog.Model(self.files);

        self.show = function (view) {
            self.view(view.key);

            if (view.key === "deviation" && !self.deviation.card() && !self.deviation.busy()) {
                self.deviation.load();
            }

            if (view.key === "licences") {
                self.licences.load();
            }

            if (view.key === "wifi") {
                self.wifi.load();
            }

            // Read once when first shown; Read it again for later
            if (view.key === "times" && !self.times.log() && !self.times.busy()) {
                self.times.load();
            }

            if (view.key === "sky" && (!self.sky.sky() || self.skyStale) && !self.sky.busy()) {
                self.skyStale = false;
                self.sky.load();
            }

            if (view.key === "waypoints" && !self.waypoints.busy()) {
                self.waypoints.load();
            }

            if (view.key === "routes" && !self.routes.busy()) {
                self.routes.load();
            }

            if (view.key === "almanac" && !self.almanac.busy()) {
                self.almanac.load();
            }

            if (view.key === "times" && !self.skyTime.busy()) {
                self.skyTime.load();
            }

            if (view.key === "twilight" && !self.twilight.chart() && !self.twilight.busy()) {
                self.twilight.load();
            }

            if (view.key === "calculate" && !self.calculate.busy()) {
                self.calculate.load();
            }

            if (view.key === "state" && !self.state.busy()) {
                self.state.load();
            }

            if (view.key === "plan" && !self.plan.plan() && !self.plan.busy()) {
                self.plan.load();
            }

            if (view.key === "voyage" && !self.voyage.voyage() && !self.voyage.busy()) {
                self.voyage.load();
            }

            if (view.key === "log" && !self.deviceLog.total() && !self.deviceLog.busy()) {
                self.deviceLog.load();
            }
        };

        function readText(entry) {
            return fetch("/files" + entry.path).then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.text();
            });
        }

        self.showText = function (entry) {
            entry.text("Reading");
            readText(entry).then(function (text) {
                entry.text(text.length > TEXT_SHOWN ? text.slice(0, TEXT_SHOWN) + "\n\n[the first " + TEXT_SHOWN +
                    " characters of " + text.length + "]" : text);
            }).catch(function (problem) {
                entry.text("Could not be read: " + problem.message);
            });
        };

        self.loadFiles = function () {
            self.busy(true);
            self.status("Reading the list of files");

            return fetch("/api/files").then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }
                return response.json();
            }).then(function (list) {
                const sorted = list.files.sort(function (a, b) { return a.path < b.path ? -1 : 1; });
                self.files(sorted.map(function (f) { return new FileEntry(f.path, f.size); }));
                self.selected(null);
                self.status(sorted.length + " files on the device");
            }).catch(function (problem) {
                self.status("The list could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        };

        /*
         * The device's file check, each file marked as the device begins it and its verdict shown as it comes; the
         * device answers nothing else meanwhile. How many files a check reads is known only at its end: the count of
         * the last one of the kind, kept in this browser, gives the "of"
         */
        function check(which) {
            const byPath = {};
            const kept = "naviview-checked-" + which;
            const expected = parseInt(localStorage.getItem(kept) || "0", 10);
            let begun = 0;
            let current = "";

            function counted() {
                return "file " + begun + (expected >= begun ? " of " + expected : "");
            }

            self.files().forEach(function (f) { f.check(null); byPath[f.path] = f; });
            self.reports([]);
            self.checkDone(null);
            self.busy(true);
            self.status("The device is checking the " + which + " files");

            return fetch("/api/check?files=" + which).then(function (response) {
                if (!response.ok) {
                    throw new Error("the device answered " + response.status);
                }

                return readLines(response, function (line) {
                    if (line.done === true) {
                        self.checkDone(line);
                        localStorage.setItem(kept, String(line.sound + line.absent + line.bad));
                    } else if (line.checking) {
                        begun++;
                        current = line.checking;
                        self.status("Checking " + current + ", " + counted());
                        if (byPath[line.path]) {
                            byPath[line.path].check({ label: line.checking, verdict: "checking", reason: "" });
                        }
                    } else if (line.progress) {
                        self.status("Checking " + current + ", " + counted() + ": " +
                            Math.round(100 * line.line / Math.max(1, line.lines)) + " %");
                    } else {
                        self.reports.push(line);
                        if (byPath[line.path]) {
                            byPath[line.path].check(line);
                        }
                    }
                });
            }).then(function () {
                self.status(self.checkDone() ? "The check is done" : "The check ended without its last line");
            }).catch(function (problem) {
                self.status("The check could not be read: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        }

        self.checkNavigation = function () {
            check("navigation");
        };

        self.checkBackground = function () {
            check("background");
        };
    }

    const model = new ViewModel();
    ko.applyBindings(model);
    model.loadFiles();
})();
