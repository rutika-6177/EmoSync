import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ExternalLink,
  FileArchive,
  Info,
  ListPlus,
  Play,
  RefreshCw,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import { formatTime } from "../lib/format";

const FILTER_OPTIONS = [
  { id: "all", label: "All" },
  { id: "matched", label: "Matched" },
  { id: "review", label: "Needs Review" },
  { id: "unmatched", label: "Unmatched" }
];

export function SpotifyImportView({
  publicUrl,
  onPublicUrlChange,
  importingPublic,
  importStatus,
  previewPlaylist,
  showManualConvert,
  activeJob,
  startingConvert,
  exportUploadStatus,
  exportPlaylists,
  fallbackOpen,
  onToggleFallback,
  onImportPublic,
  onUploadExportFile,
  onPreviewExportPlaylist,
  onStartManualConvert,
  onResumeJob,
  onUpdateJobItem,
  onRetryJobItem,
  onAddMatchedToQueue,
  onSaveMatchedToYouTube
}) {
  const [filterMode, setFilterMode] = useState("all");
  const [dragOver, setDragOver] = useState(false);
  const [retryDrafts, setRetryDrafts] = useState({});
  const fileInputRef = useRef(null);

  const filteredItems = useMemo(() => {
    const items = activeJob?.items || [];
    if (filterMode === "all") return items;
    return items.filter((item) => item.status === filterMode);
  }, [activeJob, filterMode]);

  const progressPct = activeJob && activeJob.total > 0
    ? Math.round((activeJob.processed / activeJob.total) * 100)
    : 0;

  return (
    <div id="panelSpotify" className="view-container">
      <header className="view-header">
        <div>
          <span className="section-micro-label">SPOTIFY TO YOUTUBE BRIDGE</span>
          <h1>Spotify Playlist Import</h1>
          <p className="view-subtitle">
            Paste a public Spotify playlist URL to retrieve tracks, match them onto YouTube, review edge cases, and sync into your listening room.
          </p>
        </div>
      </header>

      {/* Workflow Stepper */}
      <div className="workflow-steps" aria-label="Spotify import workflow">
        <div className={`wf-step ${publicUrl || previewPlaylist ? "is-done" : "is-current"}`}>
          <span className="wf-num mono">01</span>
          <span>Paste Playlist Link</span>
        </div>
        <div className={`wf-step ${previewPlaylist ? "is-done" : ""}`}>
          <span className="wf-num mono">02</span>
          <span>Auto-Match YouTube</span>
        </div>
        <div className={`wf-step ${activeJob ? "is-current" : ""}`}>
          <span className="wf-num mono">03</span>
          <span>Review &amp; Refine</span>
        </div>
        <div className={`wf-step ${activeJob?.matched > 0 ? "is-done" : ""}`}>
          <span className="wf-num mono">04</span>
          <span>Add to Room Queue</span>
        </div>
      </div>

      {/* Primary Public Embed Importer */}
      <section className="surface-panel spotify-import-panel">
        <div className="panel-title-row">
          <Sparkles size={16} className="sp-icon" />
          <h3>Public Spotify Playlist URL</h3>
        </div>

        <form
          className="inline-form-row"
          onSubmit={(e) => {
            e.preventDefault();
            onImportPublic();
          }}
        >
          <input
            id="spotifyPublicUrlInput"
            type="text"
            className="es-input"
            placeholder="https://open.spotify.com/playlist/..."
            autoComplete="off"
            value={publicUrl}
            onChange={(e) => onPublicUrlChange(e.target.value)}
          />
          <button
            id="importPublicPlaylistBtn"
            type="submit"
            className="btn-accent"
            disabled={importingPublic}
          >
            <Sparkles size={14} />
            <span>{importingPublic ? "Importing..." : "Import & Convert"}</span>
          </button>
        </form>

        {importStatus && (
          <p id="spotifyImportStatus" className="status-caption" role="status">
            {importStatus}
          </p>
        )}

        <div className="disclosure-note">
          <Info size={14} />
          <span>
            <strong>Experimental public embed mode:</strong> Reads up to 100 tracks from Spotify&apos;s public embed page without login. Larger playlists may be truncated; use the official JSON/ZIP export fallback below for full libraries.
          </span>
        </div>
      </section>

      {/* Playlist Preview */}
      {previewPlaylist && (
        <section id="spotifyPreviewBox" className="surface-panel">
          <div className="spotify-preview-head">
            <div className="spotify-preview-identity">
              {previewPlaylist.coverArt && (
                <img
                  src={previewPlaylist.coverArt}
                  alt={previewPlaylist.name}
                  className="spotify-cover-art"
                />
              )}
              <div>
                <span className="section-micro-label">RETRIEVED PLAYLIST</span>
                <h3 id="spotifySelectedName">{previewPlaylist.name}</h3>
                <p id="spotifyPreviewStatus" className="status-caption">
                  {previewPlaylist.completenessNote ||
                    `${previewPlaylist.totalTracks ?? previewPlaylist.tracks?.length ?? 0} total tracks · ${previewPlaylist.playableCount ?? previewPlaylist.tracks?.length ?? 0} convertible`}
                </p>
              </div>
            </div>

            <div className="spotify-preview-actions">
              {previewPlaylist.sourceUrl && (
                <a
                  id="spotifySelectedLink"
                  href={previewPlaylist.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost btn-sm"
                >
                  <span>Open in Spotify</span>
                  <ExternalLink size={13} />
                </a>
              )}
              {showManualConvert && (
                <button
                  id="startConvertBtn"
                  type="button"
                  className="btn-accent btn-sm"
                  disabled={startingConvert}
                  onClick={onStartManualConvert}
                >
                  <Play size={13} fill="currentColor" />
                  <span>{startingConvert ? "Starting..." : "Convert to YouTube"}</span>
                </button>
              )}
            </div>
          </div>

          {previewPlaylist.possiblyTruncated && (
            <div id="spotifyTruncationWarning" className="warning-banner" role="alert">
              <AlertTriangle size={16} />
              <span>
                <strong>100-track embed limit reached:</strong> Additional tracks beyond 100 cannot be retrieved automatically via public embed. Use the JSON/ZIP export fallback below for complete playlists.
              </span>
            </div>
          )}

          {previewPlaylist.tracks?.length > 0 && (
            <details className="preview-tracks-collapse" open={!activeJob}>
              <summary>
                <span>Preview retrieved tracks ({previewPlaylist.tracks.length})</span>
                <ChevronDown size={14} />
              </summary>
              <ul id="spotifyPreviewTracks" className="spotify-preview-list">
                {previewPlaylist.tracks.slice(0, 100).map((t, idx) => {
                  const isEmbedShape = t.name !== undefined;
                  const pos = isEmbedShape
                    ? (Number.isInteger(t.position) ? t.position + 1 : idx + 1)
                    : t.index + 1;
                  const title = isEmbedShape ? t.name : t.title;
                  const artist = isEmbedShape
                    ? (Array.isArray(t.artists) && t.artists.length ? t.artists.join(", ") : "Unknown artist")
                    : (t.playable ? t.artists : `[${t.skipReason}]`);
                  const dur = isEmbedShape && Number.isFinite(t.duration) ? formatTime(t.duration) : null;

                  return (
                    <li key={`${pos}-${title}-${idx}`} className="preview-track-row">
                      <span className="mono preview-pos">{String(pos).padStart(2, "0")}</span>
                      <span className="preview-track-title">{title}</span>
                      <span className="preview-track-artist">{artist}</span>
                      {dur && <span className="mono preview-track-dur">{dur}</span>}
                    </li>
                  );
                })}
                {previewPlaylist.tracks.length > 100 && (
                  <li className="preview-track-more">
                    ...and {previewPlaylist.tracks.length - 100} more tracks
                  </li>
                )}
              </ul>
            </details>
          )}
        </section>
      )}

      {/* Conversion Progress & Review */}
      {activeJob && (
        <section id="importProgressBox" className="surface-panel">
          <div className="panel-title-row spread">
            <div>
              <span className="section-micro-label">YOUTUBE MATCHING ENGINE</span>
              <h3>Conversion &amp; Match Review</h3>
            </div>

            {activeJob.status === "paused_quota" && (
              <button
                id="resumeConvertBtn"
                type="button"
                className="btn-accent btn-sm"
                onClick={onResumeJob}
              >
                <RefreshCw size={13} />
                <span>Resume Import</span>
              </button>
            )}
          </div>

          <div className="conversion-stats-grid" id="importStats">
            <div className="stat-box">
              <span>Total</span>
              <strong id="statTotal" className="mono">{activeJob.total}</strong>
            </div>
            <div className="stat-box is-ok">
              <span>Matched</span>
              <strong id="statMatched" className="mono">{activeJob.matched}</strong>
            </div>
            <div className="stat-box is-warn">
              <span>Review</span>
              <strong id="statReview" className="mono">{activeJob.review}</strong>
            </div>
            <div className="stat-box is-danger">
              <span>Unmatched</span>
              <strong id="statUnmatched" className="mono">{activeJob.unmatched}</strong>
            </div>
          </div>

          <div className="progress-bar-track" aria-label="Conversion progress">
            <div
              id="importProgressBar"
              className="progress-bar-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <p id="importStatusText" className="status-caption" role="status">
            {activeJob.status === "running"
              ? `Matching ${activeJob.processed} of ${activeJob.total} tracks (${progressPct}%)...`
              : activeJob.status === "paused_quota"
                ? activeJob.error || "Daily YouTube quota reached. Progress saved — resume once quota resets."
                : activeJob.warning
                  ? activeJob.warning
                  : `Done: ${activeJob.matched} matched, ${activeJob.review} need review, ${activeJob.unmatched} unmatched.`}
          </p>

          {activeJob.items?.length > 0 && (
            <>
              <div className="review-toolbar">
                <div className="chip-row">
                  {FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`filter-chip ${filterMode === opt.id ? "is-active" : ""}`}
                      onClick={() => setFilterMode(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {activeJob.matched > 0 && (
                  <div id="importFinalizeActions" className="finalize-btn-group">
                    <button
                      id="addMatchedToQueueBtn"
                      type="button"
                      className="btn-accent btn-sm"
                      onClick={onAddMatchedToQueue}
                    >
                      <ListPlus size={14} />
                      <span>Add Matched ({activeJob.matched}) to Queue</span>
                    </button>
                    <button
                      id="saveMatchedToYtBtn"
                      type="button"
                      className="btn-surface btn-sm"
                      onClick={onSaveMatchedToYouTube}
                    >
                      <span>Save Matched to YouTube</span>
                    </button>
                  </div>
                )}
              </div>

              <ul id="importReviewList" className="import-review-list">
                {filteredItems.map((item) => {
                  const retryValue = retryDrafts[item.index] ?? item.query ?? "";
                  return (
                    <li key={`${item.index}-${item.source.title}`} className="review-card">
                      <div className="review-card-top">
                        <div className="review-source">
                          <span className="mono review-num">{String(item.index + 1).padStart(2, "0")}</span>
                          <div>
                            <strong>{item.source.title}</strong>
                            <span className="review-source-artist">
                              {item.source.artists || item.source.skipReason || ""}
                            </span>
                          </div>
                          {item.source.spotifyUrl && (
                            <a
                              href={item.source.spotifyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="attr-link"
                              title="Open track on Spotify"
                            >
                              <ExternalLink size={12} />
                            </a>
                          )}
                        </div>

                        <span className={`match-badge status-${item.status}`}>
                          {item.status === "review" ? "Needs Review" : item.status.replace("_", " ")}
                        </span>
                      </div>

                      {item.selected ? (
                        <div className="review-match-row">
                          {item.selected.thumbnail && (
                            <img
                              src={item.selected.thumbnail}
                              alt=""
                              className="review-yt-thumb"
                              loading="lazy"
                            />
                          )}
                          <div className="review-yt-meta">
                            <strong>{item.selected.title}</strong>
                            <span>
                              {item.selected.artist}
                              {item.selected.duration ? ` · ${formatTime(item.selected.duration)}` : ""}
                              {" · "}
                              <span className="mono">confidence {item.score}%</span>
                            </span>
                          </div>
                        </div>
                      ) : item.reason ? (
                        <p className="review-reason">{item.reason}</p>
                      ) : null}

                      {item.status !== "skipped" && item.status !== "pending" && (
                        <div className="review-controls">
                          {item.alternates && item.alternates.length > 0 && (
                            <select
                              className="es-select review-alt-select"
                              aria-label="Choose alternate YouTube video"
                              value={item.selected?.videoId || ""}
                              onChange={(e) => onUpdateJobItem(activeJob.jobId, item.index, "select", e.target.value)}
                            >
                              {item.alternates.map((alt) => (
                                <option key={alt.videoId} value={alt.videoId}>
                                  {alt.title} ({alt.artist}, {alt.score}%)
                                </option>
                              ))}
                            </select>
                          )}

                          {item.status === "review" && item.selected && (
                            <button
                              type="button"
                              className="btn-accent btn-sm"
                              onClick={() => onUpdateJobItem(activeJob.jobId, item.index, "approve")}
                            >
                              <Check size={13} />
                              <span>Confirm</span>
                            </button>
                          )}

                          {(item.status === "unmatched" || item.status === "review") && (
                            <div className="retry-inline-group">
                              <input
                                type="text"
                                className="es-input retry-input"
                                placeholder="Custom search query"
                                value={retryValue}
                                onChange={(e) =>
                                  setRetryDrafts((prev) => ({ ...prev, [item.index]: e.target.value }))
                                }
                              />
                              <button
                                type="button"
                                className="btn-surface btn-sm"
                                onClick={() => onRetryJobItem(activeJob.jobId, item.index, retryValue)}
                              >
                                <RefreshCw size={12} />
                                <span>Retry</span>
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => onUpdateJobItem(activeJob.jobId, item.index, "skip")}
                            title="Exclude track"
                          >
                            <X size={13} />
                            <span>Exclude</span>
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>
      )}

      {/* Secondary Fallback: Official Spotify JSON / ZIP Export */}
      <details
        id="spotifyFallbackDetails"
        className="surface-panel fallback-details"
        open={fallbackOpen}
        onToggle={(e) => onToggleFallback(e.currentTarget.open)}
      >
        <summary className="fallback-summary">
          <div className="panel-title-group">
            <FileArchive size={16} className="muted-icon" />
            <span>Fallback: Import complete playlist via Spotify JSON / ZIP export</span>
          </div>
          <ChevronDown size={16} />
        </summary>

        <div className="fallback-body">
          <p className="status-caption">
            For playlists over 100 tracks or private playlists, export your account data via{" "}
            <a
              href="https://support.spotify.com/in-en/article/understanding-your-data/"
              target="_blank"
              rel="noopener noreferrer"
              className="attr-link"
            >
              Spotify Account Data instructions
            </a>{" "}
            and drop your <code className="inline-code">.json</code> or <code className="inline-code">.zip</code> file below (parsed in memory only, max 10 MB).
          </p>

          <div
            id="exportDropZone"
            className={`drop-zone ${dragOver ? "is-drag-over" : ""}`}
            tabIndex={0}
            role="button"
            aria-label="Upload Spotify JSON or ZIP export"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) onUploadExportFile(file);
            }}
          >
            <Upload size={22} className="accent-icon" />
            <p>
              <strong>Drag &amp; drop</strong> your Spotify <code className="inline-code">.json</code> or{" "}
              <code className="inline-code">.zip</code> export here, or click to browse
            </p>
            <input
              ref={fileInputRef}
              id="exportFileInput"
              type="file"
              accept=".json,.zip,application/json,application/zip"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadExportFile(file);
                e.target.value = "";
              }}
            />
          </div>

          {exportUploadStatus && (
            <p id="exportUploadStatus" className="status-caption" role="status">
              {exportUploadStatus}
            </p>
          )}

          {exportPlaylists.length > 0 && (
            <div id="spotifyExportArea" className="export-playlist-area">
              <div className="panel-title-row spread">
                <strong>Playlists in Export</strong>
                <span id="spotifyPlaylistsStatus" className="mono muted-text">
                  {exportPlaylists.length} playlist(s)
                </span>
              </div>
              <ul id="spotifyPlaylistList" className="track-row-list">
                {exportPlaylists.map((pl) => (
                  <li key={`${pl.index}-${pl.name}`} className="track-row-item">
                    <div className="track-row-meta">
                      <strong>{pl.name}</strong>
                      <span>{pl.playableCount} convertible / {pl.trackCount} total tracks</span>
                    </div>
                    <button
                      type="button"
                      className="btn-accent btn-sm"
                      onClick={() => onPreviewExportPlaylist(pl)}
                    >
                      Preview
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
