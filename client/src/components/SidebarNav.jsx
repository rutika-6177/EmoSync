import {
  AudioLines,
  Compass,
  Disc3,
  HardDrive,
  ListMusic,
  Search,
  Settings2,
  Sparkles
} from "lucide-react";
import { RoomPresence } from "./RoomPresence";

const NAV_ITEMS = [
  { id: "stage", label: "Now Playing", icon: Disc3 },
  { id: "discover", label: "Browse & Discover", icon: Compass },
  { id: "youtube", label: "YouTube Search", icon: Search },
  { id: "spotify", label: "Spotify Import", icon: Sparkles },
  { id: "local", label: "Local Library", icon: HardDrive },
  { id: "account", label: "YouTube Account", icon: Settings2 }
];

export function SidebarNav({
  activeView,
  onSelectView,
  roomId,
  participants,
  participantStatus,
  connected,
  clockOffset,
  onCopyCode,
  onLeaveRoom,
  recentJoinPulse,
  queueCount,
  localCount,
  googleConnected,
  mobileQueueOpen,
  onToggleMobileQueue
}) {
  return (
    <aside className="studio-sidebar" aria-label="Primary sidebar">
      <div className="sidebar-brand">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <AudioLines size={18} strokeWidth={2.2} />
          </div>
          <div>
            <span className="brand-wordmark">EMO<span>SYNC</span></span>
            <span className="brand-sub">Studio Room</span>
          </div>
        </div>
      </div>

      <RoomPresence
        roomId={roomId}
        participants={participants}
        participantStatus={participantStatus}
        connected={connected}
        onCopyCode={onCopyCode}
        onLeaveRoom={onLeaveRoom}
        recentJoinPulse={recentJoinPulse}
      />

      <nav className="sidebar-nav" aria-label="Workspace navigation">
        <span className="section-micro-label nav-section-label">WORKSPACE</span>
        <ul className="nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`nav-link ${isActive ? "is-active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onSelectView(item.id)}
                >
                  <Icon size={16} strokeWidth={isActive ? 2.2 : 1.8} />
                  <span>{item.label}</span>
                  {item.id === "local" && localCount > 0 && (
                    <span className="nav-count mono">{localCount}</span>
                  )}
                  {item.id === "account" && googleConnected && (
                    <span className="nav-dot-ok" title="YouTube connected" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="btn-ghost btn-sm mobile-queue-shortcut"
          onClick={onToggleMobileQueue}
        >
          <ListMusic size={15} />
          <span>{mobileQueueOpen ? "Hide Queue" : `Queue (${queueCount})`}</span>
        </button>

        <div className="sync-telemetry-card">
          <div className="sync-telemetry-row">
            <span className="section-micro-label">CLOCK OFFSET</span>
            <span className="mono sync-offset-val">
              {clockOffset >= 0 ? "+" : ""}{Math.round(clockOffset)} ms
            </span>
          </div>
          <div className="sync-telemetry-row">
            <span className="section-micro-label">QUEUE</span>
            <span className="mono">{queueCount} track{queueCount === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
