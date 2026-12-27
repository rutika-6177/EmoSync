import { useEffect, useState } from "react";
import {
  Disc3,
  Maximize2,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Youtube
} from "lucide-react";
import { formatTime, getHighResArtwork, getProviderLabel } from "../lib/format";
import { ReactionBar, ReactionOverlay } from "./ReactionOverlay";

const PULSE_BARS = [0.38, 0.72, 0.52, 0.94, 0.62, 0.88, 0.46, 0.78, 0.54, 0.68, 0.42];

export function NowPlayingStage({
  mode, // "stage" | "docked"
  roomId,
  participants,
  track,
  isPlaying,
  isBuffering,
  playbackStatus,
  position,
  duration,
  volume,
  muted,
  hasQueue,
  canPrev,
  canNext,
  reactions,
  youtubeHostRef,
  audioRef,
  onPlay,
  onPause,
  onPrev,
  onNext,
  onSeekInput,
  onSeekCommit,
  onVolumeChange,
  onToggleMute,
  onReact,
  onExpandStage,
  onNavigateSource
}) {
  const [artFailed, setArtFailed] = useState(false);

  useEffect(() => {
    setArtFailed(false);
  }, [track?.id, track?.thumbnail]);

  const provider = track ? (track.provider || (track.videoId ? "youtube" : "local")) : "local";
  const isYouTube = Boolean(track && provider === "youtube");
  const artwork = !artFailed ? getHighResArtwork(track) : null;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clampedPosition = safeDuration > 0 ? Math.min(position, safeDuration) : position;
  const progressPct = safeDuration > 0 ? Math.min(100, (clampedPosition / safeDuration) * 100) : 0;
  const isDocked = mode === "docked";

  return (
    <section
      className={`now-playing-stage ${isDocked ? "is-docked" : "is-stage"} ${isPlaying ? "is-playing" : ""}`}
      aria-label="Now playing console"
    >
      {/* Hidden audio element for local playback — always mounted */}
      <audio ref={audioRef} id="player" preload="auto" />

      {!isDocked && <ReactionOverlay reactions={reactions} />}

      {!isDocked && (
        <header className="stage-header">
          <div className="stage-room-pill">
            <Radio size={13} className="accent-icon" />
            <span>ROOM</span>
            <strong className="mono">{roomId}</strong>
            <span className="pill-sep">·</span>
            <Users size={13} className="partner-icon" />
            <span>{participants}/2 {participants >= 2 ? "Synced" : "Listening"}</span>
          </div>

          <div className="stage-telemetry">
            <span
              id="nowPlayingProvider"
              className="tag-pill"
              data-provider={provider}
            >
              {isYouTube ? <Youtube size={12} /> : <Disc3 size={12} />}
              <span>{track ? getProviderLabel(provider, track.videoId) : "Standby"}</span>
            </span>

            <span id="playbackStatus" className={`status-pill ${isPlaying ? "is-active" : ""}`}>
              <span className="status-led" />
              <span>{playbackStatus}</span>
            </span>
          </div>
        </header>
      )}

      <div className={`stage-body ${isDocked ? "is-docked-body" : ""}`}>
        {/* 1. ALBUM ARTWORK (Always Visual Centerpiece) */}
        <div className="stage-artwork-hero">
          <div className={`artwork-ambient-halo ${isPlaying ? "is-active" : ""}`} aria-hidden="true" />

          <div className="studio-artwork-wrap">
            {artwork ? (
              <div
                className={`studio-artwork-frame ${isPlaying ? "is-playing-art" : ""}`}
                aria-label={track?.title ? `${track.title} artwork` : "Album artwork"}
              >
                <img
                  src={artwork}
                  alt=""
                  className="studio-artwork-img"
                  onError={() => setArtFailed(true)}
                />
              </div>
            ) : (
              <div className={`studio-vinyl-disc ${isPlaying ? "is-spinning" : ""}`}>
                <div className="vinyl-grooves" />
                <div className="vinyl-label">
                  <Disc3 size={isDocked ? 18 : 34} strokeWidth={1.6} />
                </div>
              </div>
            )}

            {!isDocked && (
              <div className="stage-pulse-meter" aria-hidden="true" title="Playback state indicator">
                {PULSE_BARS.map((height, idx) => (
                  <span
                    key={idx}
                    className={`pulse-bar ${isPlaying && !isBuffering ? "is-active" : ""}`}
                    style={{
                      "--bar-scale": height,
                      "--bar-delay": `${idx * 85}ms`
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 2. SONG INFORMATION + 3. PLAYBACK CONTROLS */}
        <div className="stage-info-and-controls">
          <div className="track-identity">
            {isDocked && (
              <span className="docked-kicker">
                <span className={`status-led ${isPlaying ? "is-on" : ""}`} />
                <span>{isPlaying ? "NOW PLAYING" : "PAUSED"} · {getProviderLabel(provider, track?.videoId)}</span>
              </span>
            )}

            <h2 id="nowPlayingTitle" className="track-title-display">
              {track ? track.title : "Select a track to begin"}
            </h2>
            <p id="nowPlayingArtist" className="track-artist-sub">
              {track
                ? track.artist || "Unknown Artist"
                : "Queue a local file, search YouTube, or import a Spotify playlist."}
            </p>

            {!isDocked && !track && (
              <div className="stage-empty-actions">
                <button
                  type="button"
                  className="btn-accent btn-sm"
                  onClick={() => onNavigateSource("youtube")}
                >
                  <Youtube size={14} />
                  <span>Search YouTube</span>
                </button>
                <button
                  type="button"
                  className="btn-surface btn-sm"
                  onClick={() => onNavigateSource("spotify")}
                >
                  <Sparkles size={14} />
                  <span>Import Spotify</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => onNavigateSource("local")}
                >
                  <Disc3 size={14} />
                  <span>Local Library</span>
                </button>
              </div>
            )}
          </div>

          {/* Precision Scrubber */}
          <div className="scrubber-block">
            <div className="scrubber-track-wrap">
              <div className="scrubber-fill" style={{ width: `${progressPct}%` }} />
              <input
                id="seekRange"
                type="range"
                className="es-range scrubber-range"
                min={0}
                max={Math.floor(safeDuration)}
                value={Math.floor(clampedPosition)}
                step={1}
                disabled={!track}
                aria-label="Seek track position"
                onChange={(e) => onSeekInput(Number(e.target.value))}
                onPointerUp={(e) => onSeekCommit(Number(e.currentTarget.value))}
                onKeyUp={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
                    onSeekCommit(Number(e.currentTarget.value));
                  }
                }}
              />
            </div>

            <div className="scrubber-times mono">
              <span>{formatTime(clampedPosition)}</span>
              <span id="timeLabel">{formatTime(clampedPosition)} / {safeDuration > 0 ? formatTime(safeDuration) : "--:--"}</span>
              <span>{safeDuration > 0 ? formatTime(safeDuration) : "--:--"}</span>
            </div>
          </div>

          {/* Transport Bar */}
          <div className="transport-row">
            <div className="transport-primary">
              <button
                id="prevBtn"
                type="button"
                className="transport-btn"
                onClick={onPrev}
                disabled={!hasQueue || !canPrev}
                title="Previous track"
                aria-label="Previous track"
              >
                <SkipBack size={18} />
              </button>

              <button
                id={isPlaying ? "pauseBtn" : "playBtn"}
                type="button"
                className="transport-btn-main"
                onClick={isPlaying ? onPause : onPlay}
                disabled={!track}
                title={isPlaying ? "Pause" : "Play"}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
              </button>

              <button
                id="nextBtn"
                type="button"
                className="transport-btn"
                onClick={onNext}
                disabled={!hasQueue || !canNext}
                title="Next track"
                aria-label="Next track"
              >
                <SkipForward size={18} />
              </button>
            </div>

            <div className="transport-secondary">
              <div className="volume-cluster">
                <button
                  type="button"
                  className="btn-icon"
                  onClick={onToggleMute}
                  title={muted || volume === 0 ? "Unmute" : "Mute"}
                  aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
                >
                  {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <input
                  type="range"
                  className="es-range volume-slider"
                  min={0}
                  max={100}
                  value={muted ? 0 : volume}
                  aria-label="Playback volume"
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                />
              </div>

              {isDocked && (
                <button
                  type="button"
                  className="btn-ghost btn-sm expand-stage-btn"
                  onClick={onExpandStage}
                  title="Expand Now Playing stage"
                >
                  <Maximize2 size={14} />
                  <span>Stage</span>
                </button>
              )}
            </div>
          </div>

          {!isDocked && (
            <div className="stage-reaction-row">
              <span className="section-micro-label">LIVE REACTION</span>
              <ReactionBar disabled={!roomId} onReact={onReact} />
            </div>
          )}
        </div>

        {/* 4. VISIBLE YOUTUBE PLAYER (Separate, unobstructed region — never overlaid or hidden) */}
        <div
          id="youtubePlayerWrap"
          className={`youtube-player-wrap ${isYouTube ? "" : "hidden"}`}
          aria-label="Official YouTube Player"
        >
          {!isDocked && isYouTube && (
            <div className="youtube-region-header">
              <div className="youtube-region-label">
                <Youtube size={14} className="yt-icon" />
                <span>Official YouTube Player</span>
              </div>
              <span className="youtube-region-note">Native controls &amp; attribution active</span>
            </div>
          )}
          <div ref={youtubeHostRef} id="youtubePlayerHost" className="youtube-player-host" />
        </div>
      </div>
    </section>
  );
}
