/*
 * The home network the web view joins first (/api/network): its name, never its password, as the device keeps it,
 * and a new one, or none, given to the device to keep. It holds from the next web view on.
 */

const NaviWifi = (function () {
    function Model() {
        const self = this;
        self.home = ko.observable("");
        self.onHome = ko.observable(false);
        self.name = ko.observable("");
        self.password = ko.observable("");
        self.busy = ko.observable(false);
        self.status = ko.observable("");
        self.loaded = false;

        self.now = ko.pureComputed(function () {
            if (!self.home()) {
                return "No home network kept: the web view starts the device's own WiFi.";
            }

            return "The home network kept: " + self.home() + ". " + (self.onHome() ?
                "The device is on it now." : "The device is on its own WiFi now, as the home network was not there.");
        });

        function took(answer) {
            self.home(answer.home);
            self.onHome(answer.onHome);
            self.name(answer.home);
            self.password("");
        }

        function ask(body) {
            self.busy(true);

            return fetch("/api/network", body ? { method: "POST", body: body } : {}).then(function (response) {
                if (!response.ok) {
                    return response.text().then(function (text) { throw new Error(text || response.status); });
                }
                return response.json();
            }).then(function (answer) {
                took(answer);
                self.status(answer.saved ? "Kept: it holds from the next web view on" : "");
            }).catch(function (problem) {
                self.status("Not done: " + problem.message);
            }).finally(function () {
                self.busy(false);
            });
        }

        self.load = function () {
            if (!self.loaded) {
                self.loaded = true;
                ask(null);
            }
        };

        function given(name, password) {
            const body = new URLSearchParams();
            body.set("name", name);
            body.set("password", password);
            return body;
        }

        self.save = function () {
            const name = self.name().trim();
            const password = self.password();

            if (password.length > 0 && password.length < 8) {
                self.status("A WiFi password is at least 8 characters, or none for an open network");
                return;
            }

            ask(given(name, password));
        };

        self.forget = function () {
            ask(given("", ""));
        };
    }

    return { Model: Model };
})();
