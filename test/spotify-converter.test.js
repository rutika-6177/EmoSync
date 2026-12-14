const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("zlib");
const { createSessionStore } = require("../lib/sessions");
const {
    parseSpotifyPlaylistLink,
    parseSpotifyExportUpload
} = require("../lib/spotify-export");
const {
    buildYouTubeQuery,
    scoreYouTubeCandidate,
    pickBestCandidate,
    createConversionManager
} = require("../lib/converter");
const { createSearchCache } = require("../lib/search-cache");

/**
 * Helper to construct a minimal valid ZIP Buffer for tests.
 */
function buildTestZip(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, "utf8");
        const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
        const method = entry.deflate ? 8 : 0;
        const compData = entry.deflate ? zlib.deflateRawSync(rawData) : rawData;
        const flags = entry.encrypted ? 0x0001 : 0;
        const declaredUncomp = entry.declaredUncompSize ?? rawData.length;

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(flags, 6);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(compData.length, 18);
        local.writeUInt32LE(declaredUncomp, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        localParts.push(local, nameBuf, compData);

        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(flags, 8);
        cd.writeUInt16LE(method, 10);
        cd.writeUInt32LE(compData.length, 20);
        cd.writeUInt32LE(declaredUncomp, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt32LE(offset, 42);
        centralParts.push(cd, nameBuf);

        offset += 30 + nameBuf.length + compData.length;
    }

    const cdBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);

    return Buffer.concat([...localParts, cdBuf, eocd]);
}

test("sessionStore creates signed HttpOnly cookies, rejects tampering, and validates one-time CSRF states", () => {
    const store = createSessionStore("test-secret");
    const headers = [];
    const res = { append: (k, v) => headers.push([k, v]) };
    const s1 = store.getOrCreateSession({ headers: {}, secure: false }, res);
    assert.equal(headers.length, 1);
    assert(headers[0][1].includes("HttpOnly"));

    const cookiePair = headers[0][1].split(";")[0];
    assert.equal(store.getOrCreateSession({ headers: { cookie: cookiePair } }, null).id, s1.id);
    assert.notEqual(store.getOrCreateSession({ headers: { cookie: `${cookiePair}x` } }, null).id, s1.id);

    const state = store.createOAuthState(s1, "google", 1_000);
    assert.equal(store.consumeOAuthState(s1, "google", state, 2_000), true);
    assert.equal(store.consumeOAuthState(s1, "google", state, 2_000), false);
});

test("parseSpotifyPlaylistLink validates Spotify playlist URLs/URIs and rejects invalid inputs", () => {
    assert.deepEqual(
        parseSpotifyPlaylistLink("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=12345"),
        {
            playlistId: "37i9dQZF1DXcBWIGoYBM5M",
            canonicalUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        }
    );
    assert.deepEqual(
        parseSpotifyPlaylistLink("https://open.spotify.com/intl-en/playlist/37i9dQZF1DXcBWIGoYBM5M"),
        {
            playlistId: "37i9dQZF1DXcBWIGoYBM5M",
            canonicalUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        }
    );
    assert.deepEqual(
        parseSpotifyPlaylistLink("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"),
        {
            playlistId: "37i9dQZF1DXcBWIGoYBM5M",
            canonicalUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
        }
    );

    assert.equal(parseSpotifyPlaylistLink("https://open.spotify.com/track/37i9dQZF1DXcBWIGoYBM5M"), null);
    assert.equal(parseSpotifyPlaylistLink("https://open.spotify.com.evil.com/playlist/37i9dQZF1DXcBWIGoYBM5M"), null);
    assert.equal(parseSpotifyPlaylistLink("spotify:track:37i9dQZF1DXcBWIGoYBM5M"), null);
    assert.equal(parseSpotifyPlaylistLink("https://open.spotify.com/playlist/short"), null);
    assert.equal(parseSpotifyPlaylistLink("not a url"), null);
    assert.equal(parseSpotifyPlaylistLink(null), null);
});

