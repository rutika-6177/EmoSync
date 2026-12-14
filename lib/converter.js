const crypto = require("crypto");
const { clip, isValidYouTubeVideoId } = require("./tracks");

const NEGATIVE_KEYWORDS = [
    "cover", "karaoke", "instrumental", "reaction", "8d audio",
    "slowed", "reverb", "sped up", "ringtone", "1 hour", "mashup",
    "whatsapp status", "dj remix", "lofi", "tutorial", "piano"
];

const POSITIVE_HINTS = [
    "official", "audio", "lyrical", "lyrics", "video song",
    "t-series", "sony music", "zee music", "yrf", "saregama", "tips", "vevo", "- topic"
];

function normalizeText(str) {
    if (typeof str !== "string") return "";
    return str
        .toLowerCase()
        .replace(/[\[\(][^\]\)]*[\]\)]/g, " ")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function tokenize(str) {
    const norm = normalizeText(str);
    return norm ? norm.split(" ").filter((w) => w.length >= 2) : [];
}

/**
 * Generates a deterministic YouTube search query from a Spotify track.
 */
function buildYouTubeQuery(track) {
    const rawTitle = typeof track?.title === "string" ? track.title : "";
    const cleanTitle = rawTitle
        .replace(/\s*\((?:feat\.|ft\.|with|from|remaster|bonus|deluxe|version)[^\)]*\)/gi, "")
        .replace(/\s*-\s*(?:from\s+["“].*["”]|remaster(?:ed)?(?:\s+\d{4})?|single\s+version|radio\s+edit).*$/gi, "")
        .replace(/\s+/g, " ")
        .trim() || rawTitle.trim();

    const artist = (track?.primaryArtist || track?.artists || "").split(",")[0].trim();
    return clip(`${cleanTitle} ${artist}`.trim(), 60);
}

/**
 * Scores how closely a YouTube candidate matches a Spotify track (0..100).
 */
function scoreYouTubeCandidate(spotifyTrack, candidate) {
    const spTitleNorm = normalizeText(spotifyTrack.title);
    const spTitleTokens = tokenize(spotifyTrack.title);
    const spArtistTokens = tokenize(spotifyTrack.primaryArtist || spotifyTrack.artists);

    const ytTitleRaw = (candidate.title || "").toLowerCase();
    const ytChannelRaw = (candidate.artist || "").toLowerCase();
    const ytCombinedNorm = normalizeText(`${candidate.title || ""} ${candidate.artist || ""}`);
    const ytTitleNorm = normalizeText(candidate.title || "");

    let score = 0;
    const reasons = [];

    // Title token overlap (up to 50)
    if (spTitleTokens.length > 0) {
        const matchedTitleTokens = spTitleTokens.filter((t) => ytTitleNorm.includes(t));
        const ratio = matchedTitleTokens.length / spTitleTokens.length;
        score += Math.round(ratio * 50);
        if (spTitleNorm && ytTitleNorm.includes(spTitleNorm)) {
            score += 15;
            reasons.push("exact title");
        } else if (ratio >= 0.7) {
            reasons.push("strong title match");
        }
    }

    // Artist overlap across title or channel (up to 25)
    if (spArtistTokens.length > 0) {
        const matchedArtist = spArtistTokens.filter((t) => ytCombinedNorm.includes(t));
        const ratio = matchedArtist.length / spArtistTokens.length;
        score += Math.round(ratio * 25);
        if (ratio >= 0.5) reasons.push("artist match");
    }

    // Official/audio/label hints (+8 max)
    if (POSITIVE_HINTS.some((hint) => ytTitleRaw.includes(hint) || ytChannelRaw.includes(hint))) {
        score += 8;
        reasons.push("official/music channel");
    }

    // Penalize mismatches unless the Spotify title itself asks for them
    for (const bad of NEGATIVE_KEYWORDS) {
        if (ytTitleRaw.includes(bad) && !spTitleNorm.includes(bad)) {
            score -= 25;
            reasons.push(`penalized (${bad})`);
            break;
        }
    }
    if (ytTitleRaw.includes(" live") && !spTitleNorm.includes("live")) {
        score -= 15;
        reasons.push("live version");
    }

    // Duration comparison when both durations are known
    if (Number.isFinite(spotifyTrack.durationSec) && Number.isFinite(candidate.duration) && candidate.duration > 0) {
        const diff = Math.abs(spotifyTrack.durationSec - candidate.duration);
        if (diff <= 5) {
            score += 15;
            reasons.push("duration exact");
        } else if (diff <= 15) {
            score += 8;
            reasons.push("duration close");
        } else if (diff > 60) {
            score -= 25;
            reasons.push(`duration mismatch (${diff}s)`);
        }
    }

    return {
        score: Math.max(0, Math.min(100, score)),
        reasons
    };
}

