const MAX_SEEK_SECONDS = 86_400;
const START_LEAD_MS = 600;

/**
 * Computes authoritative playback position (in seconds) from server state.
 */
function positionNow(playback, now = Date.now()) {
    if (!playback) return 0;
    const base = Math.max(0, Number(playback.position) || 0);
    if (!playback.isPlaying) return base;
    return base + Math.max(0, now - playback.updatedAt) / 1000;
}

/**
 * Computes expected client playback position (in seconds) at serverNowMs.
 */
function expectedPosition(desired, serverNowMs) {
    if (!desired) return 0;
    const base = Math.max(0, Number(desired.position) || 0);
    if (!desired.isPlaying) return base;
    return base + Math.max(0, serverNowMs - desired.startAt) / 1000;
}

/**
 * Validates and parses a seek position in [0, 86400]. Returns null if invalid.
 */
function parseSeekPosition(value) {
    if (typeof value === "boolean" || value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const t = Number(value);
    if (!Number.isFinite(t) || t < 0 || t > MAX_SEEK_SECONDS) return null;
    return t;
}

module.exports = {
    MAX_SEEK_SECONDS,
    START_LEAD_MS,
    positionNow,
    expectedPosition,
    parseSeekPosition
};
