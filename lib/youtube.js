const { clip, isValidYouTubeVideoId, isYouTubeThumbnailUrl } = require("./tracks");

const HTML_ENTITIES = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": "\"",
    "&#39;": "'",
    "&#x27;": "'"
};

function decodeHtmlEntities(str) {
    if (typeof str !== "string") return "";
    return str.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (m) => HTML_ENTITIES[m] || m);
}

/**
 * Parses YouTube ISO 8601 duration strings (e.g. PT3M45S) into whole seconds.
 */
function parseIso8601Duration(iso) {
    if (typeof iso !== "string") return null;
    const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso.trim());
    if (!match) return null;
    const hours = Number(match[1] || 0);
    const minutes = Number(match[2] || 0);
    const seconds = Number(match[3] || 0);
    const total = hours * 3600 + minutes * 60 + seconds;
    return total > 0 ? total : null;
}

async function safeYouTubeFetch(url, fetchImpl) {
    let response;
    try {
        response = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
    } catch (netErr) {
        // Never forward raw runtime/network errors that might embed request URLs/keys.
        const err = new Error("YouTube search network error or timeout.");
        err.statusCode = 502;
        err.reason = netErr?.name === "TimeoutError" ? "TIMEOUT" : "NETWORK_ERROR";
        throw err;
    }

    if (!response.ok) {
        let reason = "";
        try {
            const errJson = await response.json();
            reason = errJson?.error?.errors?.[0]?.reason || "";
        } catch {
            // ignore non-JSON error bodies
        }

        const isQuota = reason === "quotaExceeded" || reason === "dailyLimitExceeded";
        const err = new Error(
            isQuota
                ? "YouTube search quota reached for today. Try local tracks or Jamendo search."
                : "YouTube search is temporarily unavailable. Try again."
        );
        err.statusCode = isQuota ? 429 : 502;
        err.reason = reason || `HTTP_${response.status}`;
        err.isQuotaExhausted = isQuota;
        throw err;
    }

    return response.json();
}

/**
 * Batch-fetches video snippet, duration, and embeddable status via videos.list (1 quota unit per 50 IDs).
 */
async function fetchYouTubeVideoDetails(videoIds, apiKey, fetchImpl = global.fetch) {
    const cleanIds = [...new Set((videoIds || []).filter(isValidYouTubeVideoId))].slice(0, 50);
    if (!cleanIds.length) return new Map();

    const url = new URL("https://www.googleapis.com/youtube/v3/videos");
    url.search = new URLSearchParams({
        part: "snippet,contentDetails,status",
        id: cleanIds.join(","),
        key: apiKey
    });

    const json = await safeYouTubeFetch(url, fetchImpl);
    const map = new Map();
    for (const item of Array.isArray(json?.items) ? json.items : []) {
        if (!isValidYouTubeVideoId(item?.id)) continue;
        const snippet = item.snippet || {};
        const thumbUrl = snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || "";
        const entry = {
            id: `yt-${item.id}`,
            provider: "youtube",
            videoId: item.id,
            title: clip(decodeHtmlEntities(snippet.title), 100) || "YouTube Video",
            artist: clip(decodeHtmlEntities(snippet.channelTitle), 100) || "YouTube",
            duration: parseIso8601Duration(item.contentDetails?.duration),
            embeddable: item.status?.embeddable !== false
        };
        if (isYouTubeThumbnailUrl(thumbUrl)) entry.thumbnail = thumbUrl;
        map.set(item.id, entry);
    }
    return map;
}

/**
 * Queries YouTube Data API v3 for embeddable Bollywood/Indian music videos and maps safe fields.
 */
async function searchYouTubeVideos(query, apiKey, fetchImpl = global.fetch, options = {}) {
    const url = new URL("https://www.googleapis.com/youtube/v3/search");
    url.search = new URLSearchParams({
        part: "snippet",
        q: query,
        type: "video",
        videoEmbeddable: "true",
        regionCode: options.regionCode || "IN",
        relevanceLanguage: options.relevanceLanguage || "hi",
        maxResults: String(options.maxResults || 10),
        key: apiKey
    });

    const json = await safeYouTubeFetch(url, fetchImpl);
    const items = Array.isArray(json?.items) ? json.items : [];
    const results = [];

    for (const item of items) {
        const videoId = item?.id?.videoId;
        if (!isValidYouTubeVideoId(videoId)) continue;

        const snippet = item.snippet || {};
        const thumbUrl = snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || "";
        const entry = {
            id: `yt-${videoId}`,
            provider: "youtube",
            videoId,
            title: clip(decodeHtmlEntities(snippet.title), 100) || "YouTube Video",
            artist: clip(decodeHtmlEntities(snippet.channelTitle), 100) || "YouTube"
        };
        if (isYouTubeThumbnailUrl(thumbUrl)) {
            entry.thumbnail = thumbUrl;
        }
        results.push(entry);
    }

    if (options.includeDurations && results.length) {
        try {
            const details = await fetchYouTubeVideoDetails(results.map((r) => r.videoId), apiKey, fetchImpl);
            for (const entry of results) {
                const detail = details.get(entry.videoId);
                if (detail?.duration) entry.duration = detail.duration;
            }
        } catch {
            // Non-fatal: search results remain usable without durations.
        }
    }

    return results;
}

module.exports = {
    decodeHtmlEntities,
    parseIso8601Duration,
    fetchYouTubeVideoDetails,
    searchYouTubeVideos
};
