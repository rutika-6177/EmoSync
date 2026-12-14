const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SUPPORTED_AUDIO_EXTENSIONS = new Set([
    ".mp3",
    ".m4a",
    ".aac",
    ".wav",
    ".ogg",
    ".opus"
]);

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const clip = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Generates a deterministic track ID from a local audio filename.
 */
function localTrackId(filename) {
    const hash = crypto.createHash("sha1").update(filename).digest("hex").slice(0, 12);
    return `loc-${hash}`;
}

/**
 * Extracts artist and title from filenames formatted as "Artist - Song Title.ext".
 */
function parseAudioFilename(filename) {
    const ext = path.extname(filename);
    const stem = (ext ? filename.slice(0, -ext.length) : filename).trim();
    const sepIdx = stem.indexOf(" - ");
    if (sepIdx > 0) {
        const artist = stem.slice(0, sepIdx).trim();
        const title = stem.slice(sepIdx + 3).trim();
        if (artist && title) {
            return { artist: clip(artist, 100), title: clip(title, 100) };
        }
    }
    return {
        artist: "Local Library",
        title: clip(stem || filename, 100)
    };
}

/**
 * Validates that a local audio URL stays strictly under /audio/ without path traversal.
 */
function isSafeLocalAudioUrl(u) {
    if (typeof u !== "string" || !u.startsWith("/audio/")) return false;
    const rawRel = u.slice("/audio/".length);
    if (!rawRel || rawRel.includes("/") || rawRel.includes("\\") || rawRel.includes("\0")) {
        return false;
    }
    let decoded;
    try {
        decoded = decodeURIComponent(rawRel);
    } catch {
        return false;
    }
    if (!decoded || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\") || decoded.includes("\0")) {
        return false;
    }
    return SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(decoded).toLowerCase());
}

/**
 * Scans audioDir for supported audio files, ignoring hidden files, directories, and traversal.
 */
function scanAudioDirectory(audioDir) {
    let dirReal;
    try {
        dirReal = fs.realpathSync(audioDir);
    } catch {
        return [];
    }

    let entries;
    try {
        entries = fs.readdirSync(dirReal, { withFileTypes: true });
    } catch {
        return [];
    }

    const tracks = [];
    for (const entry of entries) {
        const name = entry.name;
        if (!name || name.startsWith(".") || name.includes("/") || name.includes("\\") || name.includes("\0")) {
            continue;
        }
        if (!entry.isFile()) continue;

        const ext = path.extname(name).toLowerCase();
        if (!SUPPORTED_AUDIO_EXTENSIONS.has(ext)) continue;

        const fullPath = path.join(dirReal, name);
        try {
            const realFile = fs.realpathSync(fullPath);
            if (!realFile.startsWith(dirReal + path.sep)) continue;
        } catch {
            continue;
        }

        const { artist, title } = parseAudioFilename(name);
        tracks.push({
            id: localTrackId(name),
            provider: "local",
            title,
            artist,
            url: `/audio/${encodeURIComponent(name)}`
        });
    }

    return tracks;
}

/**
 * Reads optional manual playlist entries and validates/normalizes them.
 */
function readPlaylistEntries(playlistPath) {
    try {
        const raw = fs.readFileSync(playlistPath, "utf8");
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const valid = [];
        for (const item of parsed) {
            if (!item || typeof item !== "object") continue;
            if (typeof item.id !== "string" || !item.id.trim()) continue;
            if (typeof item.title !== "string" || !item.title.trim()) continue;
            if (isSafeLocalAudioUrl(item.url)) {
                valid.push({
                    id: clip(item.id.trim(), 48),
                    provider: "local",
                    title: clip(item.title.trim(), 100),
                    artist: clip(typeof item.artist === "string" && item.artist.trim() ? item.artist.trim() : "Local Library", 100),
                    url: item.url
                });
            } else if (isJamendoUrl(item.url) && item.id.startsWith("jm-")) {
                valid.push({
                    id: clip(item.id.trim(), 48),
                    provider: "jamendo",
                    title: clip(item.title.trim(), 100),
                    artist: clip(typeof item.artist === "string" && item.artist.trim() ? item.artist.trim() : "Jamendo", 100),
                    url: item.url
                });
            }
        }
        return valid;
    } catch {
        return [];
    }
}

/**
 * Discovers local audio tracks (primary) merged with valid playlist.json entries, sorted alphabetically.
 */
