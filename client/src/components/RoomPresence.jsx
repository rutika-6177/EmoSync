import { useState } from "react";
import { Check, Copy, Headphones, LogOut, Radio, UserCheck, UserPlus } from "lucide-react";

export function RoomPresence({
  roomId,
  participants,
  participantStatus,
  connected,
  onCopyCode,
  onLeaveRoom,
  recentJoinPulse
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const ok = await onCopyCode(roomId);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  const friendConnected = participants >= 2;

  return (
    <div className={`room-presence-panel ${recentJoinPulse ? "pulse-join" : ""}`}>
      <div className="room-code-card">
        <div className="room-code-header">
          <span className="section-micro-label">ROOM CODE</span>
          <span className={`sync-chip ${connected ? "online" : "offline"}`}>
            <Radio size={11} />
            {connected ? "LIVE SYNC" : "RECONNECTING"}
          </span>
        </div>

        <div className="room-code-row">
          <span id="roomCodeDisplay" className="room-code-value mono">{roomId}</span>
          <button
            type="button"
            className="btn-icon copy-code-btn"
            onClick={handleCopy}
            title="Copy room code"
            aria-label="Copy room code"
          >
            {copied ? <Check size={15} className="ok-icon" /> : <Copy size={15} />}
          </button>
        </div>
        <p className="room-copy-hint">{copied ? "Copied to clipboard" : "Share this code with 1 friend"}</p>
      </div>

      <div className="listeners-strip" aria-label="Room listeners">
        <div className="listener-slot is-active you">
          <div className="listener-avatar">
            <Headphones size={15} />
          </div>
          <div className="listener-meta">
            <strong>You</strong>
            <span>Host / Local</span>
          </div>
          <span className="presence-dot" />
        </div>

        <div className={`listener-slot ${friendConnected ? "is-active partner" : "is-waiting"}`}>
          <div className="listener-avatar">
            {friendConnected ? <UserCheck size={15} /> : <UserPlus size={15} />}
          </div>
          <div className="listener-meta">
            <strong>Partner</strong>
            <span>{friendConnected ? "Synced in room" : "Waiting (1/2)"}</span>
          </div>
          <span className="presence-dot" />
        </div>
      </div>

      <p id="participantStatus" className="participant-caption" role="status">
        {participantStatus}
      </p>

      <button
        id="leaveRoomBtn"
        type="button"
        className="btn-danger-ghost btn-sm leave-room-btn"
        onClick={onLeaveRoom}
      >
        <LogOut size={14} />
        <span>Leave Room</span>
      </button>
    </div>
  );
}
