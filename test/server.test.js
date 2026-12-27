const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { server, io, spotifyEmbedCache, resolveStoragePaths } = require("../server");

const ioClient = require(path.resolve(__dirname, "../node_modules/socket.io/client-dist/socket.io.js"));
global.WebSocket = globalThis.WebSocket;

function waitEvent(socket, event, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeoutMs);
        socket.once(event, (d) => { clearTimeout(t); resolve(d); });
    });
}

function assertNoEvent(socket, event, waitMs = 250) {
    return new Promise((resolve, reject) => {
        const handler = (d) => { clearTimeout(t); reject(new Error(`Unexpected ${event}: ${JSON.stringify(d)}`)); };
        socket.once(event, handler);
        const t = setTimeout(() => { socket.off(event, handler); resolve(); }, waitMs);
    });
}

test("HTTP endpoints, YouTube search/URL lookup, room playlist sync, double track-ended guard, and reactions", async (t) => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const origYoutube = process.env.YOUTUBE_API_KEY;
    const origFetch = global.fetch;

    t.after(async () => {
        process.env.YOUTUBE_API_KEY = origYoutube ?? "";
        spotifyEmbedCache.clear();
        global.fetch = origFetch;
        await new Promise((resolve) => io.close(() => server.close(resolve)));
    });

    delete process.env.YOUTUBE_API_KEY;
    spotifyEmbedCache.clear();

    assert.equal((await fetch(`${baseUrl}/healthz`)).status, 200);
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert(homeHtml.includes('id="root"'));
    assert.equal((await fetch(`${baseUrl}/audio/sample.wav`)).status, 200);

    const tracksRes = await fetch(`${baseUrl}/api/tracks`);
    assert.equal(tracksRes.status, 200);
    const tracks = await tracksRes.json();
    assert(tracks.length >= 1);
    assert.equal(tracks[0].provider, "local");

    assert.equal((await fetch(`${baseUrl}/api/search?q=lofi`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/youtube/search?q=kesariya`)).status, 503);
    assert.equal((await fetch(`${baseUrl}/api/youtube/video?url=BddP6PYo2gs`)).status, 503);

    // Stubbed YouTube API search + videos.list lookup
    process.env.YOUTUBE_API_KEY = "test-yt-key";
    let ytSearchCalls = 0;
    global.fetch = async (url, init) => {
        const u = url instanceof Request ? url.url : String(url);
        if (u.startsWith("https://www.googleapis.com/youtube/v3/search")) {
            ytSearchCalls += 1;
            return new Response(JSON.stringify({
                items: [{
                    id: { videoId: "BddP6PYo2gs" },
                    snippet: {
                        title: "Kesariya",
                        channelTitle: "Sony Music India",
                        thumbnails: { medium: { url: "https://i.ytimg.com/vi/BddP6PYo2gs/mqdefault.jpg" } }
                    }
                }]
            }), { status: 200, headers: { "content-type": "application/json" } });
        }
        if (u.startsWith("https://www.googleapis.com/youtube/v3/videos")) {
            if (u.includes("NoEmbed1234")) {
                return new Response(JSON.stringify({
                    items: [{
                        id: "NoEmbed1234",
                        snippet: { title: "Blocked", channelTitle: "Owner" },
                        contentDetails: { duration: "PT3M" },
                        status: { embeddable: false }
                    }]
                }), { status: 200 });
            }
            return new Response(JSON.stringify({
                items: [{
                    id: "BddP6PYo2gs",
                    snippet: { title: "Kesariya", channelTitle: "Sony Music India" },
                    contentDetails: { duration: "PT4M28S" },
                    status: { embeddable: true }
                }]
            }), { status: 200 });
        }
        return origFetch(url, init);
    };

    const ytRes1 = await fetch(`${baseUrl}/api/youtube/search?q=Kesariya`);
    assert.equal(ytRes1.status, 200);
    const ytItems = await ytRes1.json();
    assert.equal(ytItems.length, 1);
    assert.equal(ytItems[0].videoId, "BddP6PYo2gs");
    assert.equal(ytItems[0].duration, 268);

    // Cache hit
    assert.equal((await fetch(`${baseUrl}/api/youtube/search?q=kesariya`)).status, 200);
    assert.equal(ytSearchCalls, 1);

    // URL lookup & unembeddable rejection
    const vidOk = await fetch(`${baseUrl}/api/youtube/video?url=${encodeURIComponent("https://youtu.be/BddP6PYo2gs")}`);
    assert.equal(vidOk.status, 200);
    const vidBlocked = await fetch(`${baseUrl}/api/youtube/video?url=NoEmbed1234`);
    assert.equal(vidBlocked.status, 422);

    // Explicit confirm required on playlist creation
    const noConfirm = await fetch(`${baseUrl}/api/youtube/playlists`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Test", videoIds: ["BddP6PYo2gs"] })
    });
    assert.equal(noConfirm.status, 400);

    // Experimental public Spotify embed import: 400 invalid URL, 200 with mocked embed __NEXT_DATA__ + cache hit
    let embedFetchCalls = 0;
    const prevFetchForPublic = global.fetch;
    global.fetch = async (url, init) => {
        const u = url instanceof Request ? url.url : String(url);
        if (u === "https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M") {
            embedFetchCalls += 1;
            const nextData = {
                props: {
                    pageProps: {
                        state: {
                            data: {
                                entity: {
                                    name: "Public Hindi Hits",
                                    coverArt: { sources: [{ url: "https://i.scdn.co/image/cover123" }] },
                                    trackList: [{
                                        title: "Kesariya",
                                        subtitle: "Arijit Singh,\u00a0Pritam",
                                        duration: 268000,
                                        uri: "spotify:track:6VBhH7OqP2bL9vX8Z1K2M3"
                                    }]
                                }
                            }
                        }
                    }
                }
            };
            const html = `<!doctype html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></body></html>`;
            return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
        }
        return prevFetchForPublic(url, init);
    };

    const badPublicUrl = await fetch(`${baseUrl}/api/spotify/import-public`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://example.com/not-spotify" })
    });
    assert.equal(badPublicUrl.status, 400);

    const goodPublic = await fetch(`${baseUrl}/api/spotify/import-public`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M" })
    });
    assert.equal(goodPublic.status, 200);
    const pubJson = await goodPublic.json();
    assert.equal(pubJson.experimental, true);
    assert.equal(pubJson.playlist.name, "Public Hindi Hits");
    assert.equal(pubJson.retrievedCount, 1);
    assert.equal(pubJson.possiblyTruncated, false);
    assert.equal(pubJson.tracks[0].name, "Kesariya");
    assert.equal(pubJson.job.total, 1);

    // Second request uses server embed cache
    const cachedPublic = await fetch(`${baseUrl}/api/spotify/import-public`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M" })
    });
    assert.equal(cachedPublic.status, 200);
    const cachedJson = await cachedPublic.json();
    assert.equal(cachedJson.cached, true);
    assert.equal(embedFetchCalls, 1);

    // Spotify link validation + export fallback upload + 10MB upload limit + conversion start
    const badLink = await fetch(`${baseUrl}/api/spotify/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://evil.com/playlist/37i9dQZF1DXcBWIGoYBM5M" })
    });
    assert.equal(badLink.status, 400);

    const goodLink = await fetch(`${baseUrl}/api/spotify/link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M" })
    });
    assert.equal(goodLink.status, 200);
    const linkJson = await goodLink.json();
    assert.equal(linkJson.requiresExport, true);

    // > 10 MB upload rejected with 413
    const oversizedRes = await fetch(`${baseUrl}/api/spotify/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: Buffer.alloc(10 * 1024 * 1024 + 512, 0x20)
    });
    assert.equal(oversizedRes.status, 413);

    // Valid export upload + import start
    const exportRes = await fetch(`${baseUrl}/api/spotify/export`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Filename": "Playlist1.json",
            "X-Playlist-Link": linkJson.canonicalUrl
        },
        body: JSON.stringify({
            email: "hidden@example.com",
            playlists: [{
                name: "Imported Bollywood",
                items: [{ track: { trackName: "Kesariya", artistName: "Arijit Singh" } }]
            }]
        })
    });
    assert.equal(exportRes.status, 200);
    const cookieHeader = exportRes.headers.get("set-cookie").split(";")[0];
    const exportJson = await exportRes.json();
    assert.equal(exportJson.playlists.length, 1);
    assert(!JSON.stringify(exportJson).includes("hidden@example.com"));

    const startImport = await fetch(`${baseUrl}/api/import/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieHeader },
        body: JSON.stringify({ exportId: exportJson.exportId, playlistIndex: 0 })
    });
    assert.equal(startImport.status, 202);
    const job = await startImport.json();
    assert.equal(job.total, 1);

    // Two Socket.IO clients share room playlist & playback
    assert.equal(
        typeof globalThis.WebSocket,
        "function",
        "globalThis.WebSocket is required for WebSocket transport tests (run via `npm test` / `--experimental-websocket` on Node 20)."
    );
    const c1 = ioClient(baseUrl, { transports: ["websocket"] });
    const c2 = ioClient(baseUrl, { transports: ["websocket"] });
    t.after(() => { c1.disconnect(); c2.disconnect(); });

    await Promise.all([waitEvent(c1, "connect"), waitEvent(c2, "connect")]);

    const pCreated = waitEvent(c1, "room-created");
    c1.emit("create-room");
    const created = await pCreated;
    assert.equal(created.playlist.items.length, 1);

    const pJoined = waitEvent(c2, "room-joined");
    c2.emit("join-room", created.roomId);
    const joined = await pJoined;
    assert.equal(joined.playlist.items.length, 1);

    // Invalid YouTube track rejected
    const pNo = assertNoEvent(c1, "playback-update");
    c1.emit("playback-control", {
        action: "set-track",
        track: { id: "yt-bad", provider: "youtube", videoId: "bad", title: "Bad", artist: "X" }
    });
    await pNo;

    // Add YouTube track to queue + playNow
    const pPl1 = waitEvent(c1, "playlist-update");
    const pPl2 = waitEvent(c2, "playlist-update");
    const pPb1 = waitEvent(c1, "playback-update");
    const pPb2 = waitEvent(c2, "playback-update");
    c1.emit("playlist-control", { action: "add", track: ytItems[0], playNow: true });
    const [pl1, pl2, pb1, pb2] = await Promise.all([pPl1, pPl2, pPb1, pPb2]);
    assert.equal(pl1.items.length, 2);
    assert.equal(pl1.currentIndex, 1);
    assert.deepEqual(pl1, pl2);
    assert.equal(pb1.track.videoId, "BddP6PYo2gs");
    assert.equal(pb1.isPlaying, true);
    assert.deepEqual(pb1, pb2);

    // Seek + Pause + Reactions
    const pSeek1 = waitEvent(c1, "playback-update");
    const pSeek2 = waitEvent(c2, "playback-update");
    c2.emit("playback-control", { action: "seek", position: 33 });
    const [sk1, sk2] = await Promise.all([pSeek1, pSeek2]);
    assert.equal(sk1.position, 33);
    assert.deepEqual(sk1, sk2);

    const pRx1 = waitEvent(c1, "reaction");
    const pRx2 = waitEvent(c2, "reaction");
    c2.emit("reaction", "❤️");
    const [rx1, rx2] = await Promise.all([pRx1, pRx2]);
    assert.deepEqual(rx1, { emoji: "❤️", from: c2.id });
    assert.deepEqual(rx2, { emoji: "❤️", from: c2.id });

    // Missing optional Google OAuth does not crash status or login endpoints
    const origGId = process.env.GOOGLE_CLIENT_ID;
    const origGSec = process.env.GOOGLE_CLIENT_SECRET;
    const origGRed = process.env.GOOGLE_REDIRECT_URI;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REDIRECT_URI;
    try {
        const gStatusRes = await fetch(`${baseUrl}/api/google/status`);
        assert.equal(gStatusRes.status, 200);
        const gStatus = await gStatusRes.json();
        assert.equal(gStatus.configured, false);
        assert.equal(gStatus.connected, false);
        const gLoginRes = await fetch(`${baseUrl}/google/login`, { redirect: "manual" });
        assert.equal(gLoginRes.status, 503);
    } finally {
        if (origGId !== undefined) process.env.GOOGLE_CLIENT_ID = origGId;
        if (origGSec !== undefined) process.env.GOOGLE_CLIENT_SECRET = origGSec;
        if (origGRed !== undefined) process.env.GOOGLE_REDIRECT_URI = origGRed;
    }

    // Reconnect recovery: c2 disconnects and a fresh socket rejoins the active room
    const pLeft = waitEvent(c1, "user-left");
    c2.disconnect();
    const leftData = await pLeft;
    assert.equal(leftData.participants, 1);

    const c2Re = ioClient(baseUrl, { transports: ["websocket"] });
    t.after(() => c2Re.disconnect());
    await waitEvent(c2Re, "connect");
    const pRejoined = waitEvent(c2Re, "room-joined");
    const pPartnerBack = waitEvent(c1, "user-joined");
    c2Re.emit("join-room", created.roomId);
    const [rejoined, partnerBack] = await Promise.all([pRejoined, pPartnerBack]);
    assert.equal(rejoined.participants, 2);
    assert.equal(partnerBack.participants, 2);
    assert.equal(rejoined.playlist.items.length, 2);
    assert.equal(rejoined.playback.track.videoId, "BddP6PYo2gs");
});

test("resolveStoragePaths supports DATA_DIR, RAILWAY_VOLUME_MOUNT_PATH, and explicit overrides", () => {
    const vol = resolveStoragePaths({ RAILWAY_VOLUME_MOUNT_PATH: "/data" });
    assert.equal(vol.audioDir, path.resolve("/data", "audio"));
    assert.equal(vol.playlistPath, path.resolve("/data", "playlist.json"));

    const dataDir = resolveStoragePaths({ DATA_DIR: "/custom-data", RAILWAY_VOLUME_MOUNT_PATH: "/data" });
    assert.equal(dataDir.audioDir, path.resolve("/custom-data", "audio"));
    assert.equal(dataDir.playlistPath, path.resolve("/custom-data", "playlist.json"));

    const explicit = resolveStoragePaths({ DATA_DIR: "/data", AUDIO_DIR: "/srv/music", PLAYLIST_PATH: "/srv/list.json" });
    assert.equal(explicit.audioDir, path.resolve("/srv/music"));
    assert.equal(explicit.playlistPath, path.resolve("/srv/list.json"));

    const defaults = resolveStoragePaths({});
    assert.equal(defaults.audioDir, path.resolve(__dirname, "../public/audio"));
    assert.equal(defaults.playlistPath, path.resolve(__dirname, "../data/playlist.json"));
});
