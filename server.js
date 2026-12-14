// EmoSync server: Express + Socket.IO
// Server is the single source of truth for room playlist and playback state.
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const crypto = require("crypto");
const { START_LEAD_MS, positionNow: computePositionNow, parseSeekPosition } = require("./lib/sync");
const {
    clip,
    discoverLocalTracks,
    isJamendoUrl,
    extractYouTubeVideoId,
    resolveTrack
} = require("./lib/tracks");
const { createRateLimiter, createSearchCache } = require("./lib/search-cache");
const { fetchYouTubeVideoDetails, searchYouTubeVideos } = require("./lib/youtube");
const { createSessionStore } = require("./lib/sessions");
const {
    parseSpotifyPlaylistLink,
    parseSpotifyExportUpload
} = require("./lib/spotify-export");
const {
    fetchSpotifyEmbedPlaylist,
    toConverterTracks
} = require("./lib/spotify-embed");
const { createConversionManager } = require("./lib/converter");
const {
    createInitialPlaylist,
    publicPlaylist,
    applyPlaylistAction
} = require("./lib/room-playlist");
const {
    getGoogleConfig,
    isGoogleConfigured,
    isValidYouTubePlaylistId,
    buildGoogleAuthUrl,
    exchangeGoogleCode,
    ensureValidGoogleToken,
    fetchGoogleYouTubeChannel,
    insertPlaylistItems,
    createYouTubePlaylist
} = require("./lib/google-youtube");

if (typeof process.loadEnvFile === "function") {
    try {
        process.loadEnvFile(path.join(__dirname, ".env"));
    } catch (err) {
        if (err.code !== "ENOENT") throw err;
    }
}

const PORT = Number(process.env.PORT) || 3000;
const MAX_USERS_PER_ROOM = 2;
const EMPTY_ROOM_GRACE_MS = 60_000; // keep an empty room briefly so reconnects survive
const REACTIONS = new Set(["❤️", "😂", "😮", "🔥", "😢", "🎉"]);

const AUDIO_DIR = path.join(__dirname, "public", "audio");
const PLAYLIST_PATH = path.join(__dirname, "data", "playlist.json");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: process.env.CORS_ORIGIN || false }
});

app.disable("x-powered-by");
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    next();
});
const sessionStore = createSessionStore(process.env.SESSION_SECRET);
const exportLimiter = createRateLimiter(15, 60_000);
const oauthLimiter = createRateLimiter(30, 60_000);

// Strict 10 MB in-memory upload parser for Spotify JSON/ZIP exports (mounted before 256 KB express.json).
app.post(
    "/api/spotify/export",
    (req, res, next) => {
        if (!exportLimiter(req.ip)) {
            return res.status(429).json({ error: "Too many export uploads. Try again in a minute." });
        }
        next();
    },
    express.raw({ type: "*/*", limit: "10mb" }),
    (req, res) => {
        const session = sessionStore.getOrCreateSession(req, res);
        const rawFilename = typeof req.headers["x-filename"] === "string" ? req.headers["x-filename"] : "";
        const playlistLink = typeof req.headers["x-playlist-link"] === "string" ? req.headers["x-playlist-link"] : "";

        try {
            const playlists = parseSpotifyExportUpload(req.body, {
                filename: rawFilename,
                playlistLink
            });
            const exportId = crypto.randomBytes(8).toString("hex");
            // Keep only sanitized playlist/track metadata in memory; discard raw upload buffer.
            session.spotifyExport = { exportId, playlists };
            res.json({ exportId, playlists });
        } catch (err) {
            res.status(400).json({ error: err.message || "Could not parse Spotify export file." });
        }
    }
);

app.use((err, _req, res, next) => {
    if (err && err.type === "entity.too.large") {
        return res.status(413).json({ error: "Upload exceeds the 10 MB size limit." });
    }
    return next(err);
});

app.use(express.json({ limit: "256kb" }));
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

app.get("/healthz", (req, res) => res.json({ ok: true, rooms: rooms.size }));

// Track list: scans public/audio/ automatically and keeps valid playlist.json entries.
function loadTracks() {
    return discoverLocalTracks(AUDIO_DIR, PLAYLIST_PATH);
}
app.get("/api/tracks", (req, res) => res.json(loadTracks()));

