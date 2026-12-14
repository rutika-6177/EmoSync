const zlib = require("zlib");

const MAX_ZIP_ENTRIES = 250;
const MAX_ENTRY_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_EXPANDED_BYTES = 25 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 100;

function isUnsafeZipEntryName(name) {
    if (typeof name !== "string" || !name || name.includes("\0")) return true;
    if (name.startsWith("/") || name.startsWith("\\") || /^[A-Za-z]:/.test(name)) return true;
    if (name.includes("\\")) return true;
    const segments = name.split("/");
    return segments.some((seg) => seg === "..");
}

function findEocdOffset(buf) {
    const minOffset = Math.max(0, buf.length - 65557);
    for (let i = buf.length - 22; i >= minOffset; i -= 1) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            return i;
        }
    }
    return -1;
}

/**
 * Safely extracts filtered entries from a ZIP buffer with strict bounds against
 * path traversal, malformed headers, and ZIP bombs.
 */
function extractZipJsonEntries(buf, shouldInclude = () => true) {
    if (!Buffer.isBuffer(buf) || buf.length < 22) {
        throw new Error("Invalid or empty ZIP archive.");
    }

    const eocd = findEocdOffset(buf);
    if (eocd === -1) {
        throw new Error("Malformed ZIP archive (missing central directory).");
    }

    const diskNo = buf.readUInt16LE(eocd + 4);
    const cdDisk = buf.readUInt16LE(eocd + 6);
    if (diskNo !== 0 || cdDisk !== 0) {
        throw new Error("Multi-disk ZIP archives are not supported.");
    }

    const totalEntries = buf.readUInt16LE(eocd + 10);
    const cdSize = buf.readUInt32LE(eocd + 12);
    const cdOffset = buf.readUInt32LE(eocd + 16);

    if (totalEntries > MAX_ZIP_ENTRIES) {
        throw new Error(`ZIP archive contains too many entries (max ${MAX_ZIP_ENTRIES}).`);
    }
    if (cdOffset + cdSize > eocd) {
        throw new Error("Malformed ZIP central directory bounds.");
    }

    let pos = cdOffset;
    let totalExpanded = 0;
    const extracted = [];

    for (let i = 0; i < totalEntries; i += 1) {
        if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== 0x02014b50) {
            throw new Error("Malformed ZIP central directory entry.");
        }

        const flags = buf.readUInt16LE(pos + 8);
        const method = buf.readUInt16LE(pos + 10);
        const compSize = buf.readUInt32LE(pos + 20);
        const uncompSize = buf.readUInt32LE(pos + 24);
        const nameLen = buf.readUInt16LE(pos + 28);
        const extraLen = buf.readUInt16LE(pos + 30);
        const commentLen = buf.readUInt16LE(pos + 32);
        const localOffset = buf.readUInt32LE(pos + 42);

        const entryEnd = pos + 46 + nameLen + extraLen + commentLen;
        if (entryEnd > cdOffset + cdSize) {
            throw new Error("Truncated ZIP central directory entry.");
        }

        const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
        pos = entryEnd;

        if (isUnsafeZipEntryName(name)) {
            throw new Error("ZIP archive contains an unsafe file path.");
        }

        // Skip directories
        if (name.endsWith("/")) continue;

        if (!shouldInclude(name)) continue;

        if ((flags & 0x0001) !== 0) {
            throw new Error("Encrypted ZIP archives are not supported.");
        }
        if (method !== 0 && method !== 8) {
            throw new Error(`Unsupported ZIP compression method (${method}).`);
        }
        if (uncompSize > MAX_ENTRY_BYTES) {
            throw new Error("ZIP entry exceeds maximum expanded size limit.");
        }
        if (compSize > 0 && uncompSize > 1_000_000 && uncompSize / compSize > MAX_COMPRESSION_RATIO) {
            throw new Error("ZIP entry compression ratio exceeds safety limit.");
        }
        if (totalExpanded + uncompSize > MAX_TOTAL_EXPANDED_BYTES) {
            throw new Error("ZIP archive exceeds maximum total expanded size limit.");
        }

        if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== 0x04034b50) {
            throw new Error("Malformed ZIP local file header.");
        }
        const localNameLen = buf.readUInt16LE(localOffset + 26);
        const localExtraLen = buf.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compSize;

        if (dataEnd > cdOffset || dataStart < localOffset) {
            throw new Error("Malformed ZIP entry data bounds.");
        }

        const slice = buf.subarray(dataStart, dataEnd);
        let content;
        if (method === 0) {
            if (slice.length > MAX_ENTRY_BYTES || totalExpanded + slice.length > MAX_TOTAL_EXPANDED_BYTES) {
                throw new Error("ZIP entry exceeds maximum expanded size limit.");
            }
            content = Buffer.from(slice);
        } else {
            const remainingBudget = Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_EXPANDED_BYTES - totalExpanded);
            try {
                content = zlib.inflateRawSync(slice, { maxOutputLength: remainingBudget });
            } catch (err) {
                if (err?.code === "ERR_BUFFER_TOO_LARGE" || /maxOutputLength/i.test(err?.message || "")) {
                    throw new Error("ZIP archive expanded past the safety size limit.");
                }
                throw new Error("Corrupted compressed data in ZIP archive.");
            }
        }

        totalExpanded += content.length;
        extracted.push({ name, content });
    }

    return extracted;
}

module.exports = {
    MAX_ZIP_ENTRIES,
    MAX_ENTRY_BYTES,
    MAX_TOTAL_EXPANDED_BYTES,
    isUnsafeZipEntryName,
    extractZipJsonEntries
};
