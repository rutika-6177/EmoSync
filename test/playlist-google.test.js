const test = require("node:test");
const assert = require("node:assert/strict");
const { createInitialPlaylist, applyPlaylistAction } = require("../lib/room-playlist");
const {
    buildGoogleAuthUrl,
    ensureValidGoogleToken,
    normalizePrivacyStatus,
    createYouTubePlaylist,
    insertPlaylistItems
} = require("../lib/google-youtube");

const LOCAL_TRACKS = [
    { id: "loc-a", provider: "local", title: "Song A", artist: "Artist A", url: "/audio/a.mp3" },
    { id: "loc-b", provider: "local", title: "Song B", artist: "Artist B", url: "/audio/b.mp3" }
];
const YT_TRACK = {
    id: "yt-BddP6PYo2gs",
    provider: "youtube",
    title: "Kesariya",
    artist: "Sony Music India",
    videoId: "BddP6PYo2gs"
};

test("applyPlaylistAction handles add, duplicate prevention, reorder, remove, next/prev, and double track-ended", () => {
    const room = {
        playlist: createInitialPlaylist(LOCAL_TRACKS[0]),
        playback: { track: LOCAL_TRACKS[0], isPlaying: false, position: 0, updatedAt: 0 }
    };

    // Duplicate add rejected
    const dup = applyPlaylistAction(room, { action: "add", track: LOCAL_TRACKS[0] }, LOCAL_TRACKS, 1000);
    assert.equal(dup.ok, false);

    // Add second and third tracks
    assert.equal(applyPlaylistAction(room, { action: "add", track: LOCAL_TRACKS[1] }, LOCAL_TRACKS, 1000).ok, true);
    assert.equal(applyPlaylistAction(room, { action: "add", track: YT_TRACK }, LOCAL_TRACKS, 1000).ok, true);
    assert.equal(room.playlist.items.length, 3);
    assert.equal(room.playlist.currentIndex, 0);

    // add-many with allowDuplicates preserves intentional duplicate entries
    const batch = applyPlaylistAction(room, {
        action: "add-many",
        tracks: [YT_TRACK],
        allowDuplicates: true
    }, LOCAL_TRACKS, 1500);
    assert.equal(batch.ok, true);
    assert.equal(room.playlist.items.length, 4);
    applyPlaylistAction(room, { action: "remove", index: 3 }, LOCAL_TRACKS, 1600);

    // Reorder keeps active item tracking accurate
    assert.equal(applyPlaylistAction(room, { action: "reorder", fromIndex: 0, toIndex: 2 }, LOCAL_TRACKS, 2000).ok, true);
    assert.equal(room.playlist.currentIndex, 2);
    assert.equal(room.playlist.items[2].id, "loc-a");

    // Select index 0 and play
    const sel = applyPlaylistAction(room, { action: "select", index: 0, play: true }, LOCAL_TRACKS, 3000);
    assert.equal(sel.ok, true);
    assert.equal(room.playback.track.id, "loc-b");
    assert.equal(room.playback.isPlaying, true);

    // Double track-ended from two clients only advances once!
    const end1 = applyPlaylistAction(room, { action: "track-ended", trackId: "loc-b", index: 0 }, LOCAL_TRACKS, 4000);
    assert.equal(end1.playbackChanged, true);
    assert.equal(room.playlist.currentIndex, 1);
    assert.equal(room.playback.track.id, YT_TRACK.id);

    const end2 = applyPlaylistAction(room, { action: "track-ended", trackId: "loc-b", index: 0 }, LOCAL_TRACKS, 4100);
    assert.equal(end2.playbackChanged, false);
    assert.equal(room.playlist.currentIndex, 1);

    // Prev / Next
    applyPlaylistAction(room, { action: "prev" }, LOCAL_TRACKS, 5000);
    assert.equal(room.playlist.currentIndex, 0);
    applyPlaylistAction(room, { action: "next" }, LOCAL_TRACKS, 6000);
    assert.equal(room.playlist.currentIndex, 1);

    // Remove active item advances/loads replacement paused
    const rem = applyPlaylistAction(room, { action: "remove", index: 1 }, LOCAL_TRACKS, 7000);
    assert.equal(rem.playbackChanged, true);
    assert.equal(room.playlist.items.length, 2);
    assert.equal(room.playback.isPlaying, false);
});

test("Google OAuth, token refresh, private default, and YouTube playlist creation + item append", async () => {
    const cfg = {
        clientId: "g-id",
        clientSecret: "g-secret",
        redirectUri: "http://127.0.0.1:3000/google/callback"
    };
    const authUrl = new URL(buildGoogleAuthUrl(cfg, "st-1"));
    assert.equal(authUrl.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube");
    assert.equal(normalizePrivacyStatus("invalid"), "private");
    assert.equal(normalizePrivacyStatus("UNLISTED"), "unlisted");

    const session = {
        google: { accessToken: "old", refreshToken: "ref", expiresAt: Date.now() - 5000 }
    };
    const tok = await ensureValidGoogleToken(session, cfg, async () =>
        new Response(JSON.stringify({ access_token: "fresh-g", expires_in: 3600 }), { status: 200 })
    );
    assert.equal(tok, "fresh-g");

    const calls = [];
    const fakeFetch = async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(init.body) });
        if (String(url).includes("/playlists?")) {
            return new Response(JSON.stringify({ id: "PL1234567890" }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: "item1" }), { status: 200 });
    };

    const created = await createYouTubePlaylist({
        accessToken: tok,
        title: "My Bollywood Mix",
        videoIds: ["BddP6PYo2gs", "bad-id", "BddP6PYo2gs"]
    }, fakeFetch);

    assert.equal(created.privacyStatus, "private");
    assert.equal(created.url, "https://www.youtube.com/playlist?list=PL1234567890");
    assert.equal(created.addedCount, 1);
    assert.equal(calls[0].body.status.privacyStatus, "private");
    assert.equal(calls[1].body.snippet.resourceId.videoId, "BddP6PYo2gs");

    const appended = await insertPlaylistItems(tok, "PL1234567890", ["Umqb9KENgmk"], fakeFetch);
    assert.equal(appended.addedCount, 1);
});