// ---------- Jamendo search (proxied so the client id stays on the server) ----------
const jamendoLimiter = createRateLimiter(20, 60_000);
const jamendoCache = createSearchCache(5 * 60_000, 200);

app.get("/api/search", async (req, res) => {
    const clientId = process.env.JAMENDO_CLIENT_ID || "";
    if (!clientId) {
        return res.status(503).json({ error: "Music search is not configured (set JAMENDO_CLIENT_ID)." });
    }
    const q = clip(req.query.q, 60).trim();
    if (!q) return res.json([]);

    if (!jamendoLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many searches. Try again in a minute." });
    }

    try {
        const { data } = await jamendoCache.getOrFetch(q, async () => {
            const url = new URL("https://api.jamendo.com/v3.0/tracks/");
            url.search = new URLSearchParams({
                client_id: clientId,
                format: "json",
                limit: "10",
                search: q,
                audioformat: "mp32",
                order: "popularity_total"
            });
            const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
            if (!r.ok) throw new Error(`Jamendo ${r.status}`);
            const json = await r.json();
            return (json.results || [])
                .filter((t) => t.audio && isJamendoUrl(t.audio))
                .map((t) => ({
                    id: `jm-${t.id}`,
                    provider: "jamendo",
                    title: clip(t.name, 100),
                    artist: clip(t.artist_name, 100),
                    url: t.audio,
                    duration: Number(t.duration) || null
                }));
        });
        res.json(data);
    } catch (err) {
        console.error("Jamendo search failed:", err.message);
        res.status(502).json({ error: "Music search failed. Try again." });
    }
});

// ---------- YouTube search & video lookup (YOUTUBE_API_KEY stays strictly server-side) ----------
const youtubeLimiter = createRateLimiter(15, 60_000);
const youtubeCache = createSearchCache(15 * 60_000, 200);

app.get("/api/youtube/search", async (req, res) => {
    const apiKey = process.env.YOUTUBE_API_KEY || "";
    if (!apiKey) {
        return res.status(503).json({ error: "YouTube search is not configured (set YOUTUBE_API_KEY)." });
    }
    const q = clip(req.query.q, 60).trim();
    if (!q) return res.json([]);

    if (!youtubeLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many YouTube searches. Please wait a minute." });
    }

    try {
        const { data } = await youtubeCache.getOrFetch(q, () =>
            searchYouTubeVideos(q, apiKey, global.fetch, { includeDurations: true })
        );
        res.json(data);
    } catch (err) {
        console.error("YouTube search failed:", err.reason || err.message);
        const status = err.statusCode === 429 ? 429 : 502;
        res.status(status).json({ error: err.message || "YouTube search failed. Try again." });
    }
});

app.get("/api/youtube/video", async (req, res) => {
    const apiKey = process.env.YOUTUBE_API_KEY || "";
    if (!apiKey) {
        return res.status(503).json({ error: "YouTube lookup is not configured (set YOUTUBE_API_KEY)." });
    }
    const videoId = extractYouTubeVideoId(req.query.url || req.query.id);
    if (!videoId) {
        return res.status(400).json({ error: "Enter a valid YouTube video URL or 11-character video ID." });
    }
    if (!youtubeLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many YouTube requests. Please wait a minute." });
    }

    try {
        const { data: detail } = await youtubeCache.getOrFetch(`vid:${videoId}`, async () => {
            const map = await fetchYouTubeVideoDetails([videoId], apiKey);
            return map.get(videoId) || null;
        });
        if (!detail) {
            return res.status(404).json({ error: "YouTube video not found." });
        }
        if (detail.embeddable === false) {
            return res.status(422).json({ error: "This YouTube video does not allow embedded playback." });
        }
        res.json(detail);
    } catch (err) {
        console.error("YouTube video lookup failed:", err.reason || err.message);
        const status = err.statusCode === 429 ? 429 : 502;
        res.status(status).json({ error: err.message || "Could not look up YouTube video." });
    }
});

const spotifyEmbedLimiter = createRateLimiter(10, 60_000);
const spotifyEmbedCache = createSearchCache(5 * 60_000, 100);

