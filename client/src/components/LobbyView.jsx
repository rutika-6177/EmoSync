import { useState } from "react";
import { ArrowRight, AudioLines, Radio, Sparkles, Users } from "lucide-react";
import BlurText from "../reactbits/BlurText";
import SpotlightCard from "../reactbits/SpotlightCard";
import Magnet from "../reactbits/Magnet";

export function LobbyView({ statusMessage, connected, onCreateRoom, onJoinRoom }) {
  const [roomCode, setRoomCode] = useState("");

  function handleJoinSubmit(e) {
    e.preventDefault();
    onJoinRoom(roomCode);
  }

  return (
    <div className="lobby-shell">
      <header className="lobby-topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <AudioLines size={18} strokeWidth={2.2} />
          </div>
          <div>
            <span className="brand-wordmark">EMO<span>SYNC</span></span>
            <span className="brand-sub">Shared Listening Instrument</span>
          </div>
        </div>

        <div className={`telemetry-pill ${connected ? "is-live" : "is-wait"}`} role="status">
          <span className="telemetry-dot" />
          <span>{statusMessage}</span>
        </div>
      </header>

      <section className="lobby-hero">
        <div className="hero-eyebrow">
          <Radio size={13} />
          <span>Synchronized Two-Listener Audio Stage</span>
        </div>

        <div className="hero-title" role="heading" aria-level={1}>
          <BlurText
            text="Your music. Your people. One shared pulse."
            delay={45}
            animateBy="words"
            direction="top"
            blur={8}
            distance={18}
            stepDuration={0.3}
            trigger="load"
            className="hero-blur-line"
          />
        </div>

        <p className="hero-copy">
          Create an intimate two-person listening room in obsidian silence. Queue local lossless
          audio, Bollywood &amp; Indian YouTube Music tracks, or import Spotify playlists—timed to the
          millisecond across both devices.
        </p>
      </section>

      <section className="lobby-cards" aria-label="Room connection options">
        <SpotlightCard
          className="lobby-card"
          spotlightColor="#E29A48"
          intensity={0.14}
          spotlightSize={280}
          shape="beam"
          borderGlow={0.75}
          grain={0.04}
        >
          <div className="lobby-card-inner">
            <div className="card-kicker">
              <Sparkles size={14} />
              <span>Host Session</span>
            </div>
            <h2>Create a Room</h2>
            <p>
              Spin up a private six-character listening room with synchronized queue, reactions,
              and YouTube or local playback.
            </p>
            <div className="lobby-card-footer">
              <Magnet padding={36} magnetStrength={4}>
                <button
                  id="createRoomBtn"
                  type="button"
                  className="btn-accent lobby-btn"
                  onClick={onCreateRoom}
                >
                  <span>Create Room</span>
                  <ArrowRight size={16} />
                </button>
              </Magnet>
            </div>
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="lobby-card"
          spotlightColor="#5FA8FF"
          intensity={0.14}
          spotlightSize={280}
          shape="beam"
          borderGlow={0.75}
          grain={0.04}
        >
          <form className="lobby-card-inner" onSubmit={handleJoinSubmit}>
            <div className="card-kicker partner-kicker">
              <Users size={14} />
              <span>Join Partner</span>
            </div>
            <h2>Join a Room</h2>
            <p>
              Already have a six-character invite code? Enter it below to lock clocks with your
              listening partner.
            </p>
            <div className="join-input-row">
              <input
                id="roomCodeInput"
                type="text"
                className="es-input es-input-mono"
                placeholder="6-CHAR CODE"
                maxLength={6}
                autoComplete="off"
                aria-label="Room code"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              />
              <Magnet padding={28} magnetStrength={4}>
                <button id="joinRoomBtn" type="submit" className="btn-surface">
                  <span>Join</span>
                  <ArrowRight size={16} />
                </button>
              </Magnet>
            </div>
          </form>
        </SpotlightCard>
      </section>

      <footer className="lobby-specs" aria-label="Technical sync architecture">
        <div className="spec-item">
          <span className="spec-label">CLOCK DISCIPLINE</span>
          <strong>NTP-style RTT Offset</strong>
        </div>
        <div className="spec-item">
          <span className="spec-label">START LEAD WINDOW</span>
          <strong className="mono">600 ms Server Stamp</strong>
        </div>
        <div className="spec-item">
          <span className="spec-label">AUDIO SOURCES</span>
          <strong>YouTube · Local · Spotify Import</strong>
        </div>
        <div className="spec-item">
          <span className="spec-label">CAPACITY</span>
          <strong>2 Listeners / Private Code</strong>
        </div>
      </footer>
    </div>
  );
}
