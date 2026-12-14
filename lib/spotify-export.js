const path = require("path");
const { clip } = require("./tracks");
const { extractZipJsonEntries } = require("./zip");

const SPOTIFY_PLAYLIST_ID_RE = /^[A-Za-z0-9]{10,64}$/;
const SPOTIFY_TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{10,64})$/;
const MAX_PLAYLISTS_PER_EXPORT = 100;
const MAX_TRACKS_PER_PLAYLIST = 500;

/**
 * Validates and parses a Spotify playlist URL or spotify:playlist:<id> URI.
 * Never fetches from Spotify; returns canonical link metadata or null.
 */
function parseSpotifyPlaylistLink(input) {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed || trimmed.length > 300) return null;

    if (trimmed.startsWith("spotify:playlist:")) {
        const id = trimmed.slice("spotify:playlist:".length).split(":")[0];
        if (!SPOTIFY_PLAYLIST_ID_RE.test(id)) return null;
        return {
            playlistId: id,
            canonicalUrl: `https://open.spotify.com/playlist/${id}`
        };
    }

    let url;
    try {
        url = new URL(trimmed);
    } catch {
        return null;
    }

    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname.toLowerCase() !== "open.spotify.com") return null;

    const parts = url.pathname.split("/").filter(Boolean);
    // Support /playlist/<id> or /intl-xx/playlist/<id>
    const plIdx = parts.indexOf("playlist");
    if (plIdx === -1 || plIdx + 1 >= parts.length) return null;

    const id = parts[plIdx + 1];
    if (!SPOTIFY_PLAYLIST_ID_RE.test(id)) return null;

    return {
        playlistId: id,
        canonicalUrl: `https://open.spotify.com/playlist/${id}`
    };
}

function isLikelySpotifyPlaylistFilename(entryName) {
    const base = path.posix.basename(entryName).toLowerCase();
    if (!base.endsWith(".json")) return false;
    // Ignore obvious unrelated personal-data files inside full Spotify GDPR exports
    if (
        base.startsWith("userdata") ||
        base.startsWith("identity") ||
        base.startsWith("payments") ||
        base.startsWith("streaminghistory") ||
        base.startsWith("searchqueries") ||
        base.startsWith("inferences") ||
        base.startsWith("marquee") ||
        base.startsWith("follow") ||
        base.startsWith("yourlibrary")
    ) {
        return false;
    }
    return true;
}

function extractSpotifyUriInfo(rawUri) {
    if (typeof rawUri !== "string") return { spotifyUri: null, spotifyUrl: null };
    const match = SPOTIFY_TRACK_URI_RE.exec(rawUri.trim());
    if (!match) return { spotifyUri: null, spotifyUrl: null };
    return {
        spotifyUri: match[0],
        spotifyUrl: `https://open.spotify.com/track/${match[1]}`
    };
}

function extractArtists(trackObj) {
    if (!trackObj || typeof trackObj !== "object") return [];
    if (Array.isArray(trackObj.artists)) {
        return trackObj.artists
            .map((a) => (typeof a === "string" ? a : a?.name))
            .map((s) => (typeof s === "string" ? clip(s.trim(), 80) : ""))
            .filter(Boolean);
    }
    if (typeof trackObj.artistName === "string" && trackObj.artistName.trim()) {
        // Spotify official export stores artistName as a string (occasionally comma-separated).
        return trackObj.artistName
            .split(",")
            .map((s) => clip(s.trim(), 80))
            .filter(Boolean);
    }
    if (typeof trackObj.artist === "string" && trackObj.artist.trim()) {
        return trackObj.artist
            .split(",")
            .map((s) => clip(s.trim(), 80))
            .filter(Boolean);
    }
    return [];
}

/**
 * Normalizes a single playlist entry from Spotify's Download Your Data JSON export.
 * Preserves original track order and intentional duplicate entries.
 */