// ---------- Experimental Public Spotify Playlist Import (Embed __NEXT_DATA__) ----------
app.post("/api/spotify/import-public", async (req, res) => {
    if (!spotifyEmbedLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many import requests. Try again in a minute." });
    }
    const parsed = parseSpotifyPlaylistLink(req.body?.url);
    if (!parsed) {
        return res.status(400).json({
            error: "Enter a valid Spotify playlist URL (https://open.spotify.com/playlist/... or spotify:playlist:...)."
        });
    }

    const session = sessionStore.getOrCreateSession(req, res);

    try {
        const { data: embedResult, cached } = await spotifyEmbedCache.getOrFetch(parsed.playlistId, () =>
            fetchSpotifyEmbedPlaylist(parsed.canonicalUrl)
        );
        const converterTracks = toConverterTracks(embedResult.tracks);
        const apiKey = process.env.YOUTUBE_API_KEY || "";
        let job = null;
        let warning = null;

        if (apiKey && converterTracks.length > 0) {
            job = conversionManager.startJob({
                sessionId: session.id,
                playlist: {
                    name: embedResult.playlist.name,
                    sourceUrl: embedResult.playlist.sourceUrl,
                    playlistId: embedResult.playlist.playlistId
                },
                tracks: converterTracks,
                apiKey
            });
        } else if (!apiKey) {
            warning = "Playlist retrieved, but YOUTUBE_API_KEY is not configured in .env for YouTube conversion.";
        } else if (converterTracks.length === 0) {
            warning = "This playlist returned 0 tracks from Spotify's public embed page.";
        }

        res.json({
            experimental: true,
            cached,
            playlist: embedResult.playlist,
            retrievedCount: embedResult.retrievedCount,
            possiblyTruncated: embedResult.possiblyTruncated,
            completenessNote: embedResult.completenessNote,
            tracks: embedResult.tracks,
            job,
            warning
        });
    } catch (err) {
        const status = err.statusCode || 502;
        console.error("Spotify embed import error:", err.message);
        res.status(status).json({ error: err.message || "Could not import public Spotify playlist." });
    }
});

// ---------- Spotify Link Validation (used by optional JSON/ZIP fallback) ----------
app.post("/api/spotify/link", (req, res) => {
    const parsed = parseSpotifyPlaylistLink(req.body?.url);
    if (!parsed) {
        return res.status(400).json({
            error: "Enter a valid Spotify playlist link (https://open.spotify.com/playlist/... or spotify:playlist:...)."
        });
    }
    res.json({
        valid: true,
        playlistId: parsed.playlistId,
        canonicalUrl: parsed.canonicalUrl,
        requiresExport: true,
        message: "Playlist link verified. Spotify does not allow reading track lists from a link alone without authorization — upload your official Spotify JSON/ZIP data export below to import its tracks."
    });
});

// ---------- Spotify Export -> YouTube Conversion (quota-aware, sequential, resumable) ----------
const conversionManager = createConversionManager({
    searchYouTubeFn: (query, apiKey) =>
        searchYouTubeVideos(query, apiKey, global.fetch, { includeDurations: true }),
    youtubeCache
});

app.post("/api/import/start", (req, res) => {
    if (!oauthLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many import requests. Try again shortly." });
    }
    const apiKey = process.env.YOUTUBE_API_KEY || "";
    if (!apiKey) {
        return res.status(503).json({ error: "YouTube API key is not configured (set YOUTUBE_API_KEY)." });
    }

    const session = sessionStore.getOrCreateSession(req, res);
    const exportId = req.body?.exportId;
    const playlistIndex = req.body?.playlistIndex;

    if (
        !session.spotifyExport ||
        typeof exportId !== "string" ||
        session.spotifyExport.exportId !== exportId ||
        !Number.isInteger(playlistIndex)
    ) {
        return res.status(400).json({ error: "Upload a Spotify data export and select a playlist first." });
    }

    const chosen = session.spotifyExport.playlists[playlistIndex];
    if (!chosen) {
        return res.status(404).json({ error: "Selected playlist was not found in your uploaded export." });
    }

    const job = conversionManager.startJob({
        sessionId: session.id,
        playlist: {
            name: chosen.name,
            sourceUrl: chosen.sourceUrl,
            playlistId: chosen.playlistId
        },
        tracks: chosen.tracks,
        apiKey
    });
    res.status(202).json(job);
});

app.get("/api/import/jobs/:jobId", (req, res) => {
    const session = sessionStore.getOrCreateSession(req, res);
    const job = conversionManager.getJob(req.params.jobId, session.id);
    if (!job) return res.status(404).json({ error: "Import job not found." });
    res.json(job);
});

