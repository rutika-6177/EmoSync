const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
    localTrackId,
    parseAudioFilename,
    isSafeLocalAudioUrl,
    scanAudioDirectory,
    discoverLocalTracks,
    isJamendoUrl,
    isValidYouTubeVideoId,
    extractYouTubeVideoId,
    resolveTrack
} = require("../lib/tracks");

const LOCAL_TRACKS = [
    {
        id: "loc-sample123456",
        provider: "local",
        title: "Sample Track",
        artist: "EmoSync",
        url: "/audio/sample.wav"
    }
];

test("parseAudioFilename parses Artist - Title and defaults missing artist to Local Library", () => {
    assert.deepEqual(parseAudioFilename("Arijit Singh - Tum Hi Ho.mp3"), {
        artist: "Arijit Singh",
        title: "Tum Hi Ho"
    });
    assert.deepEqual(parseAudioFilename("Artist - Song - Remix.m4a"), {
        artist: "Artist",
        title: "Song - Remix"
    });
    assert.deepEqual(parseAudioFilename("Instrumental Demo.wav"), {
        artist: "Local Library",
        title: "Instrumental Demo"
    });
});

test("localTrackId generates deterministic distinct IDs from filenames", () => {
    const id1 = localTrackId("Arijit Singh - Kesariya.mp3");
    const id2 = localTrackId("Arijit Singh - Kesariya.mp3");
    const id3 = localTrackId("Pritam - Kesariya.mp3");
    assert.equal(id1, id2);
    assert.notEqual(id1, id3);
    assert.match(id1, /^loc-[0-9a-f]{12}$/);
});

test("scanAudioDirectory discovers supported formats, encodes URLs, sorts alphabetically, and ignores invalid entries", (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "emosync-audio-"));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const files = [
        "Zed - Zebra.OPUS",
        "Arijit Singh - Kesariya #1 & Live.mp3",
        "Demo Track.wav",
        "Beat.m4a",
        "Voice.aac",
        "Loop.ogg",
        ".hidden.mp3",
        "readme.txt",
        "cover.jpg"
    ];
    for (const f of files) {
        fs.writeFileSync(path.join(tmpDir, f), "test");
    }
    fs.mkdirSync(path.join(tmpDir, "nested.mp3"));

    const scanned = discoverLocalTracks(tmpDir);
    assert.equal(scanned.length, 6);
    assert.deepEqual(
        scanned.map((x) => `${x.title} (${x.artist})`),
        [
            "Beat (Local Library)",
            "Demo Track (Local Library)",
            "Kesariya #1 & Live (Arijit Singh)",
            "Loop (Local Library)",
            "Voice (Local Library)",
            "Zebra (Zed)"
        ]
    );

    const encodedTrack = scanned.find((x) => x.title === "Kesariya #1 & Live");
    assert.equal(encodedTrack.provider, "local");
    assert.equal(encodedTrack.url, "/audio/Arijit%20Singh%20-%20Kesariya%20%231%20%26%20Live.mp3");
});

test("discoverLocalTracks keeps valid playlist.json entries without duplicating scanned files and drops malformed entries", (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "emosync-playlist-"));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const audioDir = path.join(tmpDir, "audio");
    fs.mkdirSync(audioDir);
    fs.writeFileSync(path.join(audioDir, "sample.wav"), "wav");

    const playlistPath = path.join(tmpDir, "playlist.json");
    fs.writeFileSync(playlistPath, JSON.stringify([
        { id: "sample", title: "Sample Track", artist: "EmoSync", url: "/audio/sample.wav" },
        { id: "extra", title: "Extra", artist: "Artist", url: "/audio/extra.mp3" },
        { id: "bad-traversal", title: "Evil", url: "/audio/../../etc/passwd" },
        { id: "bad-ext", title: "Evil", url: "/audio/script.js" },
        { id: "", title: "Missing id", url: "/audio/a.mp3" }
    ]));

    const tracks = discoverLocalTracks(audioDir, playlistPath);
    assert.equal(tracks.length, 2);
    assert(tracks.some((x) => x.url === "/audio/sample.wav"));
    assert(tracks.some((x) => x.id === "extra" && x.url === "/audio/extra.mp3"));
});

test("isSafeLocalAudioUrl rejects traversal and unsupported extensions", () => {
    assert.equal(isSafeLocalAudioUrl("/audio/Song%20Name.mp3"), true);
    assert.equal(isSafeLocalAudioUrl("/audio/../secret.mp3"), false);
    assert.equal(isSafeLocalAudioUrl("/audio/%2e%2e/secret.mp3"), false);
    assert.equal(isSafeLocalAudioUrl("/audio/sub/song.mp3"), false);
    assert.equal(isSafeLocalAudioUrl("/audio/song.txt"), false);
});

