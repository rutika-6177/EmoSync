// EmoSync client: rooms, playlist queue, Spotify import, YouTube/Jamendo/local synced playback
const socket = io();

const $ = (id) => document.getElementById(id);
const createRoomBtn = $("createRoomBtn");
const joinRoomBtn = $("joinRoomBtn");
const roomCodeInput = $("roomCodeInput");
const statusMessage = $("statusMessage");
const roomPanel = $("roomPanel");
const lobby = $("lobby");
const roomCodeDisplay = $("roomCodeDisplay");
const participantStatus = $("participantStatus");
const playbackStatus = $("playbackStatus");
const prevBtn = $("prevBtn");
const playBtn = $("playBtn");
const pauseBtn = $("pauseBtn");
const nextBtn = $("nextBtn");
const leaveRoomBtn = $("leaveRoomBtn");
const trackSelect = $("trackSelect");
const playLocalBtn = $("playLocalBtn");
const addLocalBtn = $("addLocalBtn");
const seekRange = $("seekRange");
const timeLabel = $("timeLabel");
const reactionBar = $("reactionBar");
const reactionLayer = $("reactionLayer");

const nowPlayingProvider = $("nowPlayingProvider");
const nowPlayingTitle = $("nowPlayingTitle");
const nowPlayingArtist = $("nowPlayingArtist");

const queueCount = $("queueCount");
const queueSummary = $("queueSummary");
const queueList = $("queueList");
const queueEmpty = $("queueEmpty");

const searchInput = $("searchInput");
const searchBtn = $("searchBtn");
const searchStatus = $("searchStatus");
const searchResults = $("searchResults");

const ytUrlInput = $("ytUrlInput");
const ytUrlPlayBtn = $("ytUrlPlayBtn");
const ytUrlAddBtn = $("ytUrlAddBtn");
const ytUrlStatus = $("ytUrlStatus");

const ytSearchInput = $("ytSearchInput");
const ytSearchBtn = $("ytSearchBtn");
const ytSearchStatus = $("ytSearchStatus");
const ytSearchResults = $("ytSearchResults");

// Google / YouTube account UI
const googleStatusText = $("googleStatusText");
const connectGoogleBtn = $("connectGoogleBtn");
const disconnectGoogleBtn = $("disconnectGoogleBtn");
const ytSaveForm = $("ytSaveForm");
const ytSaveTitle = $("ytSaveTitle");
const ytSavePrivacy = $("ytSavePrivacy");
const saveQueueToYtBtn = $("saveQueueToYtBtn");
const ytSaveStatus = $("ytSaveStatus");
const ytAutoAppendWrap = $("ytAutoAppendWrap");
const ytAutoAppendCheck = $("ytAutoAppendCheck");
const ytSavedPlaylistName = $("ytSavedPlaylistName");
const ytSavedPlaylistLinkWrap = $("ytSavedPlaylistLinkWrap");
const ytSavedPlaylistLink = $("ytSavedPlaylistLink");

// Spotify import UI
const spotifyPublicUrlInput = $("spotifyPublicUrlInput");
const importPublicPlaylistBtn = $("importPublicPlaylistBtn");
const spotifyImportStatus = $("spotifyImportStatus");
const spotifyFallbackDetails = $("spotifyFallbackDetails");
const exportDropZone = $("exportDropZone");
const exportFileInput = $("exportFileInput");
const exportUploadStatus = $("exportUploadStatus");
const spotifyExportArea = $("spotifyExportArea");
const spotifyPlaylistsStatus = $("spotifyPlaylistsStatus");
const spotifyPlaylistList = $("spotifyPlaylistList");
const spotifyPreviewBox = $("spotifyPreviewBox");
const spotifySelectedName = $("spotifySelectedName");
const spotifySelectedLink = $("spotifySelectedLink");
const startConvertBtn = $("startConvertBtn");
const spotifyPreviewStatus = $("spotifyPreviewStatus");
const spotifyTruncationWarning = $("spotifyTruncationWarning");
const spotifyPreviewTracks = $("spotifyPreviewTracks");
const importProgressBox = $("importProgressBox");
const resumeConvertBtn = $("resumeConvertBtn");
const statTotal = $("statTotal");
const statMatched = $("statMatched");
const statReview = $("statReview");
const statUnmatched = $("statUnmatched");
const importProgressBar = $("importProgressBar");
const importStatusText = $("importStatusText");
const importReviewList = $("importReviewList");
const importFinalizeActions = $("importFinalizeActions");
const addMatchedToQueueBtn = $("addMatchedToQueueBtn");
const saveMatchedToYtBtn = $("saveMatchedToYtBtn");

let currentRoomId = null;
let localTracks = [];
let currentTrack = null;
let roomPlaylist = { items: [], currentIndex: -1 };
let clockOffset = 0;
let desired = null;
let startTimer = null;
let seeking = false;
let autoplayClickBound = false;

let googleState = { configured: false, connected: false, user: null, savedPlaylist: null };
let currentExportId = null;
let selectedSpotifyPlaylist = null;
let activeImportJob = null;
let importPollTimer = null;