app.post("/api/import/jobs/:jobId/resume", async (req, res) => {
    const apiKey = process.env.YOUTUBE_API_KEY || "";
    if (!apiKey) {
        return res.status(503).json({ error: "YouTube API key is not configured." });
    }
    const session = sessionStore.getOrCreateSession(req, res);
    const job = await conversionManager.resumeJob(req.params.jobId, session.id, apiKey);
    if (!job) return res.status(404).json({ error: "Import job not found." });
    res.json(job);
});

app.post("/api/import/jobs/:jobId/retry/:index", async (req, res) => {
    if (!youtubeLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many YouTube searches. Please wait a minute." });
    }
    const apiKey = process.env.YOUTUBE_API_KEY || "";
    if (!apiKey) {
        return res.status(503).json({ error: "YouTube API key is not configured." });
    }
    const session = sessionStore.getOrCreateSession(req, res);
    const idx = Number(req.params.index);
    if (!Number.isInteger(idx) || idx < 0) {
        return res.status(400).json({ error: "Invalid track index." });
    }
    const customQuery = typeof req.body?.query === "string" ? req.body.query.trim() : "";

    try {
        const job = await conversionManager.retryItem(req.params.jobId, session.id, idx, apiKey, customQuery);
        if (!job) return res.status(404).json({ error: "Import item not found." });
        res.json(job);
    } catch (err) {
        const status = err.statusCode === 429 ? 429 : 502;
        res.status(status).json({ error: err.message || "Retry failed." });
    }
});

app.patch("/api/import/jobs/:jobId/items/:index", (req, res) => {
    const session = sessionStore.getOrCreateSession(req, res);
    const idx = Number(req.params.index);
    if (!Number.isInteger(idx) || idx < 0) {
        return res.status(400).json({ error: "Invalid track index." });
    }
    const action = req.body?.action;
    const videoId = req.body?.videoId;
    const job = conversionManager.updateItemSelection(req.params.jobId, session.id, idx, action, videoId);
    if (!job) return res.status(400).json({ error: "Could not update match selection." });
    res.json(job);
});

// ---------- Google OAuth & Actual YouTube Playlist Creation ----------
app.get("/google/login", (req, res) => {
    const cfg = getGoogleConfig();
    if (!isGoogleConfigured(cfg)) {
        return res.status(503).send("Google OAuth is not configured on the server.");
    }
    const session = sessionStore.getOrCreateSession(req, res);
    const state = sessionStore.createOAuthState(session, "google");
    res.redirect(buildGoogleAuthUrl(cfg, state));
});

app.get("/google/callback", async (req, res) => {
    const cfg = getGoogleConfig();
    const session = sessionStore.getOrCreateSession(req, res);

    if (req.query.error) {
        return res.redirect("/?youtube=denied");
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";

    if (!code || !sessionStore.consumeOAuthState(session, "google", state)) {
        return res.status(400).redirect("/?youtube=invalid_state");
    }
    if (!isGoogleConfigured(cfg)) {
        return res.status(503).redirect("/?youtube=unconfigured");
    }

    try {
        const tokens = await exchangeGoogleCode(code, cfg);
        const user = await fetchGoogleYouTubeChannel(tokens.accessToken);
        session.google = { ...tokens, user };
        return res.redirect("/?youtube=connected");
    } catch (err) {
        console.error("Google OAuth callback error:", err.message);
        return res.redirect("/?youtube=error");
    }
});

app.get("/api/google/status", (req, res) => {
    const session = sessionStore.getOrCreateSession(req, res);
    res.json({
        configured: isGoogleConfigured(),
        connected: Boolean(session.google?.accessToken),
        user: session.google?.user || null,
        savedPlaylist: session.savedYouTubePlaylist || null
    });
});

app.post("/api/google/disconnect", (req, res) => {
    const session = sessionStore.getOrCreateSession(req, res);
    session.google = null;
    session.savedYouTubePlaylist = null;
    res.json({ ok: true });
});

app.post("/api/youtube/playlists", async (req, res) => {
    if (!oauthLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many requests. Try again shortly." });
    }
    if (req.body?.confirm !== true) {
        return res.status(400).json({ error: "Explicit confirmation is required before creating a YouTube playlist." });
    }
    const session = sessionStore.getOrCreateSession(req, res);

    try {
        const accessToken = await ensureValidGoogleToken(session);
        const result = await createYouTubePlaylist({
            accessToken,
            title: req.body?.title,
            description: req.body?.description,
            privacyStatus: req.body?.privacyStatus,
            videoIds: Array.isArray(req.body?.videoIds) ? req.body.videoIds : []
        });
        session.savedYouTubePlaylist = {
            playlistId: result.playlistId,
            title: result.title,
            url: result.url,
            privacyStatus: result.privacyStatus
        };
        res.status(201).json(result);
    } catch (err) {
        res.status(err.statusCode || 502).json({ error: err.message });
    }
});

app.post("/api/youtube/playlists/:playlistId/items", async (req, res) => {
    if (!oauthLimiter(req.ip)) {
        return res.status(429).json({ error: "Too many requests. Try again shortly." });
    }
    if (!isValidYouTubePlaylistId(req.params.playlistId)) {
        return res.status(400).json({ error: "Invalid YouTube playlist ID." });
    }
    const session = sessionStore.getOrCreateSession(req, res);

    try {
        const accessToken = await ensureValidGoogleToken(session);
        const videoIds = Array.isArray(req.body?.videoIds) ? req.body.videoIds : [];
        const result = await insertPlaylistItems(accessToken, req.params.playlistId, videoIds);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 502).json({ error: err.message });
    }
});

