const crypto = require("crypto");
const { START_LEAD_MS } = require("./sync");
const { resolveTrack } = require("./tracks");

const MAX_QUEUE_ITEMS = 200;

function createInitialPlaylist(initialTrack) {
    if (!initialTrack) {
        return { items: [], currentIndex: -1 };
    }
    return {
        items: [{ ...initialTrack, queueItemId: crypto.randomBytes(6).toString("hex") }],
        currentIndex: 0
    };
}

function publicPlaylist(room) {
    return {
        items: room.playlist.items,
        currentIndex: room.playlist.currentIndex
    };
}

function findIndexByPayload(items, data) {
    if (typeof data.queueItemId === "string" && data.queueItemId) {
        return items.findIndex((item) => item.queueItemId === data.queueItemId);
    }
    if (Number.isInteger(data.index) && data.index >= 0 && data.index < items.length) {
        return data.index;
    }
    return -1;
}

/**
 * Applies a validated playlist/queue mutation to a room.
 * Returns { ok, error?, playlistChanged?, playbackChanged?, playbackAction? }.
 */
function applyPlaylistAction(room, data, localTracks, now = Date.now()) {
    if (!room || !data || typeof data.action !== "string") {
        return { ok: false, error: "Invalid playlist request." };
    }

    const pl = room.playlist;
    const pb = room.playback;

    switch (data.action) {
        case "add": {
            const track = resolveTrack(data.track, localTracks);
            if (!track) return { ok: false, error: "Unsupported or invalid track." };

            const playNow = Boolean(data.playNow);
            const existingIdx = pl.items.findIndex((i) => i.id === track.id);
            if (existingIdx !== -1) {
                if (!playNow) {
                    return { ok: false, error: "This song is already in the room playlist." };
                }
                pl.currentIndex = existingIdx;
                pb.track = pl.items[existingIdx];
                pb.position = 0;
                pb.isPlaying = true;
                pb.updatedAt = now + START_LEAD_MS;
                return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "select" };
            }

            if (pl.items.length >= MAX_QUEUE_ITEMS) {
                return { ok: false, error: `Playlist limit reached (${MAX_QUEUE_ITEMS} tracks).` };
            }

            const item = { ...track, queueItemId: crypto.randomBytes(6).toString("hex") };
            pl.items.push(item);

            const shouldActivate = playNow || pl.currentIndex === -1 || !pb.track;
            if (shouldActivate) {
                pl.currentIndex = pl.items.length - 1;
                pb.track = item;
                pb.position = 0;
                pb.isPlaying = playNow;
                pb.updatedAt = playNow ? now + START_LEAD_MS : now;
                return {
                    ok: true,
                    playlistChanged: true,
                    playbackChanged: true,
                    playbackAction: playNow ? "play" : "set-track"
                };
            }

            return { ok: true, playlistChanged: true, playbackChanged: false };
        }

        case "add-many": {
            if (!Array.isArray(data.tracks) || data.tracks.length === 0) {
                return { ok: false, error: "No tracks provided." };
            }
            const allowDuplicates = Boolean(data.allowDuplicates);
            const existingIds = new Set(pl.items.map((i) => i.id));
            let added = 0;

            for (const raw of data.tracks.slice(0, MAX_QUEUE_ITEMS)) {
                if (pl.items.length >= MAX_QUEUE_ITEMS) break;
                const track = resolveTrack(raw, localTracks);
                if (!track || (!allowDuplicates && existingIds.has(track.id))) continue;
                existingIds.add(track.id);
                pl.items.push({ ...track, queueItemId: crypto.randomBytes(6).toString("hex") });
                added += 1;
            }

            if (added === 0) {
                return { ok: false, error: "All selected tracks were invalid or already in the playlist." };
            }

            let playbackChanged = false;
            if (pl.currentIndex === -1 || !pb.track) {
                pl.currentIndex = 0;
                pb.track = pl.items[0];
                pb.position = 0;
                pb.isPlaying = false;
                pb.updatedAt = now;
                playbackChanged = true;
            }

            return {
                ok: true,
                added,
                playlistChanged: true,
                playbackChanged,
                playbackAction: playbackChanged ? "set-track" : undefined
            };
        }

        case "remove": {
            const idx = findIndexByPayload(pl.items, data);
            if (idx === -1) return { ok: false, error: "Track not found in playlist." };

            pl.items.splice(idx, 1);

            if (pl.items.length === 0) {
                pl.currentIndex = -1;
                pb.track = null;
                pb.position = 0;
                pb.isPlaying = false;
                pb.updatedAt = now;
                return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "pause" };
            }

            if (idx < pl.currentIndex) {
                pl.currentIndex -= 1;
                return { ok: true, playlistChanged: true, playbackChanged: false };
            }

            if (idx === pl.currentIndex) {
                pl.currentIndex = Math.min(idx, pl.items.length - 1);
                pb.track = pl.items[pl.currentIndex];
                pb.position = 0;
                pb.isPlaying = false;
                pb.updatedAt = now;
                return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "set-track" };
            }

            return { ok: true, playlistChanged: true, playbackChanged: false };
        }

        case "reorder": {
            const from = data.fromIndex;
            const to = data.toIndex;
            if (
                !Number.isInteger(from) || !Number.isInteger(to) ||
                from < 0 || from >= pl.items.length ||
                to < 0 || to >= pl.items.length
            ) {
                return { ok: false, error: "Invalid reorder position." };
            }
            if (from === to) return { ok: true, playlistChanged: false, playbackChanged: false };

            const activeId = pl.currentIndex >= 0 ? pl.items[pl.currentIndex]?.queueItemId : null;
            const [moved] = pl.items.splice(from, 1);
            pl.items.splice(to, 0, moved);
            if (activeId) {
                pl.currentIndex = pl.items.findIndex((i) => i.queueItemId === activeId);
            }
            return { ok: true, playlistChanged: true, playbackChanged: false };
        }

        case "select": {
            const idx = findIndexByPayload(pl.items, data);
            if (idx === -1) return { ok: false, error: "Track not found in playlist." };

            const play = data.play !== false;
            pl.currentIndex = idx;
            pb.track = pl.items[idx];
            pb.position = 0;
            pb.isPlaying = play;
            pb.updatedAt = play ? now + START_LEAD_MS : now;
            return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "select" };
        }

        case "next": {
            if (!pl.items.length) return { ok: false, error: "Playlist is empty." };
            const nextIdx = pl.currentIndex + 1;
            if (nextIdx >= pl.items.length) {
                pb.position = 0;
                pb.isPlaying = false;
                pb.updatedAt = now;
                return { ok: true, playlistChanged: false, playbackChanged: true, playbackAction: "pause" };
            }
            pl.currentIndex = nextIdx;
            pb.track = pl.items[nextIdx];
            pb.position = 0;
            pb.isPlaying = true;
            pb.updatedAt = now + START_LEAD_MS;
            return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "next" };
        }

        case "prev": {
            if (!pl.items.length) return { ok: false, error: "Playlist is empty." };
            const prevIdx = Math.max(0, pl.currentIndex - 1);
            const wasPlaying = pb.isPlaying;
            pl.currentIndex = prevIdx;
            pb.track = pl.items[prevIdx];
            pb.position = 0;
            pb.isPlaying = wasPlaying;
            pb.updatedAt = wasPlaying ? now + START_LEAD_MS : now;
            return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "prev" };
        }

        case "track-ended": {
            // Only advance once when both room clients report the active track ended.
            if (!pb.isPlaying || !pb.track || pb.track.id !== data.trackId) {
                return { ok: true, playlistChanged: false, playbackChanged: false };
            }
            if (data.index !== undefined && data.index !== pl.currentIndex) {
                return { ok: true, playlistChanged: false, playbackChanged: false };
            }
            const nextIdx = pl.currentIndex + 1;
            if (nextIdx >= pl.items.length) {
                pb.position = 0;
                pb.isPlaying = false;
                pb.updatedAt = now;
                return { ok: true, playlistChanged: false, playbackChanged: true, playbackAction: "pause" };
            }
            pl.currentIndex = nextIdx;
            pb.track = pl.items[nextIdx];
            pb.position = 0;
            pb.isPlaying = true;
            pb.updatedAt = now + START_LEAD_MS;
            return { ok: true, playlistChanged: true, playbackChanged: true, playbackAction: "next" };
        }

        default:
            return { ok: false, error: "Unsupported playlist action." };
    }
}

module.exports = {
    MAX_QUEUE_ITEMS,
    createInitialPlaylist,
    publicPlaylist,
    applyPlaylistAction
};
