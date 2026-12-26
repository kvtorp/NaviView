# NaviView

The web view of [NaviPuter](https://github.com/kvtorp/NaviPuter), the celestial navigation computer on an M5Stack
Cardputer: what the device's small screen cannot show, in a browser on the boat's laptop, tablet or phone. The device
serves it itself, as a WiFi access point, while its web view page is open (NaviPuter `info/web-view.md`).

One HTML file with nothing outside it, as there is no internet at sea: knockout.js inlined, no other library.

## What it does

- **Files:** the data files on the device's card and flash, each fetched as it is and checked here, by the
  definitions of [NaviFication](https://github.com/kvtorp/NaviFication): every header and record by its checksum,
  the file by its type, every record by its place. What does not check is shown as damaged, never as data. Its
  header and records shown.
- **Deviation card:** the deviation curve as the device fits it to its compass log, every number from the device
  (`/api/deviation`): the table by the compass heading at 15 degrees and the table to steer by, the curve with the
  observations behind it, the coefficients and the fit. Printable, black on white, as a card for the chart table.
- **Licences:** those of everything in the firmware, NaviPuter's `licenses/` built into the page (`--licences`), the
  card's, read from its files, and the page's own.
- **Without the device:** the device keeps a copy of the page on its card, `navi/naviview.html`. Opened from a card
  reader in a browser, Read a folder takes the card's `navi` folder and checks its files the same way.

Next (NaviPuter's todo, section 4): the logs, the voyage, large planispheres.

## Building

    git submodule update --init
    python tools/build.py

`dist/naviview.html` is the page. NaviPuter's build runs `tools/build.py` with its own NaviFication, so that the page
in a firmware reads the files by the definitions that firmware writes them by, and builds the page into it.

Python's standard library only, as PlatformIO's Python runs it.

The page is only ever served by the device itself, or opened from a file: never from another origin, which modern
browsers make a hassle of. To try a change without the device, open `dist/naviview.html` and read a folder of card
files, such as NaviPuter's `info/navi`.

## Testing

    pip install mini-racer
    python tools/test_reader.py FOLDER ...

The reader as the page runs it, in V8, against card files: every file read sound, its fields as Python's `struct`
reads them, and damage found: a flipped byte, two records swapped, a damaged header, a file cut short.

## Licence

MIT, in `LICENSE`. knockout.js 3.5.1 (MIT), in `lib/`, with its licence.
