import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Disc3,
  GripVertical,
  ListMusic,
  Play,
  Plus,
  Trash2,
  Volume2,
  X
} from "lucide-react";
import { formatTime, getHighResArtwork } from "../lib/format";

export function QueuePanel({
  playlist,
  isPlaying,
  activityFeed,
  mobileOpen,
  onCloseMobile,
  onSelectTrack,
  onReorderTrack,
  onRemoveTrack,
  onNavigateSource
}) {
  const [dragIndex, setDragIndex] = useState(null);
  const [dropTargetIndex, setDropTargetIndex] = useState(null);

  const items = playlist?.items || [];
  const currentIndex = playlist?.currentIndex ?? -1;

  function handleDragStart(e, idx) {
    setDragIndex(idx);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(idx));
  }

  function handleDragOver(e, idx) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropTargetIndex !== idx) setDropTargetIndex(idx);
  }

  function handleDrop(e, idx) {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== idx) {
      onReorderTrack(dragIndex, idx);
    }
    setDragIndex(null);
    setDropTargetIndex(null);
  }

  function handleDragEnd() {
    setDragIndex(null);
    setDropTargetIndex(null);
  }

  return (
    <aside
      className={`studio-queue ${mobileOpen ? "is-mobile-open" : ""}`}
      aria-label="Collaborative room queue"
    >
      <div className="queue-panel-header">
        <div className="queue-title-group">
          <div className="queue-heading-row">
            <ListMusic size={16} className="accent-icon" />
            <h2>Room Queue</h2>
            <span id="queueCount" className="queue-badge mono">{items.length}</span>
          </div>
          <p id="queueSummary" className="queue-subtitle">
            {items.length === 1 ? "1 track synced" : `${items.length} tracks synced`}
          </p>
        </div>

        <div className="queue-header-actions">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => onNavigateSource("youtube")}
            title="Add music to queue"
          >
            <Plus size={14} />
            <span>Add</span>
          </button>

          {mobileOpen && (
            <button
              type="button"
              className="btn-icon mobile-queue-close"
              onClick={onCloseMobile}
              aria-label="Close queue"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="queue-scroll-body">
        {items.length === 0 ? (
          <div id="queueEmpty" className="queue-empty-state">
            <div className="empty-disc-icon">
              <Disc3 size={28} strokeWidth={1.5} />
            </div>
            <h3>Queue is silent</h3>
            <p>Add tracks from YouTube Search, Spotify Import, or your Local Library. Both listeners see updates instantly.</p>
            <div className="empty-quick-btns">
              <button
                type="button"
                className="btn-accent btn-sm"
                onClick={() => onNavigateSource("youtube")}
              >
                YouTube Search
              </button>
              <button
                type="button"
                className="btn-surface btn-sm"
                onClick={() => onNavigateSource("spotify")}
              >
                Spotify Import
              </button>
            </div>
          </div>
        ) : (
          <ul id="queueList" className="queue-list">
            {items.map((item, idx) => {
              const isCurrent = idx === currentIndex;
              const isDragging = idx === dragIndex;
              const isDropTarget = idx === dropTargetIndex && dragIndex !== idx;
              const art = getHighResArtwork(item);
              const provider = item.provider || (item.videoId ? "youtube" : "local");

              return (
                <li
                  key={item.queueItemId || `${item.id}-${idx}`}
                  draggable
                  onDragStart={(e) => handleDragStart(e, idx)}
                  onDragOver={(e) => handleDragOver(e, idx)}
                  onDrop={(e) => handleDrop(e, idx)}
                  onDragEnd={handleDragEnd}
                  className={[
                    "queue-item",
                    isCurrent ? "is-active" : "",
                    isDragging ? "is-dragging" : "",
                    isDropTarget ? "is-drop-target" : ""
                  ].filter(Boolean).join(" ")}
                >
                  <span className="queue-drag-handle" aria-hidden="true" title="Drag to reorder">
                    <GripVertical size={13} />
                  </span>

                  <button
                    type="button"
                    className="queue-thumb-btn"
                    onClick={() => onSelectTrack(item.queueItemId)}
                    title={isCurrent ? "Currently selected" : `Play ${item.title}`}
                    aria-label={`Play ${item.title}`}
                  >
                    {art ? (
                      <img src={art} alt="" className="queue-thumb-img" loading="lazy" />
                    ) : (
                      <span className="queue-thumb-fallback">
                        <Disc3 size={15} />
                      </span>
                    )}
                    <span className="queue-index-overlay mono">
                      {isCurrent && isPlaying ? <Volume2 size={13} /> : isCurrent ? <Play size={12} fill="currentColor" /> : idx + 1}
                    </span>
                  </button>

                  <div
                    className="queue-item-meta"
                    onClick={() => onSelectTrack(item.queueItemId)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectTrack(item.queueItemId);
                      }
                    }}
                  >
                    <div className="queue-item-title-row">
                      <strong className="queue-item-title">{item.title}</strong>
                      {isCurrent && (
                        <span className="now-tag">{isPlaying ? "LIVE" : "CUED"}</span>
                      )}
                    </div>
                    <div className="queue-item-sub">
                      <span className="queue-item-artist">{item.artist || "Unknown Artist"}</span>
                      <span className="queue-dot">·</span>
                      <span className="mono queue-provider-mini">{provider === "youtube" ? "YT" : "LOCAL"}</span>
                      {Number.isFinite(item.duration) && item.duration > 0 && (
                        <>
                          <span className="queue-dot">·</span>
                          <span className="mono">{formatTime(item.duration)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="queue-item-actions">
                    <button
                      type="button"
                      className="btn-icon-xs"
                      disabled={idx === 0}
                      onClick={() => onReorderTrack(idx, idx - 1)}
                      title="Move up"
                      aria-label={`Move ${item.title} up`}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon-xs"
                      disabled={idx === items.length - 1}
                      onClick={() => onReorderTrack(idx, idx + 1)}
                      title="Move down"
                      aria-label={`Move ${item.title} down`}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon-xs is-danger"
                      onClick={() => onRemoveTrack(item.queueItemId)}
                      title="Remove from queue"
                      aria-label={`Remove ${item.title} from queue`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Live Room Activity Feed */}
      <div className="room-activity-box">
        <div className="activity-header">
          <span className="section-micro-label">ROOM ACTIVITY</span>
          <span className="activity-live-dot" />
        </div>
        {activityFeed.length === 0 ? (
          <p className="activity-empty">Session events will appear here.</p>
        ) : (
          <ul className="activity-list">
            {activityFeed.slice(0, 4).map((evt) => (
              <li key={evt.id} className="activity-row">
                <span className={`activity-pip tone-${evt.tone || "neutral"}`} />
                <span className="activity-text">{evt.text}</span>
                <span className="activity-time mono">{evt.time}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
