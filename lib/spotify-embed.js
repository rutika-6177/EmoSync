const { clip } = require("./tracks");
const { parseSpotifyPlaylistLink } = require("./spotify-export");

const SPOTIFY_EMBED_BASE = "https://open.spotify.com/embed/playlist";
const SPOTIFY_TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{10,64})$/;
const EMBED_TIMEOUT_MS = 8000;
const EMBED_CAP = 100;

/**
 * Normalizes whitespace (including non-breaking spaces) and splits artist subtitle strings.
 */
function parseArtistSubtitle(subtitle) {
    if (typeof subtitle !== "string") return [];
    const cleaned = subtitle.replace(/\u00a0/g, " ").trim();
    if (!cleaned) return [];
    return cleaned
        .split(",")
        .map((part) => clip(part.replace(/\s+/g, " ").trim(), 80))
        .filter(Boolean);
}

function isSafeCoverArtUrl(u) {
    if (typeof u !== "string") return false;
    try {
        const parsed = new URL(u);
        return parsed.protocol === "https:";
    } catch {
        return false;
    }
}

/**
 * Normalizes a single Spotify embed trackList entry into:
 * { name, artists, duration, spotifyUri, position }.
 */
function normalizeEmbedTrack(entry, position) {
    if (!entry || typeof entry !== "object") {
        return {
            name: "",
            artists: [],
            duration: null,
            spotifyUri: null,
            position
        };
    }

    const rawName = typeof entry.title === "string"
        ? entry.title.replace(/\u00a0/g, " ").trim()
        : "";
    const name = clip(rawName, 120);
    const artists = parseArtistSubtitle(entry.subtitle);

    const rawDurationMs = Number(entry.duration);
    const duration = Number.isFinite(rawDurationMs) && rawDurationMs > 0
        ? Math.round(rawDurationMs / 1000)
        : null;

    const rawUri = typeof entry.uri === "string" ? entry.uri.trim() : "";
    const spotifyUri = SPOTIFY_TRACK_URI_RE.test(rawUri) ? rawUri : null;

    return {
        name,
        artists,
        duration,
        spotifyUri,
        position
    };
}

/**
 * Converts normalized embed tracks into the shape expected by lib/converter.js.
 */
function toConverterTracks(embedTracks) {
    return (embedTracks || []).map((t) => {
        const uriMatch = typeof t.spotifyUri === "string" ? SPOTIFY_TRACK_URI_RE.exec(t.spotifyUri) : null;
        const spotifyUrl = uriMatch ? `https://open.spotify.com/track/${uriMatch[1]}` : null;
        const hasName = Boolean(t.name);

        return {
            index: t.position,
            playable: hasName,
            skipReason: hasName ? undefined : "Missing track name",
            title: t.name || "Unavailable track",
            artists: t.artists.length ? t.artists.join(", ") : "Unknown Artist",
            primaryArtist: t.artists[0] || "",
            album: "",
            spotifyUri: t.spotifyUri,
            spotifyUrl,
            durationSec: t.duration
        };
    });
}

/**
 * Parses the __NEXT_DATA__ JSON payload from a Spotify embed playlist HTML page.
 */
