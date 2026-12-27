import { useMemo, useState } from "react";
import { Disc3, FolderOpen, HardDrive, Play, Plus, RefreshCw, Search } from "lucide-react";

export function LocalLibraryView({
  tracks,
  currentTrackId,
  refreshing,
  onRefresh,
  onPlayTrack,
  onAddTrack
}) {
  const [filter, setFilter] = useState("");

  const filteredTracks = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        (t.title || "").toLowerCase().includes(q) ||
        (t.artist || "").toLowerCase().includes(q)
    );
  }, [tracks, filter]);

  return (
    <div id="panelLocal" className="view-container">
      <header className="view-header">
        <div>
          <span className="section-micro-label">AUTOMATIC FILESYSTEM SCAN</span>
          <h1>Local Studio Library</h1>
          <p className="view-subtitle">
            Audio files placed in <code className="inline-code">public/audio/</code> are discovered automatically—no manual JSON editing required.
          </p>
        </div>
        <button
          type="button"
          className="btn-surface btn-sm"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={14} className={refreshing ? "spin-icon" : ""} />
          <span>{refreshing ? "Scanning..." : "Rescan Folder"}</span>
        </button>
      </header>

      <section className="surface-panel">
        <div className="local-toolbar">
          <div className="search-input-wrap">
            <Search size={15} className="search-input-icon" />
            <input
              type="search"
              className="es-input search-input-padded"
              placeholder="Filter local tracks by title or artist..."
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter local tracks"
            />
          </div>
          <span className="mono local-count-label">
            {filteredTracks.length} / {tracks.length} tracks
          </span>
        </div>

        {tracks.length === 0 ? (
          <div className="local-empty-state">
            <div className="empty-disc-icon">
              <FolderOpen size={28} strokeWidth={1.5} />
            </div>
            <h3>No local audio files found</h3>
            <p>Drop your MP3, M4A, AAC, WAV, OGG, or OPUS files into <code className="inline-code">public/audio/</code> and click Rescan Folder.</p>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="empty-inline-hint">
            No tracks match &ldquo;{filter}&rdquo;.
          </div>
        ) : (
          <ul className="track-row-list">
            {filteredTracks.map((track, idx) => {
              const isCurrent = track.id === currentTrackId;
              return (
                <li key={track.id} className={`track-row-item ${isCurrent ? "is-active" : ""}`}>
                  <span className="track-row-num mono">{String(idx + 1).padStart(2, "0")}</span>
                  <div className={`track-row-art ${isCurrent ? "is-accent" : ""}`}>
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
                      <span>Play Now</span>
                    </button>
                    <button
                      type="button"
                      className="btn-surface btn-sm"
                      onClick={() => onAddTrack(track)}
                    >
                      <Plus size={13} />
                      <span>Add to Queue</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <details className="surface-panel fallback-details" open={tracks.length === 0}>
        <summary className="fallback-summary">
          <div className="panel-title-group">
            <HardDrive size={16} className="accent-icon" />
            <span>How to add local music files</span>
          </div>
        </summary>
        <div className="fallback-body">
          <ol className="guide-steps">
            <li>Open the <code className="inline-code">public/audio/</code> folder in your project directory.</li>
            <li>Copy <code className="inline-code">MP3</code>, <code className="inline-code">M4A</code>, <code className="inline-code">AAC</code>, <code className="inline-code">WAV</code>, <code className="inline-code">OGG</code>, or <code className="inline-code">OPUS</code> files into it.</li>
            <li>Name files as <code className="inline-code">Artist - Song Title.mp3</code> for automatic metadata extraction.</li>
            <li>Click <strong>Rescan Folder</strong> above—no need to edit <code className="inline-code">playlist.json</code>.</li>
          </ol>
        </div>
      </details>
    </div>
  );
}
