/*
 * NaviView's page: the files on the device, each read and checked here (navi_files.js), its header and records shown.
 * The device is the page's own server; ?device=http://192.168.4.1 reads it from a page served elsewhere, as WebStorm
 * serves it while the page is being worked on.
 */

(function () {
    const PAGE_RECORDS = 100;
    // The pauses before a file is fetched again: WiFi, or the laptop's view of it, may drop for a while, as Windows
    // does soon after joining a network without the internet (2026-12-26)
    const RETRY_MS = [5000, 20000];
    // The data files, by name; anything else on the card, a licence or a log, is not read by the definitions
    const DATA_FILE = /\.(bin|idx)$/;
    const device = new URLSearchParams(location.search).get("device") || "";

    function show(value) {
        if (Array.isArray(value)) {
            return value.length > 6 ? "[" + value.length + " values]" : "[" + value.map(show).join(", ") + "]";
        }

        if (typeof value === "number" && !Number.isInteger(value)) {
            return String(Number(value.toPrecision(10)));
        }

        return String(value);
    }

    function FileEntry(path, size) {
        const self = this;
        self.path = path;
        self.size = size;
        self.result = ko.observable(null);
        self.failed = ko.observable("");
        self.shown = ko.observable(PAGE_RECORDS);

        self.state = ko.pureComputed(function () {
            const r = self.result();
            return self.failed() ? self.failed() : !r ? "not read" : r.problems.length ? "DAMAGED" :
                r.uncheckable ? "not checked here" : "sound";
        });

        self.stateClass = ko.pureComputed(function () {
            const r = self.result();
            return self.failed() || (r && r.problems.length) ? "damaged" : !r || r.uncheckable ? "unread" : "sound";
        });

        self.description = ko.pureComputed(function () {
            const r = self.result();

            if (r && r.uncheckable) {
                return r.uncheckable;
            }

            if (!r || !r.type) {
                return "";
            }

            const c = r.counts;
            return r.type.name + " (type " + r.type.id + ", " + r.type.storage + "), " + c.records + " records: " +
                c.sound + " sound" + (c.damaged ? ", " + c.damaged + " damaged" : "") +
                (c.misplaced ? ", " + c.misplaced + " misplaced" : "") + (c.beyond ? ", " + c.beyond + " beyond" : "");
        });

        self.headerFields = ko.pureComputed(function () {
            const r = self.result();
            return r && r.header ? r.format.header.fields.map(function (f) {
                return { name: f.name + (f.unit ? " (" + f.unit + ")" : ""), value: show(r.header[f.name]) };
            }) : [];
        });

        self.recordColumns = ko.pureComputed(function () {
            const r = self.result();
            return r && r.format && r.records.length ? r.format.record.fields.map(function (f) { return f.name; }) : [];
        });

        self.recordsHeading = ko.pureComputed(function () {
            const r = self.result();
            return "Records, " + Math.min(self.shown(), r.records.length) + " of " + r.records.length;
        });

        self.shownRecords = ko.pureComputed(function () {
            const r = self.result();
            return r.records.slice(0, self.shown()).map(function (e) {
                const ok = e.sound && e.belongsAt === e.slot && !e.beyond;
                const cells = e.fields ? r.format.record.fields.map(function (f) { return show(e.fields[f.name]); }) :
                    ["checksum does not check"];

                if (e.fields && e.belongsAt !== e.slot) {
                    cells.push("belongs at " + e.belongsAt);
                } else if (e.beyond) {
                    cells.push(e.beyond + " beyond its bound");
                }

                return { slot: e.slot, ok: ok, cells: cells };
            });
        });

        self.moreRecords = ko.pureComputed(function () {
            return self.result() && self.result().records.length > self.shown();
        });

        self.showMore = function () {
            self.shown(self.shown() + PAGE_RECORDS);
        };
    }

    function ViewModel() {
        const self = this;
        self.files = ko.observableArray([]);
        self.selected = ko.observable(null);
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.night = ko.observable(localStorage.getItem("naviview-night") === "1");
        self.footer = "NaviView, the files read by NaviFication " + (NAVI_DEFINITIONS.revision || "(no commit)");

        self.summary = ko.pureComputed(function () {
            const all = self.files();
            // Damaged, sound, not read, and not checked here, each its own: a file that did not come is not damaged
            const failed = all.filter(function (f) { return f.failed(); });
            const other = all.filter(function (f) { return !f.failed() && f.result() && f.result().uncheckable; });
            const checked = all.filter(function (f) { return !f.failed() && f.result() && !f.result().uncheckable; });
            const bad = checked.filter(function (f) { return f.result().problems.length; });
            return all.length + " files, " + checked.length + " checked" + (bad.length ? ", " + bad.length +
                " DAMAGED" : checked.length ? ", all sound" : "") + (failed.length ? "; " + failed.length +
                " NOT read" : "") + (other.length ? "; " + other.length + " not checked here" : "");
        });

        self.toggleNight = function () {
            self.night(!self.night());
            localStorage.setItem("naviview-night", self.night() ? "1" : "0");
        };

        self.select = function (entry) {
            self.selected(entry);
        };

        self.loadFiles = function () {
            self.busy(true);
            self.status("Reading the list of files");

            fetch(device + "/api/files").then(function (response) {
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

        // A file fetched whole: a short answer is a failed one, as the device cuts it on a read error, or where the
        // browser stopped taking it. A failed fetch, or a short one, is tried once more after a pause, as WiFi may
        // drop for a while; an answer other than 200 is not
        function fetchFile(entry, tries) {
            return fetch(device + "/files" + entry.path).then(function (response) {
                if (!response.ok) {
                    const refused = new Error("the device answered " + response.status);
                    refused.final = true;
                    throw refused;
                }
                return response.arrayBuffer();
            }).then(function (buffer) {
                if (entry.size >= 0 && buffer.byteLength !== entry.size) {
                    throw new Error(buffer.byteLength + " of " + entry.size + " bytes came");
                }
                return buffer;
            }).catch(function (problem) {
                if (tries >= RETRY_MS.length || problem.final) {
                    throw problem;
                }
                return new Promise(function (resolve) { setTimeout(resolve, RETRY_MS[tries]); }).then(function () {
                    return fetchFile(entry, tries + 1);
                });
            });
        }

        function check(entry) {
            if (!DATA_FILE.test(entry.path)) {
                entry.failed("");
                entry.result({ uncheckable: "Not a data file: only .bin and .idx files are read by the definitions",
                    problems: [], records: [], type: null, header: null });
                return Promise.resolve();
            }

            return fetchFile(entry, 0).then(function (buffer) {
                entry.failed("");
                entry.result(NaviFiles.read(buffer));
            }).catch(function (problem) {
                entry.failed("NOT read: " + problem.message);
            });
        }

        self.checkSelected = function () {
            const entry = self.selected();
            self.busy(true);
            check(entry).finally(function () { self.busy(false); });
        };

        // One at a time: the device answers one request at a time
        self.checkAll = function () {
            const all = self.files();
            self.busy(true);

            all.reduce(function (chain, entry, n) {
                return chain.then(function () {
                    self.status("Checking " + (n + 1) + " of " + all.length + ": " + entry.path);
                    return check(entry);
                });
            }, Promise.resolve()).then(function () {
                self.status("Every file checked");
            }).finally(function () {
                self.busy(false);
            });
        };
    }

    const model = new ViewModel();
    ko.applyBindings(model);
    model.loadFiles();
})();
