export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export function getProviderLabel(provider, fallbackVideoId) {
  const p = provider || (fallbackVideoId ? "youtube" : "local");
  if (p === "youtube") return "YouTube Music";
  return "Local Studio";
}

export function getHighResArtwork(track) {
  if (!track) return null;
  if (track.thumbnail) return track.thumbnail;
  if (track.videoId) return `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
  return null;
}
