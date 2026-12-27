import { ArrowRight, Disc3, HardDrive, Link2, Play, Plus, Search, Sparkles, Youtube } from "lucide-react";
import SpotlightCard from "../reactbits/SpotlightCard";

export function DiscoverView({
  localTracks,
  currentTrackId,
  ytUrlInput,
  ytUrlBusy,
  ytUrlStatus,
  onYtUrlInputChange,
  onYtUrlAction,
  onNavigate,
  onPlayTrack,
  onAddTrack
}) {
  return (
    <div className="view-container">
      <header className="view-header">
        <div>
          <span className="section-micro-label">BROWSE &amp; DISCOVER</span>
          <h1>Curate your shared session</h1>
          <p className="view-subtitle">
            Jump into YouTube search, convert a Spotify playlist, or spin tracks directly from your local studio folder.
          </p>
        </div>
      </header>

      {/* Quick YouTube URL bar */}
      <div className="surface-panel quick-link-panel">
        <div className="panel-title-row">
          <Link2 size={16} className="accent-icon" />
          <h3>Quick Play via YouTube Link</h3>
        </div>
        <div className="inline-form-row">
          <input
            type="text"
            className="es-input"
            placeholder="Paste any YouTube watch URL, youtu.be link, or 11-char ID..."
            value={ytUrlInput}
            onChange={(e) => onYtUrlInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onYtUrlAction(true);
            }}
            aria-label="Quick YouTube video URL"
          />
          <button
            type="button"
            className="btn-accent"
            disabled={ytUrlBusy}
            onClick={() => onYtUrlAction(true)}
          >
            <Play size={14} fill="currentColor" />
            <span>Play Now</span>
          </button>
          <button
            type="button"
            className="btn-surface"
            disabled={ytUrlBusy}
            onClick={() => onYtUrlAction(false)}
          >
            <Plus size={14} />
            <span>Queue</span>
          </button>
        </div>
        {ytUrlStatus && <p className="status-caption">{ytUrlStatus}</p>}
      </div>

      {/* Three Feature Source Hubs */}
      <div className="discover-hub-grid">
        <SpotlightCard
          className="discover-hub-card"
          spotlightColor="#E29A48"
          intensity={0.12}
          spotlightSize={240}
          shape="beam"
          borderGlow={0.65}
          grain={0.03}
        >
          <div className="hub-card-body">
            <div className="hub-icon-badge is-yt">
              <Youtube size={18} />
            </div>
            <h3>YouTube Music Search</h3>
            <p>
              Search embeddable music videos, Bollywood, Indie &amp; live performances with duration metadata and instant room sync.
            </p>
            <button
              type="button"
              className="btn-surface btn-sm hub-cta"
              onClick={() => onNavigate("youtube")}
            >
              <span>Open Search</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="discover-hub-card"
          spotlightColor="#47C48B"
          intensity={0.12}
          spotlightSize={240}
          shape="beam"
          borderGlow={0.65}
          grain={0.03}
        >
          <div className="hub-card-body">
            <div className="hub-icon-badge is-sp">
              <Sparkles size={18} />
            </div>
            <h3>Spotify Playlist Import</h3>
            <p>
              Paste a public Spotify playlist link or upload an official JSON/ZIP export to match tracks onto YouTube automatically.
            </p>
            <button
              type="button"
              className="btn-surface btn-sm hub-cta"
              onClick={() => onNavigate("spotify")}
            >
              <span>Import Playlist</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="discover-hub-card"
          spotlightColor="#5FA8FF"
          intensity={0.12}
          spotlightSize={240}
          shape="beam"
          borderGlow={0.65}
          grain={0.03}
        >
          <div className="hub-card-body">
            <div className="hub-icon-badge is-local">
              <HardDrive size={18} />
            </div>
            <h3>Local Studio Library</h3>
            <p>
              Automatically scanned audio files from <code className="inline-code">public/audio/</code> ({localTracks.length} ready).
            </p>
            <button
              type="button"
              className="btn-surface btn-sm hub-cta"
              onClick={() => onNavigate("local")}
            >
              <span>Browse Local ({localTracks.length})</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </SpotlightCard>
      </div>

      {/* Featured Local Tracks */}
      {localTracks.length > 0 && (
        <section className="surface-panel">
          <div className="panel-title-row spread">
            <div className="panel-title-group">
              <Disc3 size={16} className="accent-icon" />
              <h3>Ready in Local Library</h3>
            </div>
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => onNavigate("local")}
            >
              View All
            </button>
          </div>

          <ul className="track-row-list">
            {localTracks.slice(0, 5).map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              return (
                <li key={track.id} className={`track-row-item ${isCurrent ? "is-active" : ""}`}>
                  <span className="track-row-num mono">{String(idx + 1).padStart(2, "0")}</span>
                  <div className="track-row-art">
                    <Disc3 size={16} />
                  </div>
                  <div className="track-row-meta">
                    <strong>{track.title}</strong>
                    <span>{track.artist}</span>
                  </div>
                  <span className="tag-pill" data-provider="local">LOCAL</span>
                  <div className="track-row-actions">
                    <button
                      type="button"
                      className="btn-accent btn-sm"
                      onClick={() => onPlayTrack(track)}
                    >
                      <Play size={13} fill="currentColor" />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      className="btn-surface btn-sm"
                      onClick={() => onAddTrack(track)}
                    >
                      <Plus size={13} />
                      <span>Queue</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
