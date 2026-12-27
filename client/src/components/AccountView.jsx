import { CheckCircle2, ExternalLink, Link2, LogOut, Radio, Save, ShieldCheck, Youtube } from "lucide-react";

export function AccountView({
  googleState,
  saveTitle,
  savePrivacy,
  savingPlaylist,
  saveStatus,
  autoAppend,
  youtubeQueueCount,
  roomId,
  participants,
  connected,
  clockOffset,
  onSaveTitleChange,
  onSavePrivacyChange,
  onToggleAutoAppend,
  onConnectGoogle,
  onDisconnectGoogle,
  onSaveQueueToYouTube
}) {
  return (
    <div className="view-container">
      <header className="view-header">
        <div>
          <span className="section-micro-label">GOOGLE OAUTH &amp; ROOM DIAGNOSTICS</span>
          <h1>YouTube Account &amp; Sync</h1>
          <p className="view-subtitle">
            Connect your Google account to save your collaborative room queue or imported Spotify matches straight to a YouTube playlist.
          </p>
        </div>
      </header>

      {/* Google OAuth & Save Playlist Card */}
      <section id="ytAccountBox" className="surface-panel">
        <div className="account-header-row">
          <div className="panel-title-group">
            <Youtube size={18} className="yt-icon" />
            <div>
              <h3>YouTube Account Connection</h3>
              <p id="googleStatusText" className="status-caption">
                {!googleState.configured
                  ? "YouTube Account: Not configured (add GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI in .env)"
                  : googleState.connected
                    ? `YouTube Account: ${googleState.user?.channelTitle || "Connected"}`
                    : "YouTube Account: Not connected"}
              </p>
            </div>
          </div>

          <div className="account-btn-group">
            {googleState.configured && !googleState.connected && (
              <button
                id="connectGoogleBtn"
                type="button"
                className="btn-accent btn-sm"
                onClick={onConnectGoogle}
              >
                <Link2 size={14} />
                <span>Connect YouTube</span>
              </button>
            )}
            {googleState.configured && googleState.connected && (
              <button
                id="disconnectGoogleBtn"
                type="button"
                className="btn-danger-ghost btn-sm"
                onClick={onDisconnectGoogle}
              >
                <LogOut size={14} />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        </div>

        {googleState.configured && googleState.connected && (
          <div id="ytSaveForm" className="yt-save-panel">
            <div className="save-form-grid">
              <div>
                <label htmlFor="ytSaveTitle" className="field-label">Playlist Title</label>
                <input
                  id="ytSaveTitle"
                  type="text"
                  className="es-input"
                  placeholder="EmoSync Room Playlist"
                  maxLength={120}
                  value={saveTitle}
                  onChange={(e) => onSaveTitleChange(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="ytSavePrivacy" className="field-label">Visibility</label>
                <select
                  id="ytSavePrivacy"
                  className="es-select"
                  value={savePrivacy}
                  onChange={(e) => onSavePrivacyChange(e.target.value)}
                >
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                  <option value="public">Public</option>
                </select>
              </div>
            </div>

            <div className="save-form-actions">
              <button
                id="saveQueueToYtBtn"
                type="button"
                className="btn-accent"
                disabled={savingPlaylist}
                onClick={onSaveQueueToYouTube}
              >
                <Save size={15} />
                <span>
                  {savingPlaylist
                    ? "Saving to YouTube..."
                    : `Confirm & Save Queue (${youtubeQueueCount} YT track${youtubeQueueCount === 1 ? "" : "s"})`}
                </span>
              </button>
            </div>

            {saveStatus && (
              <p id="ytSaveStatus" className="status-caption" role="status">
                {saveStatus}
              </p>
            )}

            {googleState.savedPlaylist && (
              <div className="saved-playlist-card">
                <label id="ytAutoAppendWrap" className="auto-append-row">
                  <input
                    id="ytAutoAppendCheck"
                    type="checkbox"
                    checked={autoAppend}
                    onChange={(e) => onToggleAutoAppend(e.target.checked)}
                  />
                  <span>
                    Also append newly added YouTube songs to{" "}
                    <strong id="ytSavedPlaylistName">{googleState.savedPlaylist.title}</strong>
                  </span>
                </label>

                <p id="ytSavedPlaylistLinkWrap" className="saved-link-row">
                  <CheckCircle2 size={14} className="ok-icon" />
                  <span>Saved playlist:</span>
                  <a
                    id="ytSavedPlaylistLink"
                    href={googleState.savedPlaylist.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="attr-link"
                  >
                    {googleState.savedPlaylist.title} ({googleState.savedPlaylist.privacyStatus})
                    <ExternalLink size={12} />
                  </a>
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Room Sync & Telemetry */}
      <section className="surface-panel">
        <div className="panel-title-row">
          <Radio size={16} className="accent-icon" />
          <h3>Session Sync Diagnostics</h3>
        </div>

        <div className="diag-grid">
          <div className="diag-cell">
            <span className="section-micro-label">SOCKET STATUS</span>
            <strong>{connected ? "Connected (Live)" : "Reconnecting..."}</strong>
          </div>
          <div className="diag-cell">
            <span className="section-micro-label">ROOM CODE</span>
            <strong className="mono">{roomId || "------"}</strong>
          </div>
          <div className="diag-cell">
            <span className="section-micro-label">LISTENERS</span>
            <strong>{participants} / 2 Active</strong>
          </div>
          <div className="diag-cell">
            <span className="section-micro-label">CLOCK OFFSET</span>
            <strong className="mono">{clockOffset >= 0 ? "+" : ""}{Math.round(clockOffset)} ms</strong>
          </div>
        </div>

        <div className="disclosure-note">
          <ShieldCheck size={14} />
          <span>
            Synchronization uses 6-sample NTP-style RTT clock estimation, a 600 ms server lead window, and 2-second drift checks (150 ms local / 500 ms YouTube tolerance).
          </span>
        </div>
      </section>
    </div>
  );
}
