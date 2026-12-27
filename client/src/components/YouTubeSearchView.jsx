import { Link2, Play, Plus, Search, Youtube } from "lucide-react";
import { formatTime } from "../lib/format";

const SUGGESTED_QUERIES = [
  "Arijit Singh",
  "Kesariya",
  "90s Bollywood",
  "Pritam Lo-fi",
  "Coke Studio"
];

export function YouTubeSearchView({
  ytUrlInput,
  ytUrlBusy,
  ytUrlStatus,
  onYtUrlInputChange,
  onYtUrlAction,
  searchQuery,
  searching,
  searchStatus,
  searchResults,
  onSearchQueryChange,
  onRunSearch,
  onPlayTrack,
  onAddTrack
}) {
  return (
    <div id="panelYoutube" className="view-container">
      <header className="view-header">
        <div>
          <span className="section-micro-label">YOUTUBE DISCOVERY</span>
          <h1>YouTube Music Search</h1>
          <p className="view-subtitle">
            Search embeddable tracks with cached quota-friendly lookups, or paste any direct YouTube video link.
          </p>
        </div>
      </header>

      {/* Direct Video URL / ID */}
      <section className="surface-panel" id="ytUrlControl">
        <div className="panel-title-row">
          <Link2 size={16} className="accent-icon" />
          <h3>Direct Video URL or ID</h3>
        </div>
        <div className="inline-form-row">
          <input
            id="ytUrlInput"
            type="text"
            className="es-input"
            placeholder="https://www.youtube.com/watch?v=... or 11-character ID"
            autoComplete="off"
            value={ytUrlInput}
            onChange={(e) => onYtUrlInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onYtUrlAction(true);
            }}
          />
          <button
            id="ytUrlPlayBtn"
            type="button"
            className="btn-accent"
            disabled={ytUrlBusy}
            onClick={() => onYtUrlAction(true)}
          >
            <Play size={14} fill="currentColor" />
            <span>Play Now</span>
          </button>
          <button
            id="ytUrlAddBtn"
            type="button"
            className="btn-surface"
            disabled={ytUrlBusy}
            onClick={() => onYtUrlAction(false)}
          >
            <Plus size={14} />
            <span>Add to Queue</span>
          </button>
        </div>
        {ytUrlStatus && (
          <p id="ytUrlStatus" className="status-caption" role="status">
            {ytUrlStatus}
          </p>
        )}
      </section>

      {/* Search Bar & Suggestions */}
      <section className="surface-panel" id="ytSearchControl">
        <div className="panel-title-row">
          <Youtube size={16} className="yt-icon" />
          <h3>Search Bollywood, Hindi &amp; Global Music</h3>
        </div>

        <form
          className="inline-form-row"
          onSubmit={(e) => {
            e.preventDefault();
            onRunSearch(searchQuery);
          }}
        >
          <div className="search-input-wrap">
            <Search size={15} className="search-input-icon" />
            <input
              id="ytSearchInput"
              type="search"
              className="es-input search-input-padded"
              placeholder="e.g. Arijit Singh, Kesariya, 90s Bollywood..."
              maxLength={60}
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
            />
          </div>
          <button
            id="ytSearchBtn"
            type="submit"
            className="btn-accent"
            disabled={searching}
          >
            <Search size={14} />
            <span>{searching ? "Searching..." : "Search"}</span>
          </button>
        </form>

        <div className="chip-row" aria-label="Suggested searches">
          {SUGGESTED_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              className="filter-chip"
              onClick={() => {
                onSearchQueryChange(q);
                onRunSearch(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>

        {searchStatus && (
          <p id="ytSearchStatus" className="status-caption" role="status">
            {searchStatus}
          </p>
        )}

        {/* Skeleton Loading */}
        {searching && (
          <div className="yt-results-grid" aria-label="Loading search results">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="yt-result-card is-skeleton">
                <div className="skeleton-line yt-skeleton-thumb" />
                <div className="yt-result-body">
                  <div className="skeleton-line" style={{ height: 14, width: "84%" }} />
                  <div className="skeleton-line" style={{ height: 12, width: "52%" }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Results Grid */}
        {!searching && searchResults.length > 0 && (
          <ul id="ytSearchResults" className="yt-results-grid">
            {searchResults.map((track) => (
              <li key={track.id || track.videoId} className="yt-result-card">
                <div className="yt-thumb-frame">
                  {track.thumbnail ? (
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      className="yt-card-thumb"
                      loading="lazy"
                    />
                  ) : (
                    <div className="yt-card-thumb-fallback">
                      <Youtube size={24} />
                    </div>
                  )}
                  {Number.isFinite(track.duration) && track.duration > 0 && (
                    <span className="yt-duration-badge mono">
                      {formatTime(track.duration)}
                    </span>
                  )}
                </div>

                <div className="yt-result-body">
                  <strong className="yt-result-title" title={track.title}>
                    {track.title}
                  </strong>
                  <span className="yt-result-artist">{track.artist}</span>
                </div>

                <div className="yt-result-actions">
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
                    <span>Queue</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!searching && searchResults.length === 0 && !searchStatus && (
          <div className="empty-inline-hint">
            Enter an artist, song, or movie soundtrack above to browse embeddable YouTube tracks.
          </div>
        )}
      </section>
    </div>
  );
}
