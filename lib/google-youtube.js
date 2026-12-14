const { clip, isValidYouTubeVideoId } = require("./tracks");

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const GOOGLE_YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";
const PRIVACY_LEVELS = new Set(["private", "unlisted", "public"]);
const YT_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;

function getGoogleConfig() {
    return {
        clientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
        clientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
        redirectUri: (process.env.GOOGLE_REDIRECT_URI || "").trim()
    };
}

function isGoogleConfigured(cfg = getGoogleConfig()) {
    return Boolean(cfg.clientId && cfg.clientSecret && cfg.redirectUri);
}

function isValidYouTubePlaylistId(id) {
    return typeof id === "string" && YT_PLAYLIST_ID_RE.test(id);
}

function normalizePrivacyStatus(input) {
    if (typeof input === "string" && PRIVACY_LEVELS.has(input.toLowerCase())) {
        return input.toLowerCase();
    }
    return "private";
}

function buildGoogleAuthUrl(cfg, state) {
    const url = new URL(GOOGLE_AUTH_URL);
    url.search = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: cfg.redirectUri,
        response_type: "code",
        scope: GOOGLE_YOUTUBE_SCOPE,
        access_type: "offline",
        prompt: "consent",
        state
    });
    return url.toString();
}

async function requestGoogleToken(params, cfg, fetchImpl = global.fetch) {
    let response;
    try {
        response = await fetchImpl(GOOGLE_TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: cfg.clientId,
                client_secret: cfg.clientSecret,
                ...params
            }),
            signal: AbortSignal.timeout(8000)
        });
    } catch {
        const err = new Error("Could not reach Google authentication service.");
        err.statusCode = 502;
        throw err;
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
        const err = new Error(data.error_description || "Google OAuth authorization failed.");
        err.statusCode = response.status === 400 || response.status === 401 ? 401 : 502;
        throw err;
    }

    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || null,
        expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000
    };
}

async function exchangeGoogleCode(code, cfg, fetchImpl = global.fetch) {
    return requestGoogleToken({
        grant_type: "authorization_code",
        code,
        redirect_uri: cfg.redirectUri
    }, cfg, fetchImpl);
}

async function refreshGoogleToken(refreshToken, cfg, fetchImpl = global.fetch) {
    return requestGoogleToken({
        grant_type: "refresh_token",
        refresh_token: refreshToken
    }, cfg, fetchImpl);
}

async function youtubeOAuthRequest(urlPath, { method = "GET", body }, accessToken, fetchImpl = global.fetch) {
    let response;
    try {
        response = await fetchImpl(`${YOUTUBE_API_BASE}${urlPath}`, {
            method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                ...(body ? { "Content-Type": "application/json" } : {})
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(8000)
        });
    } catch {
        const err = new Error("Could not reach YouTube API.");
        err.statusCode = 502;
        throw err;
    }

    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
        const reason = json?.error?.errors?.[0]?.reason || "";
        if (response.status === 401) {
            const err = new Error("YouTube authorization expired. Please reconnect your YouTube account.");
            err.statusCode = 401;
            throw err;
        }
        if (response.status === 403 && (reason === "quotaExceeded" || reason === "dailyLimitExceeded")) {
            const err = new Error("YouTube API quota exceeded for today. Try again after quota resets.");
            err.statusCode = 429;
            err.reason = reason;
            throw err;
        }
        if (response.status === 403) {
            const err = new Error("YouTube account lacks permission (or has no YouTube channel). Check granted scopes.");
            err.statusCode = 403;
            err.reason = reason;
            throw err;
        }
        const err = new Error(json?.error?.message || `YouTube API returned HTTP ${response.status}.`);
        err.statusCode = 502;
        err.reason = reason;
        throw err;
    }

    return json;
}

async function ensureValidGoogleToken(session, cfg = getGoogleConfig(), fetchImpl = global.fetch) {
    if (!session?.google?.accessToken) {
        const err = new Error("YouTube account is not connected.");
        err.statusCode = 401;
        throw err;
    }
    if (Date.now() < session.google.expiresAt - 60_000) {
        return session.google.accessToken;
    }
    if (!session.google.refreshToken) {
        session.google = null;
        const err = new Error("YouTube authorization expired. Please reconnect your YouTube account.");
        err.statusCode = 401;
        throw err;
    }
    try {
        const refreshed = await refreshGoogleToken(session.google.refreshToken, cfg, fetchImpl);
        session.google = {
            ...session.google,
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken || session.google.refreshToken,
            expiresAt: refreshed.expiresAt
        };
        return session.google.accessToken;
    } catch (err) {
        session.google = null;
        throw err;
    }
}

async function fetchGoogleYouTubeChannel(accessToken, fetchImpl = global.fetch) {
    try {
        const res = await youtubeOAuthRequest("/channels?part=snippet&mine=true", {}, accessToken, fetchImpl);
        const ch = Array.isArray(res.items) ? res.items[0] : null;
        return {
            channelId: ch?.id || null,
            channelTitle: clip(ch?.snippet?.title || "YouTube Account", 100)
        };
    } catch {
        return { channelId: null, channelTitle: "YouTube Account" };
    }
}

async function insertPlaylistItems(accessToken, playlistId, videoIds, fetchImpl = global.fetch) {
    const cleanIds = [...new Set((videoIds || []).filter(isValidYouTubeVideoId))].slice(0, 100);
    let addedCount = 0;
    const failedItems = [];

    for (const videoId of cleanIds) {
        try {
            await youtubeOAuthRequest("/playlistItems?part=snippet", {
                method: "POST",
                body: {
                    snippet: {
                        playlistId,
                        resourceId: {
                            kind: "youtube#video",
                            videoId
                        }
                    }
                }
            }, accessToken, fetchImpl);
            addedCount += 1;
        } catch (err) {
            failedItems.push({ videoId, error: err.message });
            if (err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 429) {
                throw err;
            }
        }
    }

    return { addedCount, failedItems };
}

async function createYouTubePlaylist({
    accessToken,
    title,
    description = "Created with EmoSync",
    privacyStatus = "private",
    videoIds = []
}, fetchImpl = global.fetch) {
    const cleanTitle = clip(typeof title === "string" ? title.trim() : "", 120) || "EmoSync Playlist";
    const cleanPrivacy = normalizePrivacyStatus(privacyStatus);

    const created = await youtubeOAuthRequest("/playlists?part=snippet,status", {
        method: "POST",
        body: {
            snippet: {
                title: cleanTitle,
                description: clip(typeof description === "string" ? description : "", 500)
            },
            status: {
                privacyStatus: cleanPrivacy
            }
        }
    }, accessToken, fetchImpl);

    const playlistId = created?.id;
    if (!isValidYouTubePlaylistId(playlistId)) {
        const err = new Error("YouTube did not return a valid playlist ID.");
        err.statusCode = 502;
        throw err;
    }

    const { addedCount, failedItems } = await insertPlaylistItems(accessToken, playlistId, videoIds, fetchImpl);
    return {
        playlistId,
        url: `https://www.youtube.com/playlist?list=${playlistId}`,
        title: cleanTitle,
        privacyStatus: cleanPrivacy,
        addedCount,
        failedItems
    };
}

module.exports = {
    GOOGLE_YOUTUBE_SCOPE,
    getGoogleConfig,
    isGoogleConfigured,
    isValidYouTubePlaylistId,
    normalizePrivacyStatus,
    buildGoogleAuthUrl,
    exchangeGoogleCode,
    refreshGoogleToken,
    ensureValidGoogleToken,
    fetchGoogleYouTubeChannel,
    insertPlaylistItems,
    createYouTubePlaylist
};