test("isJamendoUrl accepts https jamendo hosts and rejects http, lookalikes, and non-strings", () => {
    assert.equal(isJamendoUrl("https://jamendo.com/track.mp3"), true);
    assert.equal(isJamendoUrl("https://prod-1.storage.jamendo.com/?trackid=1&format=mp32"), true);
    assert.equal(isJamendoUrl("http://storage.jamendo.com/track.mp3"), false);
    assert.equal(isJamendoUrl("https://jamendo.com.evil.com/track.mp3"), false);
    assert.equal(isJamendoUrl("https://eviljamendo.com/track.mp3"), false);
    assert.equal(isJamendoUrl("not a url"), false);
    assert.equal(isJamendoUrl(null), false);
    assert.equal(isJamendoUrl(12345), false);
    assert.equal(isJamendoUrl({ toString: () => "https://jamendo.com/x.mp3" }), false);
});

test("isValidYouTubeVideoId and extractYouTubeVideoId validate and parse YouTube URLs strictly", () => {
    assert.equal(isValidYouTubeVideoId("BddP6PYo2gs"), true);
    assert.equal(isValidYouTubeVideoId("a_B-1234567"), true);
    assert.equal(isValidYouTubeVideoId("short"), false);
    assert.equal(isValidYouTubeVideoId("toolong12345"), false);
    assert.equal(isValidYouTubeVideoId("bad!char123"), false);
    assert.equal(isValidYouTubeVideoId(null), false);

    assert.equal(extractYouTubeVideoId("BddP6PYo2gs"), "BddP6PYo2gs");
    assert.equal(extractYouTubeVideoId("https://www.youtube.com/watch?v=BddP6PYo2gs&t=30"), "BddP6PYo2gs");
    assert.equal(extractYouTubeVideoId("https://youtu.be/BddP6PYo2gs?si=abc"), "BddP6PYo2gs");
    assert.equal(extractYouTubeVideoId("https://music.youtube.com/watch?v=BddP6PYo2gs"), "BddP6PYo2gs");
    assert.equal(extractYouTubeVideoId("https://www.youtube.com/shorts/BddP6PYo2gs"), "BddP6PYo2gs");
    assert.equal(extractYouTubeVideoId("https://evil.com/watch?v=BddP6PYo2gs"), null);
    assert.equal(extractYouTubeVideoId("javascript:alert(1)"), null);
});

test("resolveTrack normalizes jamendo and youtube tracks and rejects invalid providers/IDs", () => {
    const jm = resolveTrack({
        id: "jm-42",
        provider: "jamendo",
        title: "T".repeat(150),
        artist: "A".repeat(130),
        url: "https://storage.jamendo.com/audio/42.mp3"
    }, LOCAL_TRACKS);
    assert.deepEqual(jm, {
        id: "jm-42",
        provider: "jamendo",
        title: "T".repeat(100),
        artist: "A".repeat(100),
        url: "https://storage.jamendo.com/audio/42.mp3"
    });

    const yt = resolveTrack({
        id: "yt-BddP6PYo2gs",
        provider: "youtube",
        title: "Kesariya",
        artist: "Sony Music India",
        videoId: "BddP6PYo2gs",
        thumbnail: "https://i.ytimg.com/vi/BddP6PYo2gs/mqdefault.jpg"
    }, LOCAL_TRACKS);
    assert.deepEqual(yt, {
        id: "yt-BddP6PYo2gs",
        provider: "youtube",
        title: "Kesariya",
        artist: "Sony Music India",
        videoId: "BddP6PYo2gs",
        thumbnail: "https://i.ytimg.com/vi/BddP6PYo2gs/mqdefault.jpg"
    });

    assert.equal(resolveTrack({ provider: "spotify", id: "1" }, LOCAL_TRACKS), null);
    assert.equal(resolveTrack({ provider: "youtube", videoId: "bad" }, LOCAL_TRACKS), null);
    assert.equal(resolveTrack({ provider: "youtube", id: "yt-wrong", videoId: "BddP6PYo2gs" }, LOCAL_TRACKS), null);
    assert.equal(resolveTrack({ id: "custom-1", url: "https://storage.jamendo.com/1.mp3" }, LOCAL_TRACKS), null);
    assert.equal(resolveTrack({ id: "jm-1", url: "http://storage.jamendo.com/1.mp3" }, LOCAL_TRACKS), null);
});

test("resolveTrack resolves local id from provided list ignoring spoofed client fields", () => {
    const resolved = resolveTrack({
        id: "loc-sample123456",
        provider: "local",
        title: "Spoofed",
        artist: "Attacker",
        url: "https://evil.example.com/spoof.mp3"
    }, LOCAL_TRACKS);

    assert.deepEqual(resolved, {
        id: "loc-sample123456",
        provider: "local",
        title: "Sample Track",
        artist: "EmoSync",
        url: "/audio/sample.wav"
    });
});
