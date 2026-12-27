import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Check,
  Copy,
  Disc3,
  HardDrive,
  ListMusic,
  LogOut,
  Search,
  Settings2,
  Sparkles
} from "lucide-react";
import { createUnifiedPlayer } from "./lib/player";
import { AmbientBackdrop } from "./components/AmbientBackdrop";
import { LobbyView } from "./components/LobbyView";
import { SidebarNav } from "./components/SidebarNav";
import { NowPlayingStage } from "./components/NowPlayingStage";
import { QueuePanel } from "./components/QueuePanel";
import { DiscoverView } from "./components/DiscoverView";
import { YouTubeSearchView } from "./components/YouTubeSearchView";
import { SpotifyImportView } from "./components/SpotifyImportView";
import { LocalLibraryView } from "./components/LocalLibraryView";
import { AccountView } from "./components/AccountView";
import { ToastLayer } from "./components/ToastLayer";

const INITIAL_GOOGLE = { configured: false, connected: false, user: null, savedPlaylist: null };

function nowClockLabel() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function App() {
  // Connection & Room state
  const [connected, setConnected] = useState(false);
  const [statusMessage, setStatusMessage] = useState("Connecting to EmoSync server...");
  const [roomId, setRoomId] = useState(null);
  const [participants, setParticipants] = useState(1);
  const [participantStatus, setParticipantStatus] = useState("Waiting for another listener to join...");
  const [recentJoinPulse, setRecentJoinPulse] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);

  // Navigation & Responsive UI
  const [activeView, setActiveView] = useState("stage"); // stage | discover | youtube | spotify | local | account
  const [mobileQueueOpen, setMobileQueueOpen] = useState(false);
  const [copiedMobile, setCopiedMobile] = useState(false);

  // Playback & Playlist state
  const [roomPlaylist, setRoomPlaylist] = useState({ items: [], currentIndex: -1 });
  const [currentTrack, setCurrentTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackStatus, setPlaybackStatus] = useState("Paused");
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);

  // Reactions, Toasts & Activity
  const [reactions, setReactions] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [activityFeed, setActivityFeed] = useState([]);

  // Local Library
  const [localTracks, setLocalTracks] = useState([]);
  const [refreshingLocal, setRefreshingLocal] = useState(false);

  // YouTube Search & Direct URL
  const [ytUrlInput, setYtUrlInput] = useState("");
  const [ytUrlBusy, setYtUrlBusy] = useState(false);
  const [ytUrlStatus, setYtUrlStatus] = useState("");
  const [ytSearchQuery, setYtSearchQuery] = useState("");
  const [ytSearching, setYtSearching] = useState(false);
  const [ytSearchStatus, setYtSearchStatus] = useState("");
  const [ytSearchResults, setYtSearchResults] = useState([]);

  // Google / YouTube OAuth
  const [googleState, setGoogleState] = useState(INITIAL_GOOGLE);
  const [ytSaveTitle, setYtSaveTitle] = useState("");
  const [ytSavePrivacy, setYtSavePrivacy] = useState("private");
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [ytSaveStatus, setYtSaveStatus] = useState("");
  const [ytAutoAppend, setYtAutoAppend] = useState(false);

  // Spotify Import & Conversion
  const [spotifyUrl, setSpotifyUrl] = useState("");
  const [importingPublic, setImportingPublic] = useState(false);
  const [spotifyImportStatus, setSpotifyImportStatus] = useState("");
  const [previewPlaylist, setPreviewPlaylist] = useState(null);
  const [showManualConvert, setShowManualConvert] = useState(false);
  const [currentExportId, setCurrentExportId] = useState(null);
  const [exportUploadStatus, setExportUploadStatus] = useState("");
  const [exportPlaylists, setExportPlaylists] = useState([]);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [startingConvert, setStartingConvert] = useState(false);
  const [activeImportJob, setActiveImportJob] = useState(null);

  // Refs for sync accuracy & player instance
  const socketRef = useRef(null);
  const playerRef = useRef(null);
  const audioRef = useRef(null);
  const youtubeHostRef = useRef(null);

  const roomIdRef = useRef(null);
  const currentTrackRef = useRef(null);
  const playlistRef = useRef({ items: [], currentIndex: -1 });
  const clockOffsetRef = useRef(0);
  const desiredRef = useRef(null);
  const latestPlaybackRef = useRef(null);
  const startTimerRef = useRef(null);
  const seekingRef = useRef(false);
  const autoplayBoundRef = useRef(false);
  const importPollRef = useRef(null);
  const joinPulseTimerRef = useRef(null);
  const lastVolumeRef = useRef(85);

  roomIdRef.current = roomId;
  currentTrackRef.current = currentTrack;
  playlistRef.current = roomPlaylist;

  const pushToast = useCallback((message, tone = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushActivity = useCallback((text, tone = "neutral") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setActivityFeed((prev) => [{ id, text, tone, time: nowClockLabel() }, ...prev].slice(0, 12));
  }, []);

  const serverNow = useCallback(() => Date.now() + clockOffsetRef.current, []);

  const expectedPosition = useCallback(() => {
    const d = desiredRef.current;
    if (!d) return 0;
    if (!d.isPlaying) return d.position;
    return d.position + Math.max(0, (Date.now() + clockOffsetRef.current - d.startAt) / 1000);
  }, []);

  const syncClock = useCallback(async (samples = 6) => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;

    let best = null;
    for (let i = 0; i < samples; i++) {
      const sent = Date.now();
      const res = await new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 2000);
        socket.emit("time-sync", sent, (r) => {
          clearTimeout(t);
          resolve(r);
        });
      });
      if (!res) continue;
      const received = Date.now();
      const rtt = received - sent;
      const offset = res.serverTime + rtt / 2 - received;
      if (!best || rtt < best.rtt) best = { rtt, offset };
      await new Promise((r) => setTimeout(r, 60));
    }

    if (best) {
      clockOffsetRef.current = best.offset;
      setClockOffset(best.offset);
    }
  }, []);

  const applyState = useCallback((state) => {
    if (!state) return;
    latestPlaybackRef.current = state;
    clearTimeout(startTimerRef.current);

    const player = playerRef.current;
    const track = state.track || null;
    const prevTrack = currentTrackRef.current;

    if (!track) {
      currentTrackRef.current = null;
      setCurrentTrack(null);
      setIsPlaying(false);
      setPosition(0);
      setDuration(0);
      setPlaybackStatus("Paused");
      desiredRef.current = { isPlaying: false, position: 0, startAt: state.serverTime };
      player?.setTrack(null);
      player?.pause();
      return;
    }

    const sameTrack = track.id === prevTrack?.id;
    currentTrackRef.current = track;
    setCurrentTrack(track);

    if (player && (!sameTrack || player.hasError())) {
      player.setTrack(track);
    }

    const nextDesired = {
      isPlaying: Boolean(state.isPlaying),
      position: Number(state.position) || 0,
      startAt: state.startAt ?? state.serverTime
    };
    desiredRef.current = nextDesired;

    if (!player) return;

    if (!state.isPlaying) {
      player.pause();
      if (Number.isFinite(state.position)) {
        player.seek(state.position);
        setPosition(state.position);
      }
      setIsPlaying(false);
      if (!player.hasError()) setPlaybackStatus("Paused");
      return;
    }

    setIsPlaying(true);
    const wait = nextDesired.startAt - serverNow();
    const begin = () => {
      if (player.hasError()) return;
      player.seek(expectedPosition());
      player.play();
    };

    if (wait > 0) {
      player.seek(nextDesired.position);
      setPosition(nextDesired.position);
      setPlaybackStatus("Starting in sync...");
      startTimerRef.current = setTimeout(begin, wait);
    } else {
      begin();
    }
  }, [expectedPosition, serverNow]);

  // ---------- Load Initial Tracks & Google Status ----------
  const loadTracks = useCallback(async () => {
    setRefreshingLocal(true);
    try {
      const res = await fetch("/api/tracks");
      const data = await res.json();
      setLocalTracks(Array.isArray(data) ? data : []);
    } catch {
      setLocalTracks([]);
    } finally {
      setRefreshingLocal(false);
    }
  }, []);

  const refreshGoogleStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/google/status");
      const data = await res.json();
      setGoogleState(data);
    } catch {
      // Ignore transient failure
    }
  }, []);

  useEffect(() => {
    loadTracks();
    refreshGoogleStatus();

    const params = new URLSearchParams(window.location.search);
    const yt = params.get("youtube");
    if (yt) {
      if (yt === "connected") {
        setStatusMessage("YouTube account connected! You can now save playlists.");
        pushToast("YouTube account connected!", "ok");
      } else {
        setStatusMessage(`YouTube connection could not be completed (${yt}).`);
        pushToast(`YouTube connection failed (${yt}).`, "error");
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [loadTracks, refreshGoogleStatus, pushToast]);

  // ---------- Socket.IO Connection & Room Events ----------
  useEffect(() => {
    const socket = io();
    socketRef.current = socket;

    socket.on("connect", async () => {
      setConnected(true);
      setStatusMessage("Connected to EmoSync");
      await syncClock(6);
      if (roomIdRef.current) {
        socket.emit("join-room", roomIdRef.current);
      }
    });

    socket.on("disconnect", () => {
      setConnected(false);
      setStatusMessage("Connection lost. Reconnecting...");
    });

    socket.on("connect_error", () => {
      setConnected(false);
      setStatusMessage("Could not connect to the server.");
    });

    socket.on("room-created", (data) => {
      setRoomId(data.roomId);
      setParticipants(data.participants || 1);
      setParticipantStatus("Waiting for another listener to join...");
      setStatusMessage(`Room ${data.roomId} active`);
      setActiveView("stage");
      if (data.playlist) setRoomPlaylist(data.playlist);
      pushActivity(`Created room ${data.roomId}`, "accent");
      applyState(data.playback);
    });

    socket.on("room-joined", (data) => {
      setRoomId(data.roomId);
      const count = data.participants || 1;
      setParticipants(count);
      setParticipantStatus(
        count === 2 ? "Both listeners are connected! (2/2)" : "Waiting for another listener to join..."
      );
      setStatusMessage(`Joined room ${data.roomId}`);
      setActiveView("stage");
      if (data.playlist) setRoomPlaylist(data.playlist);
      pushActivity(`Joined room ${data.roomId} (${count}/2)`, "partner");
      applyState(data.playback);
    });

    socket.on("user-joined", (data) => {
      const count = data.participants || 2;
      setParticipants(count);
      setParticipantStatus(`Both listeners are connected! (${count}/2)`);
      setRecentJoinPulse(true);
      clearTimeout(joinPulseTimerRef.current);
      joinPulseTimerRef.current = setTimeout(() => setRecentJoinPulse(false), 2400);
      pushToast("Your listening partner joined the room!", "ok");
      pushActivity("Partner connected (2/2 synced)", "partner");
    });

    socket.on("user-left", (data) => {
      const count = data.participants ?? 1;
      setParticipants(count);
      setParticipantStatus(`Your friend left. Listeners connected: ${count}/2`);
      pushToast("Partner left the room.", "info");
      pushActivity(`Partner left (${count}/2)`, "neutral");
    });

    socket.on("room-error", (message) => {
      setStatusMessage(message);
      pushToast(message, "error");
      if (message === "Room not found." && roomIdRef.current) {
        setRoomId(null);
        setRoomPlaylist({ items: [], currentIndex: -1 });
        setCurrentTrack(null);
        desiredRef.current = null;
        latestPlaybackRef.current = null;
      }
    });

    socket.on("playlist-update", (data) => {
      setRoomPlaylist(data || { items: [], currentIndex: -1 });
    });

    socket.on("playback-update", (data) => {
      applyState(data);
    });

    socket.on("reaction", ({ emoji, from }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const fromFriend = from !== socket.id;
      setReactions((prev) => [
        ...prev.slice(-18),
        { id, emoji, fromFriend, left: 10 + Math.random() * 80 }
      ]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== id));
      }, 2500);
      if (fromFriend) {
        pushActivity(`Partner reacted ${emoji}`, "partner");
      }
    });

    const resyncTimer = setInterval(() => {
      if (roomIdRef.current) syncClock(6);
    }, 30_000);

    return () => {
      clearInterval(resyncTimer);
      clearTimeout(startTimerRef.current);
      clearTimeout(joinPulseTimerRef.current);
      clearTimeout(importPollRef.current);
      socket.disconnect();
    };
  }, [applyState, pushActivity, pushToast, syncClock]);

  // ---------- Unified Player Lifecycle (Mounted when Room Stage Exists) ----------
  useEffect(() => {
    if (!roomId || !audioRef.current || !youtubeHostRef.current) return undefined;

    const player = createUnifiedPlayer({
      audioEl: audioRef.current,
      youtubeHostEl: youtubeHostRef.current,
      getTargetPosition: () => expectedPosition(),
      onTimeUpdate: (cur, dur) => {
        if (!seekingRef.current && Number.isFinite(cur)) setPosition(cur);
        if (Number.isFinite(dur)) setDuration(dur);
      },
      onEnded: () => {
        if (desiredRef.current) desiredRef.current.isPlaying = false;
        setIsPlaying(false);
        setPlaybackStatus("Paused");
        const trk = currentTrackRef.current;
        const pl = playlistRef.current;
        if (roomIdRef.current && trk && pl.items.length > 0) {
          socketRef.current?.emit("playlist-control", {
            action: "track-ended",
            trackId: trk.id,
            index: pl.currentIndex
          });
        }
      },
      onStatus: (msg) => {
        setPlaybackStatus(msg);
      },
      onBufferingChange: (buf) => {
        setIsBuffering(buf);
      },
      onYouTubePlaying: () => {
        if (!desiredRef.current?.isPlaying) return;
        const drift = player.getCurrentTime() - expectedPosition();
        if (Math.abs(drift) > 0.5) {
          player.seek(expectedPosition());
        }
      },
      onAutoplayBlocked: (kind) => {
        if (kind === "youtube") {
          setStatusMessage("Browser blocked YouTube autoplay. Click Play or tap the video player to join playback.");
          setPlaybackStatus("Waiting for interaction");
          pushToast("Tap Play or the YouTube player to join playback.", "info");
          return;
        }
        setStatusMessage("Tap anywhere or press Play to enable audio and join playback.");
        setPlaybackStatus("Waiting for audio click");
        if (autoplayBoundRef.current) return;
        autoplayBoundRef.current = true;
        document.addEventListener("click", () => {
          autoplayBoundRef.current = false;
          if (desiredRef.current?.isPlaying) {
            player.seek(expectedPosition());
            player.play();
          }
        }, { once: true });
      },
      onError: (msg) => {
        setStatusMessage(msg);
        setPlaybackStatus("Unavailable");
        pushToast(msg, "error");
      }
    });

    player.setVolume(muted ? 0 : volume);
    playerRef.current = player;

    if (latestPlaybackRef.current) {
      applyState(latestPlaybackRef.current);
    }

    const driftTimer = setInterval(() => {
      const d = desiredRef.current;
      if (!d?.isPlaying || !player.isPlaying() || player.isBuffering() || player.hasError()) return;
      const threshold = player.getProvider() === "youtube" ? 0.5 : 0.15;
      const drift = player.getCurrentTime() - expectedPosition();
      if (Math.abs(drift) > threshold) {
        player.seek(expectedPosition());
      }
    }, 2000);

    return () => {
      clearInterval(driftTimer);
      player.destroy();
      playerRef.current = null;
    };
    // Intentionally tied to roomId lifecycle; volume is synchronized via separate effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    playerRef.current?.setVolume(muted ? 0 : volume);
  }, [volume, muted]);

  // ---------- Room & Playback Actions ----------
  function handleCreateRoom() {
    socketRef.current?.emit("create-room");
  }

  function handleJoinRoom(code) {
    const clean = (code || "").trim().toUpperCase();
    if (!clean) {
      setStatusMessage("Please enter a 6-character room code.");
      pushToast("Enter a 6-character room code.", "error");
      return;
    }
    socketRef.current?.emit("join-room", clean);
  }

  function handleLeaveRoom() {
    socketRef.current?.emit("leave-room");
    clearTimeout(startTimerRef.current);
    setRoomId(null);
    setParticipants(1);
    setRoomPlaylist({ items: [], currentIndex: -1 });
    setCurrentTrack(null);
    setIsPlaying(false);
    setPosition(0);
    setDuration(0);
    setActivityFeed([]);
    setMobileQueueOpen(false);
    desiredRef.current = null;
    latestPlaybackRef.current = null;
  }

  async function handleCopyRoomCode(code) {
    try {
      await navigator.clipboard.writeText(code);
      pushToast(`Copied room code ${code}`, "ok");
      return true;
    } catch {
      pushToast(`Room code: ${code}`, "info");
      return false;
    }
  }

  function handlePlay() {
    if (!roomId) return;
    playerRef.current?.unlockAudioGesture();
    socketRef.current?.emit("playback-control", { action: "play" });
  }

  function handlePause() {
    if (!roomId) return;
    socketRef.current?.emit("playback-control", { action: "pause" });
  }

  function handlePrev() {
    if (!roomId) return;
    playerRef.current?.unlockAudioGesture();
    socketRef.current?.emit("playlist-control", { action: "prev" });
  }

  function handleNext() {
    if (!roomId) return;
    playerRef.current?.unlockAudioGesture();
    socketRef.current?.emit("playlist-control", { action: "next" });
  }

  function handleSeekInput(val) {
    seekingRef.current = true;
    setPosition(val);
  }

  function handleSeekCommit(val) {
    seekingRef.current = false;
    if (!roomId) return;
    socketRef.current?.emit("playback-control", { action: "seek", position: val });
  }

  function handleVolumeChange(val) {
    setVolume(val);
    if (val > 0) {
      lastVolumeRef.current = val;
      if (muted) setMuted(false);
    }
  }

  function handleToggleMute() {
    if (muted || volume === 0) {
      const next = lastVolumeRef.current > 0 ? lastVolumeRef.current : 75;
      setMuted(false);
      setVolume(next);
    } else {
      lastVolumeRef.current = volume;
      setMuted(true);
    }
  }

  function handleReact(emoji) {
    if (!roomId) return;
    socketRef.current?.emit("reaction", emoji);
  }

  // ---------- Playlist / Queue Mutations ----------
  const appendVideosToSavedYouTubePlaylist = useCallback(async (videoIds) => {
    if (!googleState.savedPlaylist?.playlistId || !videoIds.length) return;
    try {
      const res = await fetch(
        `/api/youtube/playlists/${encodeURIComponent(googleState.savedPlaylist.playlistId)}/items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videoIds })
        }
      );
      const data = await res.json();
      if (res.ok && data.addedCount > 0) {
        setYtSaveStatus(`Appended ${data.addedCount} new YouTube video(s) to ${googleState.savedPlaylist.title}.`);
      }
    } catch {
      // Non-blocking convenience append
    }
  }, [googleState.savedPlaylist]);

  function addOrPlayTrack(track, playNow) {
    if (!roomId) {
      pushToast("Create or join a room first to share songs.", "error");
      return;
    }
    if (playNow) playerRef.current?.unlockAudioGesture();
    socketRef.current?.emit("playlist-control", { action: "add", track, playNow });
    pushActivity(`${playNow ? "Playing" : "Queued"}: ${track.title}`, "accent");
    pushToast(playNow ? `Playing "${track.title}"` : `Added "${track.title}" to queue`, "ok");

    if (
      !playNow &&
      track.provider === "youtube" &&
      track.videoId &&
      googleState.connected &&
      googleState.savedPlaylist &&
      ytAutoAppend
    ) {
      appendVideosToSavedYouTubePlaylist([track.videoId]);
    }
  }

  function handleSelectQueueItem(queueItemId) {
    playerRef.current?.unlockAudioGesture();
    socketRef.current?.emit("playlist-control", { action: "select", queueItemId, play: true });
  }

  function handleReorderQueueItem(fromIndex, toIndex) {
    socketRef.current?.emit("playlist-control", { action: "reorder", fromIndex, toIndex });
  }

  function handleRemoveQueueItem(queueItemId) {
    socketRef.current?.emit("playlist-control", { action: "remove", queueItemId });
  }

  // ---------- YouTube Search & URL Lookup ----------
  async function handleYouTubeUrlAction(playNow) {
    const raw = ytUrlInput.trim();
    if (!raw) {
      setYtUrlStatus("Paste a YouTube video link or 11-character ID.");
      return;
    }
    setYtUrlBusy(true);
    setYtUrlStatus("Checking video...");
    try {
      const res = await fetch(`/api/youtube/video?url=${encodeURIComponent(raw)}`);
      const track = await res.json();
      if (!res.ok) throw new Error(track.error || "Could not load YouTube video.");
      setYtUrlStatus(`${playNow ? "Playing" : "Added"}: ${track.title}`);
      setYtUrlInput("");
      addOrPlayTrack(track, playNow);
    } catch (err) {
      setYtUrlStatus(err.message);
      pushToast(err.message, "error");
    } finally {
      setYtUrlBusy(false);
    }
  }

  async function handleRunYouTubeSearch(explicitQuery) {
    const q = (explicitQuery ?? ytSearchQuery).trim();
    if (!q) {
      setYtSearchStatus("Type a song or artist name to search.");
      setYtSearchResults([]);
      return;
    }
    setYtSearching(true);
    setYtSearchStatus("Searching YouTube...");
    setYtSearchResults([]);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed.");
      setYtSearchResults(data);
      setYtSearchStatus(
        data.length ? `Found ${data.length} embeddable track(s)` : "No embeddable YouTube videos found. Try another query."
      );
    } catch (err) {
      setYtSearchStatus(err.message);
      pushToast(err.message, "error");
    } finally {
      setYtSearching(false);
    }
  }

  // ---------- Google OAuth & Saving Playlists ----------
  async function saveVideosToYouTubeAccount(defaultTitle, videoIds, onStatusUpdate) {
    if (!googleState.connected) {
      onStatusUpdate("Connect your YouTube account first.");
      setActiveView("account");
      return;
    }
    const cleanIds = [...new Set(videoIds.filter(Boolean))];
    if (!cleanIds.length) {
      onStatusUpdate("No YouTube tracks available to save.");
      return;
    }

    const title = (ytSaveTitle.trim() || defaultTitle || "EmoSync Playlist").slice(0, 120);
    setSavingPlaylist(true);
    onStatusUpdate(`Creating ${ytSavePrivacy} YouTube playlist (${cleanIds.length} videos)...`);

    try {
      const res = await fetch("/api/youtube/playlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: true,
          title,
          privacyStatus: ytSavePrivacy,
          videoIds: cleanIds
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create YouTube playlist.");
      const msg = `Created "${data.title}" (${data.privacyStatus}) with ${data.addedCount} video(s).`;
      onStatusUpdate(msg);
      pushToast(msg, "ok");
      await refreshGoogleStatus();
    } catch (err) {
      onStatusUpdate(err.message);
      pushToast(err.message, "error");
    } finally {
      setSavingPlaylist(false);
    }
  }

  // ---------- Spotify Import, Fallback Upload & Conversion ----------
  const pollImportJob = useCallback(async (jobId) => {
    clearTimeout(importPollRef.current);
    try {
      const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}`);
      if (!res.ok) return;
      const job = await res.json();
      setActiveImportJob(job);
      if (job.status === "running") {
        importPollRef.current = setTimeout(() => pollImportJob(jobId), 800);
      }
    } catch {
      importPollRef.current = setTimeout(() => pollImportJob(jobId), 1500);
    }
  }, []);

  async function handleImportPublicSpotify() {
    const rawUrl = spotifyUrl.trim();
    if (!rawUrl) {
      setSpotifyImportStatus("Paste a Spotify playlist URL first.");
      return;
    }

    setImportingPublic(true);
    setSpotifyImportStatus("Fetching public embed tracks from Spotify...");
    setPreviewPlaylist(null);
    setActiveImportJob(null);
    setShowManualConvert(false);

    try {
      const res = await fetch("/api/spotify/import-public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: rawUrl })
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403 || res.status === 404 || res.status === 429) {
          setFallbackOpen(true);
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
      setPreviewPlaylist(pl);
      setSpotifyImportStatus(
        `Retrieved "${pl.name}" — ${pl.retrievedCount} track(s)` +
          (pl.possiblyTruncated ? " (100-track embed limit reached; playlist may be truncated)." : ".")
      );

      if (data.job) {
        setActiveImportJob(data.job);
        if (data.job.status === "running") pollImportJob(data.job.jobId);
      } else if (data.warning) {
        setActiveImportJob({
          jobId: null,
          status: "done",
          total: pl.retrievedCount,
          processed: 0,
          matched: 0,
          review: 0,
          unmatched: 0,
          items: [],
          warning: data.warning
        });
      }
    } catch (err) {
      setSpotifyImportStatus(err.message);
      pushToast(err.message, "error");
    } finally {
      setImportingPublic(false);
    }
  }

  async function handleUploadExportFile(file) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setExportUploadStatus("File exceeds the 10 MB limit.");
      return;
    }
    setExportUploadStatus(`Parsing ${file.name} in memory...`);
    setExportPlaylists([]);
    setPreviewPlaylist(null);
    setActiveImportJob(null);

    try {
      const buf = await file.arrayBuffer();
      const headers = {
        "Content-Type": file.name.toLowerCase().endsWith(".zip") ? "application/zip" : "application/json",
        "X-Filename": file.name
      };
      const maybeLink = spotifyUrl.trim();
      if (maybeLink) headers["X-Playlist-Link"] = maybeLink;

      const res = await fetch("/api/spotify/export", {
        method: "POST",
        headers,
        body: buf
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not parse Spotify export.");

      setCurrentExportId(data.exportId);
      const list = data.playlists || [];
      setExportPlaylists(list);
      setExportUploadStatus(`Found ${list.length} playlist(s) in export.`);
      if (list.length === 1) {
        setPreviewPlaylist(list[0]);
        setShowManualConvert(true);
      }
    } catch (err) {
      setExportUploadStatus(err.message);
      pushToast(err.message, "error");
    }
  }

  async function handleStartManualConvert() {
    if (!previewPlaylist || !currentExportId) return;
    setStartingConvert(true);
    try {
      const res = await fetch("/api/import/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          exportId: currentExportId,
          playlistIndex: previewPlaylist.index
        })
      });
      const job = await res.json();
      if (!res.ok) throw new Error(job.error || "Could not start conversion.");
      setActiveImportJob(job);
      if (job.status === "running") pollImportJob(job.jobId);
    } catch (err) {
      pushToast(err.message, "error");
    } finally {
      setStartingConvert(false);
    }
  }

  async function handleResumeJob() {
    if (!activeImportJob?.jobId) return;
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(activeImportJob.jobId)}/resume`, {
      method: "POST"
    });
    const job = await res.json();
    if (res.ok) {
      setActiveImportJob(job);
      if (job.status === "running") pollImportJob(job.jobId);
    } else {
      pushToast(job.error || "Could not resume import.", "error");
    }
  }

  async function handleUpdateJobItem(jobId, index, action, videoId) {
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/items/${index}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, videoId })
    });
    const job = await res.json();
    if (res.ok) setActiveImportJob(job);
  }

  async function handleRetryJobItem(jobId, index, query) {
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/retry/${index}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    if (res.ok) {
      setActiveImportJob(data);
    } else {
      pushToast(data.error || "Retry failed.", "error");
    }
  }

  function handleAddMatchedToQueue() {
    if (!roomId) {
      pushToast("Create or join a room first.", "error");
      return;
    }
    const approved = (activeImportJob?.items || [])
      .filter((i) => i.status === "matched" && i.selected)
      .map((i) => i.selected);

    if (!approved.length) {
      pushToast("No confirmed/matched tracks to add yet.", "info");
      return;
    }
    socketRef.current?.emit("playlist-control", {
      action: "add-many",
      tracks: approved,
      allowDuplicates: true
    });
    pushActivity(`Imported ${approved.length} matched track(s) to queue`, "accent");
    pushToast(`Added ${approved.length} matched track(s) to queue`, "ok");
    setActiveView("stage");
  }

  function handleSaveMatchedToYouTube() {
    const videoIds = (activeImportJob?.items || [])
      .filter((i) => i.status === "matched" && i.selected?.videoId)
      .map((i) => i.selected.videoId);

    if (!videoIds.length) {
      pushToast("No matched YouTube videos to save.", "info");
      return;
    }
    const defaultName = previewPlaylist?.name || "EmoSync Imported Playlist";
    if (!ytSaveTitle.trim()) setYtSaveTitle(defaultName);
    if (!googleState.connected) {
      pushToast("Connect your YouTube account first.", "info");
      setActiveView("account");
      return;
    }
    saveVideosToYouTubeAccount(defaultName, videoIds, setYtSaveStatus);
  }

  // ---------- Derived Queue Props ----------
  const queueItems = roomPlaylist.items || [];
  const currentIdx = roomPlaylist.currentIndex ?? -1;
  const canPrev = queueItems.length > 0 && currentIdx > 0;
  const canNext = queueItems.length > 0 && currentIdx < queueItems.length - 1;
  const youtubeQueueIds = queueItems.filter((i) => i.provider === "youtube" && i.videoId).map((i) => i.videoId);

  return (
    <div className="emosync-root">
      <AmbientBackdrop />
      <ToastLayer toasts={toasts} onDismiss={dismissToast} />

      {!roomId ? (
        <LobbyView
          statusMessage={statusMessage}
          connected={connected}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
        />
      ) : (
        <div className="studio-shell">
          {/* Mobile Compact Header */}
          <header className="mobile-topbar">
            <div className="mobile-brand">
              <span className="brand-wordmark">EMO<span>SYNC</span></span>
              <span className={`mobile-sync-dot ${connected ? "is-live" : ""}`} />
            </div>

            <div className="mobile-room-actions">
              <button
                type="button"
                className="mobile-code-pill mono"
                onClick={async () => {
                  const ok = await handleCopyRoomCode(roomId);
                  if (ok) {
                    setCopiedMobile(true);
                    setTimeout(() => setCopiedMobile(false), 1600);
                  }
                }}
                title="Copy room code"
              >
                <span>{roomId}</span>
                {copiedMobile ? <Check size={12} className="ok-icon" /> : <Copy size={12} />}
              </button>

              <span className={`mobile-partner-pill ${participants >= 2 ? "is-full" : ""}`}>
                {participants}/2
              </span>

              <button
                type="button"
                className={`btn-icon ${activeView === "account" ? "is-active-icon" : ""}`}
                onClick={() => {
                  setMobileQueueOpen(false);
                  setActiveView("account");
                }}
                aria-label="YouTube Account and Sync Settings"
              >
                <Settings2 size={16} />
              </button>

              <button
                type="button"
                className="btn-icon"
                onClick={handleLeaveRoom}
                aria-label="Leave room"
                title="Leave room"
              >
                <LogOut size={16} />
              </button>
            </div>
          </header>

          {/* Left Desktop Sidebar */}
          <SidebarNav
            activeView={activeView}
            onSelectView={(v) => {
              setMobileQueueOpen(false);
              setActiveView(v);
            }}
            roomId={roomId}
            participants={participants}
            participantStatus={participantStatus}
            connected={connected}
            clockOffset={clockOffset}
            onCopyCode={handleCopyRoomCode}
            onLeaveRoom={handleLeaveRoom}
            recentJoinPulse={recentJoinPulse}
            queueCount={queueItems.length}
            localCount={localTracks.length}
            googleConnected={googleState.connected}
            mobileQueueOpen={mobileQueueOpen}
            onToggleMobileQueue={() => setMobileQueueOpen((v) => !v)}
          />

          {/* Center Main Stage & Views */}
          <main className="studio-main">
            {/* Always mounted so audio & YouTube iframe stay uninterrupted and visible */}
            <NowPlayingStage
              mode={activeView === "stage" ? "stage" : "docked"}
              roomId={roomId}
              participants={participants}
              track={currentTrack}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              playbackStatus={playbackStatus}
              position={position}
              duration={duration}
              volume={volume}
              muted={muted}
              hasQueue={queueItems.length > 0}
              canPrev={canPrev}
              canNext={canNext}
              reactions={reactions}
              youtubeHostRef={youtubeHostRef}
              audioRef={audioRef}
              onPlay={handlePlay}
              onPause={handlePause}
              onPrev={handlePrev}
              onNext={handleNext}
              onSeekInput={handleSeekInput}
              onSeekCommit={handleSeekCommit}
              onVolumeChange={handleVolumeChange}
              onToggleMute={handleToggleMute}
              onReact={handleReact}
              onExpandStage={() => setActiveView("stage")}
              onNavigateSource={(src) => setActiveView(src)}
            />

            {activeView !== "stage" && (
              <div className="studio-view-scroll">
                {activeView === "discover" && (
                  <DiscoverView
                    localTracks={localTracks}
                    currentTrackId={currentTrack?.id}
                    ytUrlInput={ytUrlInput}
                    ytUrlBusy={ytUrlBusy}
                    ytUrlStatus={ytUrlStatus}
                    onYtUrlInputChange={setYtUrlInput}
                    onYtUrlAction={handleYouTubeUrlAction}
                    onNavigate={setActiveView}
                    onPlayTrack={(t) => addOrPlayTrack(t, true)}
                    onAddTrack={(t) => addOrPlayTrack(t, false)}
                  />
                )}

                {activeView === "youtube" && (
                  <YouTubeSearchView
                    ytUrlInput={ytUrlInput}
                    ytUrlBusy={ytUrlBusy}
                    ytUrlStatus={ytUrlStatus}
                    onYtUrlInputChange={setYtUrlInput}
                    onYtUrlAction={handleYouTubeUrlAction}
                    searchQuery={ytSearchQuery}
                    searching={ytSearching}
                    searchStatus={ytSearchStatus}
                    searchResults={ytSearchResults}
                    onSearchQueryChange={setYtSearchQuery}
                    onRunSearch={handleRunYouTubeSearch}
                    onPlayTrack={(t) => addOrPlayTrack(t, true)}
                    onAddTrack={(t) => addOrPlayTrack(t, false)}
                  />
                )}

                {activeView === "spotify" && (
                  <SpotifyImportView
                    publicUrl={spotifyUrl}
                    onPublicUrlChange={setSpotifyUrl}
                    importingPublic={importingPublic}
                    importStatus={spotifyImportStatus}
                    previewPlaylist={previewPlaylist}
                    showManualConvert={showManualConvert}
                    activeJob={activeImportJob}
                    startingConvert={startingConvert}
                    exportUploadStatus={exportUploadStatus}
                    exportPlaylists={exportPlaylists}
                    fallbackOpen={fallbackOpen}
                    onToggleFallback={setFallbackOpen}
                    onImportPublic={handleImportPublicSpotify}
                    onUploadExportFile={handleUploadExportFile}
                    onPreviewExportPlaylist={(pl) => {
                      setPreviewPlaylist(pl);
                      setShowManualConvert(true);
                    }}
                    onStartManualConvert={handleStartManualConvert}
                    onResumeJob={handleResumeJob}
                    onUpdateJobItem={handleUpdateJobItem}
                    onRetryJobItem={handleRetryJobItem}
                    onAddMatchedToQueue={handleAddMatchedToQueue}
                    onSaveMatchedToYouTube={handleSaveMatchedToYouTube}
                  />
                )}

                {activeView === "local" && (
                  <LocalLibraryView
                    tracks={localTracks}
                    currentTrackId={currentTrack?.id}
                    refreshing={refreshingLocal}
                    onRefresh={loadTracks}
                    onPlayTrack={(t) => addOrPlayTrack(t, true)}
                    onAddTrack={(t) => addOrPlayTrack(t, false)}
                  />
                )}

                {activeView === "account" && (
                  <AccountView
                    googleState={googleState}
                    saveTitle={ytSaveTitle}
                    savePrivacy={ytSavePrivacy}
                    savingPlaylist={savingPlaylist}
                    saveStatus={ytSaveStatus}
                    autoAppend={ytAutoAppend}
                    youtubeQueueCount={youtubeQueueIds.length}
                    roomId={roomId}
                    participants={participants}
                    connected={connected}
                    clockOffset={clockOffset}
                    onSaveTitleChange={setYtSaveTitle}
                    onSavePrivacyChange={setYtSavePrivacy}
                    onToggleAutoAppend={setYtAutoAppend}
                    onConnectGoogle={() => {
                      window.location.href = "/google/login";
                    }}
                    onDisconnectGoogle={async () => {
                      await fetch("/api/google/disconnect", { method: "POST" });
                      setYtSaveStatus("Disconnected YouTube account.");
                      refreshGoogleStatus();
                    }}
                    onSaveQueueToYouTube={() =>
                      saveVideosToYouTubeAccount(
                        ytSaveTitle.trim() || "EmoSync Room Playlist",
                        youtubeQueueIds,
                        setYtSaveStatus
                      )
                    }
                  />
                )}
              </div>
            )}
          </main>

          {/* Right Collaborative Queue Rail (and Mobile Drawer) */}
          <QueuePanel
            playlist={roomPlaylist}
            isPlaying={isPlaying}
            activityFeed={activityFeed}
            mobileOpen={mobileQueueOpen}
            onCloseMobile={() => setMobileQueueOpen(false)}
            onSelectTrack={handleSelectQueueItem}
            onReorderTrack={handleReorderQueueItem}
            onRemoveTrack={handleRemoveQueueItem}
            onNavigateSource={(src) => {
              setMobileQueueOpen(false);
              setActiveView(src);
            }}
          />

          {/* Mobile Bottom Navigation */}
          <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
            <button
              type="button"
              className={`mob-nav-btn ${!mobileQueueOpen && activeView === "stage" ? "is-active" : ""}`}
              onClick={() => {
                setMobileQueueOpen(false);
                setActiveView("stage");
              }}
            >
              <Disc3 size={18} />
              <span>Stage</span>
            </button>

            <button
              type="button"
              className={`mob-nav-btn ${mobileQueueOpen ? "is-active" : ""}`}
              onClick={() => setMobileQueueOpen((v) => !v)}
            >
              <ListMusic size={18} />
              <span>Queue ({queueItems.length})</span>
            </button>

            <button
              type="button"
              className={`mob-nav-btn ${!mobileQueueOpen && activeView === "youtube" ? "is-active" : ""}`}
              onClick={() => {
                setMobileQueueOpen(false);
                setActiveView("youtube");
              }}
            >
              <Search size={18} />
              <span>YouTube</span>
            </button>

            <button
              type="button"
              className={`mob-nav-btn ${!mobileQueueOpen && activeView === "spotify" ? "is-active" : ""}`}
              onClick={() => {
                setMobileQueueOpen(false);
                setActiveView("spotify");
              }}
            >
              <Sparkles size={18} />
              <span>Spotify</span>
            </button>

            <button
              type="button"
              className={`mob-nav-btn ${!mobileQueueOpen && activeView === "local" ? "is-active" : ""}`}
              onClick={() => {
                setMobileQueueOpen(false);
                setActiveView("local");
              }}
            >
              <HardDrive size={18} />
              <span>Local</span>
            </button>
          </nav>
        </div>
      )}
    </div>
  );
}

export default App;