function normalizePlaylistItem(rawEntry, index) {
    if (!rawEntry || typeof rawEntry !== "object") {
        return {
            index,
            playable: false,
            skipReason: "Unavailable or malformed entry",
            title: "Unavailable track",
            artists: "",
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    if (rawEntry.episode) {
        const epTitle = clip(rawEntry.episode.episodeName || rawEntry.episode.name, 100) || "Podcast Episode";
        const showName = clip(rawEntry.episode.showName, 100);
        return {
            index,
            playable: false,
            skipReason: "Podcast/episode is not a music track",
            title: epTitle,
            artists: showName,
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    if (rawEntry.localTrack || rawEntry.is_local || rawEntry.track?.is_local) {
        const lt = rawEntry.localTrack || rawEntry.track || {};
        return {
            index,
            playable: false,
            skipReason: "Spotify local file (cannot match externally)",
            title: clip(lt.trackName || lt.name, 100) || "Local track",
            artists: clip(lt.artistName || extractArtists(lt).join(", "), 100),
            primaryArtist: "",
            album: clip(lt.albumName, 100),
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    // Handle wrapped { track: {...} } OR flat { trackName, artistName, ... }
    const trackObj = rawEntry.track !== undefined ? rawEntry.track : rawEntry;
    if (!trackObj || typeof trackObj !== "object") {
        return {
            index,
            playable: false,
            skipReason: "Unavailable or removed track",
            title: "Unavailable track",
            artists: "",
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    if (trackObj.type && trackObj.type !== "track") {
        return {
            index,
            playable: false,
            skipReason: `Unsupported item type (${clip(String(trackObj.type), 30)})`,
            title: clip(trackObj.name || trackObj.trackName, 100) || "Unsupported item",
            artists: "",
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    if (trackObj.is_playable === false) {
        return {
            index,
            playable: false,
            skipReason: "Unavailable track",
            title: clip(trackObj.name || trackObj.trackName, 100) || "Unavailable track",
            artists: clip(extractArtists(trackObj).join(", "), 100),
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    const title = clip(
        typeof trackObj.trackName === "string" ? trackObj.trackName.trim() :
            (typeof trackObj.name === "string" ? trackObj.name.trim() : ""),
        100
    );

    if (!title) {
        return {
            index,
            playable: false,
            skipReason: "Missing track title",
            title: "Unavailable track",
            artists: "",
            primaryArtist: "",
            album: "",
            spotifyUri: null,
            spotifyUrl: null,
            durationSec: null
        };
    }

    const artistList = extractArtists(trackObj);
    const album = clip(
        typeof trackObj.albumName === "string" ? trackObj.albumName.trim() :
            (typeof trackObj.album?.name === "string" ? trackObj.album.name.trim() : ""),
        100
    );

    const rawUri = trackObj.trackUri || trackObj.uri ||
        (typeof trackObj.id === "string" ? `spotify:track:${trackObj.id}` : null);
    const { spotifyUri, spotifyUrl } = extractSpotifyUriInfo(rawUri);

    const rawMs = trackObj.durationMs ?? trackObj.duration_ms;
    const durationSec = Number.isFinite(Number(rawMs)) && Number(rawMs) > 0
        ? Math.round(Number(rawMs) / 1000)
        : null;

    return {
        index,
        playable: true,
        title,
        artists: clip(artistList.join(", "), 100) || "Unknown Artist",
        primaryArtist: artistList[0] || "",
        album,
        spotifyUri,
        spotifyUrl,
        durationSec
    };
}

function extractRawPlaylistsFromParsedJson(parsed, fallbackName = "Imported Spotify Playlist") {
    if (!parsed || typeof parsed !== "object") return [];

    // Official Spotify export: { playlists: [ { name, items: [...] } ] }
    if (Array.isArray(parsed.playlists)) {
        return parsed.playlists
            .filter((p) => p && typeof p === "object" && (Array.isArray(p.items) || Array.isArray(p.tracks?.items)))
            .map((p, idx) => ({
                name: clip(typeof p.name === "string" && p.name.trim() ? p.name.trim() : `Playlist ${idx + 1}`, 120),
                items: Array.isArray(p.items) ? p.items : p.tracks.items
            }));
    }

    // Single playlist object: { name, items: [...] } or { name, tracks: { items: [...] } } or { name, tracks: [...] }
    const singleItems = Array.isArray(parsed.items)
        ? parsed.items
        : (Array.isArray(parsed.tracks?.items)
            ? parsed.tracks.items
            : (Array.isArray(parsed.tracks) ? parsed.tracks : null));

    if (singleItems) {
        return [{
            name: clip(typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : fallbackName, 120),
            items: singleItems
        }];
    }

    // Bare array of track entries
    if (Array.isArray(parsed)) {
        const looksLikeTracks = parsed.some(
            (e) => e && typeof e === "object" && ("track" in e || "trackName" in e || "episode" in e || "localTrack" in e)
        );
        if (looksLikeTracks) {
            return [{ name: clip(fallbackName, 120), items: parsed }];
        }
    }

    return [];
}

/**
 * Parses an uploaded JSON or ZIP Buffer containing Spotify playlist exports.
 * Extracts strictly playlist names and track metadata, discarding unrelated account fields.
 */
function parseSpotifyExportUpload(buffer, { filename = "", playlistLink = null } = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error("Uploaded file is empty.");
    }

    const linkMeta = playlistLink ? parseSpotifyPlaylistLink(playlistLink) : null;
    const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b &&
        (buffer[2] === 0x03 || buffer[2] === 0x05);

    const rawPlaylists = [];

    if (isZip) {
        const jsonEntries = extractZipJsonEntries(buffer, isLikelySpotifyPlaylistFilename);
        if (jsonEntries.length === 0) {
            throw new Error("No Spotify playlist JSON files found inside this ZIP archive.");
        }
        for (const entry of jsonEntries) {
            let parsed;
            try {
                parsed = JSON.parse(entry.content.toString("utf8"));
            } catch {
                continue; // skip malformed non-playlist JSON inside a ZIP
            }
            const fallback = path.posix.basename(entry.name, ".json") || "Spotify Playlist";
            for (const pl of extractRawPlaylistsFromParsedJson(parsed, fallback)) {
                rawPlaylists.push(pl);
                if (rawPlaylists.length >= MAX_PLAYLISTS_PER_EXPORT) break;
            }
            if (rawPlaylists.length >= MAX_PLAYLISTS_PER_EXPORT) break;
        }
        if (rawPlaylists.length === 0) {
            throw new Error("No playlist track data found in the uploaded ZIP archive.");
        }
    } else {
        let parsed;
        try {
            parsed = JSON.parse(buffer.toString("utf8"));
        } catch {
            throw new Error("Malformed JSON file. Please upload a valid Spotify playlist JSON or ZIP export.");
        }
        const fallback = filename ? path.basename(filename, path.extname(filename)) : "Spotify Playlist";
        for (const pl of extractRawPlaylistsFromParsedJson(parsed, fallback)) {
            rawPlaylists.push(pl);
            if (rawPlaylists.length >= MAX_PLAYLISTS_PER_EXPORT) break;
        }
        if (rawPlaylists.length === 0) {
            throw new Error("This JSON file does not appear to contain Spotify playlist data.");
        }
    }

    return rawPlaylists.map((pl, plIdx) => {
        const slicedItems = pl.items.slice(0, MAX_TRACKS_PER_PLAYLIST);
        const tracks = slicedItems.map((entry, idx) => normalizePlaylistItem(entry, idx));
        const playableCount = tracks.filter((t) => t.playable).length;
        const skippedCount = tracks.length - playableCount;

        return {
            index: plIdx,
            name: pl.name,
            sourceUrl: linkMeta?.canonicalUrl || null,
            playlistId: linkMeta?.playlistId || null,
            trackCount: tracks.length,
            playableCount,
            skippedCount,
            tracks
        };
    });
}

module.exports = {
    MAX_PLAYLISTS_PER_EXPORT,
    MAX_TRACKS_PER_PLAYLIST,
    parseSpotifyPlaylistLink,
    normalizePlaylistItem,
    parseSpotifyExportUpload
};