/**
 * Ranks YouTube search results for a Spotify track and picks match status.
 */
function pickBestCandidate(spotifyTrack, candidates, usedVideoIds = new Set(), options = {}) {
    const allowReuse = Boolean(options.allowDuplicateVideo);
    const scored = (candidates || [])
        .filter((c) => c && isValidYouTubeVideoId(c.videoId))
        .map((c) => {
            const { score, reasons } = scoreYouTubeCandidate(spotifyTrack, c);
            return { candidate: c, score, reasons };
        })
        .sort((a, b) => b.score - a.score);

    const nonDupes = allowReuse ? scored : scored.filter((item) => !usedVideoIds.has(item.candidate.videoId));
    const chosen = nonDupes[0] || scored[0] || null;
    const alternates = scored.slice(0, 5).map((item) => ({
        ...item.candidate,
        score: item.score
    }));

    if (!chosen || chosen.score < 35) {
        return {
            status: "unmatched",
            confidence: "none",
            score: chosen ? chosen.score : 0,
            selected: null,
            alternates,
            reason: chosen ? "No reliable YouTube match found" : "No embeddable YouTube results"
        };
    }

    const isDuplicate = !allowReuse && usedVideoIds.has(chosen.candidate.videoId);
    const hasDurationMismatch = chosen.reasons.some((r) => r.startsWith("duration mismatch"));
    const isHighConfidence = chosen.score >= 60 && !isDuplicate && !hasDurationMismatch;

    return {
        status: isHighConfidence ? "matched" : "review",
        confidence: isHighConfidence ? "high" : (chosen.score >= 45 ? "medium" : "low"),
        score: chosen.score,
        selected: chosen.candidate,
        alternates,
        reason: isDuplicate
            ? "Video already used earlier in playlist; review alternate"
            : chosen.reasons.join(", ") || "Partial match"
    };
}

function summarizeJob(job) {
    let matched = 0;
    let review = 0;
    let unmatched = 0;
    let skipped = 0;
    let processed = 0;

    for (const item of job.items) {
        if (item.status !== "pending" && item.status !== "quota_paused") processed += 1;
        if (item.status === "matched") matched += 1;
        else if (item.status === "review") review += 1;
        else if (item.status === "unmatched") unmatched += 1;
        else if (item.status === "skipped") skipped += 1;
    }

    return {
        jobId: job.id,
        playlist: job.playlist,
        status: job.status,
        error: job.error || null,
        total: job.items.length,
        processed,
        matched,
        review,
        unmatched,
        skipped,
        items: job.items
    };
}

/**
 * Creates a bounded, sequential, quota-aware Spotify-to-YouTube conversion manager.
 */