function parseSpotifyEmbedHtml(html, { playlistId, canonicalUrl } = {}) {
    if (typeof html !== "string" || !html) {
        throw new Error("Received an empty response from Spotify embed page.");
    }

    const match = html.match(
        /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i
    );
    if (!match || !match[1]) {
        const lower = html.toLowerCase();
        if (lower.includes("captcha") || lower.includes("challenge") || lower.includes("recaptcha")) {
            const err = new Error("Spotify presented an anti-bot challenge or CAPTCHA. Stopping automatically; please use the JSON/ZIP export fallback.");
            err.statusCode = 403;
            throw err;
        }
        throw new Error("Spotify embed page did not contain expected playlist data (__NEXT_DATA__).");
    }

    let parsed;
    try {
        parsed = JSON.parse(match[1]);
    } catch {
        throw new Error("Spotify embed page contained malformed playlist JSON.");
    }

    const entity = parsed?.props?.pageProps?.state?.data?.entity;
    if (!entity || typeof entity !== "object") {
        throw new Error("Spotify embed payload is missing playlist entity metadata.");
    }
    if (!Array.isArray(entity.trackList)) {
        throw new Error("Spotify embed payload is missing trackList.");
    }

    const rawName = typeof entity.name === "string" && entity.name.trim()
        ? entity.name
        : (typeof entity.title === "string" ? entity.title : "");
    const playlistName = clip(rawName.replace(/\u00a0/g, " ").trim(), 120) || "Spotify Playlist";

    const rawCover = entity.coverArt?.sources?.[0]?.url;
    const artworkUrl = isSafeCoverArtUrl(rawCover) ? rawCover : null;

    const tracks = entity.trackList.map((entry, idx) => normalizeEmbedTrack(entry, idx));
    const retrievedCount = tracks.length;
    const possiblyTruncated = retrievedCount >= EMBED_CAP;

    const completenessNote = possiblyTruncated
        ? `Warning: Retrieved ${retrievedCount} tracks, which is Spotify's embed limit. This playlist may be truncated because embed pages have no pagination or total track count — use the JSON/ZIP export fallback for the complete list.`
        : `Retrieved ${retrievedCount} track(s) from Spotify's public embed page (results are capped at ${EMBED_CAP} tracks and no total track count is reported).`;

    return {
        experimental: true,
        playlist: {
            playlistId: playlistId || entity.id || null,
            name: playlistName,
            artworkUrl,
            sourceUrl: canonicalUrl || (playlistId ? `https://open.spotify.com/playlist/${playlistId}` : null)
        },
        retrievedCount,
        possiblyTruncated,
        completenessNote,
        tracks
    };
}

/**
 * Fetches and parses a public Spotify playlist's embed page using Node.js built-in fetch.
 */
async function fetchSpotifyEmbedPlaylist(playlistUrlOrUri, { fetchImpl = null } = {}) {
    const parsedLink = parseSpotifyPlaylistLink(playlistUrlOrUri);
    if (!parsedLink) {
        const err = new Error("Enter a valid Spotify playlist link (https://open.spotify.com/playlist/... or spotify:playlist:...).");
        err.statusCode = 400;
        throw err;
    }

    const { playlistId, canonicalUrl } = parsedLink;
    const embedUrl = `${SPOTIFY_EMBED_BASE}/${playlistId}`;
    const doFetch = (...args) => (fetchImpl || global.fetch)(...args);

    let response;
    try {
        response = await doFetch(embedUrl, {
            headers: {
                "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
                Accept: "text/html,application/xhtml+xml"
            },
            signal: AbortSignal.timeout(EMBED_TIMEOUT_MS)
        });
    } catch (netErr) {
        const isTimeout = netErr?.name === "TimeoutError" || netErr?.name === "AbortError";
        const err = new Error(
            isTimeout
                ? "Request to Spotify timed out. Try again or use the JSON/ZIP export fallback."
                : "Network error while fetching Spotify playlist page. Try again or use the JSON/ZIP export fallback."
        );
        err.statusCode = isTimeout ? 504 : 502;
        throw err;
    }

    if (response.status === 404) {
        const err = new Error("Spotify playlist not found or is private (404). Make sure the playlist is public or use the JSON/ZIP export fallback.");
        err.statusCode = 404;
        throw err;
    }
    if (response.status === 429) {
        const err = new Error("Spotify temporarily rate-limited embed requests (429). Please wait and try again, or use the JSON/ZIP export fallback.");
        err.statusCode = 429;
        throw err;
    }
    if (response.status === 401 || response.status === 403) {
        const err = new Error("Spotify blocked or restricted access to this embed page. Use the JSON/ZIP export fallback below.");
        err.statusCode = response.status;
        throw err;
    }
    if (!response.ok) {
        const err = new Error(`Spotify embed page returned HTTP ${response.status}.`);
        err.statusCode = 502;
        throw err;
    }

    const html = await response.text();
    return parseSpotifyEmbedHtml(html, { playlistId, canonicalUrl });
}

module.exports = {
    SPOTIFY_EMBED_BASE,
    EMBED_CAP,
    parseArtistSubtitle,
    normalizeEmbedTrack,
    toConverterTracks,
    parseSpotifyEmbedHtml,
    fetchSpotifyEmbedPlaylist
};
