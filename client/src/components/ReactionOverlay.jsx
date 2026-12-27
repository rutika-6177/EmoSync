const EMOJIS = ["❤️", "😂", "😮", "🔥", "😢", "🎉"];

export function ReactionBar({ disabled, onReact }) {
  return (
    <div id="reactionBar" className="reaction-bar" role="group" aria-label="Send live emoji reaction">
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          className="reaction-pill"
          data-emoji={emoji}
          disabled={disabled}
          onClick={() => onReact(emoji)}
          aria-label={`React with ${emoji}`}
        >
          <span>{emoji}</span>
        </button>
      ))}
    </div>
  );
}

export function ReactionOverlay({ reactions }) {
  return (
    <div id="reactionLayer" className="reaction-layer" aria-hidden="true">
      {reactions.map((item) => (
        <span
          key={item.id}
          className={`floating-reaction ${item.fromFriend ? "from-friend" : ""}`}
          style={{ left: `${item.left}%` }}
        >
          {item.emoji}
        </span>
      ))}
    </div>
  );
}