function discoverLocalTracks(audioDir, playlistPath) {
    const scanned = scanAudioDirectory(audioDir);
    const byUrl = new Map();
    const byId = new Set();

    for (const track of scanned) {
        byUrl.set(track.url, track);
        byId.add(track.id);
    }

    if (playlistPath) {
        for (const manual of readPlaylistEntries(playlistPath)) {
            if (byUrl.has(manual.url) || byId.has(manual.id)) continue;
            byUrl.set(manual.url, manual);
            byId.add(manual.id);
        }
    }

    return Array.from(byUrl.values()).sort((a, b) => {
        const titleCmp = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
        if (titleCmp !== 0) return titleCmp;
        const artistCmp = a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" });
        if (artistCmp !== 0) return artistCmp;
        return a.id.localeCompare(b.id);
    });
}

/**
 * Accepts only HTTPS URLs hosted on jamendo.com or a subdomain of jamendo.com.
 */
function isJamendoUrl(u) {
    if (typeof u !== "string") return false;
    try {
        const url = new URL(u);
        return url.protocol === "https:" &&
            (url.hostname === "jamendo.com" || url.hostname.endsWith(".jamendo.com"));
    } catch {
        return false;
    }
}

/**
 * Validates an 11-character YouTube video ID.
 */
function isValidYouTubeVideoId(videoId) {
    return typeof videoId === "string" && YOUTUBE_VIDEO_ID_RE.test(videoId);
}

/**
 * Extracts and validates an 11-character YouTube video ID from a URL or raw ID.
 */
function extractYouTubeVideoId(input) {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (isValidYouTubeVideoId(trimmed)) return trimmed;

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();

    if (host === "youtu.be") {
        const candidate = parsed.pathname.split("/").filter(Boolean)[0] || "";
        return isValidYouTubeVideoId(candidate) ? candidate : null;
    }

    if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
        const vParam = parsed.searchParams.get("v");
        if (isValidYouTubeVideoId(vParam)) return vParam;
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["shorts", "embed", "live", "v"].includes(parts[0])) {
            return isValidYouTubeVideoId(parts[1]) ? parts[1] : null;
        }
    }

    return null;
}

/**
 * Validates an HTTPS YouTube thumbnail URL.
 */
function isYouTubeThumbnailUrl(u) {
    if (typeof u !== "string") return false;
    try {
        const url = new URL(u);
        return url.protocol === "https:" &&
            (url.hostname === "i.ytimg.com" || url.hostname === "img.youtube.com");
    } catch {
        return false;
    }
}

/**
 * Validates and normalizes a client-supplied track against localTracks, Jamendo, or YouTube.
 */
function resolveTrack(input, localTracks = []) {
    if (!input || typeof input !== "object") return null;

    const requestedProvider = input.provider;
    if (requestedProvider !== undefined && !["local", "jamendo", "youtube"].includes(requestedProvider)) {
        return null;
    }

    if (!requestedProvider || requestedProvider === "local") {
        const local = localTracks.find((t) => t.id === input.id);
        if (local) {
            return {
                id: local.id,
                provider: local.provider || "local",
                title: clip(local.title, 100),
                artist: clip(local.artist, 100),
                url: local.url
            };
        }
        if (requestedProvider === "local") return null;
    }

    if (!requestedProvider || requestedProvider === "jamendo") {
        if (typeof input.id === "string" && input.id.startsWith("jm-") && isJamendoUrl(input.url)) {
            const resolved = {
                id: clip(input.id, 40),
                provider: "jamendo",
                title: clip(input.title, 100) || "Jamendo Track",
                artist: clip(input.artist, 100) || "Jamendo",
                url: input.url
            };
            if (Number.isFinite(Number(input.duration)) && Number(input.duration) > 0) {
                resolved.duration = Math.round(Number(input.duration));
            }
            return resolved;
        }
        if (requestedProvider === "jamendo") return null;
    }

    if (!requestedProvider || requestedProvider === "youtube") {
        const videoId = input.videoId;
        if (isValidYouTubeVideoId(videoId)) {
            const expectedId = `yt-${videoId}`;
            if (input.id !== undefined && input.id !== expectedId) return null;
            const resolved = {
                id: expectedId,
                provider: "youtube",
                title: clip(input.title, 100) || "YouTube Video",
                artist: clip(input.artist, 100) || "YouTube",
                videoId
            };
            if (isYouTubeThumbnailUrl(input.thumbnail)) {
                resolved.thumbnail = input.thumbnail;
            }
            if (Number.isFinite(Number(input.duration)) && Number(input.duration) > 0) {
                resolved.duration = Math.round(Number(input.duration));
            }
            return resolved;
        }
    }

    return null;
}

module.exports = {
    SUPPORTED_AUDIO_EXTENSIONS,
    clip,
    localTrackId,
    parseAudioFilename,
    isSafeLocalAudioUrl,
    scanAudioDirectory,
    discoverLocalTracks,
    isJamendoUrl,
    isValidYouTubeVideoId,
    extractYouTubeVideoId,
    isYouTubeThumbnailUrl,
    resolveTrack
};