// ---------- Rooms & Synchronized Playback ----------
function generateRoomId() {
    let id;
    do { id = crypto.randomBytes(3).toString("hex").toUpperCase(); } while (rooms.has(id));
    return id;
}

function positionNow(room, now = Date.now()) {
    return computePositionNow(room.playback, now);
}

function publicPlayback(room) {
    const now = Date.now();
    return {
        track: room.playback.track,
        isPlaying: room.playback.isPlaying,
        position: positionNow(room, now),
        startAt: room.playback.isPlaying && room.playback.updatedAt > now ? room.playback.updatedAt : null,
        serverTime: now
    };
}

function allow(socket, key, max, windowMs) {
    const now = Date.now();
    const bucket = (socket.data.rate ||= {});
    const entry = (bucket[key] ||= { count: 0, reset: now + windowMs });
    if (now > entry.reset) { entry.count = 0; entry.reset = now + windowMs; }
    entry.count += 1;
    return entry.count <= max;
}

function leaveRoom(socket) {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    socket.data.roomId = null;
    if (!room) return;

    room.users.delete(socket.id);
    socket.leave(roomId);
    socket.to(roomId).emit("user-left", { participants: room.users.size });

    if (room.users.size === 0) {
        room.deleteTimer = setTimeout(() => {
            if (room.users.size === 0) rooms.delete(roomId);
        }, EMPTY_ROOM_GRACE_MS);
        room.deleteTimer.unref();
    }
}

