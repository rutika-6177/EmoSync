const crypto = require("crypto");

const COOKIE_NAME = "emosync_sid";
const STATE_TTL_MS = 10 * 60_000;
const SESSION_TTL_MS = 24 * 60 * 60_000;

function createSessionStore(secretInput) {
    const secret = secretInput || crypto.randomBytes(32).toString("hex");
    const sessions = new Map();

    function sign(sid) {
        const sig = crypto.createHmac("sha256", secret).update(sid).digest("base64url");
        return `${sid}.${sig}`;
    }

    function verify(cookieVal) {
        if (typeof cookieVal !== "string") return null;
        const dot = cookieVal.indexOf(".");
        if (dot <= 0) return null;
        const sid = cookieVal.slice(0, dot);
        const sig = cookieVal.slice(dot + 1);
        if (!/^[a-f0-9]{32}$/.test(sid) || !sig) return null;

        const expected = crypto.createHmac("sha256", secret).update(sid).digest("base64url");
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
        return sid;
    }

    function parseCookies(header) {
        const out = Object.create(null);
        if (typeof header !== "string" || !header) return out;
        for (const part of header.split(";")) {
            const idx = part.indexOf("=");
            if (idx <= 0) continue;
            const k = part.slice(0, idx).trim();
            const v = part.slice(idx + 1).trim();
            try {
                out[k] = decodeURIComponent(v);
            } catch {
                out[k] = v;
            }
        }
        return out;
    }

    function pruneExpired(now = Date.now()) {
        if (sessions.size <= 500) return;
        for (const [id, sess] of sessions) {
            if (now - sess.lastSeenAt > SESSION_TTL_MS) {
                sessions.delete(id);
            }
        }
    }

    function getOrCreateSession(req, res) {
        const now = Date.now();
        pruneExpired(now);

        const cookies = parseCookies(req.headers.cookie);
        let sid = verify(cookies[COOKIE_NAME]);
        let session = sid ? sessions.get(sid) : null;

        if (!session) {
            sid = crypto.randomBytes(16).toString("hex");
            session = {
                id: sid,
                createdAt: now,
                lastSeenAt: now,
                spotifyExport: null,
                google: null,
                savedYouTubePlaylist: null,
                oauthStates: new Map()
            };
            sessions.set(sid, session);
            if (res && typeof res.append === "function") {
                const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
                const attrs = [
                    `${COOKIE_NAME}=${encodeURIComponent(sign(sid))}`,
                    "HttpOnly",
                    "SameSite=Lax",
                    "Path=/"
                ];
                if (isHttps) attrs.push("Secure");
                res.append("Set-Cookie", attrs.join("; "));
            }
        } else {
            session.lastSeenAt = now;
        }

        return session;
    }

    function createOAuthState(session, provider, now = Date.now()) {
        for (const [key, entry] of session.oauthStates) {
            if (now - entry.createdAt > STATE_TTL_MS) {
                session.oauthStates.delete(key);
            }
        }
        const state = crypto.randomBytes(24).toString("base64url");
        session.oauthStates.set(state, { provider, createdAt: now });
        return state;
    }

    function consumeOAuthState(session, provider, state, now = Date.now()) {
        if (!session || typeof state !== "string" || !state) return false;
        const entry = session.oauthStates.get(state);
        if (!entry) return false;
        session.oauthStates.delete(state);
        if (entry.provider !== provider) return false;
        return now - entry.createdAt <= STATE_TTL_MS;
    }

    return {
        COOKIE_NAME,
        getOrCreateSession,
        createOAuthState,
        consumeOAuthState,
        _sessions: sessions
    };
}

module.exports = { createSessionStore };