const serverNow = () => Date.now() + clockOffset;
const fmt = (s) => {
    if (!Number.isFinite(s) || s < 0) return "0:00";
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

// ---------- Unified Player ----------
const unifiedPlayer = window.createUnifiedPlayer({
    audioEl: $("player"),
    youtubeWrapEl: $("youtubePlayerWrap"),
    youtubeHostEl: $("youtubePlayerHost"),
    getTargetPosition: () => expectedPosition(),
    onTimeUpdate: (cur, dur) => {
        const maxDur = Math.floor(dur) || 0;
        if (Number(seekRange.max) !== maxDur) seekRange.max = maxDur;
        if (!seeking) seekRange.value = Math.floor(cur);
        timeLabel.textContent = `${fmt(cur)} / ${fmt(dur)}`;
    },
    onEnded: () => {
        if (desired) desired.isPlaying = false;
        updatePlaybackStatus(false);
        if (currentRoomId && currentTrack && roomPlaylist.items.length > 0) {
            socket.emit("playlist-control", {
                action: "track-ended",
                trackId: currentTrack.id,
                index: roomPlaylist.currentIndex
            });
        }
    },
    onStatus: (msg) => {
        playbackStatus.textContent = msg;
    },
    onYouTubePlaying: () => {
        if (!desired?.isPlaying) return;
        const drift = unifiedPlayer.getCurrentTime() - expectedPosition();
        if (Math.abs(drift) > 0.5) {
            unifiedPlayer.seek(expectedPosition());
        }
    },
    onAutoplayBlocked: (kind) => {
        if (kind === "youtube") {
            statusMessage.textContent = "Browser blocked YouTube autoplay. Click Play or tap the video player to join playback.";
            playbackStatus.textContent = "Playback: Waiting for user interaction";
            return;
        }
        statusMessage.textContent = "Tap anywhere or press Play to enable audio and join playback.";
        playbackStatus.textContent = "Playback: Waiting for audio interaction";
        if (autoplayClickBound) return;
        autoplayClickBound = true;
        document.addEventListener("click", () => {
            autoplayClickBound = false;
            if (desired?.isPlaying) {
                unifiedPlayer.seek(expectedPosition());
                unifiedPlayer.play();
            }
        }, { once: true });
    },
    onError: (msg) => {
        statusMessage.textContent = msg;
        playbackStatus.textContent = "Playback: Unavailable";
    }
});

// ---------- Source Tabs ----------
const sourceTabs = document.querySelectorAll(".source-tab");
const sourcePanels = {
    queue: $("panelQueue"),
    local: $("panelLocal"),
    youtube: $("panelYoutube"),
    jamendo: $("panelJamendo"),
    spotify: $("panelSpotify")
};

function switchTab(chosen) {
    if (!sourcePanels[chosen]) return;
    sourceTabs.forEach((t) => {
        const active = t.dataset.source === chosen;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", active ? "true" : "false");
    });
    Object.entries(sourcePanels).forEach(([name, panel]) => {
        panel.classList.toggle("hidden", name !== chosen);
    });
}
sourceTabs.forEach((tab) => tab.addEventListener("click", () => switchTab(tab.dataset.source)));

// ---------- Clock Sync ----------
async function syncClock(samples = 6) {
    let best = null;
    for (let i = 0; i < samples; i++) {
        const sent = Date.now();
        const res = await new Promise((resolve) => {
            const t = setTimeout(() => resolve(null), 2000);
            socket.emit("time-sync", sent, (r) => { clearTimeout(t); resolve(r); });
        });
        if (!res) continue;
        const received = Date.now();
        const rtt = received - sent;
        const offset = res.serverTime + rtt / 2 - received;
        if (!best || rtt < best.rtt) best = { rtt, offset };
        await new Promise((r) => setTimeout(r, 60));
    }
    if (best) clockOffset = best.offset;
}

// ---------- Local Tracks & Active Track ----------
async function loadTracks() {
    try {
        localTracks = await (await fetch("/api/tracks")).json();
    } catch {
        localTracks = [];
    }
    renderLocalSelect();
}

function renderLocalSelect() {
    if (!localTracks.length) {
        const o = document.createElement("option");
        o.value = "";
        o.textContent = "No tracks found in public/audio/";
        trackSelect.replaceChildren(o);
        return;
    }
    trackSelect.replaceChildren(...localTracks.map((t) => {
        const o = document.createElement("option");
        o.value = t.id;
        o.textContent = `${t.title} · ${t.artist}`;
        return o;
    }));
    if (currentTrack && localTracks.some((t) => t.id === currentTrack.id)) {
        trackSelect.value = currentTrack.id;
    }
}

function updateNowPlaying(track) {
    if (!track) {
        nowPlayingProvider.textContent = "LOCAL";
        nowPlayingProvider.dataset.provider = "local";
        nowPlayingTitle.textContent = "No track selected";
        nowPlayingArtist.textContent = "Choose a local track, search YouTube/Jamendo, or import from Spotify";
        return;
    }
    const provider = track.provider || (track.videoId ? "youtube" : "local");
    nowPlayingProvider.textContent = provider.toUpperCase();
    nowPlayingProvider.dataset.provider = provider;
    nowPlayingTitle.textContent = track.title || "Untitled";
    nowPlayingArtist.textContent = track.artist || "";
}

function setTrack(track) {
    if (!track) {
        currentTrack = null;
        updateNowPlaying(null);
        unifiedPlayer.pause();
        return;
    }
    const sameTrack = track.id === currentTrack?.id;
    currentTrack = track;
    if (localTracks.some((t) => t.id === track.id)) trackSelect.value = track.id;
    updateNowPlaying(track);
    if (!sameTrack || unifiedPlayer.hasError()) {
        unifiedPlayer.setTrack(track);
    }
}

function addOrPlayTrack(track, playNow) {
    if (!currentRoomId) {
        statusMessage.textContent = "Create or join a room first to share songs.";
        return;
    }
    if (playNow) unifiedPlayer.unlockAudioGesture();
    socket.emit("playlist-control", { action: "add", track, playNow });

    if (!playNow && track.provider === "youtube" && track.videoId &&
        googleState.connected && googleState.savedPlaylist && ytAutoAppendCheck.checked) {
        appendVideosToSavedYouTubePlaylist([track.videoId]);
    }
}

playLocalBtn.addEventListener("click", () => {
    const t = localTracks.find((x) => x.id === trackSelect.value);
    if (t) addOrPlayTrack(t, true);
});
addLocalBtn.addEventListener("click", () => {
    const t = localTracks.find((x) => x.id === trackSelect.value);
    if (t) addOrPlayTrack(t, false);
});

// ---------- Room Playlist / Queue UI ----------
function renderQueue() {
    const items = roomPlaylist.items || [];
    queueCount.textContent = String(items.length);
    queueSummary.textContent = items.length === 1 ? "1 track" : `${items.length} tracks`;
    queueEmpty.classList.toggle("hidden", items.length > 0);

    queueList.replaceChildren(...items.map((item, idx) => {
        const li = document.createElement("li");
        li.className = "queue-item" + (idx === roomPlaylist.currentIndex ? " active" : "");

        const num = document.createElement("span");
        num.className = "queue-num";
        num.textContent = String(idx + 1);

        const badge = document.createElement("span");
        badge.className = "provider-badge";
        const prov = item.provider || "local";
        badge.dataset.provider = prov;
        badge.textContent = prov.toUpperCase();

        const meta = document.createElement("div");
        meta.className = "result-meta";
        const title = document.createElement("strong");
        title.className = "result-title";
        title.textContent = item.title;
        const artist = document.createElement("span");
        artist.className = "result-artist";
        artist.textContent = item.artist;
        meta.append(title, artist);

        const controls = document.createElement("div");
        controls.className = "queue-actions";

        const playItemBtn = document.createElement("button");
        playItemBtn.type = "button";
        playItemBtn.className = "btn-mini";
        playItemBtn.textContent = idx === roomPlaylist.currentIndex ? "Playing" : "▶";
        playItemBtn.title = "Play this track";
        playItemBtn.addEventListener("click", () => {
            unifiedPlayer.unlockAudioGesture();
            socket.emit("playlist-control", { action: "select", queueItemId: item.queueItemId, play: true });
        });

        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "btn-mini";
        upBtn.textContent = "↑";
        upBtn.title = "Move up";
        upBtn.disabled = idx === 0;
        upBtn.addEventListener("click", () => {
            socket.emit("playlist-control", { action: "reorder", fromIndex: idx, toIndex: idx - 1 });
        });

        const downBtn = document.createElement("button");
        downBtn.type = "button";
        downBtn.className = "btn-mini";
        downBtn.textContent = "↓";
        downBtn.title = "Move down";
        downBtn.disabled = idx === items.length - 1;
        downBtn.addEventListener("click", () => {
            socket.emit("playlist-control", { action: "reorder", fromIndex: idx, toIndex: idx + 1 });
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-mini btn-danger";
        delBtn.textContent = "×";
        delBtn.title = "Remove from queue";
        delBtn.addEventListener("click", () => {
            socket.emit("playlist-control", { action: "remove", queueItemId: item.queueItemId });
        });

        controls.append(playItemBtn, upBtn, downBtn, delBtn);
        li.append(num, badge, meta, controls);
        return li;
    }));
}

prevBtn.addEventListener("click", () => {
    if (!currentRoomId) return;
    unifiedPlayer.unlockAudioGesture();
    socket.emit("playlist-control", { action: "prev" });
});
nextBtn.addEventListener("click", () => {
    if (!currentRoomId) return;
    unifiedPlayer.unlockAudioGesture();
    socket.emit("playlist-control", { action: "next" });
});

// ---------- Search & Direct URL Add ----------
async function runProviderSearch({ inputEl, btnEl, statusEl, resultsEl, endpoint, emptyMessage, renderCard }) {
    const q = inputEl.value.trim();
    if (!q) {
        statusEl.textContent = "Type a song or artist name to search.";
        resultsEl.replaceChildren();
        return;
    }
    statusEl.textContent = "Searching...";
    btnEl.disabled = true;
    resultsEl.replaceChildren();
    try {
        const res = await fetch(`${endpoint}?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Search failed.");
        statusEl.textContent = data.length ? "" : emptyMessage;
        resultsEl.replaceChildren(...data.map(renderCard));
    } catch (err) {
        statusEl.textContent = err.message;
    } finally {
        btnEl.disabled = false;
    }
}

function buildResultCard(track, showThumb) {
    const li = document.createElement("li");
    li.className = "search-card";

    if (showThumb && track.thumbnail) {
        const img = document.createElement("img");
        img.className = "yt-thumb";
        img.src = track.thumbnail;
        img.alt = "";
        img.loading = "lazy";
        li.appendChild(img);
    }

    const meta = document.createElement("div");
    meta.className = "result-meta";
    const title = document.createElement("strong");
    title.className = "result-title";
    title.textContent = track.title;
    const artist = document.createElement("span");
    artist.className = "result-artist";
    artist.textContent = track.duration ? `${track.artist} · ${fmt(track.duration)}` : track.artist;
    meta.append(title, artist);

    const actions = document.createElement("div");
    actions.className = "card-actions";
    const playNowBtn = document.createElement("button");
    playNowBtn.type = "button";
    playNowBtn.className = "btn-primary-small";
    playNowBtn.textContent = "Play Now";
    playNowBtn.addEventListener("click", () => addOrPlayTrack(track, true));

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn-secondary";
    addBtn.textContent = "Add to Queue";
    addBtn.addEventListener("click", () => addOrPlayTrack(track, false));

    actions.append(playNowBtn, addBtn);
    li.append(meta, actions);
    return li;
}

const triggerJamendoSearch = () => runProviderSearch({
    inputEl: searchInput,
    btnEl: searchBtn,
    statusEl: searchStatus,
    resultsEl: searchResults,
    endpoint: "/api/search",
    emptyMessage: "No Jamendo tracks found. Try another search.",
    renderCard: (t) => buildResultCard(t, false)
});
searchBtn.addEventListener("click", triggerJamendoSearch);
searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") triggerJamendoSearch(); });

const triggerYouTubeSearch = () => runProviderSearch({
    inputEl: ytSearchInput,
    btnEl: ytSearchBtn,
    statusEl: ytSearchStatus,
    resultsEl: ytSearchResults,
    endpoint: "/api/youtube/search",
    emptyMessage: "No embeddable YouTube videos found. Try another Bollywood/Hindi query.",
    renderCard: (t) => buildResultCard(t, true)
});
ytSearchBtn.addEventListener("click", triggerYouTubeSearch);
ytSearchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") triggerYouTubeSearch(); });

async function handleYouTubeUrlAction(playNow) {
    const raw = ytUrlInput.value.trim();
    if (!raw) {
        ytUrlStatus.textContent = "Paste a YouTube video link or 11-character ID.";
        return;
    }
    ytUrlStatus.textContent = "Checking video...";
    ytUrlPlayBtn.disabled = true;
    ytUrlAddBtn.disabled = true;
    try {
        const res = await fetch(`/api/youtube/video?url=${encodeURIComponent(raw)}`);
        const track = await res.json();
        if (!res.ok) throw new Error(track.error || "Could not load YouTube video.");
        ytUrlStatus.textContent = `${playNow ? "Playing" : "Added"}: ${track.title}`;
        ytUrlInput.value = "";
        addOrPlayTrack(track, playNow);
    } catch (err) {
        ytUrlStatus.textContent = err.message;
    } finally {
        ytUrlPlayBtn.disabled = false;
        ytUrlAddBtn.disabled = false;
    }
}
ytUrlPlayBtn.addEventListener("click", () => handleYouTubeUrlAction(true));
ytUrlAddBtn.addEventListener("click", () => handleYouTubeUrlAction(false));

// ---------- Google OAuth & Saving YouTube Playlists ----------
async function refreshGoogleStatus() {
    try {
        const res = await fetch("/api/google/status");
        googleState = await res.json();
    } catch {
        return;
    }

    if (!googleState.configured) {
        googleStatusText.textContent = "YouTube Account: Not configured (add GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI in .env)";
        connectGoogleBtn.classList.add("hidden");
        disconnectGoogleBtn.classList.add("hidden");
        ytSaveForm.classList.add("hidden");
        return;
    }

    if (googleState.connected) {
        const label = googleState.user?.channelTitle || "Connected";
        googleStatusText.textContent = `YouTube Account: ${label}`;
        connectGoogleBtn.classList.add("hidden");
        disconnectGoogleBtn.classList.remove("hidden");
        ytSaveForm.classList.remove("hidden");
    } else {
        googleStatusText.textContent = "YouTube Account: Not connected";
        connectGoogleBtn.classList.remove("hidden");
        disconnectGoogleBtn.classList.add("hidden");
        ytSaveForm.classList.add("hidden");
    }

    if (googleState.savedPlaylist) {
        ytSavedPlaylistLinkWrap.classList.remove("hidden");
        ytSavedPlaylistLink.href = googleState.savedPlaylist.url;
        ytSavedPlaylistLink.textContent = `${googleState.savedPlaylist.title} (${googleState.savedPlaylist.privacyStatus})`;
        ytAutoAppendWrap.classList.remove("hidden");
        ytSavedPlaylistName.textContent = googleState.savedPlaylist.title;
    } else {
        ytSavedPlaylistLinkWrap.classList.add("hidden");
        ytAutoAppendWrap.classList.add("hidden");
    }
}

connectGoogleBtn.addEventListener("click", () => {
    window.location.href = "/google/login";
});
disconnectGoogleBtn.addEventListener("click", async () => {
    await fetch("/api/google/disconnect", { method: "POST" });
    ytSaveStatus.textContent = "Disconnected YouTube account.";
    refreshGoogleStatus();
});

async function saveVideosToYouTubeAccount(defaultTitle, videoIds, statusTargetEl) {
    if (!googleState.connected) {
        statusTargetEl.textContent = "Connect your YouTube account first.";
        switchTab("queue");
        return;
    }
    const cleanIds = [...new Set(videoIds.filter(Boolean))];
    if (!cleanIds.length) {
        statusTargetEl.textContent = "No YouTube tracks available to save.";
        return;
    }

    const title = (ytSaveTitle.value.trim() || defaultTitle || "EmoSync Playlist").slice(0, 120);
    const privacyStatus = ytSavePrivacy.value || "private";
    statusTargetEl.textContent = `Creating ${privacyStatus} YouTube playlist (${cleanIds.length} videos)...`;
    saveQueueToYtBtn.disabled = true;

    try {
        const res = await fetch("/api/youtube/playlists", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                confirm: true,
                title,
                privacyStatus,
                videoIds: cleanIds
            })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not create YouTube playlist.");
        statusTargetEl.textContent = `Created "${data.title}" (${data.privacyStatus}) with ${data.addedCount} video(s).`;
        await refreshGoogleStatus();
    } catch (err) {
        statusTargetEl.textContent = err.message;
    } finally {
        saveQueueToYtBtn.disabled = false;
    }
}

async function appendVideosToSavedYouTubePlaylist(videoIds) {
    if (!googleState.savedPlaylist?.playlistId || !videoIds.length) return;
    try {
        const res = await fetch(`/api/youtube/playlists/${encodeURIComponent(googleState.savedPlaylist.playlistId)}/items`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ videoIds })
        });
        const data = await res.json();
        if (res.ok && data.addedCount > 0) {
            ytSaveStatus.textContent = `Appended ${data.addedCount} new YouTube video(s) to ${googleState.savedPlaylist.title}.`;
        }
    } catch {
        // Non-blocking convenience append
    }
}

saveQueueToYtBtn.addEventListener("click", () => {
    const ytIds = roomPlaylist.items
        .filter((i) => i.provider === "youtube" && i.videoId)
        .map((i) => i.videoId);
    saveVideosToYouTubeAccount(ytSaveTitle.value.trim() || "EmoSync Room Playlist", ytIds, ytSaveStatus);
});

// ---------- Public Spotify Playlist Import + Optional JSON/ZIP Fallback ----------
async function importPublicSpotifyPlaylist() {
    const rawUrl = spotifyPublicUrlInput.value.trim();
    if (!rawUrl) {
        spotifyImportStatus.textContent = "Paste a Spotify playlist URL first.";
        return;
    }

    spotifyImportStatus.textContent = "Fetching public embed tracks from Spotify...";
    importPublicPlaylistBtn.disabled = true;
    spotifyPreviewBox.classList.add("hidden");
    spotifyTruncationWarning.classList.add("hidden");
    importProgressBox.classList.add("hidden");

    try {
        const res = await fetch("/api/spotify/import-public", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: rawUrl })
        });
        const data = await res.json();
        if (!res.ok) {
            if (res.status === 403 || res.status === 404 || res.status === 429) {
                spotifyFallbackDetails.open = true;
            }
            throw new Error(data.error || "Could not import Spotify playlist.");
        }

        const pl = {
            ...data.playlist,
            tracks: data.tracks || [],
            retrievedCount: data.retrievedCount ?? (data.tracks || []).length,
            possiblyTruncated: Boolean(data.possiblyTruncated),
            completenessNote: data.completenessNote || ""
        };
        spotifyImportStatus.textContent =
            `Retrieved "${pl.name}" — ${pl.retrievedCount} track(s)` +
            (pl.possiblyTruncated ? " (100-track embed limit reached; playlist may be truncated)." : ".");
        previewSpotifyPlaylist(pl, false);

        if (data.job) {
            renderImportJob(data.job);
            if (data.job.status === "running") pollImportJob(data.job.jobId);
        } else if (data.warning) {
            importProgressBox.classList.remove("hidden");
            importStatusText.textContent = data.warning;
        }
    } catch (err) {
        spotifyImportStatus.textContent = err.message;
    } finally {
        importPublicPlaylistBtn.disabled = false;
    }
}
importPublicPlaylistBtn.addEventListener("click", importPublicSpotifyPlaylist);
spotifyPublicUrlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") importPublicSpotifyPlaylist();
});

async function handleSpotifyExportFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
        exportUploadStatus.textContent = "File exceeds the 10 MB limit.";
        return;
    }
    exportUploadStatus.textContent = `Parsing ${file.name} in memory...`;
    spotifyExportArea.classList.add("hidden");
    spotifyPreviewBox.classList.add("hidden");
    importProgressBox.classList.add("hidden");

    try {
        const buf = await file.arrayBuffer();
        const headers = {
            "Content-Type": file.name.toLowerCase().endsWith(".zip") ? "application/zip" : "application/json",
            "X-Filename": file.name
        };
        const maybeLink = spotifyPublicUrlInput.value.trim();
        if (maybeLink) {
            headers["X-Playlist-Link"] = maybeLink;
        }
        const res = await fetch("/api/spotify/export", {
            method: "POST",
            headers,
            body: buf
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not parse Spotify export.");

        currentExportId = data.exportId;
        const list = data.playlists || [];
        exportUploadStatus.textContent = `Found ${list.length} playlist(s) in export.`;
        spotifyExportArea.classList.remove("hidden");
        spotifyPlaylistsStatus.textContent = `${list.length} playlist(s)`;

        spotifyPlaylistList.replaceChildren(...list.map((pl) => {
            const li = document.createElement("li");
            li.className = "search-card";
            const meta = document.createElement("div");
            meta.className = "result-meta";
            const name = document.createElement("strong");
            name.className = "result-title";
            name.textContent = pl.name;
            const sub = document.createElement("span");
            sub.className = "result-artist";
            sub.textContent = `${pl.playableCount} convertible / ${pl.trackCount} total tracks`;
            meta.append(name, sub);

            const selectBtn = document.createElement("button");
            selectBtn.type = "button";
            selectBtn.className = "btn-primary-small";
            selectBtn.textContent = "Preview";
            selectBtn.addEventListener("click", () => previewSpotifyPlaylist(pl, true));
            li.append(meta, selectBtn);
            return li;
        }));

        if (list.length === 1) {
            previewSpotifyPlaylist(list[0], true);
        }
    } catch (err) {
        exportUploadStatus.textContent = err.message;
    }
}

exportDropZone.addEventListener("click", () => exportFileInput.click());
exportDropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        exportFileInput.click();
    }
});
exportFileInput.addEventListener("change", () => {
    if (exportFileInput.files?.[0]) handleSpotifyExportFile(exportFileInput.files[0]);
    exportFileInput.value = "";
});
exportDropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    exportDropZone.classList.add("drag-over");
});
exportDropZone.addEventListener("dragleave", () => exportDropZone.classList.remove("drag-over"));
exportDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    exportDropZone.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSpotifyExportFile(file);
});

function previewSpotifyPlaylist(pl, showManualConvertBtn = true) {
    selectedSpotifyPlaylist = pl;
    spotifyPreviewBox.classList.remove("hidden");
    spotifySelectedName.textContent = pl.name;
    startConvertBtn.classList.toggle("hidden", !showManualConvertBtn);
    if (pl.sourceUrl) {
        spotifySelectedLink.href = pl.sourceUrl;
        spotifySelectedLink.classList.remove("hidden");
    } else {
        spotifySelectedLink.classList.add("hidden");
    }

    if (pl.possiblyTruncated) {
        spotifyTruncationWarning.textContent =
            "Possible truncation warning: 100 tracks were returned, which is the maximum for Spotify's public embed page. Additional tracks beyond 100 cannot be retrieved automatically — use the JSON/ZIP export fallback below for full large playlists.";
        spotifyTruncationWarning.classList.remove("hidden");
    } else {
        spotifyTruncationWarning.textContent = "";
        spotifyTruncationWarning.classList.add("hidden");
    }

    const tracks = pl.tracks || [];
    if (pl.completenessNote) {
        spotifyPreviewStatus.textContent = pl.completenessNote;
    } else {
        const total = Number.isFinite(pl.totalTracks) ? pl.totalTracks : tracks.length;
        spotifyPreviewStatus.textContent =
            `${total} total tracks · ${pl.playableCount} convertible` +
            (pl.skippedCount ? ` (${pl.skippedCount} local/unavailable/episode entries skipped)` : "");
    }

    spotifyPreviewTracks.replaceChildren(...tracks.slice(0, 100).map((t, idx) => {
        const li = document.createElement("li");
        if (t.name !== undefined) {
            const pos = Number.isInteger(t.position) ? t.position + 1 : idx + 1;
            const artistsStr = Array.isArray(t.artists) && t.artists.length ? t.artists.join(", ") : "Unknown artist";
            const durStr = Number.isFinite(t.duration) ? ` (${fmt(t.duration)})` : "";
            li.textContent = `${pos}. ${t.name} — ${artistsStr}${durStr}`;
        } else {
            li.textContent = t.playable
                ? `${t.index + 1}. ${t.title} — ${t.artists}${t.album ? ` (${t.album})` : ""}`
                : `${t.index + 1}. ${t.title} — [${t.skipReason}]`;
        }
        return li;
    }));
    if (tracks.length > 100) {
        const more = document.createElement("li");
        more.textContent = `...and ${tracks.length - 100} more tracks`;
        spotifyPreviewTracks.appendChild(more);
    }
}

function renderImportJob(job) {
    activeImportJob = job;
    importProgressBox.classList.remove("hidden");

    statTotal.textContent = String(job.total);
    statMatched.textContent = String(job.matched);
    statReview.textContent = String(job.review);
    statUnmatched.textContent = String(job.unmatched);

    const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : 0;
    importProgressBar.style.width = `${pct}%`;

    resumeConvertBtn.classList.toggle("hidden", job.status !== "paused_quota");

    if (job.status === "running") {
        importStatusText.textContent = `Converting ${job.processed} of ${job.total} tracks...`;
    } else if (job.status === "paused_quota") {
        importStatusText.textContent = job.error || "Daily YouTube quota reached. Progress saved — resume once quota resets.";
    } else {
        importStatusText.textContent =
            `Done: ${job.matched} matched, ${job.review} need your review, ${job.unmatched} unmatched.`;
    }

    importFinalizeActions.classList.toggle("hidden", job.matched === 0);

    importReviewList.replaceChildren(...job.items.map((item) => {
        const li = document.createElement("li");
        li.className = "review-item";

        const top = document.createElement("div");
        top.className = "review-top";

        const spInfo = document.createElement("div");
        spInfo.className = "review-source";
        const spTitle = document.createElement("strong");
        spTitle.textContent = `${item.index + 1}. ${item.source.title}`;
        const spArtist = document.createElement("span");
        spArtist.className = "muted-text";
        spArtist.textContent = ` — ${item.source.artists || item.source.skipReason || ""}`;
        spInfo.append(spTitle, spArtist);

        if (item.source.spotifyUrl) {
            const link = document.createElement("a");
            link.href = item.source.spotifyUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.className = "attr-link";
            link.textContent = "Spotify";
            spInfo.append(" ", link);
        }

        const badge = document.createElement("span");
        badge.className = `match-badge status-${item.status}`;
        badge.textContent = item.status === "review" ? "Needs Review" : item.status.replace("_", " ");
        top.append(spInfo, badge);
        li.appendChild(top);

        if (item.selected) {
            const matchRow = document.createElement("div");
            matchRow.className = "review-match";
            if (item.selected.thumbnail) {
                const img = document.createElement("img");
                img.className = "yt-thumb";
                img.src = item.selected.thumbnail;
                img.alt = "";
                img.loading = "lazy";
                matchRow.appendChild(img);
            }
            const ytMeta = document.createElement("div");
            ytMeta.className = "result-meta";
            const ytTitle = document.createElement("strong");
            ytTitle.className = "result-title";
            ytTitle.textContent = item.selected.title;
            const ytSub = document.createElement("span");
            ytSub.className = "result-artist";
            const durText = item.selected.duration ? ` · ${fmt(item.selected.duration)}` : "";
            ytSub.textContent = `${item.selected.artist}${durText} (score ${item.score})`;
            ytMeta.append(ytTitle, ytSub);
            matchRow.appendChild(ytMeta);
            li.appendChild(matchRow);
        } else if (item.reason) {
            const note = document.createElement("p");
            note.className = "muted-text";
            note.textContent = item.reason;
            li.appendChild(note);
        }

        // Manual correction & retry controls for non-skipped items
        if (item.status !== "skipped" && item.status !== "pending") {
            const actions = document.createElement("div");
            actions.className = "review-actions";

            if (item.alternates && item.alternates.length > 0) {
                const altSelect = document.createElement("select");
                altSelect.className = "alt-select";
                altSelect.setAttribute("aria-label", "Choose alternate YouTube video");
                for (const alt of item.alternates) {
                    const opt = document.createElement("option");
                    opt.value = alt.videoId;
                    opt.textContent = `${alt.title} (${alt.artist}, score ${alt.score})`;
                    if (item.selected?.videoId === alt.videoId) opt.selected = true;
                    altSelect.appendChild(opt);
                }
                altSelect.addEventListener("change", () =>
                    updateImportItem(job.jobId, item.index, "select", altSelect.value)
                );
                actions.appendChild(altSelect);
            }

            if (item.status === "review" && item.selected) {
                const confirmBtn = document.createElement("button");
                confirmBtn.type = "button";
                confirmBtn.className = "btn-mini";
                confirmBtn.textContent = "Confirm Match";
                confirmBtn.addEventListener("click", () =>
                    updateImportItem(job.jobId, item.index, "approve")
                );
                actions.appendChild(confirmBtn);
            }

            if (item.status === "unmatched" || item.status === "review") {
                const retryInput = document.createElement("input");
                retryInput.type = "text";
                retryInput.className = "retry-query-input";
                retryInput.value = item.query || "";
                retryInput.placeholder = "Custom search query";
                const retryBtn = document.createElement("button");
                retryBtn.type = "button";
                retryBtn.className = "btn-mini";
                retryBtn.textContent = "Retry";
                retryBtn.addEventListener("click", () =>
                    retryImportItem(job.jobId, item.index, retryInput.value)
                );
                actions.append(retryInput, retryBtn);
            }

            const excludeBtn = document.createElement("button");
            excludeBtn.type = "button";
            excludeBtn.className = "btn-mini btn-danger";
            excludeBtn.textContent = "Exclude";
            excludeBtn.addEventListener("click", () =>
                updateImportItem(job.jobId, item.index, "skip")
            );
            actions.appendChild(excludeBtn);

            li.appendChild(actions);
        }

        return li;
    }));
}

async function pollImportJob(jobId) {
    clearTimeout(importPollTimer);
    try {
        const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}`);
        if (!res.ok) return;
        const job = await res.json();
        renderImportJob(job);
        if (job.status === "running") {
            importPollTimer = setTimeout(() => pollImportJob(jobId), 800);
        }
    } catch {
        importPollTimer = setTimeout(() => pollImportJob(jobId), 1500);
    }
}

startConvertBtn.addEventListener("click", async () => {
    if (!selectedSpotifyPlaylist || !currentExportId) return;
    startConvertBtn.disabled = true;
    importProgressBox.classList.remove("hidden");
    importStatusText.textContent = "Starting conversion...";
    try {
        const res = await fetch("/api/import/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                exportId: currentExportId,
                playlistIndex: selectedSpotifyPlaylist.index
            })
        });
        const job = await res.json();
        if (!res.ok) throw new Error(job.error || "Could not start conversion.");
        renderImportJob(job);
        if (job.status === "running") pollImportJob(job.jobId);
    } catch (err) {
        importStatusText.textContent = err.message;
    } finally {
        startConvertBtn.disabled = false;
    }
});

