"""
Tests the page's reader, src/js/navi_files.js, as the page runs it, in V8 (the mini-racer package), against card
files: every file of a folder read sound, its fields as Python's struct reads them by the same definitions, and the
damage the device guards against found: a byte flipped in a record, two records swapped, a header damaged, a file cut
short.

    python tools/test_reader.py FOLDER [FOLDER ...]

FOLDER holds card files, such as NaviPuter's info/navi or NaviMeris's output/sd/1; folders in it are read too. Build
first (tools/build.py), for the definitions. Exits 1 on any failure.
"""

import json
import os
import struct
import sys

from py_mini_racer import MiniRacer

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS = [os.path.join(HERE, "src", "generated", "definitions.js"), os.path.join(HERE, "src", "js", "navi_files.js")]

STRUCT = {"u8": "B", "i8": "b", "u16": "H", "i16": "h", "u32": "I", "i32": "i", "f32": "f", "f64": "d"}
SIZES = {"u8": 1, "i8": 1, "u16": 2, "i16": 2, "u24": 3, "u32": 4, "i32": 4, "f32": 4, "f64": 8}

# Called from Python with a file's bytes in hex; returns the result as JSON, the records' fields left in
READ = """
function readFile(encoded, damage) {
    const bytes = new Uint8Array(encoded.length / 2);
    for (let i = 0; i < bytes.length; i++) { bytes[i] = parseInt(encoded.substr(2 * i, 2), 16); }
    const r = NaviFiles.read(bytes.buffer);
    return JSON.stringify({ type: r.type ? r.type.name : null, format: r.format ? true : false,
        header: r.header, headerSound: r.headerSound, counts: r.counts, problems: r.problems, uncheckable: r.uncheckable,
        records: r.records.slice(0, 50).map(function (e) { return e.fields; }) });
}
"""

failures = []


def check(condition, what):
    if not condition:
        failures.append(what)
        print("FAIL " + what)


def python_value(data, offset, field):
    if field["base"] == "ascii":
        return data[offset:offset + field["length"]].split(b"\0")[0].decode("latin-1")

    def one(at, base):
        if base == "u24":
            return data[at] + data[at + 1] * 256 + data[at + 2] * 65536
        return struct.unpack_from("<" + STRUCT[base], data, at)[0]

    def nested(at, dimensions):
        size = SIZES[field["base"]]
        for d in dimensions[1:]:
            size *= d
        if len(dimensions) == 1:
            return [one(at + i * size, field["base"]) for i in range(dimensions[0])]
        return [nested(at + i * size, dimensions[1:]) for i in range(dimensions[0])]

    return nested(offset, field["dimensions"]) if field["dimensions"] else one(offset, field["base"])


def same(a, b):
    if isinstance(a, float) or isinstance(b, float):
        return a == b or (a != a and b is None)  # NaN goes over JSON as null
    if isinstance(a, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b


def read(context, data):
    return json.loads(context.call("readFile", data.hex()))


def test_file(context, definitions, path):
    with open(path, "rb") as f:
        data = f.read()

    name = os.path.relpath(path)
    result = read(context, data)

    # A file of the device's own layout cannot be checked here, and must not be called damaged for it
    if not result["format"]:
        check(result["uncheckable"] and not result["problems"],
              f"{name}: no format, yet {result['problems']} and not marked uncheckable")
        print(f"skip {name}: {result['uncheckable']}")
        return

    check(not result["problems"], f"{name}: read sound, but {result['problems']}")
    file_format = next(f for f in definitions["formats"].values()
                       if f["fileType"] == data[0])
    header_size = file_format["header"]["size"]
    record_size = file_format["record"]["size"]

    for field in file_format["header"]["fields"]:
        expected = python_value(data, field["offset"], field)
        check(same(expected, result["header"][field["name"]]), f"{name}: header {field['name']}")

    for slot, fields in enumerate(result["records"]):
        start = header_size + slot * record_size
        for field in file_format["record"]["fields"]:
            expected = python_value(data, start + field["offset"], field)
            check(same(expected, fields[field["name"]]), f"{name}: record {slot} {field['name']}")

    count = result["counts"]["records"]
    print(f"ok   {name}: {result['type']}, {count} records")

    if count == 0:
        return

    # A byte flipped in the first record's data: that record damaged, the others sound
    flipped = bytearray(data)
    flipped[header_size] ^= 0x01
    damaged = read(context, bytes(flipped))
    check(damaged["counts"]["damaged"] == 1 and damaged["counts"]["sound"] == count - 1,
          f"{name}: a flipped byte, one record damaged")

    # Two records swapped, each sound: both in another's place (law 3), where their keys tell them apart
    if count >= 2:
        swapped = bytearray(data)
        first = bytes(swapped[header_size:header_size + record_size])
        second = bytes(swapped[header_size + record_size:header_size + 2 * record_size])
        if first != second:
            swapped[header_size:header_size + record_size] = second
            swapped[header_size + record_size:header_size + 2 * record_size] = first
            moved = read(context, bytes(swapped))
            has_key = any(f["key"] for f in file_format["record"]["fields"])
            if has_key:
                check(moved["counts"]["misplaced"] == 2, f"{name}: two records swapped, both misplaced")

    # The header damaged: nothing placed
    broken = bytearray(data)
    broken[1] ^= 0x01
    check(not read(context, bytes(broken))["headerSound"], f"{name}: a damaged header found")

    # Cut short in a record
    if record_size > 1:
        cut = read(context, data[:-1])
        check(cut["counts"]["trailing"] == record_size - 1, f"{name}: cut short, the part record found")


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1

    context = MiniRacer()
    for script in SCRIPTS:
        with open(script, encoding="utf-8") as f:
            context.eval(f.read())
    context.eval(READ)
    definitions = json.loads(context.eval("JSON.stringify(NAVI_DEFINITIONS)"))
    files = 0

    for folder in sys.argv[1:]:
        for root, _, names in os.walk(folder):
            for file_name in sorted(names):
                if file_name.endswith((".bin", ".idx")):
                    test_file(context, definitions, os.path.join(root, file_name))
                    files += 1

    print(f"{files} files, {len(failures)} failures")
    return 1 if failures or files == 0 else 0


if __name__ == "__main__":
    sys.exit(main())