test("parseSpotifyExportUpload handles official JSON, multiple playlists, multiple artists, unicode, null/local/episode/duplicates, and strips personal data", () => {
    const officialExport = {
        email: "private@example.com",
        username: "secret_user",
        playlists: [
            {
                name: "Bollywood & Hindi Favorites 🎶",
                lastModifiedDate: "2025-11-01",
                addedBy: "secret_user",
                items: [
                    {
                        addedDate: "2025-11-01",
                        track: {
                            trackName: "केसरिया (Kesariya)",
                            artistName: "Arijit Singh, Pritam",
                            albumName: "Brahmāstra",
                            trackUri: "spotify:track:6VBhH7OqP2bL9vX8Z1K2M3",
                            durationMs: 268000
                        }
                    },
                    {
                        // Intentional duplicate preserved in order!
                        track: {
                            trackName: "केसरिया (Kesariya)",
                            artists: [{ name: "Arijit Singh" }, { name: "Pritam" }],
                            albumName: "Brahmāstra",
                            trackUri: "spotify:track:6VBhH7OqP2bL9vX8Z1K2M3"
                        }
                    },
                    {
                        track: null
                    },
                    {
                        localTrack: { trackName: "My Local.mp3", artistName: "Me" },
                        track: null
                    },
                    {
                        episode: { episodeName: "Podcast Ep 1", showName: "My Show" },
                        track: null
                    }
                ]
            },
            {
                name: "Empty Playlist",
                items: []
            }
        ]
    };

    const parsed = parseSpotifyExportUpload(Buffer.from(JSON.stringify(officialExport), "utf8"), {
        playlistLink: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
    });

    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, "Bollywood & Hindi Favorites 🎶");
    assert.equal(parsed[0].sourceUrl, "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M");
    assert.equal(parsed[0].trackCount, 5);
    assert.equal(parsed[0].playableCount, 2);
    assert.equal(parsed[0].skippedCount, 3);

    // Order & intentional duplicate preserved
    assert.equal(parsed[0].tracks[0].index, 0);
    assert.equal(parsed[0].tracks[0].title, "केसरिया (Kesariya)");
    assert.equal(parsed[0].tracks[0].artists, "Arijit Singh, Pritam");
    assert.equal(parsed[0].tracks[0].primaryArtist, "Arijit Singh");
    assert.equal(parsed[0].tracks[0].album, "Brahmāstra");
    assert.equal(parsed[0].tracks[0].spotifyUrl, "https://open.spotify.com/track/6VBhH7OqP2bL9vX8Z1K2M3");

    assert.equal(parsed[0].tracks[1].index, 1);
    assert.equal(parsed[0].tracks[1].playable, true);
    assert.equal(parsed[0].tracks[2].skipReason, "Unavailable or removed track");
    assert.equal(parsed[0].tracks[3].skipReason, "Spotify local file (cannot match externally)");
    assert.equal(parsed[0].tracks[4].skipReason, "Podcast/episode is not a music track");

    // Empty playlist handled gracefully
    assert.equal(parsed[1].name, "Empty Playlist");
    assert.equal(parsed[1].trackCount, 0);

    // Privacy-sensitive fields must not appear anywhere in output
    const serialized = JSON.stringify(parsed);
    assert(!serialized.includes("private@example.com"));
    assert(!serialized.includes("secret_user"));
    assert(!serialized.includes("lastModifiedDate"));
    assert(!serialized.includes("addedDate"));
});

test("parseSpotifyExportUpload parses valid ZIP archives and rejects malformed JSON, traversal, encrypted ZIPs, and ZIP bombs", () => {
    const validZip = buildTestZip([
        {
            name: "Spotify Account Data/Userdata.json",
            data: JSON.stringify({ email: "do-not-retain@example.com", birthdate: "1999-01-01" }),
            deflate: true
        },
        {
            name: "Spotify Account Data/Playlist1.json",
            data: JSON.stringify({
                playlists: [{
                    name: "ZIP Mix",
                    items: [{ track: { trackName: "Tum Hi Ho", artistName: "Arijit Singh", albumName: "Aashiqui 2" } }]
                }]
            }),
            deflate: true
        }
    ]);

    const fromZip = parseSpotifyExportUpload(validZip, { filename: "my_spotify_data.zip" });
    assert.equal(fromZip.length, 1);
    assert.equal(fromZip[0].name, "ZIP Mix");
    assert.equal(fromZip[0].tracks[0].title, "Tum Hi Ho");
    assert(!JSON.stringify(fromZip).includes("do-not-retain@example.com"));

    // Malformed JSON
    assert.throws(() => parseSpotifyExportUpload(Buffer.from("{bad json")), /Malformed JSON/);

    // Path traversal inside ZIP
    const traversalZip = buildTestZip([{ name: "../../etc/passwd.json", data: "{}" }]);
    assert.throws(() => parseSpotifyExportUpload(traversalZip), /unsafe file path/i);

    // Encrypted ZIP
    const encryptedZip = buildTestZip([{ name: "Playlist1.json", data: "{}", encrypted: true }]);
    assert.throws(() => parseSpotifyExportUpload(encryptedZip), /Encrypted ZIP/);

    // ZIP bomb: forged or oversized declared uncompressed size (> 15 MB)
    const bombHeaderZip = buildTestZip([{
        name: "Playlist1.json",
        data: Buffer.from("{}"),
        deflate: true,
        declaredUncompSize: 50 * 1024 * 1024
    }]);
    assert.throws(() => parseSpotifyExportUpload(bombHeaderZip), /exceeds maximum expanded size/i);

    // ZIP bomb: forged tiny header with payload larger than remaining budget
    const bigRaw = Buffer.alloc(16 * 1024 * 1024, 0x20);
    const fakeHeaderBomb = buildTestZip([{
        name: "Playlist1.json",
        data: bigRaw,
        deflate: true,
        declaredUncompSize: 100
    }]);
    assert.throws(() => parseSpotifyExportUpload(fakeHeaderBomb), /safety size limit/i);

    // Corrupt ZIP
    assert.throws(() => parseSpotifyExportUpload(Buffer.from("PK\x03\x04corrupt")), /Malformed ZIP|Invalid/);
});

