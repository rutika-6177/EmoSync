const test = require("node:test");
const assert = require("node:assert/strict");
const {
    MAX_SEEK_SECONDS,
    START_LEAD_MS,
    positionNow,
    expectedPosition,
    parseSeekPosition
} = require("../lib/sync");

test("positionNow returns frozen position when paused", () => {
    const playback = { isPlaying: false, position: 12.5, updatedAt: 1_000 };
    assert.equal(positionNow(playback, 10_000), 12.5);
});

test("positionNow advances linearly when playing past updatedAt", () => {
    const playback = { isPlaying: true, position: 5, updatedAt: 2_000 };
    assert.equal(positionNow(playback, 5_500), 8.5);
});

test("positionNow does not go negative or advance inside the 600ms lead window", () => {
    const now = 10_000;
    const playback = { isPlaying: true, position: 0, updatedAt: now + START_LEAD_MS };
    assert.equal(positionNow(playback, now + 200), 0);

    const playbackMidTrack = { isPlaying: true, position: 14.2, updatedAt: now + START_LEAD_MS };
    assert.equal(positionNow(playbackMidTrack, now + 300), 14.2);
});

test("expectedPosition mirrors paused, lead-window, and playing states", () => {
    assert.equal(expectedPosition(null, 5_000), 0);
    assert.equal(expectedPosition({ isPlaying: false, position: 9, startAt: 1_000 }, 5_000), 9);
    assert.equal(expectedPosition({ isPlaying: true, position: 9, startAt: 5_600 }, 5_200), 9);
    assert.equal(expectedPosition({ isPlaying: true, position: 9, startAt: 5_600 }, 8_100), 11.5);
});

test("parseSeekPosition validates [0, 86400] bounds", () => {
    assert.equal(parseSeekPosition(0), 0);
    assert.equal(parseSeekPosition(42.5), 42.5);
    assert.equal(parseSeekPosition("120"), 120);
    assert.equal(parseSeekPosition(MAX_SEEK_SECONDS), MAX_SEEK_SECONDS);

    assert.equal(parseSeekPosition(-0.1), null);
    assert.equal(parseSeekPosition(MAX_SEEK_SECONDS + 1), null);
    assert.equal(parseSeekPosition(Number.NaN), null);
    assert.equal(parseSeekPosition(Number.POSITIVE_INFINITY), null);
    assert.equal(parseSeekPosition(""), null);
    assert.equal(parseSeekPosition(null), null);
    assert.equal(parseSeekPosition(undefined), null);
    assert.equal(parseSeekPosition(false), null);
});