io.on("connection", (socket) => {
    socket.on("time-sync", (clientSent, ack) => {
        if (typeof ack === "function") ack({ clientSent, serverTime: Date.now() });
    });

    socket.on("create-room", () => {
        if (!allow(socket, "create", 5, 60_000)) return;
        if (socket.data.roomId) leaveRoom(socket);

        const id = generateRoomId();
        const tracks = loadTracks();
        const initialTrack = tracks[0] || null;
        const room = {
            id,
            users: new Set([socket.id]),
            deleteTimer: null,
            playlist: createInitialPlaylist(initialTrack),
            playback: { track: initialTrack, isPlaying: false, position: 0, updatedAt: Date.now() }
        };
        rooms.set(id, room);
        socket.join(id);
        socket.data.roomId = id;
        socket.emit("room-created", {
            roomId: id,
            participants: 1,
            playback: publicPlayback(room),
            playlist: publicPlaylist(room)
        });
    });

    socket.on("join-room", (roomId) => {
        if (!allow(socket, "join", 10, 60_000)) return;
        if (typeof roomId !== "string" || roomId.length > 12) {
            return socket.emit("room-error", "Invalid room ID.");
        }
        roomId = roomId.trim().toUpperCase();
        const room = rooms.get(roomId);
        if (!room) return socket.emit("room-error", "Room not found.");
        if (room.users.has(socket.id)) return;
        if (room.users.size >= MAX_USERS_PER_ROOM) {
            return socket.emit("room-error", "This room is already full.");
        }
        if (socket.data.roomId) leaveRoom(socket);

        clearTimeout(room.deleteTimer);
        room.users.add(socket.id);
        socket.join(roomId);
        socket.data.roomId = roomId;

        socket.emit("room-joined", {
            roomId,
            participants: room.users.size,
            playback: publicPlayback(room),
            playlist: publicPlaylist(room)
        });
        socket.to(roomId).emit("user-joined", { participants: room.users.size });
    });

    socket.on("leave-room", () => leaveRoom(socket));

    socket.on("playback-control", (data) => {
        if (!allow(socket, "playback", 20, 5_000)) return;
        const room = rooms.get(socket.data.roomId);
        if (!room || !data || typeof data.action !== "string") return;

        const p = room.playback;
        const now = Date.now();

        switch (data.action) {
            case "play": {
                if (!p.track) return;
                p.position = positionNow(room, now);
                p.isPlaying = true;
                p.updatedAt = now + START_LEAD_MS;
                break;
            }
            case "pause": {
                p.position = Math.max(0, positionNow(room, now));
                p.isPlaying = false;
                p.updatedAt = now;
                break;
            }
            case "seek": {
                const t = parseSeekPosition(data.position);
                if (t === null) return;
                p.position = t;
                p.updatedAt = p.isPlaying ? now + START_LEAD_MS : now;
                break;
            }
            case "set-track": {
                const track = resolveTrack(data.track, loadTracks());
                if (!track) return;
                const existingIdx = room.playlist.items.findIndex((i) => i.id === track.id);
                if (existingIdx !== -1) {
                    room.playlist.currentIndex = existingIdx;
                    p.track = room.playlist.items[existingIdx];
                } else {
                    const res = applyPlaylistAction(room, { action: "add", track, playNow: false }, loadTracks(), now);
                    if (!res.ok) return;
                    const newIdx = room.playlist.items.findIndex((i) => i.id === track.id);
                    room.playlist.currentIndex = newIdx;
                    p.track = room.playlist.items[newIdx];
                }
                p.position = 0;
                p.isPlaying = false;
                p.updatedAt = now;
                io.to(socket.data.roomId).emit("playlist-update", publicPlaylist(room));
                break;
            }
            default:
                return;
        }

        io.to(socket.data.roomId).emit("playback-update", {
            action: data.action,
            track: p.track,
            isPlaying: p.isPlaying,
            position: p.position,
            startAt: p.isPlaying ? p.updatedAt : null,
            serverTime: now
        });
    });

    socket.on("playlist-control", (data) => {
        if (!allow(socket, "playlist", 30, 5_000)) return;
        const room = rooms.get(socket.data.roomId);
        if (!room || !data) return;

        const now = Date.now();
        const result = applyPlaylistAction(room, data, loadTracks(), now);
        if (!result.ok) {
            if (result.error) socket.emit("room-error", result.error);
            return;
        }

        if (result.playlistChanged) {
            io.to(socket.data.roomId).emit("playlist-update", publicPlaylist(room));
        }
        if (result.playbackChanged) {
            const p = room.playback;
            io.to(socket.data.roomId).emit("playback-update", {
                action: result.playbackAction || data.action,
                track: p.track,
                isPlaying: p.isPlaying,
                position: p.position,
                startAt: p.isPlaying ? p.updatedAt : null,
                serverTime: now
            });
        }
    });

    socket.on("reaction", (emoji) => {
        if (!allow(socket, "reaction", 10, 5_000)) return;
        const roomId = socket.data.roomId;
        if (!roomId || !REACTIONS.has(emoji)) return;
        io.to(roomId).emit("reaction", { emoji, from: socket.id });
    });

    socket.on("disconnect", () => leaveRoom(socket));
});

function shutdown() {
    for (const room of rooms.values()) clearTimeout(room.deleteTimer);
    io.close(() => server.close(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3000).unref();
}

if (require.main === module) {
    server.listen(PORT, "0.0.0.0", () => {
        console.log(`EmoSync running at http://localhost:${PORT}`);
    });
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

module.exports = {
    app,
    server,
    io,
    loadTracks,
    rooms,
    sessionStore,
    conversionManager,
    youtubeCache,
    spotifyEmbedCache
};