test("Converter builds deterministic queries, ranks candidates, preserves intentional duplicates, and resumes after quota pause", async () => {
    const sp = {
        title: "Tum Hi Ho (From \"Aashiqui 2\")",
        artists: "Arijit Singh",
        primaryArtist: "Arijit Singh",
        durationSec: 262
    };
    assert.equal(buildYouTubeQuery(sp), "Tum Hi Ho Arijit Singh");

    const official = {
        id: "yt-Umqb9KENgmk",
        provider: "youtube",
        videoId: "Umqb9KENgmk",
        title: "Tum Hi Ho Aashiqui 2 Full Song With Lyrics | Aditya Roy Kapur, Shraddha Kapoor",
        artist: "T-Series",
        duration: 264
    };
    const cover = {
        id: "yt-Cover123456",
        provider: "youtube",
        videoId: "Cover123456",
        title: "Tum Hi Ho Acoustic Cover Karaoke",
        artist: "Random Channel",
        duration: 180
    };

    assert(scoreYouTubeCandidate(sp, official).score > scoreYouTubeCandidate(sp, cover).score);
    assert.equal(pickBestCandidate(sp, [cover, official], new Set()).status, "matched");
    assert.equal(pickBestCandidate(sp, [official], new Set(["Umqb9KENgmk"])).status, "review");

    let calls = 0;
    const manager = createConversionManager({
        youtubeCache: createSearchCache(60_000, 50),
        searchYouTubeFn: async (q) => {
            calls += 1;
            if (calls === 2) {
                const err = new Error("Quota exhausted");
                err.isQuotaExhausted = true;
                err.statusCode = 429;
                throw err;
            }
            const vid = q.includes("Song One") ? "VidOne00001" : "VidTwo00002";
            return [{
                id: `yt-${vid}`,
                provider: "youtube",
                videoId: vid,
                title: `${q} Official Song`,
                artist: "T-Series",
                duration: 240
            }];
        }
    });

    const tracks = [
        { index: 0, playable: true, spotifyUri: "spotify:track:1111111111", title: "Song One", artists: "Artist A", primaryArtist: "Artist A", durationSec: 240 },
        { index: 1, playable: true, spotifyUri: "spotify:track:2222222222", title: "Song Two", artists: "Artist B", primaryArtist: "Artist B", durationSec: 240 },
        { index: 2, playable: true, spotifyUri: "spotify:track:1111111111", title: "Song One", artists: "Artist A", primaryArtist: "Artist A", durationSec: 240 }
    ];

    const paused = await manager.startJob({
        sessionId: "sess-1",
        playlist: { name: "Test" },
        tracks,
        apiKey: "key",
        waitForCompletion: true
    });
    assert.equal(paused.status, "paused_quota");

    const resumed = await manager.resumeJob(paused.jobId, "sess-1", "key", true);
    assert.equal(resumed.status, "completed");
    assert.equal(resumed.matched, 3);
    assert.equal(resumed.items[2].status, "matched"); // intentional duplicate preserved!
});
