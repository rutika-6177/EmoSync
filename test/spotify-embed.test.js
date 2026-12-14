const test = require("node:test");
const assert = require("node:assert/strict");
const {
    EMBED_CAP,
    parseArtistSubtitle,
    normalizeEmbedTrack,
    toConverterTracks,
    parseSpotifyEmbedHtml,
    fetchSpotifyEmbedPlaylist
} = require("../lib/spotify-embed");

function makeEmbedHtml(entity) {
    const nextData = {
        props: {
            pageProps: {
                state: {
                    data: {
                        entity
                    }
                }
            }
        }
    };
    return `<!doctype html><html><head></head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></body></html>`;
}

test("fetchSpotifyEmbedPlaylist validates playlist URLs and URIs", async () => {
    let called = false;
    const mockFetch = async () => {
        called = true;
        return new Response("", { status: 200 });
    };

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://example.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", { fetchImpl: mockFetch }),
        (err) => err.statusCode === 400
    );
    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("not-a-playlist", { fetchImpl: mockFetch }),
        (err) => err.statusCode === 400
    );
    assert.equal(called, false);
});

test("parseSpotifyEmbedHtml parses valid embed JSON, multiple artists (including NBSP), Unicode, and duplicates", () => {
    const html = makeEmbedHtml({
        name: "Bollywood & Café Vibes ✨",
        coverArt: { sources: [{ url: "https://mosaic.scdn.co/640/abc" }] },
        trackList: [
            {
                title: "तुम ही हो (Tum Hi Ho)",
                subtitle: "Mithoon,\u00a0Arijit Singh",
                duration: 262000,
                uri: "spotify:track:1111111111111111111111"
            },
            {
                title: "तुम ही हो (Tum Hi Ho)",
                subtitle: "Mithoon, Arijit Singh",
                duration: 262000,
                uri: "spotify:track:1111111111111111111111"
            },
            {
                title: "Instrumental Track",
                subtitle: "",
                duration: null,
                uri: "spotify:track:2222222222222222222222"
            }
        ]
    });

    const parsed = parseSpotifyEmbedHtml(html, {
        playlistId: "2V4NxNhZ9FS1NCiQCyRJjk",
        canonicalUrl: "https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk"
    });

    assert.equal(parsed.experimental, true);
    assert.equal(parsed.playlist.name, "Bollywood & Café Vibes ✨");
    assert.equal(parsed.playlist.artworkUrl, "https://mosaic.scdn.co/640/abc");
    assert.equal(parsed.retrievedCount, 3);
    assert.equal(parsed.possiblyTruncated, false);
    assert.deepEqual(parsed.tracks[0], {
        name: "तुम ही हो (Tum Hi Ho)",
        artists: ["Mithoon", "Arijit Singh"],
        duration: 262,
        spotifyUri: "spotify:track:1111111111111111111111",
        position: 0
    });
    // Duplicates preserved in order
    assert.equal(parsed.tracks[1].position, 1);
    assert.equal(parsed.tracks[1].name, "तुम ही हो (Tum Hi Ho)");
    // Missing artists handled cleanly
    assert.deepEqual(parsed.tracks[2].artists, []);
    assert.equal(parsed.tracks[2].duration, null);

    // Converts cleanly for lib/converter.js
    const conv = toConverterTracks(parsed.tracks);
    assert.equal(conv.length, 3);
    assert.equal(conv[0].playable, true);
    assert.equal(conv[0].artists, "Mithoon, Arijit Singh");
    assert.equal(conv[0].primaryArtist, "Mithoon");
    assert.equal(conv[0].durationSec, 262);
    assert.equal(conv[1].index, 1);
    assert.equal(conv[2].artists, "Unknown Artist");
});

