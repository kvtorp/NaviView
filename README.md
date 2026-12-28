# NaviView

The web view of [NaviPuter](https://github.com/kvtorp/NaviPuter), the celestial navigation computer on an M5Stack
Cardputer: what the device's small screen cannot show, in a browser on the boat's laptop, tablet or phone. The device
serves it itself, as a WiFi access point, while its web view page is open (NaviPuter `info/web-view.md`).

One HTML file with nothing outside it, as there is no internet at sea: knockout.js inlined, no other library.

The page computes nothing the device can. The device works everything out with its own code, the code it navigates
by, and answers in JSON; the page shows it. So there is one implementation of each thing, the one that counts at sea,
little goes over the WiFi, and the page stays small.

## What it does

- **Files:** the files on the device's card and flash, and the device's own file check, run from the page and
  streamed file by file (`/api/check`): the navigation's files, or the background's collections, each file's verdict
  as it comes, and the error the device found in a damaged one. Damaged copies are marked; the repair is the
  navigator's, on the device. A file's bytes to download, a text file shown.
- **State:** the device's state (`/api/state`), seen and set as the device's own pages set it: now; course, speed,
  distance, duration and the odometer; height of eye, index error, shape ratio, plan display, headings, night; the own
  variation, or automatic; the vitals (`/api/vitals`): battery, flash, card, planets, memory, time on, WiFi signal.
  The battery in the header, read each minute.
- **Now and the origin:** in a bar in sight on every view, read again after every change the page makes and each
  minute; a click on either opens the view that sets it. A small clock beside a time (an eclipse, a day's event, an
  hour of a body's almanac, a plan, a sight, a result, a time sight, a compass observation) sets now to it.
- **Deviation card:** the deviation curve as the device fits it to its compass log (`/api/deviation`): the table by
  the compass heading at 15 degrees and the table to steer by, the curve round the compass with the observations
  behind it, the coefficients and the fit. Printable, black on white, as a card for the chart table.
- **Waypoints:** origin, destination and fix (`/api/places`), set typed, from the fix, a waypoint or a place of a
  collection, or cleared; the navigator's waypoints (`/api/waypoints`), added, changed (the old one deleted and a new
  one added), deleted, the fix or the origin saved; the background collections (`/api/collections`), found as on the
  device, by name or number (`/api/charted`) or near the origin, the destination or a position (`/api/nearby`). Every
  place with a link to Google Maps. A position copied from Google Maps, "36.1408, -5.3536", pasted into a latitude box
  fills both boxes.
- **Routes:** every route (`/api/routes`), its points and legs by rhumb line and great circle; made, deleted, points put
  in and taken out, a leg split, followed, the next leg, stopped.
- **Calculate:** Passage > Calculate (`/api/calculate`): the rhumb line's course and distance from the origin to the
  destination, the destination from the course and distance, the course offset, the great circle with its vertex and
  its rhumb legs; each kept as the device keeps it.
- **Voyage:** the result log (`/api/voyage`), every calculation in the order made, on a Mercator chart fitted to the
  fixes with their CEP50, and in a table; a result's sights on request, with GHA and declination to redo it by hand.
  The latest 200 first, earlier ones on request. Cleared, every copy, only by a code the device shows on its screen.
- **Sky:** the planisphere, large (`/api/sky`): the bodies above the sea horizon as the device places them, the
  asterisms, the plan's bodies standing out; the plan's time and place, stepped by the hour or ten minutes, or
  another place. A body marked goes into the plan or out of it, as Enter does on the device's planisphere.
- **Twilight:** the twilight sky, the planisausage, large (`/api/twilight`): the chart of a date's sunset or sunrise
  for anyone in twilight, placed by the device's own code, the stars and figures named; back and on by sunrises and
  sunsets in turn.
- **Plan:** the observation plan (`/api/plan`), changed with the device's own choices: a new plan for now at the
  origin, for another time and place, or of bodies only; a body added by name (`/api/bodies`) or taken out; a
  waypoint chosen by name (`/api/waypoints`); the plan cleared. The device makes each change.
- **Time:** every time sight (`/api/times`), the watch's time, the time the sky gave and the watch's error, and the
  watch's rate as the device fits it; the lunar plan (`/api/lunar`), the pairs worth a distance now at the origin, each
  with where the body is from the Moon on a clock's face, 12 towards the zenith, put in and taken out; the eclipses of Jupiter's moons (`/api/eclipses`), earlier and later.
- **Almanac:** the day at the origin (`/api/day`), its twilights, the Sun's and the Moon's risings, passages and
  settings, its light as a line, now set to an event's time and the sights planned then; a body now (`/api/almanac`),
  GHA, declination, right ascension and where it stands from the origin, or its GHA and declination on each hour of a
  date, today by the device's time unless one is given.
- **Device log:** the device's log on the card, the errors marked; where the device logs (`/api/log`), and the
  card's log cleared after a question.
- **WiFi:** the home network the device joins first (`/api/network`).
- **Licences:** NaviPuter's `licenses/README.md`, read from the card (`/sd/navi/licenses/firmware/`, put there by
  NaviPuter's `tools/card_licences.py`: the firmware carries none, the release and the source do): the Navi suite,
  the software and the data, each with its licence's text and, for the map's data, its CSV. The page's own when the
  card has none.

## Building

    python tools/build.py

`dist/naviview.html` is the page. NaviPuter's build runs `tools/build.py` and builds the page into the firmware,
gzipped. Python's standard library only, as PlatformIO's Python runs it.

The page is only ever served by the device itself: never from another origin, which modern browsers make a hassle of.

## Licence

MIT, in `LICENSE`. knockout.js 3.5.1 (MIT), in `lib/`, with its licence.