resumeConvertBtn.addEventListener("click", async () => {
    if (!activeImportJob) return;
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(activeImportJob.jobId)}/resume`, {
        method: "POST"
    });
    const job = await res.json();
    if (res.ok) {
        renderImportJob(job);
        if (job.status === "running") pollImportJob(job.jobId);
    } else {
        importStatusText.textContent = job.error || "Could not resume import.";
    }
});

async function updateImportItem(jobId, index, action, videoId) {
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/items/${index}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, videoId })
    });
    const job = await res.json();
    if (res.ok) renderImportJob(job);
}

async function retryImportItem(jobId, index, query) {
    importStatusText.textContent = "Retrying YouTube match...";
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/retry/${index}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (res.ok) {
        renderImportJob(data);
    } else {
        importStatusText.textContent = data.error || "Retry failed.";
    }
}

addMatchedToQueueBtn.addEventListener("click", () => {
    if (!currentRoomId) {
        statusMessage.textContent = "Create or join a room first to add songs to the queue.";
        return;
    }
    const approved = (activeImportJob?.items || [])
        .filter((i) => i.status === "matched" && i.selected)
        .map((i) => i.selected);

    if (!approved.length) {
        importStatusText.textContent = "No confirmed/matched tracks to add yet.";
        return;
    }
    socket.emit("playlist-control", {
        action: "add-many",
        tracks: approved,
        allowDuplicates: true
    });
    importStatusText.textContent = `Added ${approved.length} matched track(s) to the room playlist.`;
    switchTab("queue");
});

saveMatchedToYtBtn.addEventListener("click", () => {
    const videoIds = (activeImportJob?.items || [])
        .filter((i) => i.status === "matched" && i.selected?.videoId)
        .map((i) => i.selected.videoId);

    if (!videoIds.length) {
        importStatusText.textContent = "No confirmed/matched YouTube videos to save.";
        return;
    }
    const defaultName = selectedSpotifyPlaylist?.name || "EmoSync Imported Playlist";
    if (!ytSaveTitle.value.trim()) ytSaveTitle.value = defaultName;
    if (!googleState.connected) {
        importStatusText.textContent = "Connect your YouTube account in the Playlist / Queue tab first, then confirm saving.";
        switchTab("queue");
        return;
    }
    saveVideosToYouTubeAccount(defaultName, videoIds, importStatusText);
});

// ---------- Applying Shared Playback State ----------
function expectedPosition() {
    if (!desired) return 0;
    if (!desired.isPlaying) return desired.position;
    return desired.position + Math.max(0, (serverNow() - desired.startAt) / 1000);
}

function applyState(state) {
    if (!state) return;
    clearTimeout(startTimer);
    setTrack(state.track);

    desired = {
        isPlaying: state.isPlaying,
        position: state.position,
        startAt: state.startAt ?? state.serverTime
    };

    if (!state.track) {
        updatePlaybackStatus(false);
        return;
    }

    if (!state.isPlaying) {
        unifiedPlayer.pause();
        if (Number.isFinite(state.position)) unifiedPlayer.seek(state.position);
        updatePlaybackStatus(false);
        return;
    }

    const wait = desired.startAt - serverNow();
    const begin = () => {
        if (unifiedPlayer.hasError()) return;
        unifiedPlayer.seek(expectedPosition());
        unifiedPlayer.play();
    };

    if (wait > 0) {
        unifiedPlayer.seek(desired.position);
        playbackStatus.textContent = "Playback: Starting in sync...";
        startTimer = setTimeout(begin, wait);
    } else {
        begin();
    }
}

// Drift correction every 2s
setInterval(() => {
    if (!desired?.isPlaying || !unifiedPlayer.isPlaying() || unifiedPlayer.isBuffering() || unifiedPlayer.hasError()) {
        return;
    }
    const threshold = unifiedPlayer.getProvider() === "youtube" ? 0.5 : 0.15;
    const drift = unifiedPlayer.getCurrentTime() - expectedPosition();
    if (Math.abs(drift) > threshold) {
        unifiedPlayer.seek(expectedPosition());
    }
}, 2000);

setInterval(() => { if (currentRoomId) syncClock(6); }, 30000);

// ---------- Seek / Play / Pause Controls ----------
seekRange.addEventListener("input", () => {
    seeking = true;
    timeLabel.textContent = `${fmt(Number(seekRange.value))} / ${fmt(unifiedPlayer.getDuration())}`;
});
seekRange.addEventListener("change", () => {
    seeking = false;
    if (!currentRoomId) return;
    socket.emit("playback-control", { action: "seek", position: Number(seekRange.value) });
});
playBtn.addEventListener("click", () => {
    if (!currentRoomId) return;
    unifiedPlayer.unlockAudioGesture();
    socket.emit("playback-control", { action: "play" });
});
pauseBtn.addEventListener("click", () => {
    if (!currentRoomId) return;
    socket.emit("playback-control", { action: "pause" });
});

function updatePlaybackStatus(isPlaying) {
    if (unifiedPlayer.hasError()) return;
    playbackStatus.textContent = isPlaying ? "Playback: Playing" : "Playback: Paused";
}

// ---------- Reactions ----------
reactionBar.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-emoji]");
    if (!btn || !currentRoomId) return;
    socket.emit("reaction", btn.dataset.emoji);
});
socket.on("reaction", ({ emoji, from }) => {
    const el = document.createElement("span");
    el.className = "floating-reaction";
    el.textContent = emoji;
    el.style.left = `${10 + Math.random() * 80}%`;
    if (from !== socket.id) el.classList.add("from-friend");
    reactionLayer.appendChild(el);
    setTimeout(() => el.remove(), 2500);
});

// ---------- Connection + Rooms ----------
socket.on("connect", async () => {
    statusMessage.textContent = "Connected to EMOSYNC server!";
    await syncClock();
    if (currentRoomId) socket.emit("join-room", currentRoomId);
});

socket.on("disconnect", () => {
    statusMessage.textContent = "Connection lost. Reconnecting...";
});

socket.on("connect_error", () => {
    statusMessage.textContent = "Could not connect to the server.";
});

createRoomBtn.addEventListener("click", () => socket.emit("create-room"));

socket.on("room-created", (data) => {
    currentRoomId = data.roomId;
    showRoom(data.roomId);
    participantStatus.textContent = "Waiting for another listener to join...";
    if (data.playlist) {
        roomPlaylist = data.playlist;
        renderQueue();
    }
    applyState(data.playback);
});

joinRoomBtn.addEventListener("click", () => {
    const roomId = roomCodeInput.value.trim().toUpperCase();
    if (!roomId) {
        statusMessage.textContent = "Please enter a room code.";
        return;
    }
    socket.emit("join-room", roomId);
});

socket.on("room-joined", (data) => {
    currentRoomId = data.roomId;
    showRoom(data.roomId);
    participantStatus.textContent = data.participants === 2
        ? "Both listeners are connected! (2/2)"
        : "Waiting for another listener to join...";
    if (data.playlist) {
        roomPlaylist = data.playlist;
        renderQueue();
    }
    applyState(data.playback);
});

function showRoom(roomId) {
    lobby.classList.add("hidden");
    roomPanel.classList.remove("hidden");
    roomCodeDisplay.textContent = roomId;
    statusMessage.textContent = "You are connected to your room!";
}

socket.on("user-joined", (data) => {
    participantStatus.textContent = `Both listeners are connected! (${data.participants}/2)`;
});

socket.on("user-left", (data) => {
    participantStatus.textContent = `Your friend left. Listeners connected: ${data.participants}/2`;
});

socket.on("room-error", (message) => {
    statusMessage.textContent = message;
    if (message === "Room not found." && currentRoomId) {
        currentRoomId = null;
        window.location.reload();
    }
});

socket.on("playlist-update", (data) => {
    roomPlaylist = data || { items: [], currentIndex: -1 };
    renderQueue();
});

socket.on("playback-update", (data) => {
    applyState(data);
});

leaveRoomBtn.addEventListener("click", () => {
    socket.emit("leave-room");
    currentRoomId = null;
    window.location.reload();
});

// Handle Google OAuth callback query parameters cleanly
(function checkOAuthReturnParams() {
    const params = new URLSearchParams(window.location.search);
    const yt = params.get("youtube");
    if (yt) {
        if (yt === "connected") {
            statusMessage.textContent = "YouTube account connected! You can now save playlists.";
        } else {
            statusMessage.textContent = `YouTube connection could not be completed (${yt}).`;
        }
        window.history.replaceState({}, document.title, window.location.pathname);
    }
})();

loadTracks();
refreshGoogleStatus();

// ========================================
// MOBILE NAVIGATION
// ========================================
const homeNavBtn = $("homeNavBtn");
const roomNavBtn = $("roomNavBtn");

function setActiveNav(activeButton) {
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    activeButton.classList.add("active");
}

homeNavBtn.addEventListener("click", () => {
    setActiveNav(homeNavBtn);
    document.querySelector(".hero").scrollIntoView({ behavior: "smooth" });
});

roomNavBtn.addEventListener("click", () => {
    setActiveNav(roomNavBtn);
    (currentRoomId ? roomPanel : lobby).scrollIntoView({ behavior: "smooth", block: "start" });
});