test("parseArtistSubtitle and normalizeEmbedTrack handle NBSP and edge cases", () => {
    assert.deepEqual(parseArtistSubtitle("Pritam,\u00a0Arijit Singh,\u00a0Amitabh Bhattacharya"), [
        "Pritam",
        "Arijit Singh",
        "Amitabh Bhattacharya"
    ]);
    assert.deepEqual(parseArtistSubtitle(null), []);
    assert.equal(normalizeEmbedTrack({ title: "Track\u00a0One", subtitle: "Artist", duration: 1500 }, 4).duration, 2);
});

test("parseSpotifyEmbedHtml handles empty playlist without truncation warning", () => {
    const html = makeEmbedHtml({
        name: "Empty List",
        trackList: []
    });
    const parsed = parseSpotifyEmbedHtml(html, {
        playlistId: "37i9dQZF1DXcBWIGoYBM5M",
        canonicalUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
    });
    assert.equal(parsed.retrievedCount, 0);
    assert.deepEqual(parsed.tracks, []);
    assert.equal(parsed.possiblyTruncated, false);
});

test("parseSpotifyEmbedHtml flags 100-track cap with prominent truncation warning", () => {
    const trackList = Array.from({ length: EMBED_CAP }, (_, i) => ({
        title: `Song ${i + 1}`,
        subtitle: `Artist ${i + 1}`,
        duration: 180000,
        uri: `spotify:track:trk${String(i).padStart(19, "0")}`
    }));
    const html = makeEmbedHtml({ name: "Huge Playlist", trackList });
    const parsed = parseSpotifyEmbedHtml(html, {
        playlistId: "37i9dQZF1DXcBWIGoYBM5M",
        canonicalUrl: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"
    });

    assert.equal(parsed.retrievedCount, 100);
    assert.equal(parsed.possiblyTruncated, true);
    assert.match(parsed.completenessNote, /100/);
    assert.match(parsed.completenessNote.toLowerCase(), /truncat/);
});

test("parseSpotifyEmbedHtml rejects missing __NEXT_DATA__, invalid JSON, and missing trackList", () => {
    assert.throws(
        () => parseSpotifyEmbedHtml("<html><body>No script here</body></html>", { playlistId: "id", canonicalUrl: "url" }),
        /embed data|__NEXT_DATA__/i
    );
    assert.throws(
        () => parseSpotifyEmbedHtml('<script id="__NEXT_DATA__" type="application/json">{not valid json</script>', { playlistId: "id", canonicalUrl: "url" }),
        /json|parse/i
    );
    assert.throws(
        () => parseSpotifyEmbedHtml(makeEmbedHtml({ name: "No Tracks Here" }), { playlistId: "id", canonicalUrl: "url" }),
        /trackList|track list/i
    );
});

test("fetchSpotifyEmbedPlaylist handles HTTP errors (404, 403, 429, CAPTCHA) and network/timeout failures", async () => {
    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => new Response("Not Found", { status: 404 })
        }),
        (err) => err.statusCode === 404
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("spotify:playlist:2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => new Response("Forbidden", { status: 403 })
        }),
        (err) => err.statusCode === 403
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => new Response("Too Many Requests", { status: 429 })
        }),
        (err) => err.statusCode === 429
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => new Response("Upstream Error", { status: 500 })
        }),
        (err) => err.statusCode === 502
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => new Response("<html><title>Challenge - Verify you are human</title>g-recaptcha</html>", { status: 200 })
        }),
        (err) => err.statusCode === 403 && /challenge|captcha|blocked/i.test(err.message)
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => { throw new TypeError("fetch failed"); }
        }),
        (err) => err.statusCode >= 500
    );

    await assert.rejects(
        () => fetchSpotifyEmbedPlaylist("https://open.spotify.com/playlist/2V4NxNhZ9FS1NCiQCyRJjk", {
            fetchImpl: async () => {
                const e = new Error("The operation was aborted due to timeout");
                e.name = "TimeoutError";
                throw e;
            }
        }),
        (err) => err.statusCode === 504
    );
});