function createConversionManager({ searchYouTubeFn, youtubeCache }) {
    const jobs = new Map();

    async function matchSingleItem(item, apiKey, usedVideoIds, usedSpotifyUris, customQuery) {
        if (!item.source.playable) {
            item.status = "skipped";
            item.reason = item.source.skipReason || "Skipped";
            return;
        }

        const query = clip(customQuery || buildYouTubeQuery(item.source), 60).trim();
        item.query = query;
        if (!query) {
            item.status = "unmatched";
            item.reason = "Empty search query";
            return;
        }

        const { data: candidates } = await youtubeCache.getOrFetch(
            `conv:${query}`,
            () => searchYouTubeFn(query, apiKey)
        );
        const isIntentionalDuplicate = Boolean(
            item.source.spotifyUri && usedSpotifyUris.has(item.source.spotifyUri)
        );
        const decision = pickBestCandidate(item.source, candidates, usedVideoIds, {
            allowDuplicateVideo: isIntentionalDuplicate
        });

        item.status = decision.status;
        item.confidence = decision.confidence;
        item.score = decision.score;
        item.selected = decision.selected;
        item.alternates = decision.alternates;
        item.reason = decision.reason;

        if (decision.selected && decision.status === "matched") {
            usedVideoIds.add(decision.selected.videoId);
            if (item.source.spotifyUri) usedSpotifyUris.add(item.source.spotifyUri);
        }
    }

    async function runWorker(job, apiKey) {
        job.status = "running";
        job.error = null;

        const usedVideoIds = new Set();
        const usedSpotifyUris = new Set();
        for (const existing of job.items) {
            if (existing.status === "matched" && existing.selected?.videoId) {
                usedVideoIds.add(existing.selected.videoId);
                if (existing.source?.spotifyUri) usedSpotifyUris.add(existing.source.spotifyUri);
            }
        }

        for (const item of job.items) {
            if (item.status !== "pending" && item.status !== "quota_paused") continue;
            try {
                await matchSingleItem(item, apiKey, usedVideoIds, usedSpotifyUris);
            } catch (err) {
                if (err.isQuotaExhausted || err.statusCode === 429) {
                    job.status = "paused_quota";
                    job.error = err.message;
                    for (const rem of job.items) {
                        if (rem.status === "pending") rem.status = "quota_paused";
                    }
                    return;
                }
                item.status = "unmatched";
                item.reason = err.message || "Search failed";
            }
        }

        job.status = "completed";
    }

    function startJob({ sessionId, playlist, tracks, apiKey, waitForCompletion = false }) {
        if (jobs.size > 100) {
            jobs.delete(jobs.keys().next().value);
        }
        const id = crypto.randomBytes(8).toString("hex");
        const job = {
            id,
            sessionId,
            playlist,
            status: "running",
            error: null,
            createdAt: Date.now(),
            items: (tracks || []).map((t, index) => ({
                index,
                source: t,
                query: t.playable ? buildYouTubeQuery(t) : "",
                status: t.playable ? "pending" : "skipped",
                confidence: "none",
                score: 0,
                selected: null,
                alternates: [],
                reason: t.playable ? "" : (t.skipReason || "Skipped")
            }))
        };
        jobs.set(id, job);

        const promise = runWorker(job, apiKey);
        job._promise = promise;
        return waitForCompletion ? promise.then(() => summarizeJob(job)) : summarizeJob(job);
    }

    function getJob(jobId, sessionId) {
        const job = jobs.get(jobId);
        if (!job || (sessionId && job.sessionId !== sessionId)) return null;
        return summarizeJob(job);
    }

    async function resumeJob(jobId, sessionId, apiKey, waitForCompletion = false) {
        const job = jobs.get(jobId);
        if (!job || (sessionId && job.sessionId !== sessionId)) return null;
        if (job.status === "running") {
            return waitForCompletion ? job._promise.then(() => summarizeJob(job)) : summarizeJob(job);
        }
        for (const item of job.items) {
            if (item.status === "quota_paused") item.status = "pending";
        }
        const promise = runWorker(job, apiKey);
        job._promise = promise;
        return waitForCompletion ? promise.then(() => summarizeJob(job)) : summarizeJob(job);
    }

    async function retryItem(jobId, sessionId, itemIndex, apiKey, customQuery) {
        const job = jobs.get(jobId);
        if (!job || (sessionId && job.sessionId !== sessionId)) return null;
        const item = job.items[itemIndex];
        if (!item) return null;

        const usedVideoIds = new Set();
        const usedSpotifyUris = new Set();
        for (const other of job.items) {
            if (other.index !== itemIndex && other.status === "matched" && other.selected?.videoId) {
                usedVideoIds.add(other.selected.videoId);
                if (other.source?.spotifyUri) usedSpotifyUris.add(other.source.spotifyUri);
            }
        }

        await matchSingleItem(item, apiKey, usedVideoIds, usedSpotifyUris, customQuery);
        return summarizeJob(job);
    }

    function updateItemSelection(jobId, sessionId, itemIndex, action, videoId) {
        const job = jobs.get(jobId);
        if (!job || (sessionId && job.sessionId !== sessionId)) return null;
        const item = job.items[itemIndex];
        if (!item) return null;

        if (action === "skip") {
            item.status = "skipped";
            item.selected = null;
            item.reason = "Excluded by user";
            return summarizeJob(job);
        }

        if (action === "approve" && item.selected) {
            item.status = "matched";
            item.confidence = "manual";
            item.reason = "Confirmed by user";
            return summarizeJob(job);
        }

        if (action === "select" && isValidYouTubeVideoId(videoId)) {
            const alt = item.alternates.find((a) => a.videoId === videoId);
            if (!alt) return null;
            item.selected = alt;
            item.status = "matched";
            item.confidence = "manual";
            item.reason = "Selected by user";
            return summarizeJob(job);
        }

        return null;
    }

    return {
        startJob,
        getJob,
        resumeJob,
        retryItem,
        updateItemSelection
    };
}

module.exports = {
    normalizeText,
    buildYouTubeQuery,
    scoreYouTubeCandidate,
    pickBestCandidate,
    createConversionManager
};
