/*
 * The card files, read by their definitions (NAVI_DEFINITIONS, from NaviFication), and checked as the device checks
 * them (NaviPuter's laws 2 and 3): every header and record by its UBX checksum, the file by its type, and every
 * record by its place, which its key fields give by the format's index rule, within their bounds. Nothing is trusted
 * because the device sent it: what does not check is shown as damaged, never as data.
 *
 * Little endian throughout. No DOM: the tests run it as it is (tools/test_reader.py).
 */

const NaviFiles = (function () {
    const SCALAR_SIZES = { u8: 1, u16: 2, u24: 3, u32: 4, i8: 1, i16: 2, i32: 4, f32: 4, f64: 8 };
    const CHECKSUM_SIZE = 2;

    const typesById = {};
    NAVI_DEFINITIONS.fileTypes.forEach(function (t) { typesById[t.id] = t; });

    // The two bytes of the UBX checksum over length bytes from start
    function checksum(bytes, start, length) {
        let a = 0;
        let b = 0;

        for (let i = start; i < start + length; i++) {
            a = (a + bytes[i]) & 0xff;
            b = (b + a) & 0xff;
        }

        return [a, b];
    }

    function sound(bytes, start, size) {
        const check = checksum(bytes, start, size - CHECKSUM_SIZE);
        return bytes[start + size - 2] === check[0] && bytes[start + size - 1] === check[1];
    }

    function scalar(view, offset, base) {
        switch (base) {
            case "u8": return view.getUint8(offset);
            case "i8": return view.getInt8(offset);
            case "u16": return view.getUint16(offset, true);
            case "i16": return view.getInt16(offset, true);
            case "u24": return view.getUint16(offset, true) + view.getUint8(offset + 2) * 65536;
            case "u32": return view.getUint32(offset, true);
            case "i32": return view.getInt32(offset, true);
            case "f32": return view.getFloat32(offset, true);
            case "f64": return view.getFloat64(offset, true);
        }

        throw new Error("No such type: " + base);
    }

    // An array of any dimensions, the last the fastest, as NaviFication lays them out
    function array(view, offset, dimensions, base) {
        let size = SCALAR_SIZES[base];

        for (let d = 1; d < dimensions.length; d++) {
            size *= dimensions[d];
        }

        const values = [];

        for (let i = 0; i < dimensions[0]; i++) {
            values.push(dimensions.length === 1 ? scalar(view, offset + i * size, base) :
                array(view, offset + i * size, dimensions.slice(1), base));
        }

        return values;
    }

    // ASCII, up to its first NUL
    function text(bytes, offset, length) {
        let s = "";

        for (let i = offset; i < offset + length && bytes[i] !== 0; i++) {
            s += String.fromCharCode(bytes[i]);
        }

        return s;
    }

    function fields(bytes, view, start, part) {
        const values = {};

        part.fields.forEach(function (f) {
            const at = start + f.offset;
            values[f.name] = f.base === "ascii" ? text(bytes, at, f.length) :
                f.dimensions.length ? array(view, at, f.dimensions, f.base) : scalar(view, at, f.base);
        });

        return values;
    }

    function value(operand, record, header) {
        return operand.kind === "number" ? operand.value :
            operand.kind === "header" ? header[operand.name] : record[operand.name];
    }

    function product(operands, record, header) {
        return operands.reduce(function (p, o) { return p * value(o, record, header); }, 1);
    }

    // Where a record belongs, by its key fields and the header's: the format's index rule
    function indexOf(format, record, header) {
        return format.index.terms.reduce(function (sum, term) { return sum + product(term, record, header); }, 0);
    }

    // The first key field beyond its bound, which the index alone does not show; "" if none
    function beyondBound(format, record, header) {
        const beyond = format.index.bounds.find(function (b) {
            return record[b.field] >= product(b.below, record, header);
        });

        return beyond ? beyond.field : "";
    }

    function formatOfType(id) {
        const type = typesById[id];
        return type && type.format ? { type: type, format: NAVI_DEFINITIONS.formats[type.format] } : { type: type };
    }

    /*
     * A file's bytes, read and checked. The file type is its first byte, so a file says what it is. Returns
     *   type, format         the file type and format; format null where the file type has none, or is not known
     *   header, headerSound  the header's fields, and whether its checksum checks
     *   records              each { slot, fields, sound, belongsAt, beyond }: fields null where the checksum fails
     *   counts               { records, sound, damaged, misplaced, beyond, trailing }
     *   problems             what is wrong, each a sentence; none for a sound file
     *   uncheckable          why the file cannot be checked here, a sentence, or null: a type whose layout is the
     *                        firmware's alone, not shared in NaviFication, is neither sound nor damaged
     */
    function read(buffer) {
        const bytes = new Uint8Array(buffer);
        const view = new DataView(buffer);
        const result = { type: null, format: null, header: null, headerSound: false, records: [],
            counts: { records: 0, sound: 0, damaged: 0, misplaced: 0, beyond: 0, trailing: 0 }, problems: [],
            uncheckable: null };

        if (bytes.length === 0) {
            result.problems.push("The file is empty");
            return result;
        }

        const found = formatOfType(bytes[0]);
        result.type = found.type || null;
        result.format = found.format || null;

        if (!result.type) {
            result.uncheckable = "File type " + bytes[0] + " is not one NaviFication " + NAVI_DEFINITIONS.revision +
                " knows: one of the device's own, or its first byte damaged";
            return result;
        }

        if (!result.format) {
            result.uncheckable = "File type " + result.type.name + " has no shared format to read it by: its layout " +
                "is the device's own";
            return result;
        }

        const format = result.format;

        if (bytes.length < format.header.size) {
            result.problems.push("Shorter than its header: " + bytes.length + " of " + format.header.size + " bytes");
            return result;
        }

        result.headerSound = sound(bytes, 0, format.header.size);
        result.header = fields(bytes, view, 0, format.header);

        if (!result.headerSound) {
            result.problems.push("The header's checksum does not check: the records cannot be placed");
            return result;
        }

        const body = bytes.length - format.header.size;
        const count = Math.floor(body / format.record.size);
        result.counts.records = count;
        result.counts.trailing = body % format.record.size;

        if (result.counts.trailing) {
            result.problems.push(result.counts.trailing + " bytes after the last whole record");
        }

        for (let slot = 0; slot < count; slot++) {
            const start = format.header.size + slot * format.record.size;
            const entry = { slot: slot, fields: null, sound: sound(bytes, start, format.record.size),
                belongsAt: slot, beyond: "" };

            if (entry.sound) {
                entry.fields = fields(bytes, view, start, format.record);
                entry.belongsAt = indexOf(format, entry.fields, result.header);
                entry.beyond = beyondBound(format, entry.fields, result.header);
            }

            result.counts.sound += entry.sound && entry.belongsAt === slot && !entry.beyond ? 1 : 0;
            result.counts.damaged += entry.sound ? 0 : 1;
            result.counts.misplaced += entry.sound && entry.belongsAt !== slot ? 1 : 0;
            result.counts.beyond += entry.sound && entry.belongsAt === slot && entry.beyond ? 1 : 0;
            result.records.push(entry);
        }

        if (result.counts.damaged) {
            result.problems.push(result.counts.damaged + " records whose checksum does not check");
        }

        if (result.counts.misplaced) {
            result.problems.push(result.counts.misplaced + " records sound but in another's place");
        }

        if (result.counts.beyond) {
            result.problems.push(result.counts.beyond + " records with a key field beyond its bound");
        }

        return result;
    }

    // The bytes of a header or record with its checksum put right: for the tests, which make files to read
    function seal(bytes, start, size) {
        const check = checksum(bytes, start, size - CHECKSUM_SIZE);
        bytes[start + size - 2] = check[0];
        bytes[start + size - 1] = check[1];
    }

    return { read: read, formatOfType: formatOfType, checksum: checksum, seal: seal, typesById: typesById };
})();
