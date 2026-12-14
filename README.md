# EmoSync

**Two devices, one rhythm.** Collaborative music listening rooms with synced local audio, Jamendo indie tracks, YouTube Bollywood/Hindi videos, public Spotify playlist importing + YouTube conversion, and saving playlists directly to your YouTube account.

## Features
- Private 2-person listening rooms (6-character code)
- Synchronized room playlist / queue (add, reorder, remove, next/previous, auto-advance)
- Direct song adding from **Local Library**, **YouTube Search**, **YouTube URL paste**, **Jamendo Search**, and **Spotify Import**
- **Spotify → YouTube conversion**: paste a public Spotify playlist URL to import tracks experimentally via Spotify's public embed page (up to 100 tracks, no Spotify login or credentials required) or upload an official JSON/ZIP data export fallback, with deterministic YouTube matching, confidence badges, alternate selection, manual review, retry, and quota-aware pause/resume
- **Save to YouTube** via Google OAuth (`playlists.insert` & `playlistItems.insert`, defaulting to Private)
- Server-authoritative playback (`START_LEAD_MS = 600 ms`), NTP-style clock offset, and drift correction
- Live floating emoji reactions & reconnect recovery

## Installation & Run Locally
Requires **Node.js >= 20** (tested on Node 20 LTS and Node 24 LTS).
```bash
npm install
cp .env.example .env
npm start              # http://127.0.0.1:3000
```
Open `http://127.0.0.1:3000` (or `http://localhost:3000`) in two browser windows, create a room in one, and join with the 6-character code in the other.

> **Important for Google OAuth locally:** Use the same host (`127.0.0.1:3000` or `localhost:3000`) consistently so your HttpOnly session cookie matches `GOOGLE_REDIRECT_URI`.

## Environment Configuration
Configure values in your local `.env` (never commit `.env` or real credentials):
- `PORT`: server port (default `3000`)
- `CORS_ORIGIN`: optional allowed Socket.IO origin (unset = same-origin only)
- `JAMENDO_CLIENT_ID`: optional free client ID from [Jamendo Dev Portal](https://devportal.jamendo.com)
- `YOUTUBE_API_KEY`: server-only YouTube Data API v3 key for public YouTube search & URL metadata lookup
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`: Google OAuth credentials (`http://127.0.0.1:3000/google/callback`)
- `SESSION_SECRET`: optional HMAC secret for signing session cookies (an ephemeral secret is generated at startup if omitted)

## Importing a Spotify Playlist (Experimental Public Embed Importer)
1. Open the **Spotify Import** tab in EmoSync.
2. Paste a public Spotify playlist URL (`https://open.spotify.com/playlist/...` or `spotify:playlist:...`) and click **Import & Convert**.
3. EmoSync fetches the public embed page (`https://open.spotify.com/embed/playlist/{playlistId}`) server-side using Node's built-in `fetch`, parses `<script id="__NEXT_DATA__">`, and automatically starts YouTube matching. No Spotify credentials or user login are required.
4. Review any flagged or unmatched tracks, pick alternates or retry queries, click **Add Matched Songs to Room Queue**, or optionally **Save Matched Songs to YouTube**.

### Experimental Embed Limitations & Built-In Fallback
- **Up to 100 tracks, no pagination or total count**: Spotify's public embed page returns at most 100 tracks and does not expose `totalCount`, cursors, or `hasMore`. If 100 tracks are returned, EmoSync displays a possible-truncation warning because additional tracks cannot be retrieved automatically.
- **Unofficial embed dependency**: This experimental importer relies on public embed HTML structure (`__NEXT_DATA__`), which Spotify may change, rate-limit, or restrict at any time. It does not bypass authentication, CAPTCHAs, or regional blocks.
- **Built-in JSON/ZIP export fallback**: Expand **Fallback: Import complete playlist via Spotify JSON / ZIP export** inside the Spotify Import tab to drag-and-drop your official Spotify data export (`Playlist1.json` or `.zip` from [Spotify Account Data](https://support.spotify.com/in-en/article/understanding-your-data/)) for playlists with >100 tracks or private playlists. Uploads are capped at 10 MB, parsed in memory only, never saved or logged, and ignore unrelated personal files.

## Configuring YouTube Data API v3 & Google OAuth
YouTube search uses a public API key, while saving playlists to a user's YouTube account uses separate Google OAuth 2.0 credentials:
1. In the [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable **YouTube Data API v3**.
2. **For Search (`YOUTUBE_API_KEY`)**: Go to **Credentials → Create Credentials → API key**, restrict it to YouTube Data API v3, and put it in `.env`.
3. **For Saving Playlists (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`)**:
   - Configure the **OAuth consent screen** (add your Google account as a test user while in Testing mode, and include scope `https://www.googleapis.com/auth/youtube`).
   - Create an **OAuth 2.0 Client ID** (**Web application**) with authorized redirect URI `http://127.0.0.1:3000/google/callback`.
   - Copy Client ID, Client Secret, and Redirect URI into `.env`.

## Adding Local Music (Automatic Scanning)
1. Open `public/audio/`.
2. Copy `.mp3`, `.m4a`, `.aac`, `.wav`, `.ogg`, or `.opus` files into it.
3. Use the filename format `Artist - Song Title.mp3` (otherwise artist defaults to `"Local Library"`).
4. Refresh EmoSync and select the track from **Local Library**.

## Quota & Embedded YouTube Limitations
- **Daily YouTube search quota**: Default YouTube Data API quota is 10,000 units/day (`search.list` costs 100 units/call, ~100 searches/day). EmoSync caches repeated queries for 15 minutes, runs conversions sequentially, and pauses/resumes conversion jobs if quota is exhausted.
- **Embed restrictions & Brave Shields**: Owner-disabled videos (`101`/`150`) cannot play in an iframe; Brave Shields or privacy extensions may block embeds or `youtube.com/iframe_api`.
- **Autoplay**: Browsers may require a click on Play or the YouTube player before unmuted playback starts remotely.

## Running Tests & Checks
`npm test` uses `node --experimental-websocket --test` so the Socket.IO WebSocket client integration tests run identically on Node 20 and Node 22/24+.
```bash
npm test
for file in server.js lib/*.js public/*.js test/*.js; do node --check "$file"; done
npm audit --omit=dev
```
